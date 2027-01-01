use crate::error::{ConnectorError, ErrorCode};
use crate::events::{ProtocolEvent, SessionEvent, SessionSink};
use crate::keys::{KeyLeaseGuard, KeyRing, SPEECH_LIMITS};
use crate::lang::locale_for_host;
use crate::metrics::{rms_level, Metrics};
use crate::prefs::Preferences;
use crate::text::RestClient;
use async_trait::async_trait;
use base64::Engine;
use bytes::Bytes;
use futures_util::{SinkExt, StreamExt};
use regex::Regex;
use serde_json::{json, Value};
use std::collections::VecDeque;
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::protocol::WebSocketConfig;
use tokio_tungstenite::tungstenite::Message;
use tokio_util::sync::CancellationToken;

pub const LIVE_URL: &str = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";
pub const TRANSCRIBE_MODEL: &str = "models/gemini-transcribe-live-1";
const TURN_CHARS: usize = 550;

/// Ring model id for Google Live speech: kind/prefix qualified so the
/// `stt/google` ceiling and usage attribution (`provider="google"`) apply.
pub(crate) const LIVE_RING_MODEL: &str = "stt/google/live";

/// Gemini Live websocket endpoint and model for Google-format STT.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LiveEndpoint {
    pub websocket_url: String,
    pub model: String,
}

impl Default for LiveEndpoint {
    fn default() -> Self {
        Self {
            websocket_url: LIVE_URL.into(),
            model: TRANSCRIBE_MODEL.into(),
        }
    }
}

/// The speech-to-text backend behind [`Speech::start`].
#[derive(Clone)]
pub enum SttBackend {
    /// Streaming Gemini Live WebSocket (Google AI Studio format).
    Google(LiveEndpoint),
    /// OpenAI-compatible `POST {base_url}/audio/transcriptions` on PCM chunks.
    OpenAi {
        base_url: String,
        model: String,
        /// Local namespaced id for budgets (e.g. `openai/stt/whisper-1`).
        ring_id: String,
        http: Option<Arc<dyn RestClient>>,
    },
    /// DeepSeek ASR: multipart `file` only, no model or language field,
    /// `POST {base_url}/tools/asr` (base_url includes `/v1`).
    DeepSeek {
        base_url: String,
        model: String,
        ring_id: String,
        http: Option<Arc<dyn RestClient>>,
    },
    /// Deepgram pre-recorded: raw WAV to `POST {base_url}/v1/listen`,
    /// `Authorization: Token <key>`.
    Deepgram {
        base_url: String,
        model: String,
        ring_id: String,
        http: Option<Arc<dyn RestClient>>,
    },
}

impl Default for SttBackend {
    fn default() -> Self {
        Self::Google(LiveEndpoint::default())
    }
}

impl std::fmt::Debug for SttBackend {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            SttBackend::Google(ep) => f.debug_tuple("Google").field(ep).finish(),
            SttBackend::DeepSeek {
                base_url, model, ..
            } => f
                .debug_struct("DeepSeek")
                .field("base_url", base_url)
                .field("model", model)
                .finish(),
            SttBackend::OpenAi {
                base_url, model, ..
            } => f
                .debug_struct("OpenAi")
                .field("base_url", base_url)
                .field("model", model)
                .finish(),
            SttBackend::Deepgram {
                base_url, model, ..
            } => f
                .debug_struct("Deepgram")
                .field("base_url", base_url)
                .field("model", model)
                .finish(),
        }
    }
}

#[derive(Debug, Clone)]
pub struct SpeechOptions {
    pub retry_ms: u64,
    pub renew_ms: u64,
    pub setup_ms: u64,
    pub pause_ms: u64,
    pub sentence_ms: u64,
    pub idle_ms: u64,
    pub settle_ms: u64,
    pub max_chars: usize,
    pub quota_ms: u64,
    pub stable_ms: u64,
    pub write_timeout_ms: u64,
    pub pending_fresh_ms: u64,
    /// Trailing silence that ends an OpenAI-audio utterance.
    pub stt_silence_ms: u64,
    /// Longest single OpenAI-audio upload.
    pub stt_max_ms: u64,
    pub stt: SttBackend,
    /// Further STT backends tried, in order, when the primary fails with a
    /// fatal Config/Model error (e.g. first backend lacks a key or is down).
    pub stt_fallbacks: Vec<SttBackend>,
}

impl SpeechOptions {
    pub fn realtime() -> Self {
        Self {
            retry_ms: 700,
            renew_ms: 565_000,
            setup_ms: 13_000,
            pause_ms: 650,
            sentence_ms: 200,
            idle_ms: 900,
            settle_ms: 320,
            max_chars: 140,
            quota_ms: 600,
            stable_ms: 30_000,
            write_timeout_ms: 2_000,
            pending_fresh_ms: 3_000,
            stt_silence_ms: 450,
            stt_max_ms: 8_000,
            stt: SttBackend::default(),
            stt_fallbacks: Vec::new(),
        }
    }
}

#[derive(Debug, Clone)]
pub enum LiveEvent {
    Text(String),
    Ping(Vec<u8>),
    Closed(Option<u16>, String),
}

#[async_trait]
pub trait LiveSender: Send {
    async fn send_text(&mut self, text: String) -> Result<(), ()>;
    async fn pong(&mut self, payload: Vec<u8>) -> Result<(), ()>;
    async fn close(&mut self);
}

#[async_trait]
pub trait LiveReceiver: Send {
    async fn recv(&mut self) -> Option<LiveEvent>;
}

#[derive(Debug, Clone, Copy)]
pub enum ConnectError {
    Status(u16),
    Network,
}

#[async_trait]
pub trait LiveConnector: Send + Sync {
    async fn connect(
        &self,
        url: &str,
    ) -> Result<(Box<dyn LiveSender>, Box<dyn LiveReceiver>), ConnectError>;
}

pub struct TungsteniteConnector;

struct TungsteniteSender {
    sink: futures_util::stream::SplitSink<
        tokio_tungstenite::WebSocketStream<
            tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
        >,
        Message,
    >,
}

struct TungsteniteReceiver {
    stream: futures_util::stream::SplitStream<
        tokio_tungstenite::WebSocketStream<
            tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
        >,
    >,
    closed: bool,
}

#[async_trait]
impl LiveSender for TungsteniteSender {
    async fn send_text(&mut self, text: String) -> Result<(), ()> {
        self.sink
            .send(Message::Text(text.into()))
            .await
            .map_err(|_| ())
    }
    async fn pong(&mut self, payload: Vec<u8>) -> Result<(), ()> {
        self.sink
            .send(Message::Pong(payload.into()))
            .await
            .map_err(|_| ())
    }
    async fn close(&mut self) {
        let _ = tokio::time::timeout(Duration::from_secs(1), self.sink.close()).await;
    }
}

#[async_trait]
impl LiveReceiver for TungsteniteReceiver {
    async fn recv(&mut self) -> Option<LiveEvent> {
        if self.closed {
            return None;
        }
        loop {
            match self.stream.next().await {
                Some(Ok(Message::Text(text))) => return Some(LiveEvent::Text(text.to_string())),
                Some(Ok(Message::Binary(data))) => {
                    return Some(LiveEvent::Text(String::from_utf8_lossy(&data).to_string()))
                }
                Some(Ok(Message::Ping(data))) => return Some(LiveEvent::Ping(data.to_vec())),
                Some(Ok(Message::Pong(_))) | Some(Ok(Message::Frame(_))) => continue,
                Some(Ok(Message::Close(frame))) => {
                    self.closed = true;
                    return Some(LiveEvent::Closed(
                        frame.as_ref().map(|f| u16::from(f.code)),
                        frame.map(|f| f.reason.to_string()).unwrap_or_default(),
                    ));
                }
                Some(Err(_)) | None => {
                    self.closed = true;
                    return Some(LiveEvent::Closed(None, String::new()));
                }
            }
        }
    }
}

#[async_trait]
impl LiveConnector for TungsteniteConnector {
    async fn connect(
        &self,
        url: &str,
    ) -> Result<(Box<dyn LiveSender>, Box<dyn LiveReceiver>), ConnectError> {
        let request = url
            .into_client_request()
            .map_err(|_| ConnectError::Network)?;
        let config = WebSocketConfig::default()
            .max_message_size(Some(1_048_576))
            .max_frame_size(Some(1_048_576));
        let (stream, _resp) = tokio::time::timeout(
            Duration::from_secs(11),
            tokio_tungstenite::connect_async_with_config(request, Some(config), false),
        )
        .await
        .map_err(|_| ConnectError::Network)?
        .map_err(|err| match err {
            tokio_tungstenite::tungstenite::Error::Http(resp) => {
                ConnectError::Status(resp.status().as_u16())
            }
            _ => ConnectError::Network,
        })?;
        let (sink, stream) = stream.split();
        Ok((
            Box::new(TungsteniteSender { sink }),
            Box::new(TungsteniteReceiver {
                stream,
                closed: false,
            }),
        ))
    }
}

fn whitespace_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\s+").unwrap())
}

fn sentence_end_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r#"[.!?\u{3002}\u{FF01}\u{FF1F}\u{2026}]["'”’)\]]?$"#).unwrap())
}

fn sentence_end_trim_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r#"[.!?\u{3002}\u{FF01}\u{FF1F}\u{2026}]["'”’)\]]?\s*$"#).unwrap())
}

/// STT models take the ISO-639-1 host code (zh, fil, ...), never a Live-API
/// locale such as cmn-Hans-CN.
fn stt_language(host: &str) -> Option<String> {
    if host == "auto" {
        None
    } else {
        Some(host.to_string())
    }
}

/// A caption must carry at least one letter or digit.
fn has_caption_letters(piece: &str) -> bool {
    piece.chars().any(|c| c.is_alphanumeric())
}

fn clean_ws(text: &str) -> String {
    whitespace_re()
        .replace_all(text.trim(), " ")
        .trim()
        .to_string()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SegmentMode {
    Pause,
    Sentence,
    Max,
}

fn take_chars(s: &str, n: usize) -> &str {
    match s.char_indices().nth(n) {
        Some((idx, _)) => &s[..idx],
        None => s,
    }
}

fn byte_at_char(s: &str, char_idx: usize) -> Option<usize> {
    if char_idx == 0 {
        return Some(0);
    }
    s.char_indices().nth(char_idx).map(|(i, _)| i).or_else(|| {
        if s.chars().count() == char_idx {
            Some(s.len())
        } else {
            None
        }
    })
}

fn char_len(s: &str) -> usize {
    s.chars().count()
}

fn last_char_pattern(hay: &str, needle: &str) -> Option<usize> {
    if needle.is_empty() {
        return None;
    }
    // Indices are reported in chars so callers can slice safely.
    let mut byte_pos = None;
    let mut from = 0usize;
    while from <= hay.len() {
        let Some(rel) = hay[from..].find(needle) else {
            break;
        };
        let pos = from + rel;
        byte_pos = Some(pos);
        from = pos + needle.len();
    }
    byte_pos.map(|b| hay[..b].chars().count())
}

/// Segment a live transcript at a pause, sentence end, or monologue limit.
/// Mirrors `segmentText` in `speech.mjs` (Unicode-safe, never splits a word
/// when a space is available).
pub fn segment_text(text: &str, mode: SegmentMode, max: usize, min: usize) -> String {
    let clean = clean_ws(text);
    if clean.is_empty() {
        return String::new();
    }
    let max = max.max(1);
    let len = char_len(&clean);
    let clamp_clean = |value: &str| take_chars(value, max).trim_end().to_string();
    match mode {
        SegmentMode::Sentence => {
            if !sentence_end_re().is_match(&clean) || len < min {
                String::new()
            } else {
                clamp_clean(&clean)
            }
        }
        SegmentMode::Pause => {
            if min <= 1 {
                return clamp_clean(&clean);
            }
            if sentence_end_re().is_match(&clean) && len >= min {
                return clamp_clean(&clean);
            }
            let chars: Vec<char> = clean.chars().collect();
            if let Some(cut) = chars.iter().rposition(|c| *c == ' ') {
                if cut > 0 {
                    let head = chars[..cut].iter().collect::<String>();
                    let head = head.trim_end();
                    if char_len(head) >= min {
                        return clamp_clean(head);
                    }
                }
            }
            if len >= min {
                clamp_clean(&clean)
            } else {
                String::new()
            }
        }
        SegmentMode::Max => {
            let window = take_chars(&clean, max + 1);
            let mut sentence: Option<usize> = None;
            for pat in [". ", "! ", "? ", "。", "！", "？"] {
                if let Some(pos) = last_char_pattern(window, pat) {
                    sentence = Some(sentence.map_or(pos, |cur| cur.max(pos)));
                }
            }
            let mut comma: Option<usize> = None;
            for pat in [", ", "、"] {
                if let Some(pos) = last_char_pattern(window, pat) {
                    comma = Some(comma.map_or(pos, |cur| cur.max(pos)));
                }
            }
            let space_pos = window
                .chars()
                .enumerate()
                .filter(|(_, c)| *c == ' ')
                .map(|(i, _)| i)
                .last();
            let at = if sentence.is_some_and(|s| s >= min * 2) {
                sentence.unwrap() + 1
            } else if comma.is_some_and(|c| c >= min * 3) {
                comma.unwrap() + 1
            } else {
                space_pos.unwrap_or(0)
            };
            if at == 0 {
                return if len >= max {
                    clamp_clean(&clean)
                } else {
                    String::new()
                };
            }
            let head = take_chars(&clean, at.min(max)).trim_end();
            if char_len(head) >= min {
                head.to_string()
            } else {
                String::new()
            }
        }
    }
}

/// What the viewer has not seen yet; whitespace-insensitive prefix diff that
/// backs up to the word boundary when the recognizer revises mid-word.
pub fn tail_after(seen: &str, full: &str) -> String {
    if seen.is_empty() {
        return full.to_string();
    }
    let s: Vec<char> = seen.chars().collect();
    let f: Vec<char> = full.chars().collect();
    let mut i = 0usize;
    let mut j = 0usize;
    while i < s.len() && j < f.len() {
        if s[i].is_whitespace() {
            i += 1;
            continue;
        }
        if f[j].is_whitespace() {
            j += 1;
            continue;
        }
        if s[i] != f[j] {
            break;
        }
        i += 1;
        j += 1;
    }
    if j > 0 && j < f.len() && f[j].is_alphanumeric() && f[j - 1].is_alphanumeric() {
        if let Some(space) = f[..j.saturating_sub(1)].iter().rposition(|c| *c == ' ') {
            j = space + 1;
        }
    }
    f[j..].iter().collect()
}

pub(crate) enum SpeechCmd {
    Audio(Bytes),
    Close,
}

#[derive(Debug, Clone, Copy)]
enum RetryKind {
    Renew,
    Backoff,
    Quota,
}

enum ActorMsg {
    Connected {
        gen: u64,
        sender: Box<dyn LiveSender>,
    },
    ConnectFailed {
        gen: u64,
        error: ConnectError,
    },
    Wire {
        gen: u64,
        event: LiveEvent,
    },
    SetupTimeout {
        gen: u64,
    },
    Renew {
        gen: u64,
    },
    SegmentTimer {
        gen: u64,
        token: u64,
        mode: SegmentMode,
        min: Option<usize>,
    },
    Retry {
        gen: u64,
        kind: RetryKind,
    },
}

#[derive(Debug, Clone, Copy)]
enum ResetKind {
    Code(ErrorCode),
    Renew,
}

impl ResetKind {
    fn code(self) -> ErrorCode {
        match self {
            ResetKind::Code(c) => c,
            ResetKind::Renew => ErrorCode::Network,
        }
    }
    fn is_renew(self) -> bool {
        matches!(self, ResetKind::Renew)
    }
}

/// Map a gRPC status name (in a server `error.status`) to the protocol code.
fn status_error_code(status: &str) -> ErrorCode {
    match status {
        "UNAUTHENTICATED" | "PERMISSION_DENIED" => ErrorCode::Auth,
        "RESOURCE_EXHAUSTED" => ErrorCode::Quota,
        "INVALID_ARGUMENT" | "FAILED_PRECONDITION" | "OUT_OF_RANGE" => ErrorCode::Config,
        "NOT_FOUND" | "UNIMPLEMENTED" => ErrorCode::Model,
        _ => ErrorCode::Network,
    }
}

/// Map a WebSocket close (code + reason) to the protocol error code. The real
/// Gemini Live server reports setup errors by closing with 1007/1008 (or 4xxx)
/// and a reason text rather than sending an `{error}` payload, so the reason
/// decides the class. A plain 1000/1006/1011 with no keyword is a network drop
/// and is retried by the actor.
fn close_error_code(code: Option<u16>, reason: &str) -> ErrorCode {
    // 1000 = normal closure (server ended the session) -> retryable Network.
    if code == Some(1000) {
        return ErrorCode::Network;
    }
    let lower = reason.to_ascii_lowercase();
    let has = |words: &[&str]| words.iter().any(|w| lower.contains(w));
    if has(&[
        "api key not valid",
        "invalid api key",
        "unauthenticated",
        "permission denied",
        "unauthorized",
        "authentication",
    ]) || (code == Some(1008) && !has(&["quota", "exhaust", "invalid argument", "not found"]))
    {
        return ErrorCode::Auth;
    }
    if has(&["resource_exhausted", "quota", "rate limit", "exhausted"]) {
        return ErrorCode::Quota;
    }
    if has(&[
        "not found",
        "not supported",
        "unsupported model",
        "model not",
    ]) {
        return ErrorCode::Model;
    }
    if has(&[
        "invalid json",
        "unknown name",
        "invalid argument",
        "failed_precondition",
        "out of range",
        "invalid value",
        "cannot find field",
    ]) {
        return ErrorCode::Config;
    }
    match code {
        Some(1007) => ErrorCode::Config,
        Some(1013) => ErrorCode::Quota,
        _ => ErrorCode::Network,
    }
}

/// Recognizer revisions of a just-finalised turn ("Night..." vs "Tonight...")
/// arrive after the server final and must not become a second host caption.
fn similar_caption(a: &str, b: &str) -> bool {
    fn words(s: &str) -> Vec<String> {
        s.to_lowercase()
            .split(|c: char| c.is_whitespace() || matches!(c, '.' | ',' | '!' | '?' | ';' | ':'))
            .filter(|w| !w.is_empty())
            .map(str::to_string)
            .collect()
    }
    let aw = words(a);
    let bw = words(b);
    if aw.is_empty() || bw.is_empty() {
        return false;
    }
    if aw.len().abs_diff(bw.len()) > 2 {
        return false;
    }
    // Short repeated utterances ("Thank you." twice) are legitimate new turns.
    if aw.len().max(bw.len()) < 4 {
        return false;
    }
    // Order-sensitive longest common subsequence: a bag-of-words overlap
    // suppressed genuinely new utterances that merely reused most words
    // ("we are going to sing tonight" vs "we are going to sing together").
    // A revision keeps the word order and changes only a token or two, so the
    // LCS ratio across the longer sentence must be very high (>= 0.85).
    let mut prev = vec![0usize; bw.len() + 1];
    let mut cur = vec![0usize; bw.len() + 1];
    for w in &aw {
        for (j, x) in bw.iter().enumerate() {
            cur[j + 1] = if w == x {
                prev[j] + 1
            } else {
                prev[j + 1].max(cur[j])
            };
        }
        std::mem::swap(&mut prev, &mut cur);
    }
    let common = prev[bw.len()];
    let ratio = common as f64 / aw.len().max(bw.len()) as f64;
    ratio >= 0.85
}

struct Actor {
    settings: Preferences,
    endpoint: LiveEndpoint,
    ring: Arc<KeyRing>,
    connector: Arc<dyn LiveConnector>,
    opts: SpeechOptions,
    emit: SessionSink,
    on_final: Arc<dyn Fn(String) + Send + Sync>,
    on_fatal: Arc<dyn Fn(ErrorCode) + Send + Sync>,
    on_level: Option<Arc<dyn Fn(f32) + Send + Sync>>,
    metrics: Option<Arc<Metrics>>,
    msg_tx: mpsc::UnboundedSender<ActorMsg>,
    generation: u64,
    connect_cancel: Option<CancellationToken>,
    sender: Option<Box<dyn LiveSender>>,
    lease: Option<KeyLeaseGuard>,
    entry: Option<usize>,
    pending: VecDeque<(Instant, Bytes)>,
    close_token: CancellationToken,
    timer_slots: [Option<tokio::task::AbortHandle>; 4],
    quota_warned: bool,
    opened: bool,
    ever_ready: bool,
    /// True after an unplanned reset (network/quota/auth), cleared on the next
    /// setupComplete so RECOVERED is only reported for real recoveries.
    recovering: bool,
    spoken: Option<u32>,
    turn: String,
    shown: String,
    prev_delta: String,
    last_final_text: String,
    last_final_at: Option<Instant>,
    opened_at: Option<Instant>,
    failures: u32,
    waits: u32,
    pause_token: u64,
    dead: bool,
}

impl Actor {
    fn emit_protocol(&self, event: ProtocolEvent) {
        (self.emit)(SessionEvent::protocol(event));
    }

    const TIMER_SETUP: usize = 0;
    const TIMER_RENEW: usize = 1;
    const TIMER_RETRY: usize = 2;
    const TIMER_SEGMENT: usize = 3;

    fn set_timer(&mut self, slot: usize, ms: u64, msg: ActorMsg) {
        if let Some(old) = self.timer_slots[slot].take() {
            old.abort();
        }
        let tx = self.msg_tx.clone();
        let task = tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(ms)).await;
            let _ = tx.send(msg);
        });
        self.timer_slots[slot] = Some(task.abort_handle());
    }

    fn abort_timers(&mut self) {
        for slot in &mut self.timer_slots {
            if let Some(handle) = slot.take() {
                handle.abort();
            }
        }
    }

    fn schedule_segment(&mut self, mode: SegmentMode, delay_ms: u64, min: Option<usize>) {
        self.pause_token = self.pause_token.wrapping_add(1);
        let gen = self.generation;
        self.set_timer(
            Self::TIMER_SEGMENT,
            delay_ms,
            ActorMsg::SegmentTimer {
                gen,
                token: self.pause_token,
                mode,
                min,
            },
        );
    }

    fn remainder(&self) -> String {
        tail_after(&self.shown, &self.turn).trim_start().to_string()
    }

    fn flush_segment(&mut self, mode: SegmentMode, min: Option<usize>) -> bool {
        let rest = tail_after(&self.shown, &self.turn);
        let rest_chars = char_len(&rest);
        let lead = rest_chars - char_len(rest.trim_start());
        let trimmed = rest.trim();
        let sentence_end = sentence_end_trim_re().is_match(trimmed);
        let floor = min.unwrap_or(match mode {
            SegmentMode::Max => 24,
            _ => {
                if sentence_end {
                    10
                } else {
                    40
                }
            }
        });
        let piece = segment_text(&rest, mode, self.opts.max_chars, floor);
        // Punctuation-only fragments ("." / "!") are not captions.
        if !has_caption_letters(&piece) {
            return false;
        }
        let start_chars = char_len(&self.turn).saturating_sub(rest_chars) + lead;
        let Some(start_byte) = byte_at_char(&self.turn, start_chars) else {
            return false;
        };
        // `turn` is stored whitespace-normalised (clean_ws), matching segment_text.
        if !self.turn[start_byte..].starts_with(&piece) {
            return false;
        }
        let end_byte = start_byte + piece.len();
        self.shown = self.turn[..end_byte].to_string();
        self.last_final_text = piece.clone();
        self.last_final_at = Some(Instant::now());
        (self.on_final)(piece);
        true
    }

    fn start_connection(&mut self) {
        if self.dead {
            return;
        }
        let guard = match self.ring.pick_guard_auth(
            "stt",
            LIVE_RING_MODEL,
            SPEECH_LIMITS,
            Some(crate::keys::AuthMode::Google),
        ) {
            Some(guard) => guard,
            None => {
                match self.ring.next_available_ms(
                    LIVE_RING_MODEL,
                    SPEECH_LIMITS,
                    Some(crate::keys::AuthMode::Google),
                ) {
                    None => {
                        let code = if self.ring.size() == 0 {
                            ErrorCode::Config
                        } else {
                            ErrorCode::Auth
                        };
                        self.fatal_close(code);
                    }
                    Some(ms) => {
                        if !self.quota_warned {
                            self.quota_warned = true;
                            self.emit_protocol(ProtocolEvent::Warning {
                                code: "QUOTA".into(),
                            });
                        }
                        let gen = self.generation;
                        let delay = ms.clamp(250, 8_000);
                        self.set_timer(
                            Self::TIMER_RETRY,
                            delay,
                            ActorMsg::Retry {
                                gen,
                                kind: RetryKind::Quota,
                            },
                        );
                    }
                }
                return;
            }
        };
        self.generation += 1;
        let gen = self.generation;
        if let Some(cancel) = self.connect_cancel.take() {
            cancel.cancel();
        }
        let cancel = CancellationToken::new();
        self.connect_cancel = Some(cancel.clone());
        let encoded: String =
            url::form_urlencoded::byte_serialize(guard.expose().as_bytes()).collect();
        let url = format!("{}?key={encoded}", self.endpoint.websocket_url);
        self.lease = Some(guard);
        let connector = self.connector.clone();
        let tx = self.msg_tx.clone();
        let connect_cancel = cancel.clone();
        tokio::spawn(async move {
            let result = tokio::select! {
                _ = connect_cancel.cancelled() => return,
                r = connector.connect(&url) => r,
            };
            match result {
                Ok((sender, mut receiver)) => {
                    // Install the sender before the reader can deliver Wire events.
                    if tx.send(ActorMsg::Connected { gen, sender }).is_err() {
                        return;
                    }
                    let reader_cancel = connect_cancel.clone();
                    let reader_tx = tx.clone();
                    tokio::spawn(async move {
                        loop {
                            let event = tokio::select! {
                                _ = reader_cancel.cancelled() => break,
                                e = receiver.recv() => e,
                            };
                            let Some(event) = event else {
                                let _ = reader_tx.send(ActorMsg::Wire {
                                    gen,
                                    event: LiveEvent::Closed(None, String::new()),
                                });
                                break;
                            };
                            let closed = matches!(event, LiveEvent::Closed(..));
                            let _ = reader_tx.send(ActorMsg::Wire { gen, event });
                            if closed {
                                break;
                            }
                        }
                    });
                }
                Err(error) => {
                    let _ = tx.send(ActorMsg::ConnectFailed { gen, error });
                }
            }
        });
    }

    async fn reset(&mut self, kind: ResetKind) {
        if self.dead {
            return;
        }
        if self.opened
            && self
                .opened_at
                .is_some_and(|t| t.elapsed() >= Duration::from_millis(self.opts.stable_ms))
        {
            self.failures = 0;
            self.waits = 0;
        }
        let renew = kind.is_renew();
        let code = kind.code();
        if !renew {
            self.recovering = true;
        }
        // Publish whatever the host already said as a final caption instead of
        // silently dropping the un-segmented tail, for planned renews AND
        // network resets (a punctuation-only tail returns false and is simply
        // cleared below).
        if self.opened && !self.turn.is_empty() {
            let _ = self.flush_segment(SegmentMode::Pause, Some(1));
        }
        self.generation += 1;
        self.abort_timers();
        if let Some(cancel) = self.connect_cancel.take() {
            cancel.cancel();
        }
        if let Some(mut sender) = self.sender.take() {
            tokio::spawn(async move { sender.close().await });
        }
        self.opened = false;
        self.opened_at = None;
        self.spoken = None;
        self.pause_token = self.pause_token.wrapping_add(1);
        self.turn.clear();
        self.shown.clear();
        self.prev_delta.clear();
        self.last_final_text.clear();
        self.last_final_at = None;

        let retry = if code == ErrorCode::Quota && !renew {
            self.opts.quota_ms
        } else {
            0
        };
        if let Some(lease) = self.lease.take() {
            if matches!(kind, ResetKind::Code(ErrorCode::Quota | ErrorCode::Auth)) && !renew {
                lease.fail(code, retry);
            } else {
                lease.release();
            }
        } else if let Some(index) = self.entry.take() {
            if matches!(kind, ResetKind::Code(ErrorCode::Quota | ErrorCode::Auth)) && !renew {
                self.ring.fail(index, LIVE_RING_MODEL, code, retry);
            } else {
                self.ring.release(index, LIVE_RING_MODEL);
            }
        }

        if renew {
            let gen = self.generation;
            self.set_timer(
                Self::TIMER_RETRY,
                0,
                ActorMsg::Retry {
                    gen,
                    kind: RetryKind::Renew,
                },
            );
            return;
        }
        if let ResetKind::Code(ErrorCode::Auth) = kind {
            // Only fatal when no enabled key can ever serve again; a key that
            // is merely cooling down is rotated past without counting as a
            // reconnect failure.
            if self
                .ring
                .next_available_ms(
                    LIVE_RING_MODEL,
                    SPEECH_LIMITS,
                    Some(crate::keys::AuthMode::Google),
                )
                .is_none()
            {
                self.fatal_close(ErrorCode::Auth);
                return;
            }
            let gen = self.generation;
            let delay = rand::random::<u64>() % 11;
            self.set_timer(
                Self::TIMER_RETRY,
                delay,
                ActorMsg::Retry {
                    gen,
                    kind: RetryKind::Backoff,
                },
            );
            return;
        }
        if matches!(
            kind,
            ResetKind::Code(ErrorCode::Config | ErrorCode::Model | ErrorCode::Balance)
        ) {
            self.fatal_close(code);
            return;
        }
        if matches!(kind, ResetKind::Code(ErrorCode::Quota)) {
            if !self.quota_warned {
                self.quota_warned = true;
                self.emit_protocol(ProtocolEvent::Warning {
                    code: "QUOTA".into(),
                });
            }
            self.waits += 1;
            let delay = 8000u64.min(self.opts.quota_ms.saturating_mul(self.waits as u64));
            let gen = self.generation;
            self.set_timer(
                Self::TIMER_RETRY,
                delay,
                ActorMsg::Retry {
                    gen,
                    kind: RetryKind::Quota,
                },
            );
            return;
        }
        self.failures += 1;
        if self.failures >= 3 {
            self.fatal_close(code);
            return;
        }
        self.emit_protocol(ProtocolEvent::Warning {
            code: "RECONNECT".into(),
        });
        let gen = self.generation;
        let exp = 2u64.saturating_pow(self.failures.saturating_sub(1).min(10));
        let base = 8000u64.min(self.opts.retry_ms.saturating_mul(exp));
        let jitter_cap = 180u64.min(base);
        let jitter = if jitter_cap == 0 {
            0
        } else {
            rand::random::<u64>() % (jitter_cap + 1)
        };
        self.set_timer(
            Self::TIMER_RETRY,
            base + jitter,
            ActorMsg::Retry {
                gen,
                kind: RetryKind::Backoff,
            },
        );
    }

    fn fatal_close(&mut self, code: ErrorCode) {
        if self.dead {
            return;
        }
        self.close();
        (self.on_fatal)(code);
    }

    fn close(&mut self) {
        if self.dead {
            return;
        }
        self.dead = true;
        self.generation += 1;
        self.abort_timers();
        if let Some(cancel) = self.connect_cancel.take() {
            cancel.cancel();
        }
        if let Some(mut sender) = self.sender.take() {
            tokio::spawn(async move { sender.close().await });
        }
        self.pending.clear();
        self.turn.clear();
        self.shown.clear();
        self.prev_delta.clear();
        self.last_final_text.clear();
        self.last_final_at = None;
        self.opened = false;
        self.opened_at = None;
        self.spoken = None;
        self.pause_token = self.pause_token.wrapping_add(1);
        if let Some(lease) = self.lease.take() {
            lease.release();
        }
        if let Some(index) = self.entry.take() {
            self.ring.release(index, LIVE_RING_MODEL);
        }
    }

    async fn write_text(&mut self, text: String) -> bool {
        let Some(sender) = self.sender.as_mut() else {
            return false;
        };
        let close = self.close_token.clone();
        let timeout = Duration::from_millis(self.opts.write_timeout_ms);
        tokio::select! {
            _ = close.cancelled() => false,
            res = tokio::time::timeout(timeout, sender.send_text(text)) => matches!(res, Ok(Ok(()))),
        }
    }

    async fn send_setup(&mut self) {
        let host = self.settings.host.clone();
        let mut input = json!({
            "languageCodes": if host == "auto" { Vec::<String>::new() } else {
                locale_for_host(&host).map(|l| vec![l.to_string()]).unwrap_or_default()
            }
        });
        if !self.settings.terms.is_empty() {
            input["customVocabulary"] = json!(self.settings.terms);
        }
        // The Live API expects resource names ("models/<id>"); the UI stores the bare id.
        let model_id = if self.endpoint.model.starts_with("models/") {
            self.endpoint.model.clone()
        } else {
            format!("models/{}", self.endpoint.model)
        };
        let setup = json!({
            "setup": {
                "model": model_id,
                "generationConfig": {"responseModalities": ["TEXT"]},
                "inputAudioTranscription": input,
                "realtimeInputConfig": {"automaticActivityDetection": {
                    "prefixPaddingMs": 120,
                    "silenceDurationMs": 300,
                    "startOfSpeechSensitivity": "START_SENSITIVITY_HIGH",
                    "endOfSpeechSensitivity": "END_SENSITIVITY_HIGH"
                }}
            }
        });
        if !self.write_text(setup.to_string()).await && !self.close_token.is_cancelled() {
            self.reset(ResetKind::Code(ErrorCode::Network)).await;
        }
    }

    async fn send_payload(&mut self, payload: Value) -> bool {
        if self.write_text(payload.to_string()).await {
            return true;
        }
        if !self.close_token.is_cancelled() {
            self.reset(ResetKind::Code(ErrorCode::Network)).await;
        }
        false
    }

    fn buffer_pcm(&mut self, pcm: Bytes) {
        let fresh = Duration::from_millis(self.opts.pending_fresh_ms);
        while self
            .pending
            .front()
            .is_some_and(|(at, _)| at.elapsed() > fresh)
        {
            self.pending.pop_front();
            if let Some(m) = &self.metrics {
                m.inc_dropped();
            }
        }
        if self.pending.len() >= 15 {
            self.pending.pop_front();
            if let Some(m) = &self.metrics {
                m.inc_dropped();
            }
        }
        self.pending.push_back((Instant::now(), pcm));
    }

    async fn send_audio_live(&mut self, pcm: &[u8]) -> bool {
        let data = base64::engine::general_purpose::STANDARD.encode(pcm);
        // Hot path: build the tiny JSON envelope directly instead of allocating
        // a serde_json::Value tree for every 100 ms audio frame.
        let payload = format!(
            "{{\"realtimeInput\":{{\"audio\":{{\"mimeType\":\"audio/pcm;rate=16000\",\"data\":\"{data}\"}}}}}}"
        );
        if !self.write_text(payload).await {
            if !self.close_token.is_cancelled() {
                self.reset(ResetKind::Code(ErrorCode::Network)).await;
            }
            return false;
        }
        if let Some(count) = self.spoken.as_mut() {
            *count += 1;
            if *count >= 65 {
                self.spoken = None;
                if self.sender.is_some()
                    && !self
                        .send_payload(json!({"realtimeInput": {"audioStreamEnd": true}}))
                        .await
                {
                    return false;
                }
            }
        }
        true
    }

    async fn push_audio(&mut self, pcm: Bytes) {
        if self.dead {
            return;
        }
        if let Some(on_level) = &self.on_level {
            on_level(rms_level(&pcm));
        }
        if !self.opened || self.sender.is_none() {
            self.buffer_pcm(pcm);
            return;
        }
        let _ = self.send_audio_live(&pcm).await;
    }

    async fn on_wire_text(&mut self, text: &str) {
        let Ok(message) = serde_json::from_str::<Value>(text) else {
            self.reset(ResetKind::Code(ErrorCode::Network)).await;
            return;
        };
        if let Some(error) = message.get("error") {
            // Numeric HTTP-like code, or a gRPC status string ("UNAUTHENTICATED").
            let code = match error.get("code") {
                Some(c) if c.is_u64() => ErrorCode::from_status(c.as_u64().unwrap_or(0) as u16),
                _ => error
                    .get("status")
                    .and_then(|v| v.as_str())
                    .map(status_error_code)
                    .unwrap_or(ErrorCode::Network),
            };
            self.reset(ResetKind::Code(code)).await;
            return;
        }
        if message.get("setupComplete").is_some() && !self.opened {
            self.opened = true;
            self.opened_at = Some(Instant::now());
            self.quota_warned = false;
            if let Some(lease) = self.lease.take() {
                let index = lease.index();
                lease.ok();
                self.entry = Some(index);
            }
            let gen = self.generation;
            self.set_timer(
                Self::TIMER_RENEW,
                self.opts.renew_ms,
                ActorMsg::Renew { gen },
            );
            if self.ever_ready {
                if self.recovering {
                    self.emit_protocol(ProtocolEvent::Warning {
                        code: "RECOVERED".into(),
                    });
                }
                self.recovering = false;
            } else {
                self.ever_ready = true;
                self.emit_protocol(ProtocolEvent::Ready);
            }
            let fresh = Duration::from_millis(self.opts.pending_fresh_ms);
            while let Some((at, pcm)) = self.pending.pop_front() {
                if at.elapsed() > fresh {
                    if let Some(m) = &self.metrics {
                        m.inc_dropped();
                    }
                    continue;
                }
                if !self.opened || self.sender.is_none() {
                    self.pending.push_front((at, pcm));
                    break;
                }
                if !self.send_audio_live(&pcm).await {
                    if self.opened && self.sender.is_some() {
                        self.pending.push_front((at, pcm));
                    }
                    break;
                }
            }
        }
        if message.get("goAway").is_some_and(|v| !v.is_null()) {
            let stable = self.opened
                && self
                    .opened_at
                    .is_some_and(|t| t.elapsed() >= Duration::from_millis(self.opts.stable_ms));
            self.reset(if stable {
                ResetKind::Renew
            } else {
                ResetKind::Code(ErrorCode::Network)
            })
            .await;
            return;
        }
        let Some(content) = message.get("serverContent") else {
            return;
        };
        if !self.opened {
            return;
        }
        if let Some(fragment) = content
            .pointer("/interimInputTranscription/text")
            .and_then(|v| v.as_str())
        {
            let fragment = fragment.trim();
            if !fragment.is_empty() {
                if self.spoken.is_none() {
                    self.spoken = Some(0);
                }
                let clean_fragment = clean_ws(fragment);
                let chars: Vec<char> = clean_fragment.chars().collect();
                if chars.len() > TURN_CHARS {
                    let start = chars.len() - TURN_CHARS;
                    let new_window = &chars[start..];
                    let old: Vec<char> = self.turn.chars().collect();
                    let mut overlap = 0usize;
                    for d in 0..old.len() {
                        let rem = old.len() - d;
                        if rem <= new_window.len() && old[d..].iter().eq(new_window[..rem].iter()) {
                            overlap = rem;
                            break;
                        }
                    }
                    let delta = if overlap >= old.len().min(new_window.len()) / 2 {
                        old.len() - overlap
                    } else {
                        old.len()
                    };
                    self.turn = new_window.iter().collect::<String>();
                    let shown_chars = char_len(&self.shown);
                    if delta >= shown_chars {
                        self.shown.clear();
                    } else if let Some(cut) = byte_at_char(&self.shown, delta) {
                        self.shown = self.shown[cut..].to_string();
                    } else {
                        self.shown.clear();
                    }
                } else {
                    self.turn = clean_fragment;
                }
                let delta = self.remainder();
                if !delta.is_empty() {
                    let duplicate = self
                        .last_final_at
                        .is_some_and(|t| t.elapsed() < Duration::from_millis(2500))
                        && similar_caption(&delta, &self.last_final_text);
                    if duplicate {
                        self.prev_delta.clear();
                    } else {
                        self.emit_protocol(ProtocolEvent::Interim {
                            text: delta.clone(),
                        });
                        if char_len(&delta) >= self.opts.max_chars {
                            self.flush_segment(SegmentMode::Max, None);
                        } else if sentence_end_re().is_match(&delta) && char_len(&delta) >= 16 {
                            self.schedule_segment(
                                SegmentMode::Sentence,
                                self.opts.sentence_ms,
                                None,
                            );
                        } else {
                            let rewrite = !self.prev_delta.is_empty()
                                && !delta.starts_with(&self.prev_delta)
                                && !self.prev_delta.starts_with(&delta);
                            if rewrite {
                                self.schedule_segment(
                                    SegmentMode::Pause,
                                    self.opts.settle_ms,
                                    Some(10),
                                );
                            } else {
                                self.schedule_segment(SegmentMode::Pause, self.opts.pause_ms, None);
                            }
                        }
                        self.prev_delta = delta;
                    }
                }
            }
        }
        if let Some(transcription) = content.get("inputTranscription") {
            self.spoken = None;
            self.pause_token = self.pause_token.wrapping_add(1);
            if let Some(text) = transcription.get("text").and_then(|v| v.as_str()) {
                let normalized = clean_ws(text);
                if !normalized.is_empty() {
                    let full = take_chars(&normalized, 2400).to_string();
                    let rest = tail_after(&self.shown, &full);
                    let rest = rest.trim();
                    // A server final can revise a sentence that a pause timer
                    // already published; never emit that near-duplicate twice.
                    // Compare only the unseen remainder: a final that EXTENDS
                    // the already-published text must still emit its tail.
                    let recent_dup = self
                        .last_final_at
                        .is_some_and(|t| t.elapsed() < Duration::from_millis(2500))
                        && similar_caption(rest, &self.last_final_text);
                    self.last_final_text = full.clone();
                    self.last_final_at = Some(Instant::now());
                    if !rest.is_empty() && !recent_dup && rest.chars().any(|c| c.is_alphanumeric())
                    {
                        (self.on_final)(rest.to_string());
                    }
                }
            }
            self.turn.clear();
            self.shown.clear();
            self.prev_delta.clear();
        }
    }

    async fn on_timer_segment(&mut self, token: u64, mode: SegmentMode, min: Option<usize>) {
        if token != self.pause_token || self.dead {
            return;
        }
        let done = self.flush_segment(mode, min);
        let remainder = self.remainder();
        // A punctuation-only remainder can never be published; rescheduling for
        // it would spin a timer forever while the websocket is silent.
        if !remainder.is_empty() && has_caption_letters(&remainder) {
            self.schedule_segment(
                SegmentMode::Pause,
                if done { 260 } else { self.opts.idle_ms },
                if done { min } else { Some(1) },
            );
        }
    }

    async fn handle(&mut self, incoming: Incoming, cmd_rx: &mut mpsc::Receiver<SpeechCmd>) {
        match incoming {
            Incoming::Cmd(Some(SpeechCmd::Audio(pcm))) => self.push_audio(pcm).await,
            Incoming::Cmd(Some(SpeechCmd::Close)) | Incoming::Cmd(None) => {
                if self.opened && !self.turn.is_empty() {
                    let _ = self.flush_segment(SegmentMode::Pause, Some(1));
                }
                self.close();
            }
            Incoming::Msg(None) => {}
            Incoming::Msg(Some(msg)) => self.handle_msg(msg).await,
        }
        let _ = cmd_rx;
    }

    async fn handle_msg(&mut self, msg: ActorMsg) {
        match msg {
            ActorMsg::Connected { gen, mut sender } => {
                if gen != self.generation || self.dead {
                    tokio::spawn(async move { sender.close().await });
                    return;
                }
                self.sender = Some(sender);
                self.send_setup().await;
                if gen == self.generation && !self.opened && self.sender.is_some() {
                    self.set_timer(
                        Self::TIMER_SETUP,
                        self.opts.setup_ms,
                        ActorMsg::SetupTimeout { gen },
                    );
                }
            }
            ActorMsg::ConnectFailed { gen, error } => {
                if gen != self.generation || self.dead {
                    return;
                }
                let code = match error {
                    ConnectError::Status(status) => ErrorCode::from_status(status),
                    ConnectError::Network => ErrorCode::Network,
                };
                self.reset(ResetKind::Code(code)).await;
            }
            ActorMsg::Wire { gen, event } => {
                if gen != self.generation || self.dead {
                    return;
                }
                match event {
                    LiveEvent::Text(text) => self.on_wire_text(&text).await,
                    LiveEvent::Ping(payload) => {
                        let ok = if let Some(sender) = self.sender.as_mut() {
                            let close = self.close_token.clone();
                            let timeout = Duration::from_millis(self.opts.write_timeout_ms);
                            tokio::select! {
                                _ = close.cancelled() => true,
                                res = tokio::time::timeout(timeout, sender.pong(payload)) => matches!(res, Ok(Ok(()))),
                            }
                        } else {
                            false
                        };
                        if !ok && !self.dead {
                            self.reset(ResetKind::Code(ErrorCode::Network)).await;
                        }
                    }
                    LiveEvent::Closed(code, reason) => {
                        let mapped = close_error_code(code, &reason);
                        self.reset(ResetKind::Code(mapped)).await;
                    }
                }
            }
            ActorMsg::SetupTimeout { gen } => {
                if gen == self.generation && !self.opened && !self.dead {
                    self.reset(ResetKind::Code(ErrorCode::Network)).await;
                }
            }
            ActorMsg::Renew { gen } => {
                if gen == self.generation && self.opened && !self.dead {
                    self.reset(ResetKind::Renew).await;
                }
            }
            ActorMsg::SegmentTimer {
                gen,
                token,
                mode,
                min,
            } => {
                if gen == self.generation {
                    self.on_timer_segment(token, mode, min).await;
                }
            }
            ActorMsg::Retry { gen, kind } => {
                if gen == self.generation && !self.dead {
                    let _ = kind;
                    self.start_connection();
                }
            }
        }
    }
}

enum Incoming {
    Cmd(Option<SpeechCmd>),
    Msg(Option<ActorMsg>),
}

/// Handle to a running speech session. Audio frames are pushed without
/// awaiting; backpressure is bounded by the command channel.
#[derive(Clone)]
pub struct Speech {
    cmd_tx: mpsc::Sender<SpeechCmd>,
    close_token: CancellationToken,
    metrics: Option<Arc<Metrics>>,
}

#[allow(clippy::too_many_arguments)]
fn spawn_stt_backend(
    backend: SttBackend,
    settings: &Preferences,
    ring: Arc<KeyRing>,
    opts: SpeechOptions,
    cmd_rx: mpsc::Receiver<SpeechCmd>,
    close_token: CancellationToken,
    emit: SessionSink,
    on_final: Arc<dyn Fn(String) + Send + Sync>,
    on_fatal: Arc<dyn Fn(ErrorCode) + Send + Sync>,
    on_level: Option<Arc<dyn Fn(f32) + Send + Sync>>,
    metrics: Option<Arc<Metrics>>,
) {
    match backend {
        SttBackend::DeepSeek {
            base_url,
            model,
            ring_id,
            http,
        } => {
            tokio::spawn(crate::stt::run_deepseek(
                ring,
                base_url,
                model,
                ring_id,
                http,
                opts,
                cmd_rx,
                close_token,
                emit,
                on_final,
                on_fatal,
                on_level,
                metrics,
            ));
        }
        SttBackend::OpenAi {
            base_url,
            model,
            ring_id,
            http,
        } => {
            let language = stt_language(&settings.host);
            tokio::spawn(crate::stt::run(
                ring,
                base_url,
                model,
                ring_id,
                http,
                opts,
                language,
                cmd_rx,
                close_token,
                emit,
                on_final,
                on_fatal,
                on_level,
                metrics,
            ));
        }
        SttBackend::Deepgram {
            base_url,
            model,
            ring_id,
            http,
        } => {
            let language = stt_language(&settings.host);
            tokio::spawn(crate::stt::run_deepgram(
                ring,
                base_url,
                model,
                ring_id,
                http,
                opts,
                language,
                cmd_rx,
                close_token,
                emit,
                on_final,
                on_fatal,
                on_level,
                metrics,
            ));
        }
        SttBackend::Google(_) => {
            // Google Live needs the actor state machine, not stt::run; a
            // Live fallback is only valid as the sole backend.
            drop((
                ring,
                opts,
                cmd_rx,
                close_token,
                emit,
                on_final,
                on_fatal,
                on_level,
                metrics,
            ));
        }
    }
}

impl Speech {
    #[allow(clippy::too_many_arguments)]
    pub fn start(
        ring: Arc<KeyRing>,
        connector: Arc<dyn LiveConnector>,
        settings: Preferences,
        opts: SpeechOptions,
        emit: SessionSink,
        on_final: Arc<dyn Fn(String) + Send + Sync>,
        on_fatal: Arc<dyn Fn(ErrorCode) + Send + Sync>,
        on_level: Option<Arc<dyn Fn(f32) + Send + Sync>>,
        metrics: Option<Arc<Metrics>>,
    ) -> Self {
        let (cmd_tx, mut cmd_rx) = mpsc::channel::<SpeechCmd>(150);
        let close_token = CancellationToken::new();
        let metrics_handle = metrics.clone();
        // STT rotation: primary first, then fallbacks only after a fatal
        // Config/Model error from the previous backend (Auth stays fatal).
        // A single Google Live backend keeps the actor path below unchanged.
        // Only a non-Google primary can be supervised (OpenAI/DeepSeek upload
        // backends); Google Live keeps the actor path, never the supervisor.
        let needs_supervisor = !matches!(opts.stt, SttBackend::Google(_));
        if needs_supervisor {
            let mut chain: Vec<SttBackend> = vec![opts.stt.clone()];
            // The supervisor cannot run a Google Live backend (it needs the
            // actor path); a Google entry would exit immediately and leave
            // the supervisor blocked, so it never enters the chain.
            chain.extend(
                opts.stt_fallbacks
                    .iter()
                    .filter(|b| !matches!(b, SttBackend::Google(_)))
                    .cloned(),
            );
            let close = close_token.clone();
            let settings0 = settings.clone();
            let opts0 = opts.clone();
            let emit0 = emit.clone();
            let ring0 = ring.clone();
            let metrics0 = metrics.clone();
            let mut cmd_rx = cmd_rx;
            tokio::spawn(async move {
                let mut idx = 0usize;
                while idx < chain.len() {
                    let backend = chain[idx].clone();
                    let is_last = idx + 1 >= chain.len();
                    let (tx, rx) = mpsc::channel::<SpeechCmd>(150);
                    let (fatal_tx, mut fatal_rx) = mpsc::unbounded_channel::<ErrorCode>();
                    let on_fatal_backend: Arc<dyn Fn(ErrorCode) + Send + Sync> = {
                        let fatal_tx = fatal_tx.clone();
                        let outer = on_fatal.clone();
                        Arc::new(move |code| {
                            if matches!(
                                code,
                                ErrorCode::Config | ErrorCode::Model | ErrorCode::Balance
                            ) && !is_last
                            {
                                let _ = fatal_tx.send(code);
                            } else {
                                outer(code);
                            }
                        })
                    };
                    // Spawn the backend with its own command channel fed by us.
                    spawn_stt_backend(
                        backend,
                        &settings0,
                        ring0.clone(),
                        opts0.clone(),
                        rx,
                        close.clone(),
                        emit0.clone(),
                        on_final.clone(),
                        on_fatal_backend,
                        on_level.clone(),
                        metrics0.clone(),
                    );
                    // Feed the backend its `tx`; pull from cmd_rx.
                    loop {
                        tokio::select! {
                            biased;
                            code = fatal_rx.recv() => { if code.is_some() { break; } return; }
                            _ = close.cancelled() => {
                                // Session closed: ask the backend to flush its
                                // last buffered utterance, then wait briefly so
                                // the final caption upload can finish instead of
                                // dropping the clip when the token cancels.
                                let _ = tx.try_send(SpeechCmd::Close);
                                // The closing flush is one STT upload; allow up to
                                // the same 30 s request timeout (plus margin).
                                let _ = tokio::time::timeout(
                                    Duration::from_secs(32),
                                    tx.closed(),
                                )
                                .await;
                                return;
                            }
                            cmd = cmd_rx.recv() => {
                                match cmd {
                                    Some(c) => { if tx.send(c).await.is_err() { break; } }
                                    None => {
                                        let _ = tx.try_send(SpeechCmd::Close);
                                        return;
                                    }
                                }
                            }
                        }
                    }
                    idx += 1;
                }
            });
            return Self {
                cmd_tx,
                close_token,
                metrics: metrics_handle,
            };
        }
        let endpoint = match &opts.stt {
            SttBackend::Google(ep) => ep.clone(),
            SttBackend::DeepSeek { .. }
            | SttBackend::OpenAi { .. }
            | SttBackend::Deepgram { .. } => {
                unreachable!("handled by supervisor")
            }
        };
        let (msg_tx, mut msg_rx) = mpsc::unbounded_channel::<ActorMsg>();
        let mut actor = Actor {
            settings,
            endpoint,
            ring,
            connector,
            opts,
            emit,
            on_final,
            on_fatal,
            on_level,
            metrics,
            msg_tx,
            generation: 0,
            connect_cancel: None,
            sender: None,
            lease: None,
            entry: None,
            pending: VecDeque::new(),
            close_token: close_token.clone(),
            timer_slots: [None, None, None, None],
            quota_warned: false,
            opened: false,
            ever_ready: false,
            recovering: false,
            spoken: None,
            turn: String::new(),
            shown: String::new(),
            prev_delta: String::new(),
            last_final_text: String::new(),
            last_final_at: None,
            opened_at: None,
            failures: 0,
            waits: 0,
            pause_token: 0,
            dead: false,
        };
        let close_actor = close_token.clone();
        tokio::spawn(async move {
            actor.start_connection();
            loop {
                if actor.dead {
                    break;
                }
                let incoming = tokio::select! {
                    _ = close_actor.cancelled() => {
                        actor.close();
                        break;
                    }
                    cmd = cmd_rx.recv() => Incoming::Cmd(cmd),
                    msg = msg_rx.recv() => Incoming::Msg(msg),
                };
                let stop = matches!(
                    &incoming,
                    Incoming::Cmd(Some(SpeechCmd::Close)) | Incoming::Cmd(None)
                );
                actor.handle(incoming, &mut cmd_rx).await;
                if stop || actor.dead {
                    break;
                }
            }
            actor.close();
        });
        Self {
            cmd_tx,
            close_token,
            metrics: metrics_handle,
        }
    }

    /// Push one 3200-byte PCM frame (or any chunk). Never blocks the audio path.
    pub fn push(&self, pcm: Bytes) {
        if self.cmd_tx.try_send(SpeechCmd::Audio(pcm)).is_err() {
            if let Some(m) = &self.metrics {
                m.inc_dropped();
            }
        }
    }

    pub fn close(&self) {
        // Tell the backend to flush its last utterance first. The token is
        // cancelled even when the command channel is full so a close is never
        // dropped; the STT upload path uses a fresh token for its closing flush.
        let _ = self.cmd_tx.try_send(SpeechCmd::Close);
        self.close_token.cancel();
    }

    /// Resolves once the backend task has exited (its command receiver is
    /// dropped). Callers bound the wait with their own timeout.
    pub async fn wait_closed(&self) {
        self.cmd_tx.closed().await;
    }
}

/// Convenience for tests: builds a KeyRing for the live endpoint.
pub fn live_ring(keys: &[&str]) -> Result<Arc<KeyRing>, ConnectorError> {
    let ring = KeyRing::new(
        keys.iter().map(|s| s.to_string()),
        crate::keys::KeyRingOptions::default(),
    )
    .map_err(ConnectorError::new)?;
    Ok(Arc::new(ring))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::events::sink_fn;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Mutex;

    #[test]
    fn segments_pause_sentence_and_monologue() {
        assert_eq!(
            segment_text("halo semuanya selamat", SegmentMode::Pause, 140, 10),
            "halo semuanya"
        );
        assert_eq!(
            segment_text("halo semuanya selamat malam", SegmentMode::Pause, 140, 10),
            "halo semuanya selamat"
        );
        assert_eq!(segment_text("hi", SegmentMode::Pause, 140, 10), "");
        assert_eq!(
            segment_text("今夜まだ起きているみんなに", SegmentMode::Pause, 140, 10),
            "今夜まだ起きているみんなに"
        );
        assert_eq!(segment_text("今夜", SegmentMode::Pause, 140, 10), "");
        assert_eq!(
            segment_text(
                "Halo semuanya, selamat malam. Malam ini kita bahas.",
                SegmentMode::Sentence,
                140,
                10
            ),
            "Halo semuanya, selamat malam. Malam ini kita bahas."
        );
        assert_eq!(
            segment_text(
                "Halo semuanya, selamat malam. Malam ini kita bahas",
                SegmentMode::Sentence,
                140,
                10
            ),
            ""
        );
        let long = "kita akan menyanyikan sebuah lagu yang sangat panjang sekali malam ini bersama semua orang di sini";
        let first = segment_text(long, SegmentMode::Max, 40, 24);
        assert!(!first.is_empty());
        assert!(first.len() <= 42, "cut near budget: {first:?}");
        assert!(long.starts_with(&first), "no invented text");
    }

    #[test]
    fn tail_after_handles_revisions_and_spacing() {
        let tail = |a: &str, b: &str| tail_after(a, b).trim().to_string();
        assert_eq!(tail("", "hello"), "hello");
        assert_eq!(tail("hello", "hello world"), "world");
        assert_eq!(tail("hello world", "hello world!"), "!");
        assert_eq!(tail("hello wor", "hello world"), "world");
        assert_eq!(tail("今夜", "今夜まだ"), "まだ");
        assert_eq!(
            tail(
                "halo semuanya, selamat malam.",
                "halo semuanya, selamat malam.lagu ini"
            ),
            "lagu ini"
        );
    }

    #[test]
    fn similar_caption_keeps_word_order_and_suppresses_real_revisions() {
        // Same order, one word revised: a recognizer revision -> duplicate.
        assert!(similar_caption(
            "Night we are going to sing three new songs.",
            "Tonight we are going to sing three new songs."
        ));
        // Same words reordered into a genuinely different sentence: keep it.
        assert!(!similar_caption(
            "we are going to sing tonight",
            "we are going to sing together"
        ));
        // A new sentence that only reuses the tail words is not a revision.
        assert!(!similar_caption(
            "the band will play the song everyone knows",
            "everyone knows the song will play the band"
        ));
        // Short repeated utterances are legitimate new turns.
        assert!(!similar_caption("Thank you.", "Thank you."));
    }

    #[test]
    fn close_and_status_errors_map_from_real_server_payloads() {
        // Measured from the real Gemini Live server: invalid key -> 1007 with
        // "API key not valid", unknown model -> 1008 with "not found ...".
        assert_eq!(
            close_error_code(
                Some(1007),
                "API key not valid. Please pass a valid API key."
            ),
            ErrorCode::Auth
        );
        assert_eq!(
            close_error_code(
                Some(1008),
                "models/does-not-exist-xyz is not found for API version v1beta, or is not supported for bidiGenerateContent."
            ),
            ErrorCode::Model
        );
        assert_eq!(
            close_error_code(
                Some(1007),
                "Invalid JSON payload received. Unknown name \"x\": Cannot find field."
            ),
            ErrorCode::Config
        );
        assert_eq!(close_error_code(Some(1013), ""), ErrorCode::Quota);
        assert_eq!(close_error_code(Some(1006), ""), ErrorCode::Network);
        assert_eq!(close_error_code(Some(1000), ""), ErrorCode::Network);
        assert_eq!(status_error_code("UNAUTHENTICATED"), ErrorCode::Auth);
        assert_eq!(status_error_code("PERMISSION_DENIED"), ErrorCode::Auth);
        assert_eq!(status_error_code("RESOURCE_EXHAUSTED"), ErrorCode::Quota);
        assert_eq!(status_error_code("INVALID_ARGUMENT"), ErrorCode::Config);
        assert_eq!(status_error_code("NOT_FOUND"), ErrorCode::Model);
        assert_eq!(status_error_code("UNAVAILABLE"), ErrorCode::Network);
    }

    // ---- fake live transport ----
    #[derive(Clone)]
    struct FakeConn {
        incoming: mpsc::UnboundedSender<LiveEvent>,
        sent: Arc<Mutex<Vec<Value>>>,
    }
    impl FakeConn {
        fn push(&self, msg: Value) {
            let _ = self.incoming.send(LiveEvent::Text(msg.to_string()));
        }
        fn sent(&self) -> Vec<Value> {
            self.sent.lock().unwrap().clone()
        }
        fn close_remote(&self) {
            let _ = self
                .incoming
                .send(LiveEvent::Closed(Some(1006), String::new()));
        }
    }
    struct FakeConnector {
        conns: Arc<Mutex<Vec<FakeConn>>>,
        fail_status: Mutex<Option<u16>>,
    }
    impl FakeConnector {
        fn new() -> Arc<Self> {
            Arc::new(Self {
                conns: Arc::new(Mutex::new(Vec::new())),
                fail_status: Mutex::new(None),
            })
        }
        fn conn(&self, i: usize) -> FakeConn {
            self.conns.lock().unwrap()[i].clone()
        }
        fn count(&self) -> usize {
            self.conns.lock().unwrap().len()
        }
    }
    struct FakeSender {
        sent: Arc<Mutex<Vec<Value>>>,
        closed: Arc<std::sync::atomic::AtomicBool>,
    }
    #[async_trait]
    impl LiveSender for FakeSender {
        async fn send_text(&mut self, text: String) -> Result<(), ()> {
            if self.closed.load(Ordering::SeqCst) {
                return Err(());
            }
            let v: Value = serde_json::from_str(&text).map_err(|_| ())?;
            self.sent.lock().unwrap().push(v);
            Ok(())
        }
        async fn pong(&mut self, _payload: Vec<u8>) -> Result<(), ()> {
            Ok(())
        }
        async fn close(&mut self) {
            self.closed.store(true, Ordering::SeqCst);
        }
    }
    struct FakeReceiver {
        rx: mpsc::UnboundedReceiver<LiveEvent>,
    }
    #[async_trait]
    impl LiveReceiver for FakeReceiver {
        async fn recv(&mut self) -> Option<LiveEvent> {
            self.rx.recv().await
        }
    }
    #[async_trait]
    impl LiveConnector for FakeConnector {
        async fn connect(
            &self,
            _url: &str,
        ) -> Result<(Box<dyn LiveSender>, Box<dyn LiveReceiver>), ConnectError> {
            if let Some(code) = self.fail_status.lock().unwrap().take() {
                return Err(ConnectError::Status(code));
            }
            let (tx, rx) = mpsc::unbounded_channel();
            let sent = Arc::new(Mutex::new(Vec::new()));
            let closed = Arc::new(std::sync::atomic::AtomicBool::new(false));
            self.conns.lock().unwrap().push(FakeConn {
                incoming: tx,
                sent: sent.clone(),
            });
            Ok((
                Box::new(FakeSender { sent, closed }),
                Box::new(FakeReceiver { rx }),
            ))
        }
    }

    struct Harness {
        speech: Speech,
        ring: Arc<KeyRing>,
        conn: Arc<FakeConnector>,
        finals: Arc<Mutex<Vec<String>>>,
        events: Arc<Mutex<Vec<ProtocolEvent>>>,
        fatals: Arc<Mutex<Vec<ErrorCode>>>,
    }
    impl Drop for Harness {
        fn drop(&mut self) {
            self.speech.close();
        }
    }

    fn harness(opts: SpeechOptions, keys: &[&str], host: &str) -> Harness {
        let ring = live_ring(keys).unwrap();
        let ring_handle = ring.clone();
        let conn = FakeConnector::new();
        let finals = Arc::new(Mutex::new(Vec::new()));
        let events = Arc::new(Mutex::new(Vec::new()));
        let fatals = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let f = finals.clone();
        let fa = fatals.clone();
        let settings = Preferences {
            host: host.into(),
            ..Preferences::default()
        };
        let speech = Speech::start(
            ring,
            conn.clone(),
            settings,
            opts,
            sink_fn(move |e| ev.lock().unwrap().push(e.protocol)),
            Arc::new(move |t| f.lock().unwrap().push(t)),
            Arc::new(move |c| fa.lock().unwrap().push(c)),
            None,
            None,
        );
        Harness {
            speech,
            ring: ring_handle,
            conn,
            finals,
            events,
            fatals,
        }
    }

    async fn wait_ms(ms: u64) {
        tokio::time::sleep(Duration::from_millis(ms)).await;
    }
    async fn wait_until<F: Fn() -> bool>(f: F, timeout_ms: u64) -> bool {
        let start = Instant::now();
        while start.elapsed() < Duration::from_millis(timeout_ms) {
            if f() {
                return true;
            }
            wait_ms(3).await;
        }
        false
    }

    fn fast_opts() -> SpeechOptions {
        SpeechOptions {
            pause_ms: 20,
            sentence_ms: 20,
            idle_ms: 20,
            settle_ms: 20,
            ..SpeechOptions::realtime()
        }
    }

    #[tokio::test]
    async fn setup_asks_for_short_silence_and_high_sensitivity() {
        let h = harness(fast_opts(), &["dummy-key-1111"], "id");
        assert!(wait_until(|| h.conn.count() == 1, 200).await);
        wait_ms(15).await;
        let sent = h.conn.conn(0).sent();
        let setup = &sent[0]["setup"];
        let vad = &setup["realtimeInputConfig"]["automaticActivityDetection"];
        assert!(vad["silenceDurationMs"].as_u64().unwrap() <= 350);
        assert_eq!(vad["prefixPaddingMs"], 120);
        assert_eq!(vad["endOfSpeechSensitivity"], "END_SENSITIVITY_HIGH");
        assert_eq!(
            setup["inputAudioTranscription"]["languageCodes"][0],
            "id-ID"
        );
    }

    #[tokio::test]
    async fn pause_and_server_final_produce_caption_and_tail() {
        let h = harness(fast_opts(), &["dummy-key-1111"], "id");
        assert!(wait_until(|| h.conn.count() == 1, 200).await);
        wait_ms(10).await;
        h.conn.conn(0).push(json!({"setupComplete": {}}));
        assert!(
            wait_until(
                || h.events.lock().unwrap().contains(&ProtocolEvent::Ready),
                200
            )
            .await
        );
        h.conn.conn(0).push(json!({"serverContent": {"interimInputTranscription": {"text": "halo semuanya, selamat."}}}));
        assert!(
            wait_until(
                || h.finals.lock().unwrap().as_slice() == ["halo semuanya, selamat."],
                300
            )
            .await
        );
        h.conn.conn(0).push(json!({"serverContent": {"interimInputTranscription": {"text": "halo semuanya, selamat. malam ini"}}}));
        wait_ms(8).await;
        assert_eq!(h.finals.lock().unwrap().len(), 1);
        assert!(wait_until(|| h.finals.lock().unwrap().len() == 2, 300).await);
        h.conn.conn(0).push(json!({"serverContent": {"inputTranscription": {"text": "halo semuanya, selamat. malam ini."}}}));
        wait_ms(60).await;
        // A punctuation-only remainder is not a caption.
        assert_eq!(h.finals.lock().unwrap().len(), 2);
    }

    #[tokio::test]
    async fn interim_after_final_sends_only_the_unshown_tail() {
        let opts = SpeechOptions {
            pause_ms: 100_000,
            sentence_ms: 20,
            settle_ms: 100_000,
            max_chars: 140,
            ..fast_opts()
        };
        let h = harness(opts, &["dummy-key-1111"], "id");
        assert!(wait_until(|| h.conn.count() == 1, 200).await);
        wait_ms(10).await;
        h.conn.conn(0).push(json!({"setupComplete": {}}));
        assert!(
            wait_until(
                || h.events.lock().unwrap().contains(&ProtocolEvent::Ready),
                200
            )
            .await
        );
        let first = "halo semuanya selamat malam ini kita akan bernyanyi bersama.";
        h.conn
            .conn(0)
            .push(json!({"serverContent": {"interimInputTranscription": {"text": first}}}));
        assert!(
            wait_until(|| h.finals.lock().unwrap().as_slice() == [first], 300).await,
            "sentence pause publishes the first segment"
        );
        let full = format!("{first} teman teman semua");
        h.conn
            .conn(0)
            .push(json!({"serverContent": {"interimInputTranscription": {"text": full}}}));
        wait_ms(5).await;
        let last = h
            .events
            .lock()
            .unwrap()
            .iter()
            .rev()
            .find_map(|e| match e {
                ProtocolEvent::Interim { text } => Some(text.clone()),
                _ => None,
            })
            .expect("an interim event was emitted");
        assert_eq!(
            last, "teman teman semua",
            "interim must not repeat finalized text"
        );
    }

    #[tokio::test]
    async fn long_monologue_commits_without_pause() {
        let opts = SpeechOptions {
            max_chars: 40,
            ..fast_opts()
        };
        let h = harness(opts, &["dummy-key-1111"], "id");
        assert!(wait_until(|| h.conn.count() == 1, 200).await);
        wait_ms(10).await;
        h.conn.conn(0).push(json!({"setupComplete": {}}));
        wait_ms(10).await;
        let line = "kita akan menyanyikan sebuah lagu yang sangat panjang sekali malam ini bersama semua orang di sini";
        let mut text = String::new();
        for word in line.split(' ') {
            if !text.is_empty() {
                text.push(' ');
            }
            text.push_str(word);
            h.conn
                .conn(0)
                .push(json!({"serverContent": {"interimInputTranscription": {"text": text}}}));
            wait_ms(2).await;
        }
        assert!(wait_until(|| h.finals.lock().unwrap().len() >= 2, 300).await);
        assert!(h.finals.lock().unwrap().join(" ").starts_with("kita akan"));
    }

    #[tokio::test]
    async fn quota_rotates_key_and_auth_fatal_when_exhausted() {
        let h = harness(
            SpeechOptions {
                quota_ms: 5,
                retry_ms: 5,
                ..fast_opts()
            },
            &["key-one-aaaa", "key-two-bbbb"],
            "id",
        );
        assert!(wait_until(|| h.conn.count() == 1, 200).await);
        wait_ms(10).await;
        h.conn.conn(0).push(json!({"error": {"code": 429}}));
        assert!(wait_until(|| h.conn.count() == 2, 400).await);
        assert!(
            h.fatals.lock().unwrap().is_empty(),
            "a 429 never kills the session"
        );
        // Different key: both keys were selected; check status shows one quota.
        assert!(
            wait_until(
                || h.events
                    .lock()
                    .unwrap()
                    .iter()
                    .any(|e| matches!(e, ProtocolEvent::Warning { code } if code == "QUOTA")),
                200
            )
            .await
        );
        h.speech.close();

        let h = harness(
            SpeechOptions {
                retry_ms: 5,
                ..fast_opts()
            },
            &["key-one-aaaa"],
            "id",
        );
        assert!(wait_until(|| h.conn.count() == 1, 200).await);
        wait_ms(10).await;
        h.conn.conn(0).push(json!({"error": {"code": 401}}));
        assert!(wait_until(|| h.fatals.lock().unwrap().contains(&ErrorCode::Auth), 300).await);
    }

    #[tokio::test]
    async fn multiple_host_turns_and_crosstalk_settle() {
        let opts = SpeechOptions {
            pause_ms: 40,
            idle_ms: 40,
            sentence_ms: 25,
            settle_ms: 60,
            ..SpeechOptions::realtime()
        };
        let h = harness(opts, &["dummy-key-1111"], "id");
        assert!(wait_until(|| h.conn.count() == 1, 200).await);
        wait_ms(10).await;
        h.conn.conn(0).push(json!({"setupComplete": {}}));
        let turns = [
            "Halo semuanya, selamat malam. Malam ini kita bahas tiga lagu baru.",
            "Betul sekali. Setelah itu kita buka sesi pertanyaan dari kalian.",
            "Jangan lupa tinggalkan komentar ya, nanti kami bacakan.",
        ];
        for text in turns {
            h.conn
                .conn(0)
                .push(json!({"serverContent": {"interimInputTranscription": {"text": text}}}));
            wait_ms(30).await;
            h.conn
                .conn(0)
                .push(json!({"serverContent": {"inputTranscription": {"text": text}}}));
            wait_ms(30).await;
        }
        assert!(wait_until(|| h.finals.lock().unwrap().len() == 3, 500).await);
        assert_eq!(*h.finals.lock().unwrap(), turns);

        // Crosstalk rewrite: a revised tail waits for settle.
        h.speech.close();
        let opts = SpeechOptions {
            pause_ms: 70,
            idle_ms: 40,
            settle_ms: 160,
            ..SpeechOptions::realtime()
        };
        let h = harness(opts, &["dummy-key-1111"], "id");
        assert!(wait_until(|| h.conn.count() == 1, 200).await);
        wait_ms(10).await;
        h.conn.conn(0).push(json!({"setupComplete": {}}));
        h.conn.conn(0).push(json!({"serverContent": {"interimInputTranscription": {"text": "Halo semuanya, selamat malam. Betul sekali. Setelah itu"}}}));
        wait_ms(40).await;
        assert!(h.finals.lock().unwrap().is_empty());
        h.conn.conn(0).push(json!({"serverContent": {"interimInputTranscription": {"text": "Halo semuanya, selamat malam. Malam ini kita akan membahas"}}}));
        wait_ms(40).await;
        assert!(h.finals.lock().unwrap().is_empty());
        h.conn.conn(0).push(json!({"serverContent": {"interimInputTranscription": {"text": "Halo semuanya, selamat malam. Malam ini kita akan membahas tiga lagu baru dari pendengar."}}}));
        assert!(wait_until(|| h.finals.lock().unwrap().len() == 1, 500).await);
        assert_eq!(h.finals.lock().unwrap()[0], "Halo semuanya, selamat malam. Malam ini kita akan membahas tiga lagu baru dari pendengar.");
    }

    #[tokio::test]
    async fn audio_before_ready_is_buffered_and_late_frames_are_dropped_oldest() {
        let h = harness(fast_opts(), &["dummy-key-1111"], "id");
        assert!(wait_until(|| h.conn.count() == 1, 200).await);
        wait_ms(10).await;
        let frame = Bytes::from(vec![0u8; 3200]);
        for _ in 0..20 {
            h.speech.push(frame.clone());
        }
        wait_ms(10).await;
        h.conn.conn(0).push(json!({"setupComplete": {}}));
        assert!(
            wait_until(
                || h.events.lock().unwrap().contains(&ProtocolEvent::Ready),
                200
            )
            .await
        );
        assert!(
            wait_until(
                || {
                    h.conn
                        .conn(0)
                        .sent()
                        .iter()
                        .filter(|m| {
                            m.get("realtimeInput")
                                .and_then(|r| r.get("audio"))
                                .is_some()
                        })
                        .count()
                        == 15
                },
                300
            )
            .await
        );
        assert!(h.conn.conn(0).sent().iter().all(|m| m
            .get("realtimeInput")
            .and_then(|r| r.get("audio"))
            .is_none_or(|a| a["data"].as_str().map(|s| s.len()).unwrap_or(0) > 0)));
    }

    #[tokio::test]
    async fn music_only_flow_never_emits_caption() {
        let h = harness(fast_opts(), &["dummy-key-1111"], "id");
        assert!(wait_until(|| h.conn.count() == 1, 200).await);
        wait_ms(10).await;
        h.conn.conn(0).push(json!({"setupComplete": {}}));
        h.conn
            .conn(0)
            .push(json!({"serverContent": {"waitingForInput": true}}));
        wait_ms(90).await;
        assert!(h.finals.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn revision_interim_after_server_final_does_not_duplicate_host_caption() {
        let h = harness(fast_opts(), &["dummy-key-1111"], "id");
        assert!(wait_until(|| h.conn.count() == 1, 200).await);
        wait_ms(10).await;
        h.conn.conn(0).push(json!({"setupComplete": {}}));
        wait_ms(10).await;
        let line = "Tonight we are going to sing three new songs.";
        h.conn
            .conn(0)
            .push(json!({"serverContent": {"inputTranscription": {"text": line}}}));
        assert!(wait_until(|| h.finals.lock().unwrap().len() == 1, 200).await);
        // Recognizer revises the same turn just after final: must not become a new caption.
        h.conn.conn(0).push(json!({"serverContent": {"interimInputTranscription": {"text": "Night we are going to sing three new songs."}}}));
        wait_ms(90).await;
        assert_eq!(
            h.finals.lock().unwrap().len(),
            1,
            "duplicate revision suppressed"
        );
        // A genuinely new turn still produces a caption.
        h.conn.conn(0).push(json!({"serverContent": {"interimInputTranscription": {"text": "Welcome back to the show, everyone."}}}));
        assert!(wait_until(|| h.finals.lock().unwrap().len() == 2, 300).await);
    }
    #[tokio::test]
    async fn revised_server_final_after_pause_caption_is_suppressed() {
        let opts = SpeechOptions {
            sentence_ms: 20,
            pause_ms: 20,
            ..fast_opts()
        };
        let h = harness(opts, &["dummy-key-1111"], "id");
        assert!(wait_until(|| h.conn.count() == 1, 200).await);
        wait_ms(10).await;
        h.conn.conn(0).push(json!({"setupComplete": {}}));
        wait_ms(10).await;
        h.conn.conn(0).push(json!({"serverContent": {"interimInputTranscription": {"text": "Tonight we are going to sing three new songs."}}}));
        assert!(wait_until(|| h.finals.lock().unwrap().len() == 1, 300).await);
        h.conn.conn(0).push(json!({"serverContent": {"inputTranscription": {"text": "Night we are going to sing three new songs."}}}));
        wait_ms(40).await;
        assert_eq!(
            h.finals.lock().unwrap().len(),
            1,
            "revised final after pause timer suppressed"
        );
    }

    #[tokio::test]
    async fn extending_server_final_after_pause_emits_the_tail() {
        let opts = SpeechOptions {
            sentence_ms: 20,
            pause_ms: 20,
            ..fast_opts()
        };
        let h = harness(opts, &["dummy-key-1111"], "id");
        assert!(wait_until(|| h.conn.count() == 1, 200).await);
        wait_ms(10).await;
        h.conn.conn(0).push(json!({"setupComplete": {}}));
        wait_ms(10).await;
        // Pause timer publishes the first segment.
        h.conn.conn(0).push(json!({"serverContent": {"interimInputTranscription": {"text": "Tonight we are going to sing three new songs."}}}));
        assert!(wait_until(|| h.finals.lock().unwrap().len() == 1, 300).await);
        // The server final extends the published text: its tail must not be dropped.
        h.conn.conn(0).push(json!({"serverContent": {"inputTranscription": {"text": "Tonight we are going to sing three new songs. Everyone join in now."}}}));
        assert!(
            wait_until(|| h.finals.lock().unwrap().len() == 2, 300).await,
            "extending server final emits the tail: {:?}",
            h.finals.lock().unwrap()
        );
        assert_eq!(
            h.finals.lock().unwrap()[1],
            "Everyone join in now.",
            "only the unseen tail is emitted"
        );
    }

    #[tokio::test]
    async fn network_reset_flushes_unsegmented_turn_as_final() {
        let opts = SpeechOptions {
            pause_ms: 100_000,
            sentence_ms: 100_000,
            idle_ms: 100_000,
            settle_ms: 100_000,
            ..fast_opts()
        };
        let h = harness(opts, &["dummy-key-1111"], "id");
        assert!(wait_until(|| h.conn.count() == 1, 200).await);
        wait_ms(10).await;
        h.conn.conn(0).push(json!({"setupComplete": {}}));
        assert!(
            wait_until(
                || h.events.lock().unwrap().contains(&ProtocolEvent::Ready),
                200
            )
            .await
        );
        h.conn.conn(0).push(json!({"serverContent": {"interimInputTranscription": {"text": "halo semuanya selamat malam"}}}));
        wait_ms(15).await;
        assert!(h.finals.lock().unwrap().is_empty(), "no timer fired yet");
        h.conn.conn(0).close_remote();
        assert!(
            wait_until(|| !h.finals.lock().unwrap().is_empty(), 300).await,
            "network reset must flush the turn as a final: {:?}",
            h.finals.lock().unwrap()
        );
        assert_eq!(h.finals.lock().unwrap()[0], "halo semuanya selamat malam");
    }

    #[tokio::test]
    async fn rolling_window_with_double_spaces_does_not_replay_text() {
        let opts = SpeechOptions {
            max_chars: 40,
            pause_ms: 100_000,
            sentence_ms: 100_000,
            settle_ms: 100_000,
            ..fast_opts()
        };
        let h = harness(opts, &["dummy-key-1111"], "id");
        assert!(wait_until(|| h.conn.count() == 1, 200).await);
        wait_ms(10).await;
        h.conn.conn(0).push(json!({"setupComplete": {}}));
        assert!(
            wait_until(
                || h.events.lock().unwrap().contains(&ProtocolEvent::Ready),
                200
            )
            .await
        );
        let words: Vec<String> = (0..140).map(|i| format!("w{i:03}")).collect();
        let mut text = String::new();
        for chunk in words.chunks(10) {
            if !text.is_empty() {
                // Double spaces in the raw fragment must not defeat overlap.
                text.push_str("  ");
            }
            text.push_str(&chunk.join(" "));
            h.conn
                .conn(0)
                .push(json!({"serverContent": {"interimInputTranscription": {"text": text}}}));
            wait_ms(2).await;
        }
        wait_ms(20).await;
        // Same contract as the single-space rolling-window test: double spaces
        // in the raw fragment are normalised before overlap is measured, so a
        // window rollover never replays an already-finalised word.
        let finals = h.finals.lock().unwrap().clone();
        assert!(!finals.is_empty());
        let mut seen = std::collections::HashSet::new();
        let mut total = 0usize;
        for piece in &finals {
            assert!(char_len(piece) <= 40, "piece exceeds max: {:?}", piece);
            total += char_len(piece);
            for word in piece.split_whitespace() {
                assert!(
                    seen.insert(word.to_string()),
                    "duplicate caption token {word} in {finals:?}"
                );
            }
        }
        assert!(
            total <= 800,
            "rolling window replayed old text: total={total}"
        );
    }

    #[tokio::test]
    async fn punctuation_only_interim_does_not_reschedule_forever() {
        let opts = SpeechOptions {
            pause_ms: 20,
            sentence_ms: 20,
            idle_ms: 20,
            settle_ms: 20,
            ..fast_opts()
        };
        let h = harness(opts, &["dummy-key-1111"], "id");
        assert!(wait_until(|| h.conn.count() == 1, 200).await);
        wait_ms(10).await;
        h.conn.conn(0).push(json!({"setupComplete": {}}));
        assert!(
            wait_until(
                || h.events.lock().unwrap().contains(&ProtocolEvent::Ready),
                200
            )
            .await
        );
        h.conn
            .conn(0)
            .push(json!({"serverContent": {"interimInputTranscription": {"text": "..."}}}));
        wait_ms(120).await;
        // Punctuation-only fragments are never published as a caption.
        assert!(h.finals.lock().unwrap().is_empty());
        // The temporary interim is still shown once while it is pending, but
        // the timer must not spin: after the text has been presented the
        // turn is cleared below. We assert the public observable: no caption
        // (final) for punctuation, and no repeated interim after the first.
        let interims = h
            .events
            .lock()
            .unwrap()
            .iter()
            .filter(|e| matches!(e, ProtocolEvent::Interim { .. }))
            .count();
        assert!(
            interims <= 1,
            "punctuation interim must not re-emit: {interims}"
        );
    }

    #[allow(dead_code)]
    fn _uses(_: AtomicUsize) {}
    #[test]
    fn cjk_punctuation_max_segmentation_is_utf8_safe_and_clamped() {
        let text = "今夜まだ起きているみんなに。それでも歌い続けるよ！明日もまた会おう？";
        for max in [8usize, 12, 20, 40] {
            let out = segment_text(text, SegmentMode::Max, max, 4);
            assert!(!out.is_empty());
            assert!(char_len(&out) <= max, "max={max} out={out:?}");
        }
        let long = "今夜まだ起きているみんなに。".repeat(25);
        let out = segment_text(&long, SegmentMode::Max, 24, 10);
        assert!(char_len(&out) <= 24, "long CJK must not exceed max");
    }

    #[tokio::test]
    async fn interim_past_rolling_window_does_not_duplicate_captions() {
        let opts = SpeechOptions {
            max_chars: 140,
            pause_ms: 100_000,
            sentence_ms: 100_000,
            settle_ms: 100_000,
            ..fast_opts()
        };
        let h = harness(opts, &["dummy-key-1111"], "id");
        assert!(wait_until(|| h.conn.count() == 1, 200).await);
        wait_ms(10).await;
        h.conn.conn(0).push(json!({"setupComplete": {}}));
        assert!(
            wait_until(
                || h.events.lock().unwrap().contains(&ProtocolEvent::Ready),
                200
            )
            .await
        );
        let words: Vec<String> = (0..130).map(|i| format!("w{i:03}")).collect();
        let mut text = String::new();
        for chunk in words.chunks(10) {
            if !text.is_empty() {
                text.push(' ');
            }
            text.push_str(&chunk.join(" "));
            h.conn
                .conn(0)
                .push(json!({"serverContent": {"interimInputTranscription": {"text": text}}}));
            wait_ms(2).await;
        }
        wait_ms(20).await;
        let finals = h.finals.lock().unwrap().clone();
        assert!(!finals.is_empty());
        let mut seen = std::collections::HashSet::new();
        let mut total = 0usize;
        for piece in &finals {
            assert!(char_len(piece) <= 140, "piece exceeds max: {:?}", piece);
            total += char_len(piece);
            for word in piece.split_whitespace() {
                assert!(
                    seen.insert(word.to_string()),
                    "duplicate caption token {word} in {finals:?}"
                );
            }
        }
        assert!(
            total <= 800,
            "rolling window must not replay old text: total={total}"
        );
    }

    fn all_inflight(ring: &KeyRing) -> u32 {
        ring.overview()
            .iter()
            .flat_map(|k| k.models.iter())
            .map(|m| m.inflight)
            .sum()
    }

    #[tokio::test]
    async fn close_before_setup_releases_speech_lease() {
        for _ in 0..5 {
            let h = harness(fast_opts(), &["dummy-key-1111"], "id");
            assert!(wait_until(|| h.conn.count() == 1, 200).await);
            wait_ms(8).await;
            h.speech.close();
            assert!(
                wait_until(|| all_inflight(&h.ring) == 0, 300).await,
                "lease must be released on close"
            );
        }
    }

    #[tokio::test]
    async fn planned_renew_is_silent_and_setup_failures_three_strike() {
        let opts = SpeechOptions {
            renew_ms: 25,
            retry_ms: 5,
            stable_ms: 500,
            ..fast_opts()
        };
        let h = harness(opts, &["dummy-key-1111"], "id");
        assert!(wait_until(|| h.conn.count() == 1, 200).await);
        wait_ms(10).await;
        h.conn.conn(0).push(json!({"setupComplete": {}}));
        assert!(
            wait_until(
                || h.events.lock().unwrap().contains(&ProtocolEvent::Ready),
                200
            )
            .await
        );
        assert!(
            wait_until(|| h.conn.count() >= 2, 400).await,
            "renew reconnects"
        );
        assert!(
            !h.events
                .lock()
                .unwrap()
                .iter()
                .any(|e| matches!(e, ProtocolEvent::Warning { code } if code == "RECONNECT")),
            "planned renew must not emit RECONNECT"
        );
        h.speech.close();

        let opts = SpeechOptions {
            retry_ms: 5,
            stable_ms: 60,
            ..fast_opts()
        };
        let h = harness(opts, &["dummy-key-1111"], "id");
        for i in 0..3 {
            assert!(
                wait_until(|| h.conn.count() > i, 400).await,
                "connection {i}"
            );
            wait_ms(5).await;
            h.conn.conn(i).push(json!({"setupComplete": {}}));
            wait_ms(5).await;
            h.conn.conn(i).close_remote();
        }
        assert!(
            wait_until(|| !h.fatals.lock().unwrap().is_empty(), 500).await,
            "three setup failures must be fatal"
        );
        assert_eq!(h.fatals.lock().unwrap()[0], ErrorCode::Network);
    }

    #[test]
    fn openai_stt_language_is_the_host_code_not_a_live_locale() {
        assert_eq!(stt_language("auto"), None);
        assert_eq!(stt_language("zh").as_deref(), Some("zh"));
        assert_eq!(stt_language("fil").as_deref(), Some("fil"));
        assert_eq!(stt_language("ja").as_deref(), Some("ja"));
    }

    #[test]
    fn punctuation_only_tail_is_not_published_as_a_caption() {
        // The guard lives in flush_segment; exercise the shared predicate.
        assert!(!has_caption_letters("."));
        assert!(!has_caption_letters("... !"));
        assert!(has_caption_letters("halo."));
        assert!(has_caption_letters("1"));
    }

    struct FallbackHttp {
        // (url_suffix, status, body)
        replies: Mutex<std::collections::VecDeque<(String, u16, String)>>,
        calls: Mutex<Vec<(String, u16)>>,
    }
    #[async_trait]
    impl RestClient for FallbackHttp {
        async fn post_json(
            &self,
            _url: &str,
            _key: &crate::keys::KeyLease,
            _body: &Value,
            _timeout: Duration,
        ) -> Result<crate::text::RestResponse, ()> {
            Err(())
        }
        async fn post_raw(
            &self,
            url: &str,
            _key: &crate::keys::KeyLease,
            _content_type: &str,
            _body: &[u8],
            _timeout: Duration,
        ) -> Result<crate::text::RestResponse, ()> {
            let (status, body) = {
                let mut q = self.replies.lock().unwrap();
                let (expected, st, bd) = q.pop_front().unwrap_or_default();
                assert!(
                    url.contains(&expected) || expected.is_empty(),
                    "url {url} expected {expected}"
                );
                (st, bd)
            };
            self.calls.lock().unwrap().push((url.to_string(), status));
            Ok(crate::text::RestResponse {
                status,
                headers: http::HeaderMap::new(),
                body,
            })
        }
    }

    #[tokio::test]
    async fn stt_fallback_backend_takes_over_after_a_fatal_model_error() {
        let http = Arc::new(FallbackHttp {
            replies: Mutex::new(
                vec![
                    // Primary: OpenAI audio returns 404 (fatal Model, not Auth).
                    (
                        "/audio/transcriptions".to_string(),
                        404,
                        r#"{"error":"no model"}"#.to_string(),
                    ),
                    // Fallback: DeepSeek ASR succeeds.
                    (
                        "/tools/asr".to_string(),
                        200,
                        r#"{"text":"dari cadangan"}"#.to_string(),
                    ),
                ]
                .into(),
            ),
            calls: Mutex::new(Vec::new()),
        });
        let ring = Arc::new(
            KeyRing::new(
                ["custom-key-aaaa1111"],
                crate::keys::KeyRingOptions {
                    auth: crate::keys::AuthMode::Bearer,
                    ..crate::keys::KeyRingOptions::default()
                },
            )
            .unwrap(),
        );
        let finals = Arc::new(Mutex::new(Vec::new()));
        let f = finals.clone();
        let fatals = Arc::new(Mutex::new(Vec::new()));
        let fa = fatals.clone();
        let opts = SpeechOptions {
            stt_silence_ms: 25,
            stt_max_ms: 120,
            stt: SttBackend::OpenAi {
                base_url: "https://primary.test/v1".into(),
                model: "whisper-1".into(),
                ring_id: "primary/stt/whisper-1".into(),
                http: Some(http.clone()),
            },
            stt_fallbacks: vec![SttBackend::DeepSeek {
                base_url: "https://fallback.test/v1".into(),
                model: "deepseek-asr".into(),
                ring_id: "fallback/stt/deepseek-asr".into(),
                http: Some(http.clone()),
            }],
            ..SpeechOptions::realtime()
        };
        let speech = Speech::start(
            ring,
            FakeConnector::new(),
            Preferences {
                host: "id".into(),
                ..Preferences::default()
            },
            opts,
            sink_fn(|_| {}),
            Arc::new(move |t| f.lock().unwrap().push(t)),
            Arc::new(move |c| fa.lock().unwrap().push(c)),
            None,
            None,
        );
        // First utterance hits the primary backend (404 Model, fatal) which hands
        // over to the DeepSeek fallback; the second utterance is transcribed there.
        let mut voiced = Vec::with_capacity(3200);
        for _ in 0..1600 {
            voiced.extend_from_slice(&0x4000i16.to_le_bytes());
        }
        speech.push(bytes::Bytes::from(voiced.clone()));
        for _ in 0..5 {
            speech.push(bytes::Bytes::from(vec![0u8; 3200]));
        }
        assert!(
            wait_until(|| !http.calls.lock().unwrap().is_empty(), 1500).await,
            "primary backend was contacted"
        );
        // Give the supervisor time to hand over to the fallback after the 404.
        tokio::time::sleep(Duration::from_millis(120)).await;
        speech.push(bytes::Bytes::from(voiced));
        for _ in 0..5 {
            speech.push(bytes::Bytes::from(vec![0u8; 3200]));
        }
        assert!(
            wait_until(
                || {
                    http.calls
                        .lock()
                        .unwrap()
                        .iter()
                        .any(|(u, _)| u.contains("/tools/asr"))
                },
                1500
            )
            .await,
            "fallback backend was contacted: {:?}",
            http.calls.lock().unwrap()
        );
        assert!(
            wait_until(
                || finals.lock().unwrap().as_slice() == ["dari cadangan"],
                2500
            )
            .await,
            "fallback returned a caption: {:?} finals={:?} calls={:?}",
            fatals.lock().unwrap(),
            finals.lock().unwrap(),
            http.calls.lock().unwrap()
        );
        speech.close();
    }
}
