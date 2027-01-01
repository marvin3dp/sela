//! OpenAI-compatible speech-to-text (`POST {base}/audio/transcriptions`).
//!
//! Audio arrives as 16 kHz mono s16le PCM frames (the same frames the Google
//! Live path receives). Frames accumulate into one utterance; after a short
//! trailing silence (or at the utterance cap) the utterance is wrapped in a
//! WAV container and uploaded as multipart/form-data. Captions are emitted as
//! whole segments — there are no interim transcripts on this path.

use crate::error::ErrorCode;
use crate::events::ProtocolEvent;
use crate::keys::{BudgetLimits, KeyRing, OPEN_LIMITS};
use crate::metrics::rms_level;
use crate::speech::{SpeechCmd, SpeechOptions};
use crate::text::RestClient;
use serde_json::Value;
use std::time::{Duration, Instant};
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;

pub const OPENAI_AUDIO_BASE: &str = "https://api.openai.com/v1";
const SPEECH_RMS_FLOOR: f32 = 0.015;

fn le16(out: &mut Vec<u8>, v: u16) {
    out.extend_from_slice(&v.to_le_bytes());
}
fn le32(out: &mut Vec<u8>, v: u32) {
    out.extend_from_slice(&v.to_le_bytes());
}

/// Wrap raw 16-bit little-endian mono PCM in a canonical 44-byte WAV header.
pub fn wav_pcm16(pcm: &[u8], rate: u32) -> Vec<u8> {
    let data = pcm.len() as u32;
    let mut out = Vec::with_capacity(44 + pcm.len());
    out.extend_from_slice(b"RIFF");
    le32(&mut out, 36 + data);
    out.extend_from_slice(b"WAVE");
    out.extend_from_slice(b"fmt ");
    le32(&mut out, 16);
    le16(&mut out, 1); // PCM
    le16(&mut out, 1); // mono
    le32(&mut out, rate);
    le32(&mut out, rate * 2); // byte rate
    le16(&mut out, 2); // block align
    le16(&mut out, 16); // bits per sample
    out.extend_from_slice(b"data");
    le32(&mut out, data);
    out.extend_from_slice(pcm);
    out
}

/// Build a multipart/form-data body for the transcription endpoint.
pub fn multipart_body(boundary: &str, model: &str, language: Option<&str>, wav: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(wav.len() + 512);
    let mut field = |name: &str, value: &str| {
        out.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
        out.extend_from_slice(
            format!("Content-Disposition: form-data; name=\"{name}\"\r\n\r\n").as_bytes(),
        );
        out.extend_from_slice(value.as_bytes());
        out.extend_from_slice(b"\r\n");
    };
    field("model", model);
    field("response_format", "json");
    if let Some(lang) = language {
        // gpt-transcribe takes `languages[]` (repeated) and ignores `language`.
        if model.starts_with("gpt-transcribe") || model.starts_with("gpt-live-transcribe") {
            field("languages[]", lang);
        } else {
            field("language", lang);
        }
    }
    out.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
    out.extend_from_slice(
        b"Content-Disposition: form-data; name=\"file\"; filename=\"audio.wav\"\r\nContent-Type: audio/wav\r\n\r\n",
    );
    out.extend_from_slice(wav);
    out.extend_from_slice(b"\r\n");
    out.extend_from_slice(format!("--{boundary}--\r\n").as_bytes());
    out
}

/// DeepSeek ASR takes only the `file` field (no model, language or response_format).
pub fn multipart_deepseek(boundary: &str, wav: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(wav.len() + 256);
    out.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
    out.extend_from_slice(
        b"Content-Disposition: form-data; name=\"file\"; filename=\"audio.wav\"\r\nContent-Type: audio/wav\r\n\r\n",
    );
    out.extend_from_slice(wav);
    out.extend_from_slice(b"\r\n");
    out.extend_from_slice(format!("--{boundary}--\r\n").as_bytes());
    out
}

/// Deepgram pre-recorded listen URL: `{base}/v1/listen?model=…&smart_format=true[&language=…]`.
/// `base_url` may be `https://api.deepgram.com` or include a `/v1` suffix.
pub fn deepgram_request_url(base_url: &str, model: &str, language: Option<&str>) -> String {
    let base = base_url.trim().trim_end_matches('/');
    let root = base.strip_suffix("/v1").unwrap_or(base);
    let model = url_encode(model.trim());
    let mut url = format!("{root}/v1/listen?model={model}&smart_format=true");
    if let Some(lang) = language.map(str::trim).filter(|l| !l.is_empty()) {
        // Deepgram takes the ISO-639-1 host code (`id`, `en`, `zh`, …) or `multi`.
        url.push_str("&language=");
        url.push_str(&url_encode(lang));
    }
    url
}

fn url_encode(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for b in raw.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/// Deepgram response: `results.channels[0].alternatives[0].transcript`.
pub fn transcript_text_deepgram(body: &str) -> Option<String> {
    let value: Value = serde_json::from_str(body).ok()?;
    let text = value
        .pointer("/results/channels/0/alternatives/0/transcript")?
        .as_str()?
        .trim();
    if text.is_empty() {
        None
    } else {
        Some(text.to_string())
    }
}

/// `usage` from a transcription response: token usage or duration (which has
/// no token counts and reports 0, 0).
pub fn transcription_tokens(body: &str) -> (u64, u64) {
    let Ok(value) = serde_json::from_str::<Value>(body) else {
        return (0, 0);
    };
    let Some(usage) = value.get("usage") else {
        return (0, 0);
    };
    if usage.get("type").and_then(|v| v.as_str()) == Some("duration") {
        return (0, 0);
    }
    let n = |k: &str| usage.get(k).and_then(|v| v.as_u64()).unwrap_or(0);
    (n("input_tokens"), n("output_tokens"))
}

fn transcript_text(body: &str) -> Option<String> {
    let value: Value = serde_json::from_str(body).ok()?;
    let text = value.get("text")?.as_str()?.trim();
    if text.is_empty() {
        None
    } else {
        Some(text.to_string())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Outcome {
    Auth,
    Balance,
    Quota,
    Config,
    Model,
    Network,
}

fn classify(status: u16, body: &str) -> Outcome {
    match status {
        401 | 403 => Outcome::Auth,
        402 => Outcome::Balance,
        429 => {
            let low = body.to_ascii_lowercase();
            if low.contains("insufficient_quota")
                || low.contains("insufficient_balance")
                || low.contains("insufficient_credits")
                || low.contains("credit balance")
                || low.contains("billing_error")
            {
                Outcome::Balance
            } else {
                Outcome::Quota
            }
        }
        404 => Outcome::Model,
        400 | 413 | 415 | 422 => Outcome::Config,
        _ => Outcome::Network,
    }
}

/// Whether an HTTP 400 body clearly blames the configured model (unknown or
/// unsupported model) rather than this one clip. Such a 400 must stay fatal
/// (Model) so the caller can rotate to a fallback backend; any other 400 is a
/// malformed clip and is dropped like a 413.
fn body_is_model_error(body: &str) -> bool {
    let low = body.to_ascii_lowercase();
    [
        "model_not_found",
        "model not found",
        "unknown model",
        "invalid model",
        "does not exist",
        "no such model",
        "unsupported model",
    ]
    .iter()
    .any(|phrase| low.contains(phrase))
}

#[allow(clippy::too_many_arguments)]
pub(crate) async fn run(
    ring: std::sync::Arc<KeyRing>,
    base_url: String,
    model: String,
    ring_id: String,
    http: Option<std::sync::Arc<dyn RestClient>>,
    opts: SpeechOptions,
    language: Option<String>,
    cmd_rx: mpsc::Receiver<SpeechCmd>,
    close_token: CancellationToken,
    emit: crate::events::SessionSink,
    on_final: std::sync::Arc<dyn Fn(String) + Send + Sync>,
    on_fatal: std::sync::Arc<dyn Fn(ErrorCode) + Send + Sync>,
    on_level: Option<std::sync::Arc<dyn Fn(f32) + Send + Sync>>,
    metrics: Option<std::sync::Arc<crate::metrics::Metrics>>,
) {
    let url = format!("{}/audio/transcriptions", base_url.trim_end_matches('/'));
    run_upload(
        ring,
        url,
        model,
        ring_id,
        http,
        opts,
        language,
        UploadKind::OpenAi,
        cmd_rx,
        close_token,
        emit,
        on_final,
        on_fatal,
        on_level,
        metrics,
    )
    .await;
}

/// Deepgram pre-recorded STT: raw WAV body to `/v1/listen`, `Authorization: Token`.
#[allow(clippy::too_many_arguments)]
pub(crate) async fn run_deepgram(
    ring: std::sync::Arc<KeyRing>,
    base_url: String,
    model: String,
    ring_id: String,
    http: Option<std::sync::Arc<dyn RestClient>>,
    opts: SpeechOptions,
    language: Option<String>,
    cmd_rx: mpsc::Receiver<SpeechCmd>,
    close_token: CancellationToken,
    emit: crate::events::SessionSink,
    on_final: std::sync::Arc<dyn Fn(String) + Send + Sync>,
    on_fatal: std::sync::Arc<dyn Fn(ErrorCode) + Send + Sync>,
    on_level: Option<std::sync::Arc<dyn Fn(f32) + Send + Sync>>,
    metrics: Option<std::sync::Arc<crate::metrics::Metrics>>,
) {
    let url = deepgram_request_url(&base_url, &model, language.as_deref());
    run_upload(
        ring,
        url,
        model,
        ring_id,
        http,
        opts,
        language,
        UploadKind::Deepgram,
        cmd_rx,
        close_token,
        emit,
        on_final,
        on_fatal,
        on_level,
        metrics,
    )
    .await;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum UploadKind {
    OpenAi,
    DeepSeek,
    Deepgram,
}

/// Spawn one transcription attempt so the receive loop keeps draining audio
/// frames while the upload is in flight. Returns a oneshot-style receiver with
/// `(fatal_code, quota_warned)`.
#[allow(clippy::too_many_arguments)]
fn spawn_transcribe(
    ring: std::sync::Arc<KeyRing>,
    ring_model: String,
    url: String,
    model: String,
    language: Option<String>,
    http: Option<std::sync::Arc<dyn RestClient>>,
    opts: SpeechOptions,
    emit: crate::events::SessionSink,
    on_final: std::sync::Arc<dyn Fn(String) + Send + Sync>,
    kind: UploadKind,
    metrics: Option<std::sync::Arc<crate::metrics::Metrics>>,
    pcm: Vec<u8>,
    quota_warned: bool,
) -> mpsc::UnboundedReceiver<(Option<ErrorCode>, bool)> {
    let (tx, rx) = mpsc::unbounded_channel();
    tokio::spawn(async move {
        let flush_token = CancellationToken::new();
        let mut qw = quota_warned;
        let code = transcribe(
            &ring,
            &ring_model,
            OPEN_LIMITS,
            &url,
            &model,
            language.as_deref(),
            http.as_ref(),
            &pcm,
            &opts,
            &flush_token,
            &emit,
            &on_final,
            &mut qw,
            kind,
            metrics.as_ref(),
        )
        .await;
        let _ = tx.send((code, qw));
    });
    rx
}

#[allow(clippy::too_many_arguments)]
async fn run_upload(
    ring: std::sync::Arc<KeyRing>,
    url: String,
    model: String,
    ring_id: String,
    http: Option<std::sync::Arc<dyn RestClient>>,
    opts: SpeechOptions,
    language: Option<String>,
    kind: UploadKind,
    mut cmd_rx: mpsc::Receiver<SpeechCmd>,
    close_token: CancellationToken,
    emit: crate::events::SessionSink,
    on_final: std::sync::Arc<dyn Fn(String) + Send + Sync>,
    on_fatal: std::sync::Arc<dyn Fn(ErrorCode) + Send + Sync>,
    on_level: Option<std::sync::Arc<dyn Fn(f32) + Send + Sync>>,
    metrics: Option<std::sync::Arc<crate::metrics::Metrics>>,
) {
    let ring_model = if ring_id.is_empty() {
        format!("stt:{model}")
    } else {
        ring_id
    };
    let limits: BudgetLimits = OPEN_LIMITS;
    emit(crate::events::SessionEvent::protocol(ProtocolEvent::Ready));

    let silence = Duration::from_millis(opts.stt_silence_ms);
    let cap = Duration::from_millis(opts.stt_max_ms);
    // 16 kHz mono s16le = 32 bytes per millisecond; frames queued while an upload
    // is in flight must still be bounded by audio length, not wall-clock time.
    let max_pcm = (opts.stt_max_ms as usize).saturating_mul(32);
    let mut pending: Vec<u8> = Vec::new();
    let mut last_voice_end: usize = 0;
    let mut speaking = false;
    let mut silence_since: Option<Instant> = None;
    let mut utterance_start: Option<Instant> = None;
    let mut quota_warned = false;
    // Uploads are decoupled from the receive loop: at most one is in flight
    // and further utterances queue in order (bounded), so audio frames keep
    // being drained and timers are measured at capture time.
    let mut upload_done: Option<mpsc::UnboundedReceiver<(Option<ErrorCode>, bool)>> = None;
    let mut uploads: std::collections::VecDeque<Vec<u8>> = std::collections::VecDeque::new();
    let pending_cap = 3usize;

    fn flush(
        pending: &mut Vec<u8>,
        last_voice_end: &mut usize,
        speaking: &mut bool,
        silence_since: &mut Option<Instant>,
        utterance_start: &mut Option<Instant>,
    ) -> Vec<u8> {
        let end = (*last_voice_end).min(pending.len());
        let pcm: Vec<u8> = pending[..end].to_vec();
        pending.clear();
        *last_voice_end = 0;
        *speaking = false;
        *silence_since = None;
        *utterance_start = None;
        pcm
    }

    loop {
        let due = match (speaking, silence_since, utterance_start) {
            (true, Some(since), _) => Some(since + silence),
            (true, None, Some(start)) => Some(start + cap),
            _ => None,
        };
        enum Next {
            Closed,
            Cmd(Option<SpeechCmd>),
            Due,
            UploadDone(Option<(Option<ErrorCode>, bool)>),
        }
        let has_upload = upload_done.is_some();
        let upload_ready = async {
            match upload_done.as_mut() {
                Some(rx) => rx.recv().await,
                None => std::future::pending().await,
            }
        };
        let next = if let Some(due) = due {
            tokio::select! {
                biased;
                cmd = cmd_rx.recv() => Next::Cmd(cmd),
                _ = close_token.cancelled() => Next::Closed,
                res = upload_ready, if has_upload => Next::UploadDone(res),
                _ = tokio::time::sleep_until(tokio::time::Instant::from_std(due)) => Next::Due,
            }
        } else {
            tokio::select! {
                biased;
                cmd = cmd_rx.recv() => Next::Cmd(cmd),
                _ = close_token.cancelled() => Next::Closed,
                res = upload_ready, if has_upload => Next::UploadDone(res),
            }
        };
        let closing = match next {
            Next::Due => false, // handled by the flush check below
            Next::UploadDone(res) => {
                upload_done = None;
                if let Some((code, qw)) = res {
                    quota_warned = qw;
                    if let Some(code) = code {
                        if matches!(
                            code,
                            ErrorCode::Auth
                                | ErrorCode::Config
                                | ErrorCode::Model
                                | ErrorCode::Balance
                        ) {
                            on_fatal(code);
                            break;
                        }
                    }
                }
                // Start the next queued utterance now that the slot is free.
                if let Some(pcm) = uploads.pop_front() {
                    upload_done = Some(spawn_transcribe(
                        ring.clone(),
                        ring_model.clone(),
                        url.clone(),
                        model.clone(),
                        language.clone(),
                        http.clone(),
                        opts.clone(),
                        emit.clone(),
                        on_final.clone(),
                        kind,
                        metrics.clone(),
                        pcm,
                        quota_warned,
                    ));
                }
                false
            }
            Next::Closed => true,
            Next::Cmd(Some(SpeechCmd::Close)) | Next::Cmd(None) => true,
            Next::Cmd(Some(SpeechCmd::Audio(bytes))) => {
                if let Some(level) = &on_level {
                    level(rms_level(&bytes));
                }
                let voiced = rms_level(&bytes) >= SPEECH_RMS_FLOOR;
                if voiced {
                    speaking = true;
                    silence_since = None;
                    if utterance_start.is_none() {
                        utterance_start = Some(Instant::now());
                    }
                    pending.extend_from_slice(&bytes);
                    last_voice_end = pending.len();
                } else if speaking {
                    pending.extend_from_slice(&bytes);
                    if silence_since.is_none() {
                        silence_since = Some(Instant::now());
                    }
                }
                false
            }
        };
        if closing {
            // Let an in-flight upload finish before closing (bounded by the
            // same ~32 s window the supervisor allows), then flush queued
            // utterances and the last buffered one sequentially.
            if let Some(mut rx) = upload_done.take() {
                if let Ok(Some((_, qw))) =
                    tokio::time::timeout(Duration::from_secs(32), rx.recv()).await
                {
                    quota_warned = qw;
                }
            }
            while let Some(pcm) = uploads.pop_front() {
                let flush_token = CancellationToken::new();
                let _ = transcribe(
                    &ring,
                    &ring_model,
                    limits,
                    &url,
                    &model,
                    language.as_deref(),
                    http.as_ref(),
                    &pcm,
                    &opts,
                    &flush_token,
                    &emit,
                    &on_final,
                    &mut quota_warned,
                    kind,
                    metrics.as_ref(),
                )
                .await;
            }
            // Flush the last utterance even when the session token was already
            // cancelled by Speech::close(): the upload must not immediately
            // observe the cancelled token and drop the final clip. Fatal errors
            // are not propagated during a closing flush.
            if speaking && last_voice_end > 0 {
                let pcm = flush(
                    &mut pending,
                    &mut last_voice_end,
                    &mut speaking,
                    &mut silence_since,
                    &mut utterance_start,
                );
                if !pcm.is_empty() {
                    let flush_token = CancellationToken::new();
                    let _ = transcribe(
                        &ring,
                        &ring_model,
                        limits,
                        &url,
                        &model,
                        language.as_deref(),
                        http.as_ref(),
                        &pcm,
                        &opts,
                        &flush_token,
                        &emit,
                        &on_final,
                        &mut quota_warned,
                        kind,
                        metrics.as_ref(),
                    )
                    .await;
                }
            }
            break;
        }
        let now = Instant::now();
        let too_long = utterance_start.is_some_and(|s| now.duration_since(s) >= cap)
            || pending.len() >= max_pcm;
        let quiet_long = silence_since.is_some_and(|s| now.duration_since(s) >= silence);
        if (too_long || quiet_long) && last_voice_end > 0 {
            let pcm = flush(
                &mut pending,
                &mut last_voice_end,
                &mut speaking,
                &mut silence_since,
                &mut utterance_start,
            );
            if !pcm.is_empty() {
                if upload_done.is_some() || !uploads.is_empty() {
                    if uploads.len() >= pending_cap {
                        uploads.pop_front();
                        if let Some(m) = &metrics {
                            m.inc_dropped();
                        }
                    }
                    uploads.push_back(pcm);
                } else {
                    upload_done = Some(spawn_transcribe(
                        ring.clone(),
                        ring_model.clone(),
                        url.clone(),
                        model.clone(),
                        language.clone(),
                        http.clone(),
                        opts.clone(),
                        emit.clone(),
                        on_final.clone(),
                        kind,
                        metrics.clone(),
                        pcm,
                        quota_warned,
                    ));
                }
            }
        }
    }
    // The session token is owned by Speech::close / the rotation supervisor:
    // cancelling it here on a fatal backend error would stop the next fallback.
    let _ = &close_token;
}

#[allow(clippy::too_many_arguments)]
pub(crate) async fn run_deepseek(
    ring: std::sync::Arc<KeyRing>,
    base_url: String,
    model: String,
    ring_id: String,
    http: Option<std::sync::Arc<dyn RestClient>>,
    opts: SpeechOptions,
    cmd_rx: mpsc::Receiver<SpeechCmd>,
    close_token: CancellationToken,
    emit: crate::events::SessionSink,
    on_final: std::sync::Arc<dyn Fn(String) + Send + Sync>,
    on_fatal: std::sync::Arc<dyn Fn(ErrorCode) + Send + Sync>,
    on_level: Option<std::sync::Arc<dyn Fn(f32) + Send + Sync>>,
    metrics: Option<std::sync::Arc<crate::metrics::Metrics>>,
) {
    let base = base_url.trim_end_matches('/').to_string();
    // DeepSeek ASR lives at /v1/tools/asr; accept a base with or without /v1.
    let url = if base.ends_with("/v1") {
        format!("{base}/tools/asr")
    } else {
        format!("{base}/v1/tools/asr")
    };
    run_upload(
        ring,
        url,
        model,
        ring_id,
        http,
        opts,
        None,
        UploadKind::DeepSeek,
        cmd_rx,
        close_token,
        emit,
        on_final,
        on_fatal,
        on_level,
        metrics,
    )
    .await;
}

/// One transcription attempt with key rotation. Returns `Some(code)` for
/// errors the caller should treat as session-level (Auth after every key
/// failed, or Config/Model). Quota/Network/oversize bodies rotate to the next
/// key or drop just this clip.
#[allow(clippy::too_many_arguments)]
async fn transcribe(
    ring: &std::sync::Arc<KeyRing>,
    ring_model: &str,
    limits: BudgetLimits,
    url: &str,
    model: &str,
    language: Option<&str>,
    http: Option<&std::sync::Arc<dyn RestClient>>,
    pcm: &[u8],
    opts: &SpeechOptions,
    close_token: &CancellationToken,
    emit: &crate::events::SessionSink,
    on_final: &std::sync::Arc<dyn Fn(String) + Send + Sync>,
    quota_warned: &mut bool,
    kind: UploadKind,
    metrics: Option<&std::sync::Arc<crate::metrics::Metrics>>,
) -> Option<ErrorCode> {
    let Some(http) = http else {
        return Some(ErrorCode::Config);
    };
    let wav = wav_pcm16(pcm, 16_000);
    let (body, content_type, auth) = match kind {
        UploadKind::Deepgram => (
            wav,
            "audio/wav".to_string(),
            Some(crate::keys::AuthMode::Token),
        ),
        UploadKind::DeepSeek => {
            let boundary = format!("----SelaStt{:016x}", rand::random::<u64>());
            (
                multipart_deepseek(&boundary, &wav),
                format!("multipart/form-data; boundary={boundary}"),
                Some(crate::keys::AuthMode::Bearer),
            )
        }
        UploadKind::OpenAi => {
            let boundary = format!("----SelaStt{:016x}", rand::random::<u64>());
            (
                multipart_body(&boundary, model, language, &wav),
                format!("multipart/form-data; boundary={boundary}"),
                Some(crate::keys::AuthMode::Bearer),
            )
        }
    };
    // At most one attempt per key in the ring: a rejected key is retired or
    // cooled down by `guard.fail`, so the next pick never returns it.
    let max_attempts = ring.size().max(1);
    for _ in 0..max_attempts {
        let Some(guard) = ring.pick_guard_auth("stt", ring_model, limits, auth) else {
            if ring.next_available_ms(ring_model, limits, auth).is_none() {
                return Some(missing_key_code(ring, ring_model, auth));
            }
            return None; // all keys cooling down; audio dropped
        };
        let lease = guard.lease_ref();
        // An upload already in flight is never cancelled by session close: the
        // closing flush must be able to deliver its final caption.
        let _ = close_token;
        if let Some(m) = metrics {
            m.inc_requests();
        }
        let started = std::time::Instant::now();
        let result = http
            .post_raw(
                url,
                &lease,
                &content_type,
                &body,
                Duration::from_millis(30_000),
            )
            .await;
        if let Some(m) = metrics {
            m.record_latency(started.elapsed().as_millis() as u64);
        }
        let response = match result {
            Ok(r) => r,
            Err(()) => {
                guard.fail(ErrorCode::Network, 0);
                continue;
            }
        };
        if (200..300).contains(&response.status) {
            // STT is billed by audio duration (per second/minute), not tokens:
            // the uploaded PCM is 16 kHz mono s16le = 32 bytes per millisecond.
            // Token counts are still kept from the provider response when present
            // (some OpenAI transcribe models report usage tokens).
            let audio_ms = (pcm.len() as u64) / 32;
            let (input_tokens, output_tokens) = transcription_tokens(&response.body);
            if input_tokens > 0 || output_tokens > 0 {
                guard.ok_tokens(input_tokens, output_tokens);
            } else if audio_ms > 0 {
                guard.ok_audio(audio_ms);
            }
            *quota_warned = false;
            let text = match kind {
                UploadKind::Deepgram => transcript_text_deepgram(&response.body),
                _ => transcript_text(&response.body),
            };
            if let Some(text) = text {
                on_final(text);
            }
            return None;
        }
        // An oversized or malformed clip is a property of this one clip, not
        // of the key or the session: drop it without burning the key.
        if matches!(response.status, 413 | 415 | 422) {
            guard.release();
            if let Some(m) = metrics {
                m.inc_dropped();
            }
            emit(crate::events::SessionEvent::protocol(
                ProtocolEvent::Warning {
                    code: "STT_DROP".into(),
                },
            ));
            return None;
        }
        // HTTP 400 is usually a malformed/unsupported clip (drop it like a
        // 413) unless the body clearly blames the configured model, in which
        // case the backend itself is misconfigured and must rotate/fail over.
        if response.status == 400 {
            if body_is_model_error(&response.body) {
                guard.fail(ErrorCode::Model, 0);
                return Some(ErrorCode::Model);
            }
            guard.release();
            if let Some(m) = metrics {
                m.inc_dropped();
            }
            emit(crate::events::SessionEvent::protocol(
                ProtocolEvent::Warning {
                    code: "STT_DROP".into(),
                },
            ));
            return None;
        }
        let code = match classify(response.status, &response.body) {
            Outcome::Auth => ErrorCode::Auth,
            Outcome::Balance => ErrorCode::Balance,
            Outcome::Quota => ErrorCode::Quota,
            Outcome::Config => ErrorCode::Config,
            Outcome::Model => ErrorCode::Model,
            Outcome::Network => ErrorCode::Network,
        };
        let retry = KeyRing::retry_after_ms(&response.headers, opts.quota_ms);
        if code == ErrorCode::Quota {
            ring.note_quota_body(ring_model, &response.body);
        }
        // Balance is account-wide: no point retiring the key or trying others.
        if code == ErrorCode::Balance {
            guard.release();
            return Some(code);
        }
        guard.fail(code, retry);
        match code {
            ErrorCode::Quota => {
                if !*quota_warned {
                    *quota_warned = true;
                    emit(crate::events::SessionEvent::protocol(
                        ProtocolEvent::Warning {
                            code: "QUOTA".into(),
                        },
                    ));
                }
                continue; // try the next key
            }
            // Auth: one key was rejected; rotate while other keys remain.
            // Config/Model: configuration-level, fatal for the session.
            ErrorCode::Auth => continue,
            ErrorCode::Config | ErrorCode::Model => return Some(code),
            _ => continue,
        }
    }
    // Every key was tried this round: only a pool with no usable key left is fatal.
    if ring.next_available_ms(ring_model, limits, auth).is_none() {
        Some(missing_key_code(ring, ring_model, auth))
    } else {
        None
    }
}

/// No pickable key and none can recover: report Config when the ring has no
/// key for this provider's auth mode at all (a configuration problem, e.g.
/// only Google keys while STT is OpenAI), and Auth when keys exist but every
/// one was rejected/disabled.
fn missing_key_code(
    ring: &KeyRing,
    ring_model: &str,
    auth: Option<crate::keys::AuthMode>,
) -> ErrorCode {
    if ring.has_key_for(ring_model, auth) {
        ErrorCode::Auth
    } else {
        ErrorCode::Config
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::events::{sink_fn, SessionEvent};
    use crate::keys::KeyLease;
    use crate::keys::KeyRingOptions;
    use crate::text::RestResponse;
    use async_trait::async_trait;
    use std::sync::{Arc, Mutex};

    #[test]
    fn wav_header_wraps_pcm() {
        let pcm = vec![1u8; 3200];
        let wav = wav_pcm16(&pcm, 16_000);
        assert_eq!(wav.len(), 44 + 3200);
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(
            u32::from_le_bytes([wav[24], wav[25], wav[26], wav[27]]),
            16_000
        );
        assert_eq!(u16::from_le_bytes([wav[22], wav[23]]), 1);
        assert_eq!(
            u32::from_le_bytes([wav[40], wav[41], wav[42], wav[43]]),
            3200
        );
    }

    #[test]
    fn multipart_contains_model_file_and_optional_language() {
        let body = multipart_body("B", "whisper-1", Some("id"), b"RIFFDATA");
        let text = String::from_utf8_lossy(&body);
        assert!(text.contains("name=\"model\"\r\n\r\nwhisper-1\r\n"));
        assert!(text.contains("name=\"language\"\r\n\r\nid\r\n"));
        assert!(text.contains("filename=\"audio.wav\""));
        assert!(text.contains("RIFFDATA"));
        let no_lang = String::from_utf8_lossy(&multipart_body("B", "m", None, b"x")).to_string();
        assert!(!no_lang.contains("name=\"language\""));
        let modern =
            String::from_utf8_lossy(&multipart_body("B", "gpt-transcribe", Some("id"), b"x"))
                .to_string();
        assert!(modern.contains("name=\"languages[]\"\r\n\r\nid\r\n"));
        assert!(!modern.contains("name=\"language\"\r\n"));
    }

    #[test]
    fn deepseek_multipart_has_only_the_file_field() {
        let body = multipart_deepseek("B", b"RIFFDATA");
        let text = String::from_utf8_lossy(&body);
        assert!(text.contains("filename=\"audio.wav\""));
        assert!(text.contains("RIFFDATA"));
        assert!(!text.contains("name=\"model\""));
        assert!(!text.contains("name=\"language\""));
        assert!(!text.contains("response_format"));
        assert!(text.ends_with("--B--\r\n"));
    }

    #[test]
    fn transcription_tokens_reads_token_and_duration_usage() {
        assert_eq!(
            transcription_tokens(
                r#"{"text":"hi","usage":{"type":"tokens","input_tokens":14,"output_tokens":45}}"#
            ),
            (14, 45)
        );
        assert_eq!(
            transcription_tokens(r#"{"text":"hi","usage":{"type":"duration","seconds":4}}"#),
            (0, 0)
        );
        assert_eq!(transcription_tokens(r#"{"text":"hi"}"#), (0, 0));
    }

    struct FakeAudio {
        status: u16,
        body: String,
        seen: Mutex<Vec<(String, String, Vec<u8>)>>,
    }
    #[async_trait]
    impl RestClient for FakeAudio {
        async fn post_json(
            &self,
            _url: &str,
            _key: &KeyLease,
            _body: &Value,
            _timeout: Duration,
        ) -> Result<RestResponse, ()> {
            Err(())
        }
        async fn post_raw(
            &self,
            url: &str,
            key: &KeyLease,
            content_type: &str,
            body: &[u8],
            _timeout: Duration,
        ) -> Result<RestResponse, ()> {
            self.seen.lock().unwrap().push((
                url.to_string(),
                format!("{content_type}|{:?}", key.auth),
                body.to_vec(),
            ));
            Ok(RestResponse {
                status: self.status,
                headers: http::HeaderMap::new(),
                body: self.body.clone(),
            })
        }
    }

    fn voiced() -> bytes::Bytes {
        let mut pcm = Vec::with_capacity(3200);
        for _ in 0..1600 {
            pcm.extend_from_slice(&0x4000i16.to_le_bytes());
        }
        bytes::Bytes::from(pcm)
    }
    fn silent() -> bytes::Bytes {
        bytes::Bytes::from(vec![0u8; 3200])
    }

    struct Harness {
        tx: mpsc::Sender<SpeechCmd>,
        close: CancellationToken,
        finals: Arc<Mutex<Vec<String>>>,
        events: Arc<Mutex<Vec<ProtocolEvent>>>,
        fatals: Arc<Mutex<Vec<ErrorCode>>>,
        seen: Arc<FakeAudio>,
        usage: Arc<Mutex<Vec<crate::keys::UsageEvent>>>,
    }
    impl Drop for Harness {
        fn drop(&mut self) {
            self.close.cancel();
        }
    }

    fn harness(status: u16, body: &str, keys: &[&str], opts: SpeechOptions) -> Harness {
        let ring = Arc::new(
            KeyRing::new(
                keys.to_vec(),
                KeyRingOptions {
                    auth: crate::keys::AuthMode::Bearer,
                    ..KeyRingOptions::default()
                },
            )
            .unwrap(),
        );
        let usage = Arc::new(Mutex::new(Vec::new()));
        let u = usage.clone();
        ring.set_usage_sink(Arc::new(move |e| u.lock().unwrap().push(e)));
        let seen = Arc::new(FakeAudio {
            status,
            body: body.to_string(),
            seen: Mutex::new(Vec::new()),
        });
        let http: Arc<dyn RestClient> = seen.clone();
        let (tx, rx) = mpsc::channel(150);
        let close = CancellationToken::new();
        let finals = Arc::new(Mutex::new(Vec::new()));
        let events = Arc::new(Mutex::new(Vec::new()));
        let fatals = Arc::new(Mutex::new(Vec::new()));
        let f = finals.clone();
        let e = events.clone();
        let fa = fatals.clone();
        tokio::spawn(run(
            ring,
            "https://audio.test/v1".into(),
            "whisper-1".into(),
            "openai/stt/whisper-1".into(),
            Some(http),
            opts,
            Some("id".into()),
            rx,
            close.clone(),
            sink_fn(move |ev: SessionEvent| e.lock().unwrap().push(ev.protocol)),
            Arc::new(move |t| f.lock().unwrap().push(t)),
            Arc::new(move |c| fa.lock().unwrap().push(c)),
            None,
            None,
        ));
        Harness {
            tx,
            close,
            finals,
            events,
            fatals,
            seen,
            usage,
        }
    }

    fn fast_stt() -> SpeechOptions {
        SpeechOptions {
            stt_silence_ms: 25,
            stt_max_ms: 120,
            ..SpeechOptions::realtime()
        }
    }

    async fn wait_until<F: Fn() -> bool>(f: F, timeout_ms: u64) -> bool {
        let start = Instant::now();
        while start.elapsed() < Duration::from_millis(timeout_ms) {
            if f() {
                return true;
            }
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        false
    }

    #[tokio::test]
    async fn voiced_utterance_is_uploaded_and_emits_a_caption() {
        let h = harness(
            200,
            r#"{"text":"halo semua","usage":{"type":"tokens","input_tokens":11,"output_tokens":7}}"#,
            &["custom-key-aaaa1111"],
            fast_stt(),
        );
        h.tx.send(SpeechCmd::Audio(voiced())).await.unwrap();
        for _ in 0..4 {
            h.tx.send(SpeechCmd::Audio(silent())).await.unwrap();
        }
        assert!(
            wait_until(
                || h.finals.lock().unwrap().as_slice() == ["halo semua"],
                800
            )
            .await,
            "caption emitted"
        );
        let events = h.events.lock().unwrap().clone();
        assert_eq!(events.first(), Some(&ProtocolEvent::Ready));
        assert!(
            !events
                .iter()
                .any(|e| matches!(e, ProtocolEvent::Interim { .. })),
            "OpenAI audio has no interim transcripts"
        );
        let seen = h.seen.seen.lock().unwrap();
        assert_eq!(seen[0].0, "https://audio.test/v1/audio/transcriptions");
        assert!(seen[0].1.starts_with("multipart/form-data; boundary="));
        let body = String::from_utf8_lossy(&seen[0].2);
        assert!(body.contains("name=\"model\"\r\n\r\nwhisper-1"));
        assert!(body.contains("name=\"language\"\r\n\r\nid"));
        assert!(body.contains("RIFF"));
        let usage = h.usage.lock().unwrap();
        let ok = usage
            .iter()
            .find(|u| u.outcome == "ok")
            .expect("ok usage event");
        assert_eq!(ok.role, "stt");
        assert_eq!(ok.model, "openai/stt/whisper-1");
        assert_eq!((ok.input_tokens, ok.output_tokens), (11, 7));
    }

    struct SlowAudio {
        delay: Duration,
    }
    #[async_trait]
    impl RestClient for SlowAudio {
        async fn post_json(
            &self,
            _url: &str,
            _key: &KeyLease,
            _body: &Value,
            _timeout: Duration,
        ) -> Result<RestResponse, ()> {
            Err(())
        }
        async fn post_raw(
            &self,
            _url: &str,
            _key: &KeyLease,
            _content_type: &str,
            _body: &[u8],
            _timeout: Duration,
        ) -> Result<RestResponse, ()> {
            tokio::time::sleep(self.delay).await;
            Ok(RestResponse {
                status: 200,
                headers: http::HeaderMap::new(),
                body: r#"{"text":"caption"}"#.to_string(),
            })
        }
    }

    #[tokio::test]
    async fn slow_upload_does_not_block_frame_drain_and_captions_stay_ordered() {
        let ring = Arc::new(
            KeyRing::new(
                vec!["custom-key-aaaa1111"],
                KeyRingOptions {
                    auth: crate::keys::AuthMode::Bearer,
                    ..KeyRingOptions::default()
                },
            )
            .unwrap(),
        );
        let http: Arc<dyn RestClient> = Arc::new(SlowAudio {
            delay: Duration::from_millis(180),
        });
        let (tx, rx) = mpsc::channel(150);
        let close = CancellationToken::new();
        let finals = Arc::new(Mutex::new(Vec::new()));
        let events = Arc::new(Mutex::new(Vec::new()));
        let f = finals.clone();
        let e = events.clone();
        let metrics = Arc::new(crate::metrics::Metrics::new());
        let m = metrics.clone();
        tokio::spawn(run(
            ring,
            "https://audio.test/v1".into(),
            "whisper-1".into(),
            "openai/stt/whisper-1".into(),
            Some(http),
            fast_stt(),
            Some("id".into()),
            rx,
            close.clone(),
            sink_fn(move |ev: SessionEvent| e.lock().unwrap().push(ev.protocol)),
            Arc::new(move |t| f.lock().unwrap().push(t)),
            Arc::new(|_| {}),
            None,
            Some(m),
        ));
        // Three quick utterances: the first upload is slow, the next two queue
        // while the receive loop keeps draining frames (no drops, no stall).
        for _ in 0..3 {
            tx.send(SpeechCmd::Audio(voiced())).await.unwrap();
            for _ in 0..4 {
                tx.send(SpeechCmd::Audio(silent())).await.unwrap();
            }
            // Wait for the utterance to flush into an upload/queue slot.
            tokio::time::sleep(Duration::from_millis(18)).await;
        }
        assert!(
            wait_until(|| finals.lock().unwrap().len() == 3, 3000).await,
            "all three utterances captioned, got {:?}",
            finals.lock().unwrap()
        );
        assert_eq!(finals.lock().unwrap().len(), 3);
        assert_eq!(
            metrics.snapshot().dropped,
            0,
            "no frames dropped while uploading"
        );
        // Close while a (new) upload could still be finishing: nothing hangs.
        close.cancel();
        let _ = tx.try_send(SpeechCmd::Audio(voiced()));
        tokio::time::sleep(Duration::from_millis(30)).await;
    }

    #[tokio::test]
    async fn two_utterances_flush_separately() {
        let h = harness(
            200,
            r#"{"text":"satu"}"#,
            &["custom-key-aaaa1111"],
            fast_stt(),
        );
        h.tx.send(SpeechCmd::Audio(voiced())).await.unwrap();
        for _ in 0..5 {
            h.tx.send(SpeechCmd::Audio(silent())).await.unwrap();
        }
        assert!(wait_until(|| h.finals.lock().unwrap().len() == 1, 800).await);
        h.tx.send(SpeechCmd::Audio(voiced())).await.unwrap();
        for _ in 0..5 {
            if h.tx.send(SpeechCmd::Audio(silent())).await.is_err() {
                break;
            }
        }
        assert!(wait_until(|| h.finals.lock().unwrap().len() == 2, 800).await);
        assert_eq!(h.seen.seen.lock().unwrap().len(), 2);
    }

    #[tokio::test]
    async fn long_utterance_flushes_at_the_cap() {
        let h = harness(
            200,
            r#"{"text":"panjang"}"#,
            &["custom-key-aaaa1111"],
            fast_stt(),
        );
        for _ in 0..40 {
            let _ = h.tx.try_send(SpeechCmd::Audio(voiced()));
            tokio::time::sleep(Duration::from_millis(5)).await;
            if !h.finals.lock().unwrap().is_empty() {
                break;
            }
        }
        assert!(wait_until(|| !h.finals.lock().unwrap().is_empty(), 800).await);
    }

    #[tokio::test]
    async fn auth_error_is_fatal_when_no_key_remains() {
        let h = harness(
            401,
            r#"{"error":"bad key"}"#,
            &["custom-key-aaaa1111"],
            fast_stt(),
        );
        h.tx.send(SpeechCmd::Audio(voiced())).await.unwrap();
        for _ in 0..5 {
            h.tx.send(SpeechCmd::Audio(silent())).await.unwrap();
        }
        assert!(wait_until(|| h.fatals.lock().unwrap().contains(&ErrorCode::Auth), 800).await);
    }

    #[tokio::test]
    async fn quota_warns_and_keeps_the_session_alive() {
        let h = harness(
            429,
            r#"{"error":"rate"}"#,
            &["custom-key-aaaa1111"],
            fast_stt(),
        );
        h.tx.send(SpeechCmd::Audio(voiced())).await.unwrap();
        for _ in 0..5 {
            h.tx.send(SpeechCmd::Audio(silent())).await.unwrap();
        }
        assert!(
            wait_until(
                || h.events
                    .lock()
                    .unwrap()
                    .iter()
                    .any(|e| matches!(e, ProtocolEvent::Warning { code } if code == "QUOTA")),
                800
            )
            .await
        );
        assert!(h.fatals.lock().unwrap().is_empty(), "quota is not fatal");
    }

    #[test]
    fn body_is_model_error_distinguishes_model_from_clip_errors() {
        assert!(body_is_model_error(
            r#"{"error":"unknown model whisper-9"}"#
        ));
        assert!(body_is_model_error(
            r#"{"error":{"message":"The model `x` does not exist"}}"#
        ));
        assert!(!body_is_model_error(r#"{"error":"audio too short"}"#));
        assert!(!body_is_model_error("invalid multipart body"));
    }

    struct RotatingAudio {
        by_index: Mutex<Vec<(usize, String)>>,
        calls: Mutex<Vec<(usize, String, String)>>,
    }
    #[async_trait]
    impl RestClient for RotatingAudio {
        async fn post_json(
            &self,
            _url: &str,
            _key: &KeyLease,
            _body: &Value,
            _timeout: Duration,
        ) -> Result<RestResponse, ()> {
            Err(())
        }
        async fn post_raw(
            &self,
            _url: &str,
            key: &KeyLease,
            content_type: &str,
            _body: &[u8],
            _timeout: Duration,
        ) -> Result<RestResponse, ()> {
            let status = self
                .by_index
                .lock()
                .unwrap()
                .iter()
                .find(|(i, _)| *i == key.index)
                .map(|(_, b)| b.clone())
                .unwrap_or_else(|| "200".to_string());
            self.calls
                .lock()
                .unwrap()
                .push((key.index, status.clone(), content_type.to_string()));
            let (code, body) = match status.as_str() {
                "200" => (200u16, r#"{"text":"halo"}"#.to_string()),
                "400" => (400, r#"{"error":"invalid audio"}"#.to_string()),
                "400-model" => (400, r#"{"error":"unknown model whisper-1"}"#.to_string()),
                "401" => (401, r#"{"error":"bad key"}"#.to_string()),
                "413" => (413, r#"{"error":"too large"}"#.to_string()),
                _ => (429, r#"{"error":"rate"}"#.to_string()),
            };
            Ok(RestResponse {
                status: code,
                headers: http::HeaderMap::new(),
                body,
            })
        }
    }

    type RotatingHarness = (
        mpsc::Sender<SpeechCmd>,
        Arc<Mutex<Vec<String>>>,
        Arc<Mutex<Vec<ErrorCode>>>,
        Arc<Mutex<Vec<ProtocolEvent>>>,
        Arc<RotatingAudio>,
        CancellationToken,
    );

    fn harness_rotating(by_index: Vec<(usize, &str)>, keys: &[&str]) -> RotatingHarness {
        let ring = Arc::new(
            KeyRing::new(
                keys.to_vec(),
                KeyRingOptions {
                    auth: crate::keys::AuthMode::Bearer,
                    ..KeyRingOptions::default()
                },
            )
            .unwrap(),
        );
        let fake = Arc::new(RotatingAudio {
            by_index: Mutex::new(
                by_index
                    .into_iter()
                    .map(|(i, s)| (i, s.to_string()))
                    .collect(),
            ),
            calls: Mutex::new(Vec::new()),
        });
        let http: Arc<dyn RestClient> = fake.clone();
        let (tx, rx) = mpsc::channel(150);
        let close = CancellationToken::new();
        let finals = Arc::new(Mutex::new(Vec::new()));
        let events = Arc::new(Mutex::new(Vec::new()));
        let fatals = Arc::new(Mutex::new(Vec::new()));
        let f = finals.clone();
        let e = events.clone();
        let fa = fatals.clone();
        let opts = SpeechOptions {
            stt_silence_ms: 25,
            stt_max_ms: 120,
            ..SpeechOptions::realtime()
        };
        tokio::spawn(run(
            ring,
            "https://audio.test/v1".into(),
            "whisper-1".into(),
            "openai/stt/whisper-1".into(),
            Some(http),
            opts,
            Some("id".into()),
            rx,
            close.clone(),
            sink_fn(move |ev: SessionEvent| e.lock().unwrap().push(ev.protocol)),
            Arc::new(move |t| f.lock().unwrap().push(t)),
            Arc::new(move |c| fa.lock().unwrap().push(c)),
            None,
            None,
        ));
        (tx, finals, fatals, events, fake, close)
    }

    #[tokio::test]
    async fn auth_rejected_key_rotates_to_the_next_key_before_failure() {
        let (tx, finals, fatals, _events, fake, close) = harness_rotating(
            vec![(1, "401"), (2, "200")],
            &["custom-key-aaaa1111", "custom-key-bbbb2222"],
        );
        tx.send(SpeechCmd::Audio(voiced())).await.unwrap();
        for _ in 0..5 {
            tx.send(SpeechCmd::Audio(silent())).await.unwrap();
        }
        assert!(wait_until(|| finals.lock().unwrap().as_slice() == ["halo"], 1200).await);
        assert!(
            fatals.lock().unwrap().is_empty(),
            "second key recovered the session"
        );
        let calls = fake.calls.lock().unwrap().clone();
        let order: Vec<usize> = calls.iter().map(|c| c.0).collect();
        assert_eq!(
            &order[..2],
            &[1, 2],
            "rejected key retried on the other key"
        );
        close.cancel();
    }

    #[tokio::test]
    async fn oversize_clip_is_dropped_without_retiring_the_key_or_failing_the_session() {
        let (tx, finals, fatals, events, fake, close) =
            harness_rotating(vec![(1, "413")], &["custom-key-aaaa1111"]);
        tx.send(SpeechCmd::Audio(voiced())).await.unwrap();
        for _ in 0..5 {
            tx.send(SpeechCmd::Audio(silent())).await.unwrap();
        }
        assert!(
            wait_until(
                || events
                    .lock()
                    .unwrap()
                    .iter()
                    .any(|e| matches!(e, ProtocolEvent::Warning { code } if code == "STT_DROP")),
                800
            )
            .await
        );
        assert!(
            fatals.lock().unwrap().is_empty(),
            "413 is per-clip, not fatal"
        );
        assert!(finals.lock().unwrap().is_empty());
        assert_eq!(
            fake.calls.lock().unwrap().len(),
            1,
            "413 does not burn the key"
        );
        // The key is still usable for the next utterance.
        *fake.by_index.lock().unwrap() = vec![(1, "200".to_string())];
        tx.send(SpeechCmd::Audio(voiced())).await.unwrap();
        for _ in 0..5 {
            tx.send(SpeechCmd::Audio(silent())).await.unwrap();
        }
        assert!(wait_until(|| finals.lock().unwrap().as_slice() == ["halo"], 1200).await);
        close.cancel();
    }

    #[tokio::test]
    async fn bad_request_clip_is_dropped_and_next_clip_still_transcribes() {
        let (tx, finals, fatals, events, fake, close) =
            harness_rotating(vec![(1, "400")], &["custom-key-aaaa1111"]);
        tx.send(SpeechCmd::Audio(voiced())).await.unwrap();
        for _ in 0..5 {
            tx.send(SpeechCmd::Audio(silent())).await.unwrap();
        }
        assert!(
            wait_until(
                || events
                    .lock()
                    .unwrap()
                    .iter()
                    .any(|e| matches!(e, ProtocolEvent::Warning { code } if code == "STT_DROP")),
                800
            )
            .await,
            "400 malformed clip warns STT_DROP"
        );
        assert!(
            fatals.lock().unwrap().is_empty(),
            "400 clip drop is not fatal"
        );
        assert!(finals.lock().unwrap().is_empty());
        assert_eq!(
            fake.calls.lock().unwrap().len(),
            1,
            "400 does not burn the key"
        );
        *fake.by_index.lock().unwrap() = vec![(1, "200".to_string())];
        tx.send(SpeechCmd::Audio(voiced())).await.unwrap();
        for _ in 0..5 {
            tx.send(SpeechCmd::Audio(silent())).await.unwrap();
        }
        assert!(wait_until(|| finals.lock().unwrap().as_slice() == ["halo"], 1200).await);
        close.cancel();
    }

    #[tokio::test]
    async fn bad_request_unknown_model_is_fatal_model() {
        let (tx, _finals, fatals, events, _fake, close) =
            harness_rotating(vec![(1, "400-model")], &["custom-key-aaaa1111"]);
        tx.send(SpeechCmd::Audio(voiced())).await.unwrap();
        for _ in 0..5 {
            tx.send(SpeechCmd::Audio(silent())).await.unwrap();
        }
        assert!(
            wait_until(|| fatals.lock().unwrap().contains(&ErrorCode::Model), 800).await,
            "unknown-model 400 is fatal Model"
        );
        assert!(
            !events
                .lock()
                .unwrap()
                .iter()
                .any(|e| matches!(e, ProtocolEvent::Warning { code } if code == "STT_DROP")),
            "model error is not a clip drop"
        );
        close.cancel();
    }

    #[tokio::test]
    async fn missing_auth_key_reports_config_not_auth_when_ring_has_other_provider() {
        // Ring contains only a Google key; STT OpenAI needs Bearer.
        let ring = Arc::new(
            KeyRing::new_with_auth(
                vec![(
                    "AQ.google-key-aaaa1111".to_string(),
                    crate::keys::AuthMode::Google,
                )],
                KeyRingOptions::default(),
            )
            .unwrap(),
        );
        let fake = Arc::new(RotatingAudio {
            by_index: Mutex::new(vec![(1, "200".to_string())]),
            calls: Mutex::new(Vec::new()),
        });
        let http: Arc<dyn RestClient> = fake.clone();
        let (tx, rx) = mpsc::channel(150);
        let close = CancellationToken::new();
        let finals = Arc::new(Mutex::new(Vec::new()));
        let fatals = Arc::new(Mutex::new(Vec::new()));
        let f = finals.clone();
        let fa = fatals.clone();
        tokio::spawn(run(
            ring,
            "https://audio.test/v1".into(),
            "whisper-1".into(),
            "openai/stt/whisper-1".into(),
            Some(http),
            fast_stt(),
            Some("id".into()),
            rx,
            close.clone(),
            sink_fn(|_| {}),
            Arc::new(move |t| f.lock().unwrap().push(t)),
            Arc::new(move |c| fa.lock().unwrap().push(c)),
            None,
            None,
        ));
        tx.send(SpeechCmd::Audio(voiced())).await.unwrap();
        for _ in 0..5 {
            tx.send(SpeechCmd::Audio(silent())).await.unwrap();
        }
        assert!(
            wait_until(|| fatals.lock().unwrap().contains(&ErrorCode::Config), 800).await,
            "no Bearer key in ring is Config, got {:?}",
            fatals.lock().unwrap()
        );
        assert!(fake.calls.lock().unwrap().is_empty());
        close.cancel();
    }

    #[tokio::test]
    async fn disabled_matching_key_still_reports_auth() {
        let ring = Arc::new(
            KeyRing::new(
                ["custom-key-aaaa1111"],
                KeyRingOptions {
                    auth: crate::keys::AuthMode::Bearer,
                    ..KeyRingOptions::default()
                },
            )
            .unwrap(),
        );
        let fake = Arc::new(RotatingAudio {
            by_index: Mutex::new(vec![(1, "401".to_string())]),
            calls: Mutex::new(Vec::new()),
        });
        let http: Arc<dyn RestClient> = fake.clone();
        let (tx, rx) = mpsc::channel(150);
        let close = CancellationToken::new();
        let fatals = Arc::new(Mutex::new(Vec::new()));
        let fa = fatals.clone();
        tokio::spawn(run(
            ring,
            "https://audio.test/v1".into(),
            "whisper-1".into(),
            "openai/stt/whisper-1".into(),
            Some(http),
            fast_stt(),
            Some("id".into()),
            rx,
            close.clone(),
            sink_fn(|_| {}),
            Arc::new(|_| {}),
            Arc::new(move |c| fa.lock().unwrap().push(c)),
            None,
            None,
        ));
        tx.send(SpeechCmd::Audio(voiced())).await.unwrap();
        for _ in 0..5 {
            tx.send(SpeechCmd::Audio(silent())).await.unwrap();
        }
        assert!(
            wait_until(|| fatals.lock().unwrap().contains(&ErrorCode::Auth), 800).await,
            "rejected key with matching auth is Auth, got {:?}",
            fatals.lock().unwrap()
        );
        close.cancel();
    }

    #[test]
    fn deepgram_request_url_builds_listen_query_and_is_idempotent_on_v1() {
        assert_eq!(
            deepgram_request_url("https://api.deepgram.com", "nova-3", Some("id")),
            "https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true&language=id"
        );
        assert_eq!(
            deepgram_request_url("https://api.deepgram.com/v1", "nova-3", None),
            "https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true"
        );
        // Model/language are query-encoded (no raw spaces or & injection).
        let url = deepgram_request_url("https://api.deepgram.com/", "nova 3&x=1", Some("zh"));
        assert!(url.contains("model=nova%203%26x%3D1"), "{url}");
        assert!(url.ends_with("&language=zh"), "{url}");
        assert_eq!(url.matches("/v1/listen").count(), 1);
    }

    #[test]
    fn deepgram_transcript_parser_reads_nested_channels_and_ignores_empty() {
        let body = r#"{"metadata":{"duration":1.2},"results":{"channels":[{"alternatives":[{"transcript":"  Halo semuanya.  ","confidence":0.99}]}]}}"#;
        assert_eq!(
            transcript_text_deepgram(body).as_deref(),
            Some("Halo semuanya.")
        );
        assert_eq!(
            transcript_text_deepgram(r#"{"results":{"channels":[]}}"#),
            None
        );
        assert_eq!(
            transcript_text_deepgram(
                r#"{"results":{"channels":[{"alternatives":[{"transcript":"   "}]}]}}"#
            ),
            None
        );
        assert_eq!(transcript_text_deepgram("not json"), None);
    }

    #[tokio::test]
    async fn deepgram_utterance_sends_raw_wav_with_token_auth_and_emits_transcript() {
        let ring = Arc::new(
            KeyRing::new_with_auth(
                vec![(
                    "dg-key-aaaaaaaa1111".to_string(),
                    crate::keys::AuthMode::Token,
                )],
                KeyRingOptions::default(),
            )
            .unwrap(),
        );
        let fake = Arc::new(RotatingAudio {
            by_index: Mutex::new(vec![
                (1, r#"{"results":{"channels":[{"alternatives":[{"transcript":"halo dari deepgram"}]}]}}"#.to_string()),
            ]),
            calls: Mutex::new(Vec::new()),
        });
        struct TokenCapture {
            inner: Arc<RotatingAudio>,
            body_type: Mutex<Vec<(String, String)>>,
        }
        #[async_trait]
        impl RestClient for TokenCapture {
            async fn post_json(
                &self,
                _url: &str,
                _key: &KeyLease,
                _body: &Value,
                _timeout: Duration,
            ) -> Result<RestResponse, ()> {
                Err(())
            }
            async fn post_raw(
                &self,
                url: &str,
                key: &KeyLease,
                content_type: &str,
                body: &[u8],
                _timeout: Duration,
            ) -> Result<RestResponse, ()> {
                self.body_type
                    .lock()
                    .unwrap()
                    .push((content_type.to_string(), format!("{:?}|{}", key.auth, url)));
                assert_eq!(content_type, "audio/wav");
                assert!(body.starts_with(b"RIFF"), "raw WAV body, not multipart");
                let body_text = String::from_utf8_lossy(
                    &self.inner.by_index.lock().unwrap()[0]
                        .1
                        .clone()
                        .into_bytes(),
                )
                .to_string();
                Ok(RestResponse {
                    status: 200,
                    headers: http::HeaderMap::new(),
                    body: body_text,
                })
            }
        }
        let http = Arc::new(TokenCapture {
            inner: fake.clone(),
            body_type: Mutex::new(Vec::new()),
        });
        let (tx, rx) = mpsc::channel(150);
        let close = CancellationToken::new();
        let finals = Arc::new(Mutex::new(Vec::new()));
        let f = finals.clone();
        let opts = SpeechOptions {
            stt_silence_ms: 25,
            stt_max_ms: 120,
            ..SpeechOptions::realtime()
        };
        tokio::spawn(run_deepgram(
            ring,
            "https://api.deepgram.com".into(),
            "nova-3".into(),
            "stt/deepgram/nova-3".into(),
            Some(http.clone()),
            opts,
            Some("id".into()),
            rx,
            close.clone(),
            sink_fn(|_| {}),
            Arc::new(move |t| f.lock().unwrap().push(t)),
            Arc::new(|_| {}),
            None,
            None,
        ));
        tx.send(SpeechCmd::Audio(voiced())).await.unwrap();
        for _ in 0..5 {
            tx.send(SpeechCmd::Audio(silent())).await.unwrap();
        }
        assert!(
            wait_until(
                || finals.lock().unwrap().as_slice() == ["halo dari deepgram"],
                800
            )
            .await,
            "deepgram transcript emitted: {:?}",
            finals.lock().unwrap()
        );
        let bt = http.body_type.lock().unwrap();
        assert!(bt[0].1.contains("Token"), "auth mode Token: {}", bt[0].1);
        assert!(
            bt[0]
                .1
                .contains("/v1/listen?model=nova-3&smart_format=true&language=id"),
            "deepgram listen URL: {}",
            bt[0].1
        );
        close.cancel();
    }
}
