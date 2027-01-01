use crate::history::{HistoryDb, LiveRecorder};
use crate::store::{
    config_dir, env_keys, load_providers, load_settings, save_providers, save_settings, ModelRef,
    Provider, Providers, Settings, GOOGLE_AI_ID, GOOGLE_STT_ID,
};
use sela_connector::events::UiEvent;
use sela_connector::keys::parse_keys;
use sela_connector::keys::{AuthMode, KeyRing, KeyRingOptions, KeyStatus, MAX_KEYS};
use sela_connector::probe::{probe_provider, ProbeResult};

use sela_connector::server::{Server, ServerDeps, DEFAULT_PORT};
use sela_connector::speech::{LiveEndpoint, SttBackend};
use sela_connector::text::{AiTarget, ApiFormat as AiFormat, ReqwestRestClient};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_autostart::ManagerExt as AutostartExt;
use tauri_plugin_notification::NotificationExt;
use tokio::sync::Mutex as AsyncMutex;
use tokio::task::JoinHandle;
use tokio_util::sync::CancellationToken;

pub const PROTOCOL_ORIGIN: &str = "chrome-extension://dpimnfikcpglljnkgpofcejmdiameckb";

pub fn extension_version() -> &'static str {
    static VERSION: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    VERSION
        .get_or_init(|| {
            let raw = include_str!("../../../extension/manifest.json");
            serde_json::from_str::<serde_json::Value>(raw)
                .ok()
                .and_then(|v| {
                    v.get("version")
                        .and_then(|s| s.as_str())
                        .map(str::to_string)
                })
                .unwrap_or_else(|| "0.0.2".into())
        })
        .as_str()
}

pub struct Running {
    pub server: Arc<Server>,
    pub cancel: CancellationToken,
    pub event_task: JoinHandle<()>,
}

/// Lock a mutex, recovering the inner guard if a previous holder panicked so
/// one panic never permanently bricks every Tauri command.
pub(crate) fn lock_or_recover<T: ?Sized>(m: &std::sync::Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

pub struct AppState {
    app: std::sync::OnceLock<AppHandle>,
    op: AsyncMutex<()>,
    pub running: Mutex<Option<Running>>,
    /// Provider configuration (AI + STT + keys), persisted to providers.json.
    providers: Mutex<Providers>,
    /// Gemini environment keys (live-only, never persisted).
    env_keys: Vec<String>,
    pub settings: Mutex<Settings>,
    notifications: Mutex<HashMap<String, Instant>>,
    pub history: Arc<HistoryDb>,
    pub history_persistent: bool,
    pub live: Mutex<LiveRecorder>,
    /// Effective UI locale reported by the webview for the "system" preference.
    native_language: Mutex<Option<&'static str>>,
    pending_notices: Mutex<Vec<String>>,
    /// Provider tier hints observed at runtime from provider responses/errors
    /// (provider prefix → "free" | "payg"). Both Google AI and Google STT share
    /// the "google" billing project.
    tier_hints: Mutex<HashMap<String, String>>,
    /// Last live API-key probe result per provider id (in-memory only).
    probes: Mutex<HashMap<String, ProbeResult>>,
    /// Last per-model probe result, keyed by `"{provider_id}\0{model}"`.
    model_probes: Mutex<HashMap<String, ProbeResult>>,
}

impl AppState {
    pub fn new() -> Self {
        let mut history_persistent = true;
        let db_path = config_dir().join("history.db");
        let history = HistoryDb::open(&db_path).unwrap_or_else(|err| {
            // A database from a newer app version is intact: never rename it
            // as corrupt. Only genuine open/schema failures get the backup.
            if err != "HISTORY_VERSION" {
                if let Some(backup) = HistoryDb::backup_corrupt(&db_path) {
                    tracing::warn!(%err, backup = %backup.display(), "history database unreadable; backed up");
                }
            }
            tracing::warn!(%err, "history database unavailable; using in-memory storage");
            history_persistent = false;
            HistoryDb::open_in_memory().expect("in-memory sqlite")
        });
        Self {
            app: std::sync::OnceLock::new(),
            op: AsyncMutex::new(()),
            running: Mutex::new(None),
            providers: Mutex::new(load_providers()),
            env_keys: env_keys(),
            settings: Mutex::new(load_settings()),
            notifications: Mutex::new(HashMap::new()),
            history: Arc::new(history),
            history_persistent,
            live: Mutex::new(LiveRecorder::default()),
            native_language: Mutex::new(None),
            pending_notices: Mutex::new(Vec::new()),
            tier_hints: Mutex::new(HashMap::new()),
            probes: Mutex::new(HashMap::new()),
            model_probes: Mutex::new(HashMap::new()),
        }
    }

    pub(crate) fn native_lang(&self) -> Option<&'static str> {
        *lock_or_recover(&self.native_language)
    }

    /// Remember the app handle once setup has run so refresh helpers can emit.
    pub fn attach_app(&self, app: AppHandle) {
        self.set_app_handle(app);
    }

    /// Queue a startup notice until a status snapshot has been delivered to the UI.
    pub fn push_notice(&self, message: &str) {
        lock_or_recover(&self.pending_notices).push(message.to_string());
    }

    pub fn app_handle(&self) -> &AppHandle {
        self.app.get().expect("AppState handle is set during setup")
    }

    fn set_app_handle(&self, app: AppHandle) {
        let _ = self.app.set(app);
    }
}

/// Native language override stored for tray/notification localization.
pub fn set_native_language_impl(state: &Arc<AppState>, language: &str) -> Result<(), String> {
    let lang = match language {
        "id" => Some("id"),
        "en" => Some("en"),
        _ => None,
    };
    *lock_or_recover(&state.native_language) = lang;
    let pref = lock_or_recover(&state.settings).ui_language.clone();
    let _ = crate::refresh_tray_menu_with(state, &pref);
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
pub struct AppKeyStatus {
    #[serde(flatten)]
    pub status: KeyStatus,
    pub from_env: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProviderStatus {
    pub id: String,
    pub prefix: String,
    pub name: String,
    /// "ai" | "stt"
    pub role: String,
    pub format: String,
    pub base_url: String,
    pub models: Vec<String>,
    pub keys: Vec<AppKeyStatus>,
    pub builtin: bool,
    /// Models from this provider currently in the rotation.
    pub active_models: Vec<String>,
    /// Detected billing tier: "free" | "payg" | "custom" | "unknown".
    /// Custom providers always report "custom" (Pay As You Go, limits
    /// unknown); built-ins use the documented tier table unless a runtime
    /// hint (quota id / rate-limit headers) said otherwise.
    pub tier: String,
    /// Per-minute / per-day request ceilings for this provider's role and
    /// plan (documented defaults; 0 means unknown/unlimited).
    pub limit_rpm: u32,
    pub limit_rpd: u32,
    /// True when the provider's endpoint is a user-supplied base URL.
    pub custom_base: bool,
    /// Last live key probe: "none" (never probed / no key), "ok", "error".
    pub key_status: String,
    /// Probe result code (OK | AUTH | BALANCE | QUOTA | MODEL | NO_KEY | NETWORK).
    pub probe_code: String,
    /// Short probe detail, localized by the UI.
    pub probe_detail: String,
    /// Per-model probe outcomes: model name → `"OK"` (available) or an error
    /// code (`"MODEL"`, `"AUTH"`, …). Absent models were never checked.
    pub model_probes: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ModelStatus {
    pub provider: String,
    pub provider_name: String,
    pub prefix: String,
    pub model: String,
    /// Namespaced id (`openai/gpt-4o-mini`, `openai/stt/whisper-1`).
    pub id: String,
    pub format: String,
    pub role: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct AppStatus {
    pub running: bool,
    pub port: u16,
    pub keys: Vec<AppKeyStatus>,
    pub key_source: String,
    pub env_keys: usize,
    pub settings: Settings,
    pub version: String,
    pub extension_version: String,
    pub origin: String,
    pub ws_url: String,
    pub history_memory: bool,
    pub notices: Vec<String>,
    pub providers: Vec<ProviderStatus>,
    pub ai_models: Vec<ModelStatus>,
    pub stt_models: Vec<ModelStatus>,
}

pub fn ai_format(provider: &Provider) -> AiFormat {
    match provider.format.as_str() {
        "anthropic" => AiFormat::Anthropic,
        "google" => AiFormat::Google,
        _ => AiFormat::OpenAi,
    }
}

pub fn auth_for(provider: &Provider) -> AuthMode {
    if provider.format == "google" {
        AuthMode::Google
    } else if provider.format == "deepgram" {
        // Deepgram uses `Authorization: Token <key>` (Bearer is rejected 401).
        AuthMode::Token
    } else if provider.is_stt() {
        // OpenAI Audio and DeepSeek ASR both take Bearer tokens.
        AuthMode::Bearer
    } else {
        match ai_format(provider) {
            AiFormat::Anthropic => AuthMode::Anthropic,
            _ => AuthMode::Bearer,
        }
    }
}

/// Ring prefix key: `ai/<prefix>` or `stt/<prefix>` (matches `ring_id`).
fn kind_prefix_key(provider: &Provider) -> String {
    if provider.is_stt() {
        format!("stt/{}", provider.prefix)
    } else {
        format!("ai/{}", provider.prefix)
    }
}

/// Apply tier limits to every provider sharing `prefix` (both AI and STT),
/// keyed per role so the Google AI and Google STT ceilings never overwrite
/// each other in the ring.
fn apply_prefix_limits_for(ring: &KeyRing, providers: &[ProviderStatus], prefix: &str) {
    for p in providers.iter().filter(|p| p.prefix == prefix) {
        if p.limit_rpm > 0 || p.limit_rpd > 0 {
            let key = if p.role == "stt" {
                format!("stt/{}", p.prefix)
            } else {
                format!("ai/{}", p.prefix)
            };
            ring.set_prefix_limits(&key, p.limit_rpm as usize, p.limit_rpd as usize);
        }
    }
}

/// Namespaced ring id: `ai/<prefix>/<model>` or `stt/<prefix>/<model>` so AI
/// and STT models from different providers can never collide.
pub fn ring_id(provider: &Provider, model: &str) -> String {
    let prefix = if provider.prefix.is_empty() {
        &provider.id
    } else {
        &provider.prefix
    };
    if provider.is_stt() {
        format!("stt/{prefix}/{model}")
    } else {
        format!("ai/{prefix}/{model}")
    }
}

/// Ordered AI targets from the rotation (primary first, then fallbacks).
fn ai_targets(providers: &Providers) -> Vec<AiTarget> {
    providers
        .ai_models
        .iter()
        .filter_map(|m| {
            let p = providers
                .list
                .iter()
                .find(|p| p.id == m.provider && !p.is_stt())?;
            Some(AiTarget {
                ring_id: ring_id(p, &m.model),
                model: m.model.clone(),
                format: ai_format(p),
                base_url: p.base_url_effective(),
            })
        })
        .collect()
}

/// Ordered STT backends from the rotation.
fn stt_backends(
    providers: &Providers,
    http: &Arc<dyn sela_connector::text::RestClient>,
) -> Vec<SttBackend> {
    providers
        .stt_models
        .iter()
        .filter_map(|m| {
            let p = providers
                .list
                .iter()
                .find(|p| p.id == m.provider && p.is_stt())?;
            let backend = if p.format == "openai" {
                SttBackend::OpenAi {
                    base_url: p.base_url_effective(),
                    model: m.model.clone(),
                    ring_id: ring_id(p, &m.model),
                    http: Some(http.clone()),
                }
            } else if p.format == "deepseek" {
                SttBackend::DeepSeek {
                    base_url: p.base_url_effective(),
                    model: m.model.clone(),
                    ring_id: ring_id(p, &m.model),
                    http: Some(http.clone()),
                }
            } else if p.format == "deepgram" {
                SttBackend::Deepgram {
                    base_url: p.base_url_effective(),
                    model: m.model.clone(),
                    ring_id: ring_id(p, &m.model),
                    http: Some(http.clone()),
                }
            } else {
                SttBackend::Google(LiveEndpoint {
                    websocket_url: p.base_url_effective(),
                    model: m.model.clone(),
                })
            };
            Some(backend)
        })
        .collect()
}

/// Build the runtime ring for all providers referenced by the active rotation.
/// Each key carries the auth mode AND the provider prefix (scope) that owns
/// it, so a key is only ever sent to its own provider's endpoint.
fn build_ring(providers: &Providers) -> Result<Arc<KeyRing>, String> {
    let mut entries: Vec<(String, AuthMode, String)> = Vec::new();
    for m in providers
        .ai_models
        .iter()
        .chain(providers.stt_models.iter())
    {
        let Some(p) = providers.list.iter().find(|p| p.id == m.provider) else {
            continue;
        };
        let auth = auth_for(p);
        let scope = ring_scope(p);
        for key in &p.keys {
            if !entries
                .iter()
                .any(|(k, a, s)| k == key && *a == auth && *s == scope)
            {
                entries.push((key.clone(), auth, scope.clone()));
            }
        }
    }
    KeyRing::new_scoped(entries, KeyRingOptions::default())
        .map(Arc::new)
        .map_err(|e| e.as_str().to_string())
}

/// Provider prefix used as the key scope (matches the `<prefix>` segment of
/// `ring_id`). Falls back to the provider id when the prefix is empty.
fn ring_scope(provider: &Provider) -> String {
    if provider.prefix.is_empty() {
        provider.id.clone()
    } else {
        provider.prefix.clone()
    }
}

/// Tier and documented rate-limit table. Kept in one place so the Provider
/// page and the key cards read the same numbers.
fn provider_tier(provider: &Provider, hints: &HashMap<String, String>) -> (String, u32, u32) {
    let stt = provider.is_stt();
    let fmt = provider.format.as_str();
    // Any user-added provider (custom endpoint or custom base URL) is reported
    // as Pay As You Go only: we cannot know its RPM/RPD or usage.
    if !provider.is_builtin() {
        return ("custom".into(), 0, 0);
    }
    // DeepSeek AI speaks the OpenAI wire format, so key the family on the
    // provider id for built-ins instead of the format string.
    let family = match provider.id.as_str() {
        "deepseek" | "deepseek-stt" => "deepseek",
        "deepgram-stt" => "deepgram",
        "google" | "google-stt" => "google",
        _ => fmt,
    };
    let hint = hints.get(&provider.prefix).cloned();
    match family {
        "google" => {
            // Gemini API: free tier vs paid tiers (Tier 1+ = pay as you go).
            let paid = hint.as_deref() == Some("payg");
            let tier = if paid { "payg" } else { "free" };
            // Free-tier defaults for the models Sela ships (3.5 / 3.1
            // Flash-Lite): 10 RPM · 500 RPD (REST) and Live STT 30 RPM · 300 RPD
            // (transcribe). Paid Tier 1 numbers from the Gemini rate-limit
            // docs: 4,000 RPM · 150,000 RPD for Flash-Lite; Live STT 150 RPM.
            let (rpm, rpd) = match (paid, stt) {
                (false, false) => (10, 500),
                (false, true) => (30, 300),
                (true, false) => (4_000, 150_000),
                (true, true) => (150, 1_500),
            };
            (tier.into(), rpm, rpd)
        }
        "openai" => {
            // OpenAI: Free tier is limited; paid usage tiers are Build/Launch/
            // Grow (pay as you go) with 5k-30k RPM depending on model.
            let paid = hint.as_deref() != Some("free");
            if paid {
                ("payg".into(), 5000, 0)
            } else {
                ("free".into(), 3, 0)
            }
        }
        "anthropic" => {
            // Anthropic: Start tier (new organizations) is paid; treat any
            // paid tier as Pay As You Go with the Start-tier 4,000 RPM floor
            // for current models.
            let tier = hint.as_deref().unwrap_or("payg");
            (tier.into(), 4000, 0)
        }
        "deepseek" => {
            // DeepSeek enforces account-level concurrency, not RPM/RPS:
            // deepseek-flash 2500, deepseek-v4-pro 500 concurrent requests.
            // There is no published per-minute request cap.
            ("payg".into(), 0, 0)
        }
        "deepgram" => {
            // Deepgram enforces concurrency (streaming 300 / pre-recorded 200
            // on Enterprise; PAYG streaming 150), not requests per minute.
            ("payg".into(), 0, 0)
        }
        _ => ("custom".into(), 0, 0),
    }
}

fn provider_status(provider: &Provider, env: &HashSet<String>) -> ProviderStatus {
    let ring = KeyRing::new_with_auth(
        provider
            .keys
            .iter()
            .map(|k| (k.clone(), auth_for(provider)))
            .collect(),
        KeyRingOptions::default(),
    )
    .ok()
    .map(Arc::new);
    let keys: Vec<AppKeyStatus> = ring
        .map(|ring| {
            ring.overview()
                .into_iter()
                .filter_map(|status| {
                    let raw = ring.key_at(status.key)?;
                    let from_env = env.contains(&raw);
                    Some(AppKeyStatus { status, from_env })
                })
                .collect()
        })
        .unwrap_or_default();
    ProviderStatus {
        id: provider.id.clone(),
        prefix: provider.prefix.clone(),
        name: provider.name.clone(),
        role: provider.role.clone(),
        format: provider.format.clone(),
        base_url: provider.base_url.clone(),
        models: provider.models.clone(),
        keys,
        builtin: provider.is_builtin(),
        active_models: Vec::new(),
        tier: String::new(),
        limit_rpm: 0,
        limit_rpd: 0,
        custom_base: false,
        key_status: "none".into(),
        probe_code: String::new(),
        probe_detail: String::new(),
        model_probes: HashMap::new(),
    }
}

fn model_status(providers: &Providers, enabled_set: &[ModelRef], role: &str) -> Vec<ModelStatus> {
    let mut out: Vec<ModelStatus> = Vec::new();
    let make = |p: &Provider, m: &str, enabled: bool| ModelStatus {
        provider: p.id.clone(),
        provider_name: p.name.clone(),
        prefix: p.prefix.clone(),
        model: m.to_string(),
        id: ring_id(p, m),
        format: p.format.clone(),
        role: p.role.clone(),
        enabled,
    };
    // Enabled models first, in rotation (fallback) order, then the rest.
    for r in enabled_set {
        if let Some(p) = providers
            .list
            .iter()
            .find(|p| p.id == r.provider && p.role == role)
        {
            if p.models.contains(&r.model) {
                out.push(make(p, &r.model, true));
            }
        }
    }
    for p in providers.list.iter().filter(|p| p.role == role) {
        for m in &p.models {
            if !out.iter().any(|s| s.provider == p.id && &s.model == m) {
                out.push(make(p, m, false));
            }
        }
    }
    out
}

pub fn build_status(state: &Arc<AppState>, running: Option<&Running>) -> AppStatus {
    build_status_with(state, running, true)
}

/// Same snapshot without draining pending notices (internal resync/emits).
fn build_status_peek(state: &Arc<AppState>, running: Option<&Running>) -> AppStatus {
    build_status_with(state, running, false)
}

fn build_status_with(
    state: &Arc<AppState>,
    running: Option<&Running>,
    drain_notices: bool,
) -> AppStatus {
    let providers = lock_or_recover(&state.providers).clone();
    let env: HashSet<String> = state.env_keys.iter().cloned().collect();
    let mut statuses: Vec<ProviderStatus> = providers
        .list
        .iter()
        .map(|p| provider_status(p, &env))
        .collect();
    let hints = lock_or_recover(&state.tier_hints).clone();
    let probes = lock_or_recover(&state.probes).clone();
    let model_probes = lock_or_recover(&state.model_probes).clone();
    for (st, p) in statuses.iter_mut().zip(providers.list.iter()) {
        for m in &p.models {
            let key = format!("{}\0{}", p.id, m);
            if let Some(pr) = model_probes.get(&key) {
                st.model_probes.insert(m.clone(), pr.code.clone());
            }
        }
        let refs = if st.role == "stt" {
            &providers.stt_models
        } else {
            &providers.ai_models
        };
        st.active_models = refs
            .iter()
            .filter(|r| r.provider == st.id && st.models.contains(&r.model))
            .map(|r| r.model.clone())
            .collect();
        let (mut tier, rpm, rpd) = provider_tier(p, &hints);
        // A provider with no key at all (stored or env) must never present a
        // stale OK probe as a healthy key.
        let has_any_key = !p.keys.is_empty()
            || ((p.id == GOOGLE_AI_ID || p.id == GOOGLE_STT_ID) && !env.is_empty());
        // A probe that already proved the plan (e.g. Gemini quota id) wins.
        if let (true, Some(probe)) = (has_any_key, probes.get(&p.id)) {
            if probe.code == "OK" {
                st.key_status = "ok".into();
            } else if probe.code == "NO_KEY" {
                st.key_status = "no_key".into();
            } else if !probe.code.is_empty() {
                st.key_status = "error".into();
            }
            st.probe_code = probe.code.clone();
            st.probe_detail = probe.detail.clone();
            if let Some(hint) = probe.tier.as_deref() {
                if hint == "payg" && tier == "free" {
                    tier = "payg".into();
                }
            }
        }
        st.custom_base = tier == "custom";
        st.tier = tier.clone();
        st.limit_rpm = if tier == "payg" && p.prefix == "google" && rpd == 500 {
            4_000
        } else {
            rpm
        };
        st.limit_rpd = if tier == "payg" && p.prefix == "google" && rpd == 500 {
            150_000
        } else {
            rpd
        };
    }
    // Live-page stat cards read `keys` as the active AI rotation's keys.
    let mut keys: Vec<AppKeyStatus> = Vec::new();
    for r in &providers.ai_models {
        if let Some(p) = providers.list.iter().find(|p| p.id == r.provider) {
            if let Some(st) = statuses.iter().find(|s| s.id == p.id) {
                for k in &st.keys {
                    if !keys
                        .iter()
                        .any(|x| x.status.key == k.status.key && x.status.tail == k.status.tail)
                    {
                        keys.push(k.clone());
                    }
                }
            }
        }
    }
    let _ = &running;
    let stored_google = providers
        .list
        .iter()
        .find(|p| p.id == GOOGLE_AI_ID)
        .map(|p| p.keys.iter().filter(|k| !env.contains(*k)).count())
        .unwrap_or(0);
    let store_kind = if crate::store::key_store_is_keychain() {
        "keychain"
    } else {
        "file"
    };
    let key_source = if !env.is_empty() {
        if stored_google == 0 {
            "env".to_string()
        } else {
            format!("env+{store_kind}")
        }
    } else if stored_google > 0 {
        store_kind.to_string()
    } else {
        "none".to_string()
    };
    let ai_models = model_status(&providers, &providers.ai_models, "ai");
    let stt_models = model_status(&providers, &providers.stt_models, "stt");
    AppStatus {
        running: running.is_some(),
        port: DEFAULT_PORT,
        keys,
        key_source,
        env_keys: state.env_keys.len(),
        settings: lock_or_recover(&state.settings).clone(),
        version: env!("CARGO_PKG_VERSION").into(),
        extension_version: extension_version().into(),
        origin: PROTOCOL_ORIGIN.into(),
        ws_url: format!("ws://127.0.0.1:{DEFAULT_PORT}/sela"),
        history_memory: !state.history_persistent,
        notices: if drain_notices {
            std::mem::take(&mut *lock_or_recover(&state.pending_notices))
        } else {
            lock_or_recover(&state.pending_notices).clone()
        },
        providers: statuses,
        ai_models,
        stt_models,
    }
}

pub fn emit_ui<R: Runtime>(app: &AppHandle<R>, event: UiEvent) {
    let kind = match &event {
        UiEvent::Server { .. } => "server",
        UiEvent::Session { .. } => "session",
        UiEvent::Host { .. } => "host",
        UiEvent::Interim { .. } => "interim",
        UiEvent::Result { .. } => "result",
        UiEvent::Composed { .. } => "composed",
        UiEvent::Warning { .. } => "warning",
        UiEvent::Error { .. } => "error",
        UiEvent::Level { .. } => "level",
        UiEvent::Metrics { .. } => "metrics",
        UiEvent::Keys { .. } => "keys",
        UiEvent::Notice { .. } => "notice",
        UiEvent::Usage { .. } => "usage",
        UiEvent::Providers { .. } => "providers",
    };
    if let Err(err) = app.emit("sela://event", event) {
        tracing::warn!(%err, kind, "emit failed");
    } else {
        tracing::trace!(kind, "ui event emitted");
    }
}

fn notify_throttled(app: &AppHandle, state: &Arc<AppState>, code: &str, body: &str) {
    if !lock_or_recover(&state.settings).notifications {
        return;
    }
    {
        let mut seen = lock_or_recover(&state.notifications);
        if seen
            .get(code)
            .is_some_and(|at| at.elapsed() < Duration::from_secs(30))
        {
            return;
        }
        seen.insert(code.to_string(), Instant::now());
    }
    if let Err(err) = app.notification().builder().title("Sela").body(body).show() {
        tracing::warn!(%err, code, "notification failed");
    }
}

pub(crate) fn forward_event(app: &AppHandle, state: &Arc<AppState>, event: UiEvent) {
    let language = lock_or_recover(&state.settings).ui_language.clone();
    let native = state.native_lang();
    match &event {
        // BUSY/PROTOCOL are informational protocol replies, not disconnects.
        UiEvent::Error { code } if !matches!(code.as_str(), "BUSY" | "PROTOCOL") => {
            let body = crate::i18n::notification_body_with(&language, native, code);
            notify_throttled(app, state, code, body);
        }
        UiEvent::Warning { code } if code == "QUOTA" => {
            notify_throttled(
                app,
                state,
                "WARN_QUOTA",
                crate::i18n::warning_quota_body_with(&language, native),
            );
        }
        _ => {}
    }
    emit_ui(app, event);
}

fn window_hidden(app: &AppHandle) -> bool {
    app.get_webview_window("main")
        .and_then(|w| w.is_visible().ok())
        .map(|visible| !visible)
        .unwrap_or(false)
}

fn emit_resync(app: &AppHandle, state: &Arc<AppState>) {
    let (running, keys) = {
        let guard = lock_or_recover(&state.running);
        let status = build_status_peek(state, guard.as_ref());
        (guard.is_some(), status.keys)
    };
    emit_ui(
        app,
        UiEvent::Server {
            running,
            port: Some(DEFAULT_PORT),
            error: None,
        },
    );
    emit_ui(
        app,
        UiEvent::Keys {
            keys: keys.into_iter().map(|k| k.status).collect(),
        },
    );
    emit_ui(
        app,
        UiEvent::Notice {
            message: "RESYNC".into(),
        },
    );
}

fn spawn_event_loop(
    app: AppHandle,
    state: Arc<AppState>,
    mut rx: tokio::sync::broadcast::Receiver<UiEvent>,
) -> (CancellationToken, JoinHandle<()>) {
    let cancel = CancellationToken::new();
    let cancel_task = cancel.clone();
    let task = tokio::spawn(async move {
        let mut pending_level: Option<f32> = None;
        let mut tick = tokio::time::interval(Duration::from_millis(40));
        tick.tick().await;
        loop {
            tokio::select! {
                _ = cancel_task.cancelled() => break,
                received = rx.recv() => {
                    match received {
                        Ok(UiEvent::Level { level }) => pending_level = Some(level),
                        Ok(event) => {
                            {
                                let mut live = lock_or_recover(&state.live);
                                if let Err(err) = state.history.record_ui_event(&mut live, &event) {
                                    tracing::warn!(%err, "history write failed");
                                }
                            }
                            let hidden = window_hidden(&app);
                            if hidden && matches!(event, UiEvent::Metrics { .. }) {
                                continue;
                            }
                            forward_event(&app, &state, event);
                        }
                        Err(tokio::sync::broadcast::error::RecvError::Lagged(n)) => {
                            tracing::warn!(skipped = n, "UI bus lagged; resyncing snapshot");
                            emit_resync(&app, &state);
                        }
                        Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                    }
                }
                _ = tick.tick() => {
                    if let Some(level) = pending_level.take() {
                        if !window_hidden(&app) {
                            emit_ui(&app, UiEvent::Level { level });
                        }
                    }
                }
            }
        }
    });
    (cancel, task)
}

async fn start_locked(state: &Arc<AppState>, app: &AppHandle) -> Result<AppStatus, String> {
    {
        let guard = lock_or_recover(&state.running);
        if let Some(run) = guard.as_ref() {
            return Ok(build_status(state, Some(run)));
        }
    }
    let providers_cfg = lock_or_recover(&state.providers).clone();
    let has_ai_key = providers_cfg
        .ai_models
        .iter()
        .filter_map(|m| providers_cfg.list.iter().find(|p| p.id == m.provider))
        .any(|p| !p.keys.is_empty());
    if !has_ai_key {
        return Err("NO_KEY".into());
    }
    let ring = build_ring(&providers_cfg)?;
    // Apply the per-provider tier ceilings (RPM/RPD) to the live ring so local
    // throttling follows each provider's documented plan alongside its key-level
    // budgets. Google has separate tier tables for REST translation (10/500)
    // and Live STT (30/300); the ring keys budgets per model id, so the prefix
    // ceiling uses the AI REST numbers and per-model calls keep their own limits.
    {
        let hints = lock_or_recover(&state.tier_hints).clone();
        for p in providers_cfg.list.iter() {
            let (_, rpm, rpd) = provider_tier(p, &hints);
            if rpm > 0 || rpd > 0 {
                ring.set_prefix_limits(&kind_prefix_key(p), rpm as usize, rpd as usize);
            }
        }
    }
    let usage_history = state.history.clone();
    let usage_app = app.clone();
    let tier_app = app.clone();
    let tier_state = state.clone();
    ring.set_tier_sink(Arc::new(move |provider, tier| {
        {
            let mut hints = lock_or_recover(&tier_state.tier_hints);
            if hints.get(provider).map(String::as_str) == Some(tier) {
                return;
            }
            hints.insert(provider.to_string(), tier.to_string());
        }
        let guard = lock_or_recover(&tier_state.running);
        let status = build_status_peek(&tier_state, guard.as_ref());
        // Refresh the live ring's ceilings from the new hint as well: a paid
        // Google project moves from the free REST budget to the PAID_TIER
        // ceilings without restarting the connector.
        if let Some(run) = guard.as_ref() {
            apply_prefix_limits_for(&run.server.deps.ring, &status.providers, provider);
        }
        drop(guard);
        let providers = serde_json::to_value(&status.providers)
            .ok()
            .and_then(|v| v.as_array().cloned())
            .unwrap_or_default();
        emit_ui(&tier_app, UiEvent::Providers { providers });
    }));
    ring.set_usage_sink(Arc::new(move |event| {
        // The ring id is namespaced (`ai/<prefix>/<model>` or `stt/<prefix>/<model>`).
        // Normalise ONCE so the stored row and the live UI event agree.
        let mut parts = event.model.splitn(3, '/');
        let _kind = parts.next();
        let provider_id = parts.next().unwrap_or_default().to_string();
        let bare = parts.next().unwrap_or(&event.model).to_string();
        let role = if event.role.is_empty() {
            "translate".to_string()
        } else {
            event.role.clone()
        };
        let mut stored = event.clone();
        stored.provider = provider_id.clone();
        stored.model = bare.clone();
        stored.role = role.clone();
        if let Err(err) = usage_history.record_usage(&stored) {
            tracing::warn!(%err, "usage history write failed");
        }
        if usage_app.get_webview_window("main").is_some() {
            emit_ui(
                &usage_app,
                UiEvent::Usage {
                    provider: provider_id,
                    model: bare,
                    role,
                    status: event.outcome.clone(),
                    input_tokens: event.input_tokens,
                    output_tokens: event.output_tokens,
                    latency_ms: event.latency_ms,
                    at_ms: event.at_ms,
                    audio_ms: event.audio_ms,
                },
            );
        }
    }));
    let http: Arc<dyn sela_connector::text::RestClient> = Arc::new(ReqwestRestClient::new());
    let stt_list = stt_backends(&providers_cfg, &http);
    let deps = ServerDeps::production_for_stt(ring, ai_targets(&providers_cfg), stt_list, http);
    // Subscribe before the server starts so no startup event can be missed.
    let rx = deps.bus.subscribe();
    let server = Server::start(deps, DEFAULT_PORT).await.map_err(|e| {
        if e.kind() == std::io::ErrorKind::AddrInUse {
            "PORT_IN_USE".to_string()
        } else {
            format!("SERVER_{}", e.kind())
        }
    })?;
    let (cancel, event_task) = spawn_event_loop(app.clone(), state.clone(), rx);
    // `op` serialises lifecycle mutations, so no await may hold a std mutex guard.
    let status = {
        let mut guard = lock_or_recover(&state.running);
        *guard = Some(Running {
            server,
            cancel,
            event_task,
        });
        build_status_peek(state, guard.as_ref())
    };
    emit_ui(
        app,
        UiEvent::Server {
            running: true,
            port: Some(DEFAULT_PORT),
            error: None,
        },
    );
    emit_ui(
        app,
        UiEvent::Keys {
            keys: status.keys.iter().map(|k| k.status.clone()).collect(),
        },
    );
    Ok(status)
}

async fn stop_locked(state: &Arc<AppState>, app: &AppHandle) -> Result<AppStatus, String> {
    let taken = lock_or_recover(&state.running).take();
    if let Some(run) = taken {
        run.cancel.cancel();
        run.server.shutdown();
        let srv = run.server.clone();
        let _ = tokio::time::timeout(
            Duration::from_secs(3),
            srv.shutdown_and_wait(Duration::from_secs(2)),
        )
        .await;
        let mut event_task = run.event_task;
        if tokio::time::timeout(Duration::from_millis(700), &mut event_task)
            .await
            .is_err()
        {
            event_task.abort();
        }
    }
    // End any live session in history: the event loop is gone, so a stop must
    // close the session row itself or the next start reuses the stale id.
    {
        let mut live = lock_or_recover(&state.live);
        if let Err(err) = state.history.close_live_session(&mut live) {
            tracing::warn!(%err, "history session close failed");
        }
    }
    let status = build_status_peek(state, None);
    emit_ui(
        app,
        UiEvent::Server {
            running: false,
            port: Some(DEFAULT_PORT),
            error: None,
        },
    );
    emit_ui(
        app,
        UiEvent::Session {
            active: false,
            room: None,
            host: None,
            target: None,
            audio: None,
            chat: None,
        },
    );
    emit_ui(
        app,
        UiEvent::Keys {
            keys: status.keys.iter().map(|k| k.status.clone()).collect(),
        },
    );
    Ok(status)
}

pub async fn start_impl(state: &Arc<AppState>, app: &AppHandle) -> Result<AppStatus, String> {
    let _op = state.op.lock().await;
    start_locked(state, app).await
}

pub async fn stop_impl(state: &Arc<AppState>, app: &AppHandle) -> Result<AppStatus, String> {
    let _op = state.op.lock().await;
    stop_locked(state, app).await
}

pub async fn toggle_impl(state: &Arc<AppState>, app: &AppHandle) -> Result<AppStatus, String> {
    let _op = state.op.lock().await;
    let is_running = lock_or_recover(&state.running).is_some();
    if is_running {
        stop_locked(state, app).await
    } else {
        start_locked(state, app).await
    }
}

/// Mutations of provider configuration restart a running bridge so the new
/// ring/targets take effect immediately.
async fn restart_if_running(state: &Arc<AppState>, app: &AppHandle) -> Result<(), String> {
    let running = lock_or_recover(&state.running).is_some();
    if running {
        let _ = stop_locked(state, app).await;
        if let Err(err) = start_locked(state, app).await {
            tracing::warn!(%err, "restart after provider change failed");
            emit_ui(app, UiEvent::Error { code: err.clone() });
            return Err(err);
        }
    }
    Ok(())
}

fn persist_providers(
    state: &Arc<AppState>,
    _app: &AppHandle,
    next: Providers,
) -> Result<(), String> {
    save_providers(&next, &state.env_keys)?;
    *lock_or_recover(&state.providers) = next;
    Ok(())
}

fn stored_google_key_count(keys: &[String], env: &[String]) -> usize {
    keys.iter().filter(|k| !env.contains(*k)).count()
}

pub async fn add_keys_impl(
    state: &Arc<AppState>,
    app: &AppHandle,
    raw: &str,
) -> Result<AppStatus, String> {
    let _op = state.op.lock().await;
    let new_keys = parse_keys(raw);
    if new_keys.is_empty() {
        return Err("FORMAT".into());
    }
    let env = state.env_keys.clone();
    let mut next = lock_or_recover(&state.providers).clone();
    // Google Live STT shares the same Gemini keys as the AI provider.
    let mut skipped = false;
    for id in [GOOGLE_AI_ID, GOOGLE_STT_ID] {
        let Some(google) = next.list.iter_mut().find(|p| p.id == id) else {
            continue;
        };
        for key in &new_keys {
            if env.contains(key) || google.keys.contains(key) {
                continue;
            }
            if stored_google_key_count(&google.keys, &env) < MAX_KEYS {
                google.keys.push(key.clone());
            } else {
                skipped = true;
            }
        }
    }
    if skipped {
        // Do not report "Keys saved" when nothing was stored: the UI shows an
        // explicit limit error instead.
        return Err("KEY_LIMIT".into());
    }
    persist_providers(state, app, next)?;
    clear_probes(state, GOOGLE_AI_ID);
    clear_probes(state, GOOGLE_STT_ID);
    restart_if_running(state, app).await?;
    schedule_probe(state, app, GOOGLE_AI_ID.to_string());
    let guard = lock_or_recover(&state.running);
    Ok(build_status(state, guard.as_ref()))
}

/// Drop cached live-probe outcomes for a provider so a stale OK never
/// outlives a key/provider mutation. Callers that still have a key reschedule
/// a fresh probe.
/// Fingerprint of the provider fields a probe depends on; a probe result is
/// discarded if the provider changed while the request was in flight.
fn provider_snapshot(p: &Provider) -> (String, String, String, Vec<String>, Vec<String>) {
    (
        p.id.clone(),
        p.format.clone(),
        p.base_url.clone(),
        p.models.clone(),
        p.keys.clone(),
    )
}

fn clear_probes(state: &AppState, id: &str) {
    lock_or_recover(&state.probes).remove(id);
    let prefix = format!("{id}\0");
    lock_or_recover(&state.model_probes).retain(|key, _| !key.starts_with(&prefix));
    // Tier hints belong to the keys that produced them: a changed or removed
    // key must not keep the old paid/free ceiling.
    if let Some(provider) = lock_or_recover(&state.providers)
        .list
        .iter()
        .find(|p| p.id == id)
        .cloned()
    {
        lock_or_recover(&state.tier_hints).remove(&provider.prefix);
    }
}

/// Probe a provider in the background after a key is added (or on demand) so
/// the tier badge and key status update without blocking the save.
fn schedule_probe(state: &Arc<AppState>, app: &AppHandle, id: String) {
    let state = state.clone();
    let app = app.clone();
    tokio::spawn(async move {
        if let Ok(result) = probe_provider_impl(&state, &app, id.clone()).await {
            let _ = (result, id);
        }
    });
}

pub async fn remove_key_impl(
    state: &Arc<AppState>,
    app: &AppHandle,
    index: usize,
) -> Result<AppStatus, String> {
    if index == 0 {
        return Err("NOT_FOUND".into());
    }
    let _op = state.op.lock().await;
    let env = state.env_keys.clone();
    let mut next = lock_or_recover(&state.providers).clone();
    let google_all: Vec<String> = {
        let g = next
            .list
            .iter()
            .find(|p| p.id == GOOGLE_AI_ID)
            .ok_or_else(|| "NOT_FOUND".to_string())?;
        let mut all = env.clone();
        for k in &g.keys {
            if !all.contains(k) {
                all.push(k.clone());
            }
        }
        all
    };
    let raw = match google_all.get(index - 1) {
        Some(k) => k.clone(),
        None => return Err("NOT_FOUND".into()),
    };
    if env.contains(&raw) {
        return Err("KEY_DARI_ENV".into());
    }
    let google = next
        .list
        .iter_mut()
        .find(|p| p.id == GOOGLE_AI_ID)
        .ok_or_else(|| "NOT_FOUND".to_string())?;
    google.keys.retain(|k| k != &raw);
    if let Some(stt) = next.list.iter_mut().find(|p| p.id == GOOGLE_STT_ID) {
        stt.keys.retain(|k| k != &raw);
    }
    persist_providers(state, app, next)?;
    clear_probes(state, GOOGLE_AI_ID);
    clear_probes(state, GOOGLE_STT_ID);
    restart_if_running(state, app).await?;
    let guard = lock_or_recover(&state.running);
    Ok(build_status(state, guard.as_ref()))
}

/// Add keys to a built-in provider (Google AI Studio, DeepSeek) from the UI.
pub async fn add_provider_keys_impl(
    state: &Arc<AppState>,
    app: &AppHandle,
    id: String,
    raw: &str,
) -> Result<AppStatus, String> {
    let _op = state.op.lock().await;
    let new_keys = parse_keys(raw);
    if new_keys.is_empty() {
        return Err("FORMAT".into());
    }
    let mut next = lock_or_recover(&state.providers).clone();
    let Some(provider) = next.list.iter_mut().find(|p| p.id == id) else {
        return Err("NOT_FOUND".into());
    };
    if !provider.is_builtin() {
        return Err("PROVIDER_BUILTIN".into());
    }
    let env: Vec<String> = state.env_keys.clone();
    let mut skipped = false;
    for key in &new_keys {
        if provider.keys.contains(key) || env.contains(key) {
            continue;
        }
        if stored_google_key_count(&provider.keys, &env) < MAX_KEYS {
            provider.keys.push(key.clone());
        } else {
            skipped = true;
        }
    }
    if skipped {
        return Err("KEY_LIMIT".into());
    }
    // Google AI and Google Live STT share one Gemini key pool: keep both
    // providers in sync when keys are added through either route.
    if id == GOOGLE_AI_ID || id == GOOGLE_STT_ID {
        let other = if id == GOOGLE_AI_ID {
            GOOGLE_STT_ID
        } else {
            GOOGLE_AI_ID
        };
        let keys_snapshot = new_keys.clone();
        if let Some(sibling) = next.list.iter_mut().find(|p| p.id == other) {
            for key in &keys_snapshot {
                if !env.contains(key) && !sibling.keys.contains(key) {
                    if stored_google_key_count(&sibling.keys, &env) < MAX_KEYS {
                        sibling.keys.push(key.clone());
                    } else {
                        return Err("KEY_LIMIT".into());
                    }
                }
            }
        }
    }
    // First key saved for DeepSeek: make its models the primary rotation when
    // Google has no keys yet, so a DeepSeek-only install runs immediately.
    let google_has_keys = next
        .list
        .iter()
        .find(|p| p.id == GOOGLE_AI_ID)
        .is_some_and(|p| !p.keys.is_empty());
    if id == crate::store::DEEPSEEK_AI_ID && !google_has_keys {
        // A DeepSeek-only install must have an active AI rotation: add the
        // DeepSeek defaults ahead of the Google refs when none is present.
        for model in crate::store::DEEPSEEK_AI_MODELS {
            if !next
                .ai_models
                .iter()
                .any(|m| m.provider == crate::store::DEEPSEEK_AI_ID && m.model == *model)
            {
                next.ai_models.insert(
                    0,
                    ModelRef {
                        provider: crate::store::DEEPSEEK_AI_ID.into(),
                        model: (*model).into(),
                    },
                );
            }
        }
        next.ai_models.sort_by_key(|m| {
            if m.provider == crate::store::DEEPSEEK_AI_ID {
                0
            } else {
                1
            }
        });
    }
    let google_stt_has_keys = next
        .list
        .iter()
        .find(|p| p.id == crate::store::GOOGLE_STT_ID)
        .is_some_and(|p| !p.keys.is_empty());
    if (id == crate::store::DEEPSEEK_STT_ID || id == crate::store::DEEPGRAM_STT_ID)
        && !google_stt_has_keys
    {
        let front = id.clone();
        let model = if id == crate::store::DEEPSEEK_STT_ID {
            crate::store::DEEPSEEK_STT_MODEL
        } else {
            crate::store::DEEPGRAM_STT_MODEL
        };
        if !next
            .stt_models
            .iter()
            .any(|m| m.provider == front && m.model == model)
        {
            next.stt_models.insert(
                0,
                ModelRef {
                    provider: front.clone(),
                    model: model.into(),
                },
            );
        }
        next.stt_models
            .sort_by_key(|m| if m.provider == front { 0 } else { 1 });
    }
    persist_providers(state, app, next)?;
    clear_probes(state, &id);
    if id == GOOGLE_AI_ID || id == GOOGLE_STT_ID {
        clear_probes(state, GOOGLE_AI_ID);
        clear_probes(state, GOOGLE_STT_ID);
    }
    restart_if_running(state, app).await?;
    schedule_probe(state, app, id.clone());
    let guard = lock_or_recover(&state.running);
    Ok(build_status(state, guard.as_ref()))
}

/// Input from the UI for creating/editing one provider (AI or STT).
#[derive(Debug, Clone, serde::Deserialize)]
pub struct ProviderInput {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub prefix: String,
    /// "ai" | "stt"
    #[serde(default)]
    pub role: String,
    #[serde(default)]
    pub format: String,
    #[serde(default)]
    pub base_url: String,
    #[serde(default)]
    pub model: String,
    #[serde(default)]
    pub models: Vec<String>,
    #[serde(default)]
    pub keys: String,
}

fn input_model_list(input: &ProviderInput) -> Vec<String> {
    let mut list = input.models.clone();
    if !input.model.trim().is_empty() {
        list.insert(0, input.model.clone());
    }
    list
}

/// Unique ID (prefix) is unique per role: model ids are namespaced by role
/// (`ai/<prefix>/<model>` / `stt/<prefix>/<model>`), so the AI and STT halves
/// of the same vendor may share one slug (e.g. openai for both).
fn validate_prefix(next: &Providers, id: &str, role: &str, prefix: &str) -> Result<(), String> {
    if !crate::store::valid_prefix(prefix) {
        return Err("PROVIDER_PREFIX".into());
    }
    if next
        .list
        .iter()
        .any(|p| p.id != id && p.role == role && p.prefix == prefix)
    {
        return Err("PROVIDER_PREFIX_TAKEN".into());
    }
    Ok(())
}

pub async fn add_provider_impl(
    state: &Arc<AppState>,
    app: &AppHandle,
    input: ProviderInput,
) -> Result<AppStatus, String> {
    let _op = state.op.lock().await;
    let mut next = lock_or_recover(&state.providers).clone();
    if next.list.len() >= crate::store::MAX_PROVIDERS {
        return Err("PROVIDER_LIMIT".into());
    }
    let stt = input.role == "stt";
    let keys = parse_keys(&input.keys);
    if keys.is_empty() {
        return Err("FORMAT".into());
    }
    if input.name.trim().is_empty() {
        return Err("PROVIDER_FIELDS".into());
    }
    let prefix = crate::store::cap_prefix_pub(&input.prefix);
    let role_str = if stt { "stt" } else { "ai" };
    validate_prefix(&next, "", role_str, &prefix)?;
    if !input.base_url.trim().is_empty()
        && !crate::store::base_url_is_valid(&input.base_url, &input.format, stt)
    {
        return Err("PROVIDER_URL".into());
    }
    let id = format!("p-{:06x}", crate::store::rand_hex());
    let provider = Provider {
        id: id.clone(),
        prefix,
        name: input.name.clone(),
        role: if stt { "stt".into() } else { "ai".into() },
        format: input.format.clone(),
        base_url: input.base_url.clone(),
        keys,
        models: input_model_list(&input),
    }
    .sanitised();
    let added_models: Vec<ModelRef> = provider
        .models
        .iter()
        .map(|m| ModelRef {
            provider: id.clone(),
            model: m.clone(),
        })
        .collect();
    next.list.push(provider);
    if stt {
        next.stt_models.extend(added_models);
    } else {
        next.ai_models.extend(added_models);
    }
    next.ensure_builtin();
    persist_providers(state, app, next)?;
    restart_if_running(state, app).await?;
    schedule_probe(state, app, id.clone());
    let guard = lock_or_recover(&state.running);
    Ok(build_status(state, guard.as_ref()))
}

pub async fn update_provider_impl(
    state: &Arc<AppState>,
    app: &AppHandle,
    id: String,
    input: ProviderInput,
) -> Result<AppStatus, String> {
    let _op = state.op.lock().await;
    let mut next = lock_or_recover(&state.providers).clone();
    let Some(existing) = next.list.iter().find(|p| p.id == id).cloned() else {
        return Err("NOT_FOUND".into());
    };
    let new_keys = parse_keys(&input.keys);
    if existing.is_builtin() && !new_keys.is_empty() {
        // Keys of built-in providers are managed by the add-key commands; do
        // not silently drop what the user pasted.
        return Err("PROVIDER_BUILTIN_KEYS".into());
    }
    let mut updated = existing.clone();
    if !input.name.trim().is_empty() {
        updated.name = input.name.clone();
    }
    if !input.prefix.trim().is_empty() {
        let prefix = crate::store::cap_prefix_pub(&input.prefix);
        let role = if existing.is_stt() { "stt" } else { "ai" };
        validate_prefix(&next, &id, role, &prefix)?;
        updated.prefix = prefix;
    }
    if !existing.is_builtin() {
        if !input.format.is_empty() {
            updated.format = input.format.clone();
        }
        if !input.base_url.trim().is_empty() {
            if !crate::store::base_url_is_valid(&input.base_url, &updated.format, updated.is_stt())
            {
                return Err("PROVIDER_URL".into());
            }
            updated.base_url = input.base_url.clone();
        }
        if !input.models.is_empty() || !input.model.trim().is_empty() {
            updated.models = input_model_list(&input);
        }
        if !new_keys.is_empty() {
            updated.keys = new_keys;
        }
        updated = updated.sanitised();
    } else if !input.models.is_empty() || !input.model.trim().is_empty() {
        let models = input_model_list(&input);
        let google_ai = existing.id == crate::store::GOOGLE_AI_ID;
        let valid: Vec<String> = models
            .into_iter()
            .filter(|m| {
                let name = m.trim();
                if name.is_empty() || name.len() > 120 || name.chars().any(char::is_whitespace) {
                    false
                } else if google_ai {
                    crate::store::GOOGLE_AI_MODELS.contains(&name)
                } else {
                    true
                }
            })
            .collect();
        if !valid.is_empty() {
            updated.models = valid;
        }
    }
    if let Some(slot) = next.find_mut(&id) {
        *slot = updated;
    }
    next.ensure_builtin();
    persist_providers(state, app, next)?;
    clear_probes(state, &id);
    restart_if_running(state, app).await?;
    schedule_probe(state, app, id.clone());
    let guard = lock_or_recover(&state.running);
    Ok(build_status(state, guard.as_ref()))
}

pub async fn remove_provider_impl(
    state: &Arc<AppState>,
    app: &AppHandle,
    id: String,
) -> Result<AppStatus, String> {
    let _op = state.op.lock().await;
    let mut next = lock_or_recover(&state.providers).clone();
    if crate::store::is_builtin_id(&id) {
        return Err("PROVIDER_BUILTIN".into());
    }
    let before = next.list.len();
    next.list.retain(|p| p.id != id);
    if next.list.len() == before {
        return Err("NOT_FOUND".into());
    }
    next.ai_models.retain(|m| m.provider != id);
    next.stt_models.retain(|m| m.provider != id);
    next.ensure_builtin();
    persist_providers(state, app, next)?;
    clear_probes(state, &id);
    restart_if_running(state, app).await?;
    let guard = lock_or_recover(&state.running);
    Ok(build_status(state, guard.as_ref()))
}

/// Toggle a model in the AI or STT rotation. Enabled models are tried in
/// order, rotating keys/model on failure (list index = fallback order).
#[derive(Debug, Clone, serde::Deserialize)]
pub struct ToggleModelInput {
    pub provider: String,
    pub model: String,
    /// "ai" | "stt"
    pub role: String,
    pub enabled: bool,
    /// Optional 0-based position when enabling (append when omitted).
    #[serde(default)]
    pub position: Option<usize>,
}

pub async fn toggle_model_impl(
    state: &Arc<AppState>,
    app: &AppHandle,
    input: ToggleModelInput,
) -> Result<AppStatus, String> {
    let _op = state.op.lock().await;
    let mut next = lock_or_recover(&state.providers).clone();
    let stt = input.role == "stt";
    let Some(provider) = next
        .list
        .iter()
        .find(|p| p.id == input.provider && p.role == input.role)
    else {
        return Err("NOT_FOUND".into());
    };
    if !provider.models.contains(&input.model) {
        return Err("NOT_FOUND".into());
    }
    let target = ModelRef {
        provider: input.provider.clone(),
        model: input.model.clone(),
    };
    let list = if stt {
        &mut next.stt_models
    } else {
        &mut next.ai_models
    };
    if input.enabled {
        if !list.contains(&target) {
            match input.position {
                Some(pos) if pos < list.len() => list.insert(pos, target.clone()),
                _ => list.push(target.clone()),
            }
        } else if let Some(pos) = input.position {
            list.retain(|m| m != &target);
            let at = pos.min(list.len());
            list.insert(at, target);
        }
    } else {
        list.retain(|m| m != &target);
    }
    next.ensure_builtin();
    persist_providers(state, app, next)?;
    restart_if_running(state, app).await?;
    let guard = lock_or_recover(&state.running);
    Ok(build_status(state, guard.as_ref()))
}

/// Provider family used by probes: DeepSeek AI speaks the OpenAI wire format
/// but is probed as DeepSeek (models list / ASR endpoint).
fn probe_kind(provider: &Provider) -> &'static str {
    match provider.id.as_str() {
        "deepseek" | "deepseek-stt" => "deepseek",
        "deepgram-stt" => "deepgram",
        "google" | "google-stt" => "google",
        _ => match provider.format.as_str() {
            "google" => "google",
            "anthropic" => "anthropic",
            "deepseek" => "deepseek",
            "deepgram" => "deepgram",
            _ => "openai",
        },
    }
}

/// Probe one provider with its first key (env or stored): a free model-list
/// request for AI providers, or a short synthesized WAV upload for STT.
/// Returns the probe result and records any tier hint the provider revealed.
pub async fn probe_provider_impl(
    state: &Arc<AppState>,
    app: &AppHandle,
    id: String,
) -> Result<ProbeResult, String> {
    let provider = {
        let list = lock_or_recover(&state.providers);
        list.list.iter().find(|p| p.id == id).cloned()
    };
    let Some(provider) = provider else {
        return Err("NOT_FOUND".into());
    };
    let key = provider
        .keys
        .first()
        .cloned()
        .or_else(|| {
            if provider.id == GOOGLE_AI_ID || provider.id == GOOGLE_STT_ID {
                state.env_keys.first().cloned()
            } else {
                None
            }
        })
        .unwrap_or_default();
    let kind = probe_kind(&provider);
    let mut base = provider.base_url_effective();
    // Only the built-in Google Live STT provider is probed through the
    // Google AI models endpoint; a custom google-format provider keeps its
    // own base so its key is never sent to Google's public endpoint.
    if provider.id == crate::store::GOOGLE_STT_ID && provider.is_stt() {
        base = crate::store::GOOGLE_AI_BASE.to_string();
    }
    // A custom google-format STT provider has a wss:// Live URL and no HTTP
    // models endpoint: probing it would always fail on the scheme.
    if provider.is_stt() && kind == "google" && provider.id != crate::store::GOOGLE_STT_ID {
        let started = Instant::now();
        let result = ProbeResult::new(
            "UNSUPPORTED",
            "Provider Google Live kustom tidak mendukung cek provider.",
            started,
        );
        lock_or_recover(&state.probes).insert(id.clone(), result.clone());
        return Ok(result);
    }
    let snapshot = provider_snapshot(&provider);
    let model = provider.models.first().cloned().unwrap_or_else(|| {
        if provider.is_stt() {
            "whisper-1".to_string()
        } else {
            String::new()
        }
    });
    let result = probe_provider(kind, &provider.role, &base, &key, &model).await;
    // Drop the result when the provider changed while the probe was in flight
    // (keys/base/models edited or provider removed): a stale OK must never be
    // reinserted after clear_probes.
    let unchanged = lock_or_recover(&state.providers)
        .list
        .iter()
        .find(|p| p.id == id)
        .is_some_and(|p| provider_snapshot(p) == snapshot);
    if !unchanged {
        return Ok(result);
    }
    lock_or_recover(&state.probes).insert(id.clone(), result.clone());
    let mut changed_tier = false;
    if let Some(tier) = result.tier.as_deref() {
        let mut hints = lock_or_recover(&state.tier_hints);
        if hints.get(&provider.prefix).map(String::as_str) != Some(tier) {
            hints.insert(provider.prefix.clone(), tier.to_string());
            changed_tier = true;
        }
    }
    if changed_tier {
        let guard = lock_or_recover(&state.running);
        let status = build_status_peek(state, guard.as_ref());
        if let Some(run) = guard.as_ref() {
            apply_prefix_limits_for(&run.server.deps.ring, &status.providers, &provider.prefix);
        }
        drop(guard);
        let providers = serde_json::to_value(&status.providers)
            .ok()
            .and_then(|v| v.as_array().cloned())
            .unwrap_or_default();
        emit_ui(app, UiEvent::Providers { providers });
    }
    Ok(result)
}

/// Probe one model of a provider live (one minimal request) and remember the
/// outcome so the manage-models list can show its status. Shares the provider
/// key selection with `probe_provider_impl`.
pub async fn probe_provider_model_impl(
    state: &Arc<AppState>,
    app: &AppHandle,
    id: String,
    model: String,
) -> Result<ProbeResult, String> {
    let provider = {
        let list = lock_or_recover(&state.providers);
        list.list.iter().find(|p| p.id == id).cloned()
    };
    let Some(provider) = provider else {
        return Err("NOT_FOUND".into());
    };
    if !provider.models.iter().any(|m| m == &model) {
        return Err("NOT_FOUND".into());
    }
    let key = provider
        .keys
        .first()
        .cloned()
        .or_else(|| {
            if provider.id == GOOGLE_AI_ID || provider.id == GOOGLE_STT_ID {
                state.env_keys.first().cloned()
            } else {
                None
            }
        })
        .unwrap_or_default();
    let kind = probe_kind(&provider);
    let snapshot = provider_snapshot(&provider);
    let base = provider.base_url_effective();
    let google_live_base = if provider.id == crate::store::GOOGLE_STT_ID {
        crate::store::GOOGLE_AI_BASE
    } else {
        ""
    };
    let result = sela_connector::probe::probe_model(
        kind,
        &provider.role,
        &base,
        &key,
        &model,
        google_live_base,
    )
    .await;
    let unchanged = lock_or_recover(&state.providers)
        .list
        .iter()
        .find(|p| p.id == id)
        .is_some_and(|p| provider_snapshot(p) == snapshot);
    if !unchanged {
        return Ok(result);
    }
    lock_or_recover(&state.model_probes).insert(format!("{id}\0{model}"), result.clone());
    let guard = lock_or_recover(&state.running);
    let status = build_status_peek(state, guard.as_ref());
    drop(guard);
    let providers = serde_json::to_value(&status.providers)
        .ok()
        .and_then(|v| v.as_array().cloned())
        .unwrap_or_default();
    emit_ui(app, UiEvent::Providers { providers });
    Ok(result)
}

/// Validate and normalise a model name typed into the manage-models popup.
/// Trims, rejects empty/over-long names and strips control characters.
fn clean_provider_model(raw: &str) -> Result<String, String> {
    let model: String = raw.trim().chars().filter(|c| !c.is_control()).collect();
    if model.is_empty() || model.len() > 120 || model.chars().any(char::is_whitespace) {
        return Err("MODEL_INVALID".into());
    }
    Ok(model)
}

fn add_provider_model_in(next: &mut Providers, id: &str, model: &str) -> Result<(), String> {
    let model = clean_provider_model(model)?;
    let Some(slot) = next.find_mut(id) else {
        return Err("NOT_FOUND".into());
    };
    if slot.models.iter().any(|m| m == &model) {
        return Err("MODEL_EXISTS".into());
    }
    if slot.models.len() >= crate::store::MAX_MODELS_PER_PROVIDER {
        return Err("MODEL_LIMIT".into());
    }
    slot.models.push(model);
    next.ensure_builtin();
    Ok(())
}

fn remove_provider_model_in(next: &mut Providers, id: &str, model: &str) -> Result<(), String> {
    let Some(slot) = next.find_mut(id) else {
        return Err("NOT_FOUND".into());
    };
    let Some(pos) = slot.models.iter().position(|m| m == model) else {
        return Err("NOT_FOUND".into());
    };
    if slot.models.len() <= 1 {
        return Err("MODEL_LAST".into());
    }
    slot.models.remove(pos);
    let role = slot.role.clone();
    let list = if role == "stt" {
        &mut next.stt_models
    } else {
        &mut next.ai_models
    };
    list.retain(|r| !(r.provider == id && r.model == model));
    next.ensure_builtin();
    Ok(())
}

/// Add one model to a provider (built-in or custom) and keep the rotation
/// untouched: new models start as available until enabled from the Model page.
pub async fn add_provider_model_impl(
    state: &Arc<AppState>,
    app: &AppHandle,
    id: String,
    model: String,
) -> Result<AppStatus, String> {
    let _op = state.op.lock().await;
    let mut next = lock_or_recover(&state.providers).clone();
    add_provider_model_in(&mut next, &id, &model)?;
    persist_providers(state, app, next)?;
    restart_if_running(state, app).await?;
    let guard = lock_or_recover(&state.running);
    Ok(build_status(state, guard.as_ref()))
}

/// Remove one model from a provider. The last model cannot be removed (a
/// provider must keep at least one model); removed models also leave the
/// active rotation.
pub async fn remove_provider_model_impl(
    state: &Arc<AppState>,
    app: &AppHandle,
    id: String,
    model: String,
) -> Result<AppStatus, String> {
    let _op = state.op.lock().await;
    let mut next = lock_or_recover(&state.providers).clone();
    remove_provider_model_in(&mut next, &id, &model)?;
    persist_providers(state, app, next)?;
    lock_or_recover(&state.model_probes).remove(&format!("{id}\0{model}"));
    restart_if_running(state, app).await?;
    let guard = lock_or_recover(&state.running);
    Ok(build_status(state, guard.as_ref()))
}

pub async fn remove_provider_key_impl(
    state: &Arc<AppState>,
    app: &AppHandle,
    id: String,
    index: usize,
    _which: String,
) -> Result<AppStatus, String> {
    if index == 0 {
        return Err("NOT_FOUND".into());
    }
    let _op = state.op.lock().await;
    let mut next = lock_or_recover(&state.providers).clone();
    let env: HashSet<String> = state.env_keys.iter().cloned().collect();
    // Built-in Google keys are managed through `add_keys`/`remove_key` (the
    // legacy Google key view); built-in DeepSeek and custom providers remove
    // in place. Anything else builtin stays protected.
    if id == GOOGLE_AI_ID || id == GOOGLE_STT_ID {
        return Err("PROVIDER_BUILTIN".into());
    }
    let Some(provider) = next.find_mut(&id) else {
        return Err("NOT_FOUND".into());
    };
    if index > provider.keys.len() {
        return Err("NOT_FOUND".into());
    }
    if env.contains(&provider.keys[index - 1]) {
        return Err("KEY_DARI_ENV".into());
    }
    provider.keys.remove(index - 1);
    persist_providers(state, app, next)?;
    clear_probes(state, &id);
    restart_if_running(state, app).await?;
    let guard = lock_or_recover(&state.running);
    Ok(build_status(state, guard.as_ref()))
}

pub async fn reset_stats_impl(state: &Arc<AppState>, app: &AppHandle) -> Result<(), String> {
    let _op = state.op.lock().await;
    let guard = lock_or_recover(&state.running);
    if let Some(run) = guard.as_ref() {
        run.server.deps.metrics.reset();
        let snap = run.server.deps.metrics.snapshot();
        drop(guard);
        emit_ui(
            app,
            UiEvent::Metrics {
                requests: snap.requests,
                quota: snap.quota,
                latency_p50_ms: snap.latency_p50_ms,
                queued: snap.queued,
                dropped: snap.dropped,
            },
        );
    }
    Ok(())
}

pub async fn save_settings_impl(
    state: &Arc<AppState>,
    app: &AppHandle,
    settings: Settings,
) -> Result<AppStatus, String> {
    let _op = state.op.lock().await;
    let clean = settings.sanitised();
    let prev = lock_or_recover(&state.settings).clone();
    if clean.autostart {
        app.autolaunch().enable().map_err(|e| {
            tracing::warn!(%e, "autostart enable failed");
            "AUTOSTART_ENABLE".to_string()
        })?;
    } else {
        app.autolaunch().disable().map_err(|e| {
            tracing::warn!(%e, "autostart disable failed");
            "AUTOSTART_DISABLE".to_string()
        })?;
    }
    if let Err(err) = save_settings(&clean) {
        if prev.autostart {
            let _ = app.autolaunch().enable();
        } else {
            let _ = app.autolaunch().disable();
        }
        return Err(err);
    }
    let language = clean.ui_language.clone();
    *lock_or_recover(&state.settings) = clean;
    if let Err(err) = crate::refresh_tray_menu_with(state, &language) {
        tracing::warn!(%err, "tray language refresh failed");
        state.push_notice("TRAY_GAGAL");
    }
    let guard = lock_or_recover(&state.running);
    Ok(build_status(state, guard.as_ref()))
}

/// Returns the error and the wanted flag so the caller can queue a startup notice.
pub fn reconcile_autostart<R: Runtime>(
    app: &AppHandle<R>,
) -> Result<(), (tauri_plugin_autostart::Error, bool)> {
    // Read the settings file directly: a missing or corrupt file must not be
    // treated as "autostart=false" and silently disable a previously enabled
    // autostart entry. Only an explicit saved preference is reconciled.
    let Some(prefs) = crate::store::load_settings_existing() else {
        return Ok(());
    };
    let wanted = prefs.autostart;
    let result = if wanted {
        app.autolaunch().enable()
    } else {
        app.autolaunch().disable()
    };
    result.map_err(|err| (err, wanted))
}

pub fn show_main<R: Runtime>(app: &AppHandle<R>) {
    // unhide the app after Cmd+H on macOS
    #[cfg(target_os = "macos")]
    let _ = app.show();
    // Run show/unminimize/focus in one main-thread closure (ordered flags)
    let app = app.clone();
    let _ = app.clone().run_on_main_thread(move || {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.show();
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    });
}

pub fn shutdown_now(state: &Arc<AppState>) {
    let taken = lock_or_recover(&state.running).take();
    if let Some(run) = taken {
        run.cancel.cancel();
        run.server.shutdown();
        run.event_task.abort();
    }
    // End the open session row now instead of leaving ended_at NULL until the
    // next startup repair.
    let mut live = lock_or_recover(&state.live);
    let _ = state.history.close_live_session(&mut live);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::GOOGLE_STT_MODEL;

    #[test]
    fn extension_version_comes_from_manifest() {
        assert_eq!(extension_version(), "0.0.2");
    }

    #[test]
    fn native_language_override_follows_system_preference() {
        assert_eq!(crate::i18n::resolve_with("system", Some("id")), "id");
        assert_eq!(crate::i18n::resolve_with("system", Some("en")), "en");
        assert_eq!(crate::i18n::resolve_with("en", Some("id")), "en");
        assert_eq!(crate::i18n::resolve_with("id", Some("en")), "id");
        assert_eq!(
            crate::i18n::tray_labels_with("system", Some("id")).0,
            "Tampilkan Sela"
        );
        assert_eq!(
            crate::i18n::notification_body_with("system", Some("en"), "AUTH"),
            "API key rejected. Check your provider key again."
        );
    }

    fn custom_ai() -> Provider {
        Provider {
            id: "p-abc123".into(),
            prefix: "openai".into(),
            name: "My Gateway".into(),
            role: "ai".into(),
            format: "openai".into(),
            base_url: "https://gateway.example/v1".into(),
            keys: vec!["sk-test-aaaa1111".into()],
            models: vec!["gpt-4o-mini".into()],
        }
    }
    fn custom_stt() -> Provider {
        Provider {
            id: "p-def456".into(),
            prefix: "whisper".into(),
            name: "My Audio".into(),
            role: "stt".into(),
            format: "openai".into(),
            base_url: "https://audio.example/v1".into(),
            keys: vec!["sk-stt-bbbb2222".into()],
            models: vec!["whisper-1".into()],
        }
    }
    #[test]
    fn prefix_is_unique_per_role_so_ai_and_stt_may_share_a_vendor_slug() {
        let mut next = Providers::default();
        next.ensure_builtin();
        // Built-in google/deepseek/deepgram occupy their role's slug...
        assert_eq!(
            validate_prefix(&next, "", "ai", "google"),
            Err("PROVIDER_PREFIX_TAKEN".into())
        );
        assert_eq!(
            validate_prefix(&next, "", "stt", "deepgram"),
            Err("PROVIDER_PREFIX_TAKEN".into())
        );
        // Builtins cover BOTH roles for google (google + google-stt) and deepseek
        // (deepseek + deepseek-stt); deepgram is STT-only.
        assert_eq!(
            validate_prefix(&next, "", "stt", "google"),
            Err("PROVIDER_PREFIX_TAKEN".into())
        );
        assert_eq!(
            validate_prefix(&next, "", "stt", "deepseek"),
            Err("PROVIDER_PREFIX_TAKEN".into())
        );
        assert_eq!(validate_prefix(&next, "", "ai", "deepgram"), Ok(()));
        assert_eq!(validate_prefix(&next, "", "ai", "openai"), Ok(()));
        // Same role collides with a custom provider; a different role does not.
        let mut with_custom = next.clone();
        with_custom.list.push(custom_ai());
        assert_eq!(
            validate_prefix(&with_custom, "", "ai", "openai"),
            Err("PROVIDER_PREFIX_TAKEN".into())
        );
        assert_eq!(validate_prefix(&with_custom, "", "stt", "openai"), Ok(()));
        // Editing in place never collides with itself.
        assert_eq!(
            validate_prefix(&with_custom, "p-abc123", "ai", "openai"),
            Ok(())
        );
        assert_eq!(
            validate_prefix(&next, "", "ai", "Bad Slug"),
            Err("PROVIDER_PREFIX".into())
        );
    }

    fn rotation() -> Providers {
        let mut p = Providers {
            list: vec![
                Provider::google_ai(vec!["gk-aaaa1111".into()]),
                Provider::google_stt(vec!["gk-aaaa1111".into()]),
                custom_ai(),
                custom_stt(),
            ],
            ai_models: vec![
                ModelRef {
                    provider: "p-abc123".into(),
                    model: "gpt-4o-mini".into(),
                },
                ModelRef {
                    provider: GOOGLE_AI_ID.into(),
                    model: "gemini-3.5-flash-lite".into(),
                },
            ],
            stt_models: vec![
                ModelRef {
                    provider: "p-def456".into(),
                    model: "whisper-1".into(),
                },
                ModelRef {
                    provider: crate::store::GOOGLE_STT_ID.into(),
                    model: GOOGLE_STT_MODEL.into(),
                },
            ],
        };
        p.ensure_builtin();
        p
    }

    #[test]
    fn ring_ids_are_role_namespaced() {
        assert_eq!(
            ring_id(&custom_ai(), "gpt-4o-mini"),
            "ai/openai/gpt-4o-mini"
        );
        assert_eq!(ring_id(&custom_stt(), "whisper-1"), "stt/whisper/whisper-1");
        let g = Provider::google_ai(vec![]);
        assert_eq!(
            ring_id(&g, "gemini-3.5-flash-lite"),
            "ai/google/gemini-3.5-flash-lite"
        );
        let gs = Provider::google_stt(vec![]);
        assert_eq!(
            ring_id(&gs, GOOGLE_STT_MODEL),
            format!("stt/google/{GOOGLE_STT_MODEL}")
        );
    }

    #[test]
    fn targets_and_stt_backends_follow_the_rotation_order() {
        let p = rotation();
        let targets = ai_targets(&p);
        assert_eq!(
            targets.len(),
            2,
            "AI rotation = custom first, Google fallback"
        );
        assert_eq!(targets[0].model, "gpt-4o-mini");
        assert_eq!(targets[0].format, AiFormat::OpenAi);
        assert_eq!(targets[0].ring_id, "ai/openai/gpt-4o-mini");
        assert_eq!(targets[1].model, "gemini-3.5-flash-lite");
        assert_eq!(targets[1].format, AiFormat::Google);
        let http: Arc<dyn sela_connector::text::RestClient> = Arc::new(ReqwestRestClient::new());
        let stt = stt_backends(&p, &http);
        assert_eq!(
            stt.len(),
            2,
            "STT rotation = OpenAI audio first, Google Live fallback"
        );
        match &stt[0] {
            SttBackend::OpenAi { model, ring_id, .. } => {
                assert_eq!(model, "whisper-1");
                assert_eq!(ring_id, "stt/whisper/whisper-1");
            }
            other => panic!("expected OpenAI audio, got {other:?}"),
        }
        match &stt[1] {
            SttBackend::Google(ep) => assert_eq!(ep.websocket_url, crate::store::GOOGLE_LIVE_WSS),
            other => panic!("expected Google Live, got {other:?}"),
        }
    }

    #[test]
    fn build_ring_carries_each_providers_auth_mode() {
        let p = rotation();
        let ring = build_ring(&p).unwrap();
        // Custom AI (Bearer), custom STT (Bearer), google AI/STT (Google) keys.
        assert_eq!(ring.size(), 3);
        let ai = ring
            .pick_auth(
                "ai/openai/gpt-4o-mini",
                sela_connector::keys::OPEN_LIMITS,
                Some(AuthMode::Bearer),
            )
            .unwrap();
        assert_eq!(ai.auth, AuthMode::Bearer);
        let g = ring
            .pick_auth(
                "ai/google/gemini-3.5-flash-lite",
                sela_connector::keys::REST_LIMITS,
                Some(AuthMode::Google),
            )
            .unwrap();
        assert_eq!(g.auth, AuthMode::Google);
        let stt = ring
            .pick_auth(
                "stt/whisper/whisper-1",
                sela_connector::keys::OPEN_LIMITS,
                Some(AuthMode::Bearer),
            )
            .unwrap();
        assert_eq!(stt.auth, AuthMode::Bearer);
        // Scoped keys: a Google key is never handed to another provider's
        // endpoint id (the whisper STT scope owns its own Bearer key only).
        assert!(
            ring.pick_auth(
                "stt/whisper/whisper-1",
                sela_connector::keys::OPEN_LIMITS,
                Some(AuthMode::Google)
            )
            .is_none(),
            "a google key must not serve a whisper-scoped model"
        );
        assert!(
            ring.pick_auth(
                "stt/google/live",
                sela_connector::keys::SPEECH_LIMITS,
                Some(AuthMode::Google)
            )
            .is_some(),
            "google keys remain eligible for google-scoped endpoints"
        );
        assert!(
            ring.pick_auth(
                "ai/openai/gpt-4o-mini",
                sela_connector::keys::OPEN_LIMITS,
                Some(AuthMode::Google)
            )
            .is_none(),
            "a google key must not serve an openai-scoped model"
        );
    }

    #[test]
    fn status_separates_ai_and_stt_models_and_lists_rotation() {
        let state = Arc::new(AppState::new());
        *state.providers.lock().unwrap() = rotation();
        let status = build_status(&state, None);
        let ai: Vec<_> = status
            .ai_models
            .iter()
            .filter(|m| m.enabled)
            .map(|m| m.id.clone())
            .collect();
        assert_eq!(
            ai,
            vec!["ai/openai/gpt-4o-mini", "ai/google/gemini-3.5-flash-lite"]
        );
        let stt: Vec<_> = status
            .stt_models
            .iter()
            .filter(|m| m.enabled)
            .map(|m| m.id.clone())
            .collect();
        assert_eq!(stt[0], "stt/whisper/whisper-1");
        assert!(stt[1].starts_with("stt/google/"));
        assert!(status.ai_models.iter().all(|m| m.role == "ai"));
        assert!(status.stt_models.iter().all(|m| m.role == "stt"));
        let custom = status
            .providers
            .iter()
            .find(|p| p.id == "p-abc123")
            .unwrap();
        assert_eq!(custom.role, "ai");
        assert_eq!(custom.active_models, vec!["gpt-4o-mini"]);
        let json = serde_json::to_string(&status.providers).unwrap();
        assert!(!json.contains("sk-test-aaaa1111"));
        assert!(!json.contains("sk-stt-bbbb2222"));
    }

    #[test]
    fn deepgram_auth_is_token_and_stt_backend_builds_its_ring_id() {
        let dg = Provider::deepgram_stt(vec!["dg-key-aaaa1111".into()]).sanitised();
        assert_eq!(auth_for(&dg), AuthMode::Token);
        // OpenAI STT still uses Bearer, Google STT Google.
        let oa = Provider {
            format: "openai".into(),
            role: "stt".into(),
            ..dg.clone()
        };
        assert_eq!(auth_for(&oa), AuthMode::Bearer);
        assert_eq!(auth_for(&Provider::google_stt(vec![])), AuthMode::Google);
        let http: Arc<dyn sela_connector::text::RestClient> = Arc::new(ReqwestRestClient::new());
        let mut p = Providers::default();
        p.list.push(dg);
        p.stt_models.push(ModelRef {
            provider: crate::store::DEEPGRAM_STT_ID.into(),
            model: crate::store::DEEPGRAM_STT_MODEL.into(),
        });
        let list = stt_backends(&p, &http);
        let found = list.iter().find_map(|b| match b {
            SttBackend::Deepgram {
                base_url,
                model,
                ring_id,
                ..
            } => Some((base_url.clone(), model.clone(), ring_id.clone())),
            _ => None,
        });
        let (base, model, id) = found.expect("deepgram backend built from rotation");
        assert_eq!(base, "https://api.deepgram.com");
        assert_eq!(model, "nova-3");
        assert_eq!(id, "stt/deepgram/nova-3");
        // The key ring must carry the token auth for the Deepgram provider.
        let ring = build_ring(&p).unwrap();
        assert_eq!(
            ring.size(),
            1,
            "only the deepgram key is in the rotation ring"
        );
    }
    #[test]
    fn add_and_remove_provider_model_rules() {
        let mut p = rotation();
        // Custom AI provider: add, duplicate, invalid, remove.
        assert_eq!(
            "MODEL_EXISTS",
            add_provider_model_in(&mut p, "p-abc123", "gpt-4o-mini").unwrap_err()
        );
        add_provider_model_in(&mut p, "p-abc123", "  gpt-5  ").unwrap();
        let custom = p.list.iter().find(|x| x.id == "p-abc123").unwrap();
        assert_eq!(custom.models, vec!["gpt-4o-mini", "gpt-5"]);
        assert_eq!(
            "MODEL_INVALID",
            add_provider_model_in(&mut p, "p-abc123", "   ").unwrap_err()
        );
        assert_eq!(
            "MODEL_INVALID",
            add_provider_model_in(&mut p, "p-abc123", "a b").unwrap_err()
        );
        let too_long = "x".repeat(121);
        assert_eq!(
            "MODEL_INVALID",
            add_provider_model_in(&mut p, "p-abc123", &too_long).unwrap_err()
        );
        assert_eq!(
            "NOT_FOUND",
            add_provider_model_in(&mut p, "missing", "m").unwrap_err()
        );
        // Builtin AI provider: add keeps the default rotation models, remove leaves the rotation.
        add_provider_model_in(&mut p, GOOGLE_AI_ID, "gemini-custom").unwrap();
        let google = p.list.iter().find(|x| x.id == GOOGLE_AI_ID).unwrap();
        assert!(google.models.contains(&"gemini-custom".to_string()));
        assert!(google.models.contains(&"gemini-3.5-flash-lite".to_string()));
        remove_provider_model_in(&mut p, GOOGLE_AI_ID, "gemini-3.5-flash-lite").unwrap();
        let google = p.list.iter().find(|x| x.id == GOOGLE_AI_ID).unwrap();
        assert!(!google.models.contains(&"gemini-3.5-flash-lite".to_string()));
        assert!(google.models.contains(&"gemini-custom".to_string()));
        assert!(
            !p.ai_models
                .iter()
                .any(|r| r.provider == GOOGLE_AI_ID && r.model == "gemini-3.5-flash-lite"),
            "removed model leaves the active rotation"
        );
        // STT builtin custom model roundtrip; STT rotation entry removed.
        add_provider_model_in(&mut p, GOOGLE_STT_ID, "gemini-live-custom").unwrap();
        remove_provider_model_in(&mut p, GOOGLE_STT_ID, GOOGLE_STT_MODEL).unwrap();
        let stt = p.list.iter().find(|x| x.id == GOOGLE_STT_ID).unwrap();
        assert_eq!(stt.models, vec!["gemini-live-custom"]);
        assert!(p
            .stt_models
            .iter()
            .all(|r| r.model != GOOGLE_STT_MODEL || r.provider != GOOGLE_STT_ID));
        // ensure_builtin (called at the end) must not resurrect the removed model.
        assert!(
            p.list
                .iter()
                .find(|x| x.id == GOOGLE_STT_ID)
                .unwrap()
                .models
                == vec!["gemini-live-custom"]
        );
        // Last model cannot be removed.
        let mut single = Providers {
            list: vec![Provider::deepgram_stt(vec!["dg-key-aaaa1111".into()])],
            ai_models: vec![],
            stt_models: vec![],
        };
        single.ensure_builtin();
        let dg = single
            .list
            .iter()
            .find(|x| x.id == crate::store::DEEPGRAM_STT_ID)
            .unwrap();
        assert_eq!(dg.models, vec![crate::store::DEEPGRAM_STT_MODEL]);
        assert_eq!(
            "MODEL_LAST",
            remove_provider_model_in(
                &mut single,
                crate::store::DEEPGRAM_STT_ID,
                crate::store::DEEPGRAM_STT_MODEL
            )
            .unwrap_err()
        );
        // Model count is capped.
        let mut many = Providers::default();
        many.list.push(custom_ai());
        many.ensure_builtin();
        for i in 0..crate::store::MAX_MODELS_PER_PROVIDER {
            let _ = add_provider_model_in(&mut many, "p-abc123", &format!("extra-{i}"));
        }
        assert_eq!(
            "MODEL_LIMIT",
            add_provider_model_in(&mut many, "p-abc123", "over-cap").unwrap_err()
        );
        // Persisted rotation survives a sanitise+ensure roundtrip with custom builtin models.
        let mut round = p.clone();
        round.ensure_builtin();
        let google = round.list.iter().find(|x| x.id == GOOGLE_AI_ID).unwrap();
        assert!(google.models.contains(&"gemini-custom".to_string()));
        assert!(!google.models.contains(&"gemini-3.5-flash-lite".to_string()));
    }

    #[test]
    fn model_probes_map_into_provider_status_for_ai_and_stt_models() {
        let state = Arc::new(AppState::new());
        // Both AI and STT providers carry per-model probe outcomes the same way.
        {
            let mut list = state.providers.lock().unwrap();
            list.list.push(custom_ai());
            list.ensure_builtin();
        }
        {
            let mut mp = state.model_probes.lock().unwrap();
            for (id, model, code) in [
                (GOOGLE_AI_ID, "gemini-3.5-flash-lite", "OK"),
                (GOOGLE_AI_ID, "gemini-3.1-flash-lite", "MODEL"),
                (GOOGLE_STT_ID, "gemini-transcribe-live-1", "OK"),
                ("p-abc123", "gpt-4o-mini", "AUTH"),
            ] {
                mp.insert(
                    format!("{id}\0{model}"),
                    ProbeResult {
                        code: code.into(),
                        ok: code == "OK",
                        detail: String::new(),
                        tier: None,
                        latency_ms: 1,
                    },
                );
            }
        }
        let status = build_status_peek(&state, None);
        let find = |id: &str| {
            status
                .providers
                .iter()
                .find(|p| p.id == id)
                .unwrap()
                .model_probes
                .clone()
        };
        let ai = find(GOOGLE_AI_ID);
        assert_eq!(
            ai.get("gemini-3.5-flash-lite").map(String::as_str),
            Some("OK")
        );
        assert_eq!(
            ai.get("gemini-3.1-flash-lite").map(String::as_str),
            Some("MODEL")
        );
        assert!(
            !ai.contains_key("gemini-3.8-flash"),
            "unchecked models stay absent"
        );
        // STT provider reports its model probes exactly like the AI provider.
        assert_eq!(
            find(GOOGLE_STT_ID)
                .get("gemini-transcribe-live-1")
                .map(String::as_str),
            Some("OK")
        );
        assert_eq!(
            find("p-abc123").get("gpt-4o-mini").map(String::as_str),
            Some("AUTH")
        );
    }

    #[test]
    fn provider_tier_marks_google_free_or_payg_and_custom_payg_only() {
        let hints = HashMap::new();
        let g = Provider::google_ai(vec![]);
        assert_eq!(provider_tier(&g, &hints), ("free".into(), 10, 500));
        let gs = Provider::google_stt(vec![]);
        assert_eq!(provider_tier(&gs, &hints), ("free".into(), 30, 300));
        let mut paid = HashMap::new();
        paid.insert("google".to_string(), "payg".to_string());
        assert_eq!(provider_tier(&g, &paid), ("payg".into(), 4_000, 150_000));
        assert_eq!(provider_tier(&gs, &paid), ("payg".into(), 150, 1_500));
        // Builtin non-Google providers are Pay As You Go; DeepSeek/Deepgram
        // rely on concurrency rather than an RPM ceiling.
        let ds = Provider::deepseek_ai(vec![]);
        assert_eq!(provider_tier(&ds, &hints), ("payg".into(), 0, 0));
        let dg = Provider::deepgram_stt(vec![]);
        assert_eq!(provider_tier(&dg, &hints), ("payg".into(), 0, 0));
        // Custom providers are always "custom" (Pay As You Go, limits unknown),
        // even when they speak the Google wire format with the default base.
        let custom = Provider {
            id: "p-1".into(),
            prefix: "my-gw".into(),
            name: "My GW".into(),
            role: "ai".into(),
            format: "google".into(),
            base_url: crate::store::GOOGLE_AI_BASE.into(),
            keys: vec!["k-aaaa1111".into()],
            models: vec!["gemini-3.5-flash-lite".into()],
        };
        assert_eq!(provider_tier(&custom, &hints), ("custom".into(), 0, 0));
    }

    #[test]
    fn build_status_carries_tier_limits_and_custom_base_flags() {
        let state = Arc::new(AppState::new());
        *state.providers.lock().unwrap() = rotation();
        state
            .tier_hints
            .lock()
            .unwrap()
            .insert("google".into(), "payg".into());
        let status = build_status(&state, None);
        let google = status
            .providers
            .iter()
            .find(|p| p.id == GOOGLE_AI_ID)
            .unwrap();
        assert_eq!(google.tier, "payg");
        assert_eq!(google.limit_rpm, 4_000);
        assert_eq!(google.limit_rpd, 150_000);
        assert!(!google.custom_base);
        let custom = status
            .providers
            .iter()
            .find(|p| p.id == "p-abc123")
            .unwrap();
        assert_eq!(custom.tier, "custom");
        assert_eq!(custom.limit_rpm, 0);
        assert!(custom.custom_base);
    }

    #[test]
    fn stored_google_key_count_excludes_env_keys_for_the_cap() {
        let env: Vec<String> = (0..MAX_KEYS).map(|i| format!("env-{i}")).collect();
        let mut keys = env.clone();
        assert_eq!(stored_google_key_count(&keys, &env), 0);
        keys.push("stored-1".into());
        keys.push("stored-2".into());
        assert_eq!(stored_google_key_count(&keys, &env), 2);
        assert!(stored_google_key_count(&keys, &env) < MAX_KEYS);
    }

    #[test]
    fn stale_ok_probe_is_ignored_when_provider_has_no_key() {
        let state = Arc::new(AppState::new());
        {
            let mut list = lock_or_recover(&state.providers);
            list.list.push(custom_ai());
            list.ensure_builtin();
            // Empty the custom provider's key, keep a stale OK probe.
            let custom = list.list.iter_mut().find(|p| p.id == "p-abc123").unwrap();
            custom.keys.clear();
        }
        lock_or_recover(&state.probes).insert(
            "p-abc123".into(),
            ProbeResult {
                code: "OK".into(),
                ok: true,
                detail: "ok".into(),
                tier: None,
                latency_ms: 1,
            },
        );
        let status = build_status_peek(&state, None);
        let custom = status
            .providers
            .iter()
            .find(|p| p.id == "p-abc123")
            .unwrap();
        assert_ne!(custom.key_status, "ok", "stale probe must not report ok");
        assert_eq!(custom.key_status, "none");
        assert_eq!(custom.probe_code, "");
    }

    #[test]
    fn clear_probes_drops_provider_and_model_probe_entries() {
        let state = Arc::new(AppState::new());
        let probe = ProbeResult {
            code: "OK".into(),
            ok: true,
            detail: String::new(),
            tier: None,
            latency_ms: 1,
        };
        lock_or_recover(&state.probes).insert("p-abc123".into(), probe.clone());
        {
            let mut mp = lock_or_recover(&state.model_probes);
            mp.insert("p-abc123\0gpt-4o-mini".into(), probe.clone());
            mp.insert("p-other\0gpt-4o-mini".into(), probe);
        }
        clear_probes(&state, "p-abc123");
        assert!(!lock_or_recover(&state.probes).contains_key("p-abc123"));
        let mp = lock_or_recover(&state.model_probes);
        assert!(!mp.contains_key("p-abc123\0gpt-4o-mini"));
        assert!(mp.contains_key("p-other\0gpt-4o-mini"));
    }

    #[test]
    fn validate_prefix_rejects_invalid_and_empty_slugs() {
        let next = Providers::default();
        assert_eq!(
            validate_prefix(&next, "", "ai", ""),
            Err("PROVIDER_PREFIX".into())
        );
        assert_eq!(
            validate_prefix(&next, "", "ai", "Bad Slug"),
            Err("PROVIDER_PREFIX".into())
        );
        assert_eq!(
            validate_prefix(&next, "", "stt", "-dash"),
            Err("PROVIDER_PREFIX".into())
        );
        assert_eq!(
            validate_prefix(&next, "", "stt", &"a".repeat(25)),
            Err("PROVIDER_PREFIX".into())
        );
        assert_eq!(validate_prefix(&next, "", "ai", "custom-1"), Ok(()));
    }
}
