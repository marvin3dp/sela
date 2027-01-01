use crate::keys::KeyStatus;
use serde::ser::SerializeMap;
use serde::{Serialize, Serializer};
use serde_json::Value;
use std::sync::Arc;
use tokio::sync::broadcast;

/// Wire messages the Chrome extension understands. Serialization matches the
/// Node connector field-for-field (optional fields omitted, never null).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ProtocolEvent {
    Ready,
    Available,
    Host {
        id: String,
        text: String,
    },
    Interim {
        text: String,
    },
    Result {
        id: String,
        text: Option<String>,
        reason: Option<String>,
    },
    Warning {
        code: String,
    },
    Composed {
        id: String,
        text: Option<String>,
        lang: Option<String>,
        reason: Option<String>,
    },
    Error {
        code: String,
    },
}

impl ProtocolEvent {
    pub fn to_json_string(&self) -> String {
        serde_json::to_string(self).unwrap_or_default()
    }
    pub fn to_value(&self) -> Value {
        serde_json::to_value(self).unwrap_or(Value::Null)
    }
}

impl Serialize for ProtocolEvent {
    fn serialize<S>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        match self {
            ProtocolEvent::Ready => {
                let mut m = serializer.serialize_map(Some(1))?;
                m.serialize_entry("type", "ready")?;
                m.end()
            }
            ProtocolEvent::Available => {
                let mut m = serializer.serialize_map(Some(1))?;
                m.serialize_entry("type", "available")?;
                m.end()
            }
            ProtocolEvent::Host { id, text } => {
                let mut m = serializer.serialize_map(Some(3))?;
                m.serialize_entry("type", "host")?;
                m.serialize_entry("id", id)?;
                m.serialize_entry("text", text)?;
                m.end()
            }
            ProtocolEvent::Interim { text } => {
                let mut m = serializer.serialize_map(Some(2))?;
                m.serialize_entry("type", "interim")?;
                m.serialize_entry("text", text)?;
                m.end()
            }
            ProtocolEvent::Result { id, text, reason } => {
                let mut m = serializer.serialize_map(Some(3))?;
                m.serialize_entry("type", "result")?;
                m.serialize_entry("id", id)?;
                if let Some(text) = text {
                    m.serialize_entry("text", text)?;
                } else {
                    m.serialize_entry("reason", reason.as_deref().unwrap_or("FORMAT"))?;
                }
                m.end()
            }
            ProtocolEvent::Warning { code } => {
                let mut m = serializer.serialize_map(Some(2))?;
                m.serialize_entry("type", "warning")?;
                m.serialize_entry("code", code)?;
                m.end()
            }
            ProtocolEvent::Composed {
                id,
                text,
                lang,
                reason,
            } => {
                let mut m = serializer.serialize_map(Some(4))?;
                m.serialize_entry("type", "composed")?;
                m.serialize_entry("id", id)?;
                if let Some(text) = text {
                    m.serialize_entry("text", text)?;
                    m.serialize_entry("lang", lang.as_deref().unwrap_or(""))?;
                } else {
                    m.serialize_entry("reason", reason.as_deref().unwrap_or("NETWORK"))?;
                }
                m.end()
            }
            ProtocolEvent::Error { code } => {
                let mut m = serializer.serialize_map(Some(2))?;
                m.serialize_entry("type", "error")?;
                m.serialize_entry("code", code)?;
                m.end()
            }
        }
    }
}

#[derive(Debug, Clone)]
pub struct SessionEvent {
    pub protocol: ProtocolEvent,
    pub original: Option<String>,
    pub kind: Option<String>,
}

impl SessionEvent {
    pub fn protocol(event: ProtocolEvent) -> Self {
        Self {
            protocol: event,
            original: None,
            kind: None,
        }
    }
}

pub type SessionSink = Arc<dyn Fn(SessionEvent) + Send + Sync>;

pub fn sink_fn<F>(f: F) -> SessionSink
where
    F: Fn(SessionEvent) + Send + Sync + 'static,
{
    Arc::new(f)
}

pub fn protocol_sink<F>(f: F) -> SessionSink
where
    F: Fn(ProtocolEvent) + Send + Sync + 'static,
{
    Arc::new(move |ev: SessionEvent| f(ev.protocol))
}

/// Events for the native GUI. They are intentionally decoupled from the
/// extension protocol so metrics/levels never leak into the WebSocket stream.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum UiEvent {
    Server {
        running: bool,
        port: Option<u16>,
        error: Option<String>,
    },
    Session {
        active: bool,
        room: Option<String>,
        host: Option<String>,
        target: Option<String>,
        audio: Option<bool>,
        chat: Option<bool>,
    },
    Host {
        id: String,
        text: String,
    },
    Interim {
        text: String,
    },
    Result {
        id: String,
        original: Option<String>,
        text: Option<String>,
        reason: Option<String>,
        kind: Option<String>,
    },
    Composed {
        id: String,
        original: Option<String>,
        text: Option<String>,
        lang: Option<String>,
        reason: Option<String>,
    },
    Warning {
        code: String,
    },
    Error {
        code: String,
    },
    Level {
        level: f32,
    },
    Metrics {
        requests: u64,
        quota: u64,
        latency_p50_ms: u64,
        queued: usize,
        dropped: u64,
    },
    Keys {
        keys: Vec<KeyStatus>,
    },
    Notice {
        message: String,
    },
    /// One settled provider call, for the Metrik page's live stream.
    Usage {
        provider: String,
        model: String,
        role: String,
        status: String,
        input_tokens: u64,
        output_tokens: u64,
        latency_ms: Option<u64>,
        at_ms: u64,
        /// STT audio duration processed, in ms (0 for AI calls).
        audio_ms: u64,
    },
    /// Provider status snapshots changed at runtime (tier hints observed from
    /// provider responses). The UI re-renders provider tier/limit labels.
    Providers {
        providers: Vec<serde_json::Value>,
    },
}

#[derive(Clone)]
pub struct EventBus {
    tx: broadcast::Sender<UiEvent>,
}

impl EventBus {
    pub fn new(capacity: usize) -> Self {
        let (tx, _) = broadcast::channel(capacity.max(16));
        Self { tx }
    }
    pub fn emit(&self, event: UiEvent) {
        let _ = self.tx.send(event);
    }
    pub fn subscribe(&self) -> broadcast::Receiver<UiEvent> {
        self.tx.subscribe()
    }
    pub fn has_receivers(&self) -> bool {
        self.tx.receiver_count() > 0
    }
}

pub fn protocol_to_ui(event: &SessionEvent) -> UiEvent {
    match &event.protocol {
        ProtocolEvent::Ready => UiEvent::Notice {
            message: "ready".into(),
        },
        ProtocolEvent::Available => UiEvent::Notice {
            message: "available".into(),
        },
        ProtocolEvent::Host { id, text } => UiEvent::Host {
            id: id.clone(),
            text: text.clone(),
        },
        ProtocolEvent::Interim { text } => UiEvent::Interim { text: text.clone() },
        ProtocolEvent::Result { id, text, reason } => UiEvent::Result {
            id: id.clone(),
            original: event.original.clone(),
            text: text.clone(),
            reason: reason.clone(),
            kind: event.kind.clone(),
        },
        ProtocolEvent::Warning { code } => UiEvent::Warning { code: code.clone() },
        ProtocolEvent::Composed {
            id,
            text,
            lang,
            reason,
        } => UiEvent::Composed {
            id: id.clone(),
            original: event.original.clone(),
            text: text.clone(),
            lang: lang.clone(),
            reason: reason.clone(),
        },
        ProtocolEvent::Error { code } => UiEvent::Error { code: code.clone() },
    }
}
