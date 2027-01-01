//! Live provider probes used by the "check key / refresh tier" action and the
//! automatic check after a key is added. Each probe is a single minimal call:
//! a free model-list GET for AI providers, or a tiny synthesized WAV upload
//! for speech-to-text providers. Results never carry raw key material.

use crate::stt::{deepgram_request_url, multipart_body, multipart_deepseek, wav_pcm16};
use serde::Serialize;
use serde_json::Value;
use std::time::{Duration, Instant};

/// Probe outcome surfaced to the GUI. `code` uses the same vocabulary as the
/// connector error codes (`OK`, `AUTH`, `BALANCE`, `QUOTA`, `MODEL`, `NO_KEY`,
/// `NETWORK`, `CONFIG`). `tier` is only set when the response itself proves
/// the billing plan (Gemini 429 quotaId).
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct ProbeResult {
    pub code: String,
    pub ok: bool,
    pub detail: String,
    pub tier: Option<String>,
    pub latency_ms: u64,
}

impl ProbeResult {
    /// Public constructor for callers that short-circuit a probe (unsupported
    /// provider shapes) with the same result shape as real probes.
    pub fn new(code: &str, detail: &str, started: Instant) -> Self {
        Self {
            code: code.to_string(),
            ok: code == "OK",
            detail: detail.to_string(),
            tier: None,
            latency_ms: started.elapsed().as_millis() as u64,
        }
    }
}

/// Short, deterministic test tone: 0.6 s of 16 kHz mono 16-bit PCM at 440 Hz.
/// Small enough for any STT free tier and recognizable by every model.
pub fn test_wav() -> Vec<u8> {
    let rate = 16_000u32;
    let ms = 600u32;
    let samples = rate * ms / 1000;
    let mut pcm = Vec::with_capacity(samples as usize * 2);
    for i in 0..samples {
        let t = i as f32 / rate as f32;
        let env = (i as f32 / 320.0)
            .min(1.0)
            .min((samples - i) as f32 / 320.0);
        let v = (t * 440.0 * std::f32::consts::TAU).sin() * 0.25 * env;
        pcm.extend_from_slice(&((v * 32767.0) as i16).to_le_bytes());
    }
    wav_pcm16(&pcm, rate)
}

fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
}

/// Percent-encode a model id for use as one URL path segment, so characters
/// like `?`, `#` or `/` in a stored model name cannot alter the probe URL.
fn url_segment(model: &str) -> String {
    url::form_urlencoded::byte_serialize(model.as_bytes()).collect()
}

/// Model path segment for a probe URL: strips a leading `models/` for Google
/// (the API path already carries `/models/`) and percent-encodes the rest.
fn model_segment(kind: &str, model: &str) -> String {
    let model = if kind == "google" {
        model.strip_prefix("models/").unwrap_or(model)
    } else {
        model
    };
    url_segment(model)
}

/// DeepSeek ASR endpoint: the base may or may not include the `/v1` suffix.
fn deepseek_asr_url(base: &str) -> String {
    let base = base.trim_end_matches('/');
    if base.ends_with("/v1") {
        format!("{base}/tools/asr")
    } else {
        format!("{base}/v1/tools/asr")
    }
}

/// OpenAI reasoning models reject `max_tokens`; mirror text.rs build_body.
fn uses_max_completion_tokens(model: &str) -> bool {
    ["gpt-6", "gpt-5", "o1", "o3", "o4"]
        .iter()
        .any(|p| model.starts_with(p))
}

fn status_code(status: u16, body: &str, started: Instant) -> ProbeResult {
    let low = body.to_ascii_lowercase();
    let mut out = if (200..300).contains(&status) {
        ProbeResult::new("OK", "Kunci valid.", started)
    } else if matches!(status, 401 | 403)
        || low.contains("api_key_invalid")
        || low.contains("invalid api key")
        || low.contains("api key not valid")
        || low.contains("api_key_not_valid")
        || low.contains("invalid_api_key")
        || low.contains("authentication_error")
    {
        ProbeResult::new("AUTH", "Kunci ditolak provider.", started)
    } else if status == 402
        || low.contains("insufficient_quota")
        || low.contains("insufficient balance")
        || low.contains("insufficient credits")
        || low.contains("credit balance")
        || low.contains("billing")
    {
        ProbeResult::new("BALANCE", "Saldo atau kuota akun habis.", started)
    } else if status == 429 {
        ProbeResult::new("QUOTA", "Batas permintaan sedang penuh.", started)
    } else if status == 404
        || low.contains("model_not_found")
        || low.contains("model not found")
        || low.contains("does not exist")
        || low.contains("unknown model")
        || low.contains("invalid model")
    {
        ProbeResult::new("MODEL", "Model atau endpoint tidak ditemukan.", started)
    } else if status >= 500 || matches!(status, 408 | 425) {
        ProbeResult::new(
            "NETWORK",
            "Provider sedang bermasalah atau tidak dapat dijangkau.",
            started,
        )
    } else {
        ProbeResult::new(
            "CONFIG",
            &format!("Provider menjawab HTTP {status}."),
            started,
        )
    };
    if status == 429 {
        let low_body = body.to_ascii_lowercase();
        out.tier = Some(if low_body.contains("freetier") {
            "free".into()
        } else {
            "payg".into()
        });
    }
    out
}

fn transport(started: Instant) -> ProbeResult {
    ProbeResult::new("NETWORK", "Tidak dapat menjangkau provider.", started)
}

/// Provider check: confirms the provider URL is live and the stored key is
/// accepted WITHOUT spending model request quota — a free model-list GET for
/// every family (AI and STT alike). Tier hints from a 429 body (Gemini quota
/// id) still classify free vs pay-as-you-go. Use `probe_model` for an actual
/// per-model request.
pub async fn probe_provider(
    kind: &str,
    role: &str,
    base_url: &str,
    key: &str,
    _model: &str,
) -> ProbeResult {
    let started = Instant::now();
    if key.trim().is_empty() {
        return ProbeResult::new("NO_KEY", "Belum ada kunci API.", started);
    }
    let http = client();
    let base = base_url.trim_end_matches('/');
    let stt = role == "stt";
    let list = if kind == "deepgram" {
        // Deepgram model list lives under /v1/models (base may include /v1).
        let root = base.strip_suffix("/v1").unwrap_or(base);
        format!("{root}/v1/models")
    } else if kind == "google" {
        format!("{base}/models?pageSize=1")
    } else if kind == "anthropic" && !stt {
        format!("{base}/models?limit=1")
    } else if kind == "deepseek" && stt {
        // DeepSeek ASR has no /models listing under its ASR root; normalize /v1.
        let root = base.strip_suffix("/v1").unwrap_or(base);
        format!("{root}/v1/models")
    } else {
        // OpenAI, DeepSeek (AI + STT) and custom OpenAI-compatible endpoints.
        format!("{base}/models")
    };
    let req = if kind == "google" {
        http.get(&list).header("x-goog-api-key", key)
    } else if kind == "anthropic" && !stt {
        http.get(&list)
            .header("x-api-key", key)
            .header("anthropic-version", "2023-06-01")
    } else if kind == "deepgram" {
        http.get(&list)
            .header("authorization", format!("Token {key}"))
    } else {
        http.get(&list).bearer_auth(key)
    };
    match req.send().await {
        Ok(r) => {
            let status = r.status().as_u16();
            let body = r.text().await.unwrap_or_default();
            status_code(status, &body, started)
        }
        Err(_) => transport(started),
    }
}

/// Per-model probe: confirms one model of a provider is reachable with the
/// stored key. AI providers use a model lookup or a 1-token completion;
/// speech-to-text providers upload the 0.6 s test WAV. `MAX_TOKENS` on the
/// completion path is minimal on purpose.
pub async fn probe_model(
    kind: &str,
    role: &str,
    base_url: &str,
    key: &str,
    model: &str,
    google_live_base: &str,
) -> ProbeResult {
    let started = Instant::now();
    if key.trim().is_empty() {
        return ProbeResult::new("NO_KEY", "Belum ada kunci API.", started);
    }
    let http = client();
    let base = base_url.trim_end_matches('/');
    let stt = role == "stt";
    match (kind, stt) {
        ("google", false) => {
            let url = format!("{base}/models/{}", model_segment(kind, model));
            match http.get(&url).header("x-goog-api-key", key).send().await {
                Ok(r) => {
                    let status = r.status().as_u16();
                    let body = r.text().await.unwrap_or_default();
                    status_code(status, &body, started)
                }
                Err(_) => transport(started),
            }
        }
        ("anthropic", false) => {
            let url = format!("{base}/models/{}", model_segment(kind, model));
            match http
                .get(&url)
                .header("x-api-key", key)
                .header("anthropic-version", "2023-06-01")
                .send()
                .await
            {
                Ok(r) => {
                    let status = r.status().as_u16();
                    let body = r.text().await.unwrap_or_default();
                    status_code(status, &body, started)
                }
                Err(_) => transport(started),
            }
        }
        ("google", true) => {
            // Only the built-in Google Live provider has an HTTP models
            // endpoint to check against. A custom google-format STT provider
            // must never have its key sent to Google's public endpoint.
            if google_live_base.trim().is_empty() {
                return ProbeResult::new(
                    "UNSUPPORTED",
                    "Provider Google Live kustom tidak mendukung cek model.",
                    started,
                );
            }
            let base = google_live_base.trim_end_matches('/');
            let url = format!("{base}/models/{}", model_segment(kind, model));
            match http.get(&url).header("x-goog-api-key", key).send().await {
                Ok(r) => {
                    let status = r.status().as_u16();
                    let body = r.text().await.unwrap_or_default();
                    status_code(status, &body, started)
                }
                Err(_) => transport(started),
            }
        }
        ("deepgram", true) => {
            let wav = test_wav();
            let url = deepgram_request_url(base, model, None);
            match http
                .post(&url)
                .header("authorization", format!("Token {key}"))
                .header("content-type", "audio/wav")
                .body(wav)
                .send()
                .await
            {
                Ok(r) => {
                    let status = r.status().as_u16();
                    let body = r.text().await.unwrap_or_default();
                    status_code(status, &body, started)
                }
                Err(_) => transport(started),
            }
        }
        ("openai", true) => {
            let wav = test_wav();
            let boundary = "sela-probe-boundary";
            let body = multipart_body(boundary, model, None, &wav);
            let url = format!("{base}/audio/transcriptions");
            match http
                .post(&url)
                .bearer_auth(key)
                .header(
                    "content-type",
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(body)
                .send()
                .await
            {
                Ok(r) => {
                    let status = r.status().as_u16();
                    let text = r.text().await.unwrap_or_default();
                    status_code(status, &text, started)
                }
                Err(_) => transport(started),
            }
        }
        ("deepseek", true) => {
            let wav = test_wav();
            let boundary = "sela-probe-boundary";
            let body = multipart_deepseek(boundary, &wav);
            let url = deepseek_asr_url(base);
            match http
                .post(&url)
                .bearer_auth(key)
                .header(
                    "content-type",
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(body)
                .send()
                .await
            {
                Ok(r) => {
                    let status = r.status().as_u16();
                    let text = r.text().await.unwrap_or_default();
                    status_code(status, &text, started)
                }
                Err(_) => transport(started),
            }
        }
        _ => {
            // OpenAI-compatible chat completion: one token confirms the model
            // exists and the key can use it. A missing model answers 400/404
            // with a "model not found" body, which `status_code` classifies.
            let url = format!("{base}/chat/completions");
            let token_field = if uses_max_completion_tokens(model) {
                "max_completion_tokens"
            } else {
                "max_tokens"
            };
            let body = serde_json::json!({
                "model": model,
                token_field: 1,
                "messages": [{ "role": "user", "content": "hi" }]
            });
            match http.post(&url).bearer_auth(key).json(&body).send().await {
                Ok(r) => {
                    let status = r.status().as_u16();
                    let text = r.text().await.unwrap_or_default();
                    status_code(status, &text, started)
                }
                Err(_) => transport(started),
            }
        }
    }
}

/// Parse a JSON body for a quota id hint (used by tests and callers).
pub fn quota_tier_hint(body: &str) -> Option<String> {
    let v: Value = serde_json::from_str(body).ok()?;
    let low = v.to_string().to_ascii_lowercase();
    if low.contains("freetier") {
        Some("free".into())
    } else if low.contains("quotaid") || low.contains("resource_exhausted") {
        Some("payg".into())
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_wav_is_a_short_valid_pcm_wav() {
        let wav = test_wav();
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(wav.len(), 44 + 16_000 * 600 / 1000 * 2);
        assert_eq!(u32::from_le_bytes(wav[24..28].try_into().unwrap()), 16_000);
    }

    #[test]
    fn status_mapping_distinguishes_auth_balance_quota_and_ok() {
        assert_eq!(status_code(200, "{}", Instant::now()).code, "OK");
        assert_eq!(status_code(401, "{}", Instant::now()).code, "AUTH");
        assert_eq!(status_code(403, "{}", Instant::now()).code, "AUTH");
        assert_eq!(status_code(402, "{}", Instant::now()).code, "BALANCE");
        assert_eq!(
            status_code(400, r#"{"error":{"code":"credits"}}"#, Instant::now()).code,
            "CONFIG"
        );
        assert_eq!(
            status_code(
                429,
                r#"{"error":{"details":[{"violations":[{"quotaId":"X-FreeTier"}]}]}}"#,
                Instant::now()
            )
            .tier
            .as_deref(),
            Some("free")
        );
        assert_eq!(
            status_code(429, r#"{"error":{"status":"RESOURCE_EXHAUSTED","details":[{"violations":[{"quotaId":"X"}]}]}}"#, Instant::now()).tier.as_deref(),
            Some("payg")
        );
        assert_eq!(status_code(404, "{}", Instant::now()).code, "MODEL");
        // 400 with a "model not found" body (OpenAI-compatible) is a MODEL miss.
        assert_eq!(
            status_code(
                400,
                r#"{"error":{"message":"The model `gpt-nope` does not exist","code":"model_not_found"}}"#,
                Instant::now()
            )
            .code,
            "MODEL"
        );
        assert_eq!(
            status_code(
                400,
                r#"{"error":{"message":"API key not valid. Please pass a valid API key.","status":"INVALID_ARGUMENT"}}"#,
                Instant::now()
            )
            .code,
            "AUTH"
        );
    }

    #[test]
    fn probe_status_order_and_url_helpers() {
        let now = Instant::now();
        // A 2xx body mentioning billing is still OK.
        assert_eq!(
            status_code(200, r#"{"models":[{"id":"billing-assistant"}]}"#, now).code,
            "OK"
        );
        // 5xx is a transient network failure, not a config rejection.
        assert_eq!(status_code(503, "overloaded", now).code, "NETWORK");
        assert_eq!(status_code(500, "{}", now).code, "NETWORK");
        // DeepSeek STT base normalization matches stt::run_deepseek.
        assert_eq!(
            deepseek_asr_url("https://api.deepseek.com"),
            "https://api.deepseek.com/v1/tools/asr"
        );
        assert_eq!(
            deepseek_asr_url("https://api.deepseek.com/v1"),
            "https://api.deepseek.com/v1/tools/asr"
        );
        // Google models/ prefix is stripped and the model is URL-encoded.
        assert_eq!(
            model_segment("google", "models/gemini-3.5-flash-lite"),
            "gemini-3.5-flash-lite"
        );
        assert_eq!(model_segment("openai", "a?b#c"), "a%3Fb%23c");
        // Reasoning models get max_completion_tokens in the probe body.
        assert!(uses_max_completion_tokens("gpt-6.2-sol"));
        assert!(uses_max_completion_tokens("o3-mini"));
        assert!(!uses_max_completion_tokens("gpt-4o-mini"));
    }

    #[test]
    fn quota_hint_reads_gemini_free_and_paid_ids() {
        assert_eq!(
            quota_tier_hint(
                r#"{"quotaId":"GenerateRequestsPerMinutePerProjectPerModel-FreeTier"}"#
            )
            .as_deref(),
            Some("free")
        );
        assert_eq!(
            quota_tier_hint(r#"{"status":"RESOURCE_EXHAUSTED","quotaId":"GenerateRequests"}"#)
                .as_deref(),
            Some("payg")
        );
        assert_eq!(quota_tier_hint("{}"), None);
    }
}
