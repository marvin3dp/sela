use directories::ProjectDirs;
use sela_connector::keys::{parse_keys, MAX_KEYS};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

const KEYCHAIN_SERVICE: &str = "app.sela.desktop";
const KEYCHAIN_ACCOUNT: &str = "gemini-keys";
const KEYCHAIN_PROVIDER_KEYS: &str = "provider-keys";
/// Tests always use the 0600 file fallback: on a real desktop the OS keychain
/// works, and a test must never write keys into the user's own keychain (or
/// depend on their keychain state). Linux headless already behaves this way.
fn keychain_provider_entry() -> Option<keyring::Entry> {
    #[cfg(test)]
    {
        let _ = KEYCHAIN_PROVIDER_KEYS;
        None
    }
    #[cfg(not(test))]
    {
        keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_PROVIDER_KEYS).ok()
    }
}
const MAX_KEY_FILE_BYTES: u64 = 64 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Settings {
    pub theme: String,
    pub motion: String,
    pub notifications: bool,
    pub autostart: bool,
    pub minimize_to_tray: bool,
    pub onboarding_done: bool,
    pub sidebar_open: bool,
    pub ui_language: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: "auto".into(),
            motion: "full".into(),
            notifications: true,
            autostart: false,
            minimize_to_tray: true,
            onboarding_done: false,
            sidebar_open: true,
            ui_language: "system".into(),
        }
    }
}

impl Settings {
    pub fn sanitised(mut self) -> Self {
        if !matches!(self.theme.as_str(), "auto" | "dark" | "light") {
            self.theme = "auto".into();
        }
        if !matches!(self.motion.as_str(), "full" | "reduced") {
            self.motion = "full".into();
        }
        if !matches!(self.ui_language.as_str(), "system" | "id" | "en") {
            self.ui_language = "system".into();
        }
        self
    }
}

pub fn config_dir() -> PathBuf {
    if let Some(dirs) = ProjectDirs::from("app", "Sela", "Sela") {
        return dirs.config_dir().to_path_buf();
    }
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_else(|_| ".".into());
    PathBuf::from(home).join(".config").join("sela-desktop")
}

fn keys_file() -> PathBuf {
    config_dir().join("keys")
}

fn provider_keys_file(dir: &Path) -> PathBuf {
    dir.join("provider-keys.json")
}

fn normalise_provider_keys(m: BTreeMap<String, Vec<String>>) -> BTreeMap<String, Vec<String>> {
    m.into_iter()
        .map(|(id, keys)| (id, clean_keys(keys)))
        .filter(|(_, keys)| !keys.is_empty())
        .collect()
}

/// Per-provider keys (`{ provider_id: [key, ...] }`) live outside
/// providers.json: 0600 file first, OS keychain when the file is absent (the
/// same precedence the legacy Google key store uses). `None` means no store exists.
fn read_provider_keys(dir: &Path) -> Option<BTreeMap<String, Vec<String>>> {
    let path = provider_keys_file(dir);
    if path.exists() {
        // Read raw bytes so a non-UTF-8 (corrupt) file is backed up too.
        match fs::read(&path) {
            Ok(bytes) if (bytes.len() as u64) <= 256 * 1024 => {
                if let Ok(m) = serde_json::from_slice::<BTreeMap<String, Vec<String>>>(&bytes) {
                    record_key_store_kind(KeyStoreKind::File);
                    return Some(normalise_provider_keys(m));
                }
            }
            _ => {}
        }
        // Corrupt/oversized file: keep it aside and fall through to the
        // keychain so keys are not silently lost.
        backup_corrupt_provider_keys(dir);
    }
    if let Some(entry) = keychain_provider_entry() {
        if let Ok(secret) = entry.get_password() {
            record_key_store_kind(KeyStoreKind::Keychain);
            if secret.len() as u64 <= 256 * 1024 {
                if let Ok(m) = serde_json::from_str::<BTreeMap<String, Vec<String>>>(&secret) {
                    return Some(normalise_provider_keys(m));
                }
            }
            return Some(BTreeMap::new());
        }
    }
    None
}

/// Where the provider key map was persisted last: the OS keychain first, or
/// the 0600 file when the keychain (e.g. headless Linux without Secret
/// Service) is unavailable.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum KeyStoreKind {
    #[default]
    Unknown,
    Keychain,
    File,
    None,
}

/// Persist the provider key map: OS keychain first, 0600 file as fallback.
/// On keychain success any plaintext file copy is removed. Returns where the
/// map was stored.
fn store_provider_keys(
    dir: &Path,
    map: &BTreeMap<String, Vec<String>>,
) -> Result<KeyStoreKind, String> {
    if map.is_empty() {
        if let Some(entry) = keychain_provider_entry() {
            let _ = entry.delete_credential();
        }
        return match fs::remove_file(provider_keys_file(dir)) {
            Ok(()) => Ok(KeyStoreKind::None),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(KeyStoreKind::None),
            Err(_) => Err("KEY_STORE_DELETE".into()),
        };
    }
    let raw_keys = serde_json::to_vec(map).map_err(|_| "KEY_STORE_WRITE".to_string())?;
    if raw_keys.len() as u64 > 256 * 1024 {
        return Err("KEY_LIMIT".into());
    }
    let secret = String::from_utf8(raw_keys.clone()).map_err(|_| "KEY_STORE_WRITE".to_string())?;
    if let Some(entry) = keychain_provider_entry() {
        if entry.set_password(&secret).is_ok() {
            // Keychain is the store of record: drop any plaintext file copy.
            match fs::remove_file(provider_keys_file(dir)) {
                Ok(()) => {}
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                Err(_) => {}
            }
            return Ok(KeyStoreKind::Keychain);
        }
    }
    atomic_write(&provider_keys_file(dir), &raw_keys, 0o600)
        .map_err(|_| "KEY_STORE_WRITE".to_string())?;
    Ok(KeyStoreKind::File)
}

/// Persist every provider's keys outside providers.json (env-only keys are
/// skipped) and write providers.json without key material.
pub fn save_providers(providers: &Providers, env: &[String]) -> Result<(), String> {
    save_providers_in(&config_dir(), providers, env)
}

fn save_providers_in(dir: &Path, providers: &Providers, env: &[String]) -> Result<(), String> {
    let mut map: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for p in &providers.list {
        let stored: Vec<String> = p
            .keys
            .iter()
            .filter(|k| !env.contains(*k))
            .cloned()
            .collect();
        if !stored.is_empty() {
            map.insert(p.id.clone(), stored);
        }
    }
    // Serialize and validate BOTH payloads before writing anything, so a
    // failure leaves the on-disk pair consistent.
    let raw = serde_json::to_vec_pretty(providers).map_err(|_| "PROVIDER_WRITE".to_string())?;
    if raw.len() > 512 * 1024 {
        return Err("PROVIDER_WRITE".into());
    }
    // providers.json first: if this fails nothing changed on disk.
    atomic_write(&dir.join("providers.json"), &raw, 0o600)
        .map_err(|_| "PROVIDER_WRITE".to_string())?;
    // Keychain first, 0600 file fallback (store_provider_keys validates the
    // payload size before writing).
    let kind = store_provider_keys(dir, &map)?;
    record_key_store_kind(kind);
    Ok(())
}

/// Last-known provider-key storage location (set by load/save; read by the
/// status snapshot so the UI can show "Keychain sistem" vs "Berkas 0600").
static LAST_KEY_STORE_KIND: std::sync::atomic::AtomicU8 = std::sync::atomic::AtomicU8::new(0);

fn record_key_store_kind(kind: KeyStoreKind) {
    LAST_KEY_STORE_KIND.store(
        match kind {
            KeyStoreKind::Keychain => 1,
            KeyStoreKind::File => 2,
            KeyStoreKind::None | KeyStoreKind::Unknown => 0,
        },
        std::sync::atomic::Ordering::Relaxed,
    );
}

pub fn key_store_kind() -> KeyStoreKind {
    match LAST_KEY_STORE_KIND.load(std::sync::atomic::Ordering::Relaxed) {
        1 => KeyStoreKind::Keychain,
        2 => KeyStoreKind::File,
        _ => KeyStoreKind::Unknown,
    }
}

/// True when the provider keys were persisted to the OS keychain last.
pub fn key_store_is_keychain() -> bool {
    key_store_kind() == KeyStoreKind::Keychain
}

/// Keep an unreadable/parsed-wrong providers.json aside instead of silently
/// overwriting it with defaults on the next save.
fn backup_corrupt_providers(dir: &Path) {
    backup_corrupt_file(dir, "providers.json");
}

/// Same for provider-keys.json (corrupt or oversized): rename aside so a later
/// save does not overwrite it and the corruption stays diagnosable.
fn backup_corrupt_provider_keys(dir: &Path) {
    backup_corrupt_file(dir, "provider-keys.json");
}

fn backup_corrupt_file(dir: &Path, name: &str) {
    static SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let backup = dir.join(format!(
        "{name}.corrupt-{stamp}-{}",
        SEQ.fetch_add(1, std::sync::atomic::Ordering::SeqCst)
    ));
    let _ = fs::rename(dir.join(name), backup);
}

/// Google AI Studio defaults for the built-in providers.
pub const GOOGLE_AI_ID: &str = "google";
pub const GOOGLE_STT_ID: &str = "google-stt";
pub const DEEPSEEK_AI_ID: &str = "deepseek";
pub const DEEPSEEK_STT_ID: &str = "deepseek-stt";
pub const DEEPSEEK_AI_BASE: &str = "https://api.deepseek.com";
pub const DEEPSEEK_AI_MODELS: &[&str] = &["deepseek-flash", "deepseek-v4-pro"];
pub const DEEPSEEK_STT_BASE: &str = "https://api.deepseek.com/v1";
/// DeepSeek ASR takes no model name; this label identifies it in the UI.
pub const DEEPSEEK_STT_MODEL: &str = "deepseek-asr";
pub const DEEPGRAM_STT_ID: &str = "deepgram-stt";
/// Deepgram pre-recorded listen base (`POST {base}/v1/listen`).
pub const DEEPGRAM_STT_BASE: &str = "https://api.deepgram.com";
pub const DEEPGRAM_STT_MODEL: &str = "nova-3";
pub const GOOGLE_AI_BASE: &str = "https://generativelanguage.googleapis.com/v1beta";
pub const GOOGLE_AI_MODELS: &[&str] = &[
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-3.8-flash",
];
/// Current default models for custom providers (latest generation).
pub const OPENAI_AI_MODEL: &str = "gpt-6.2-sol";
pub const ANTHROPIC_AI_MODEL: &str = "claude-sonnet-5-6";
pub const OPENAI_STT_MODEL: &str = "gpt-transcribe";
pub const GOOGLE_STT_MODEL: &str = "gemini-transcribe-live-1";
pub const GOOGLE_LIVE_WSS: &str = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";
pub const OPENAI_AI_BASE: &str = "https://api.openai.com/v1";
pub const ANTHROPIC_AI_BASE: &str = "https://api.anthropic.com/v1";
pub const OPENAI_STT_BASE: &str = "https://api.openai.com/v1";
pub const MAX_PROVIDERS: usize = 32;
pub const MAX_MODELS_PER_PROVIDER: usize = 16;

/// One provider serves exactly one role: AI (translation/compose) or STT.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default)]
pub struct Provider {
    pub id: String,
    /// Local namespace prefix so model ids from different providers never clash
    /// (e.g. `openai/gpt-4o-mini`). Unique across providers of the same role.
    pub prefix: String,
    pub name: String,
    /// "ai" | "stt"
    pub role: String,
    /// AI: "openai" | "anthropic" | "google"; STT: "google" | "openai".
    pub format: String,
    pub base_url: String,
    /// Never written to providers.json; persisted separately (keychain/0600 file).
    #[serde(skip_serializing)]
    pub keys: Vec<String>,
    /// Models this provider offers (catalogue the Models page picks from).
    pub models: Vec<String>,
}

impl Default for Provider {
    fn default() -> Self {
        Self {
            id: String::new(),
            prefix: String::new(),
            name: String::new(),
            role: "ai".into(),
            format: "openai".into(),
            base_url: OPENAI_AI_BASE.into(),
            keys: Vec::new(),
            models: Vec::new(),
        }
    }
}

impl Provider {
    pub fn google_ai(keys: Vec<String>) -> Self {
        Self {
            id: GOOGLE_AI_ID.into(),
            prefix: "google".into(),
            name: "Google AI Studio".into(),
            role: "ai".into(),
            format: "google".into(),
            base_url: GOOGLE_AI_BASE.into(),
            keys,
            models: GOOGLE_AI_MODELS.iter().map(|m| m.to_string()).collect(),
        }
    }

    pub fn google_stt(keys: Vec<String>) -> Self {
        Self {
            id: GOOGLE_STT_ID.into(),
            prefix: "google".into(),
            name: "Google AI Studio".into(),
            role: "stt".into(),
            format: "google".into(),
            base_url: GOOGLE_LIVE_WSS.into(),
            keys,
            models: vec![GOOGLE_STT_MODEL.to_string()],
        }
    }

    pub fn deepseek_ai(keys: Vec<String>) -> Self {
        Self {
            id: DEEPSEEK_AI_ID.into(),
            prefix: "deepseek".into(),
            name: "DeepSeek".into(),
            role: "ai".into(),
            format: "openai".into(),
            base_url: DEEPSEEK_AI_BASE.into(),
            keys,
            models: DEEPSEEK_AI_MODELS.iter().map(|m| m.to_string()).collect(),
        }
    }

    pub fn deepseek_stt(keys: Vec<String>) -> Self {
        Self {
            id: DEEPSEEK_STT_ID.into(),
            prefix: "deepseek".into(),
            name: "DeepSeek".into(),
            role: "stt".into(),
            format: "deepseek".into(),
            base_url: DEEPSEEK_STT_BASE.into(),
            keys,
            models: vec![DEEPSEEK_STT_MODEL.to_string()],
        }
    }

    pub fn deepgram_stt(keys: Vec<String>) -> Self {
        Self {
            id: DEEPGRAM_STT_ID.into(),
            prefix: "deepgram".into(),
            name: "Deepgram".into(),
            role: "stt".into(),
            format: "deepgram".into(),
            base_url: DEEPGRAM_STT_BASE.into(),
            keys,
            models: vec![DEEPGRAM_STT_MODEL.to_string()],
        }
    }

    pub fn is_builtin(&self) -> bool {
        matches!(
            self.id.as_str(),
            GOOGLE_AI_ID | GOOGLE_STT_ID | DEEPSEEK_AI_ID | DEEPSEEK_STT_ID | DEEPGRAM_STT_ID
        )
    }

    pub fn is_stt(&self) -> bool {
        self.role == "stt"
    }

    pub fn sanitised(mut self) -> Self {
        // Built-ins keep their endpoint/format pinned, but their model list is
        // user-editable (the Kelola model page adds/removes entries). Keep the
        // sanitised models when any survive; fall back to the default list only
        // when the stored list is empty.
        if self.id == DEEPGRAM_STT_ID {
            self.role = "stt".into();
            self.prefix = "deepgram".into();
            self.name = "Deepgram".into();
            self.format = "deepgram".into();
            self.base_url = DEEPGRAM_STT_BASE.to_string();
            self.models = sanitise_models(&self.models, false, &[DEEPGRAM_STT_MODEL]);
            self.keys = clean_keys(self.keys);
            return self;
        }
        if self.id == DEEPSEEK_AI_ID || self.id == DEEPSEEK_STT_ID {
            let stt = self.id == DEEPSEEK_STT_ID;
            self.role = if stt { "stt".into() } else { "ai".into() };
            self.prefix = "deepseek".into();
            self.name = "DeepSeek".into();
            self.format = if stt {
                "deepseek".into()
            } else {
                "openai".into()
            };
            self.base_url = if stt {
                DEEPSEEK_STT_BASE.to_string()
            } else {
                DEEPSEEK_AI_BASE.to_string()
            };
            self.models = if stt {
                sanitise_models(&self.models, false, &[DEEPSEEK_STT_MODEL])
            } else {
                sanitise_models(&self.models, false, DEEPSEEK_AI_MODELS)
            };
            self.keys = clean_keys(self.keys);
            return self;
        }
        if self.id == GOOGLE_AI_ID || self.id == GOOGLE_STT_ID {
            let stt = self.id == GOOGLE_STT_ID;
            self.role = if stt { "stt".into() } else { "ai".into() };
            self.prefix = "google".into();
            self.name = "Google AI Studio".into();
            self.format = "google".into();
            self.base_url = if stt {
                GOOGLE_LIVE_WSS.to_string()
            } else {
                GOOGLE_AI_BASE.to_string()
            };
            if stt {
                self.models = sanitise_models(&self.models, false, &[GOOGLE_STT_MODEL]);
            } else {
                self.models = sanitise_models(&self.models, false, GOOGLE_AI_MODELS);
            }
            self.keys = clean_keys(self.keys);
            return self;
        }
        if self.role != "stt" {
            self.role = "ai".into();
        }
        let stt = self.role == "stt";
        if stt {
            if !matches!(
                self.format.as_str(),
                "google" | "openai" | "deepseek" | "deepgram"
            ) {
                self.format = "openai".into();
            }
        } else if !matches!(
            self.format.as_str(),
            "openai" | "anthropic" | "google" | "deepseek"
        ) {
            self.format = "openai".into();
        }
        self.prefix = cap_prefix(&self.prefix);
        self.name = cap_name(&self.name);
        self.base_url = if stt {
            if self.format == "google" {
                let raw = if self.base_url.trim().is_empty() {
                    GOOGLE_LIVE_WSS.to_string()
                } else {
                    self.base_url.clone()
                };
                sanitise_live_url(&raw).unwrap_or_else(|| GOOGLE_LIVE_WSS.to_string())
            } else if self.format == "deepseek" {
                sanitise_http_url(&self.base_url).unwrap_or_else(|| DEEPSEEK_STT_BASE.to_string())
            } else if self.format == "deepgram" {
                sanitise_http_url(&self.base_url).unwrap_or_else(|| DEEPGRAM_STT_BASE.to_string())
            } else {
                sanitise_http_url(&self.base_url).unwrap_or_else(|| OPENAI_STT_BASE.to_string())
            }
        } else {
            sanitise_ai_base(&self.base_url, &self.format)
                .unwrap_or_else(|| default_ai_base(&self.format).to_string())
        };
        let default_model = if stt {
            if self.format == "google" {
                GOOGLE_STT_MODEL
            } else if self.format == "deepseek" {
                DEEPSEEK_STT_MODEL
            } else if self.format == "deepgram" {
                DEEPGRAM_STT_MODEL
            } else {
                OPENAI_STT_MODEL
            }
        } else if self.format == "anthropic" {
            ANTHROPIC_AI_MODEL
        } else if self.format == "google" {
            GOOGLE_AI_MODELS[0]
        } else if self.format == "deepseek" {
            DEEPSEEK_AI_MODELS[0]
        } else {
            OPENAI_AI_MODEL
        };
        let mut models: Vec<String> = Vec::new();
        for m in &self.models {
            let m = cap_model(m);
            let m = if stt {
                m.strip_prefix("models/").unwrap_or(&m).to_string()
            } else {
                m
            };
            if m.is_empty() {
                continue;
            }
            if !models.contains(&m) && models.len() < MAX_MODELS_PER_PROVIDER {
                models.push(m);
            }
        }
        if models.is_empty() {
            models.push(default_model.to_string());
        }
        self.models = models;
        self.keys = clean_keys(self.keys);
        self
    }

    pub fn base_url_effective(&self) -> String {
        self.base_url.trim_end_matches('/').to_string()
    }
}

/// A model selected for the active rotation, from any provider of the role.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default)]
pub struct ModelRef {
    pub provider: String,
    pub model: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default)]
pub struct Providers {
    pub list: Vec<Provider>,
    /// Ordered AI rotation (first = primary, rest = fallbacks).
    pub ai_models: Vec<ModelRef>,
    /// Ordered STT rotation.
    pub stt_models: Vec<ModelRef>,
}

impl Default for Providers {
    fn default() -> Self {
        Self {
            list: vec![
                Provider::google_ai(Vec::new()),
                Provider::google_stt(Vec::new()),
                Provider::deepseek_ai(Vec::new()),
                Provider::deepseek_stt(Vec::new()),
            ],
            ai_models: vec![
                ModelRef {
                    provider: GOOGLE_AI_ID.into(),
                    model: GOOGLE_AI_MODELS[0].into(),
                },
                ModelRef {
                    provider: GOOGLE_AI_ID.into(),
                    model: GOOGLE_AI_MODELS[1].into(),
                },
            ],
            stt_models: vec![ModelRef {
                provider: GOOGLE_STT_ID.into(),
                model: GOOGLE_STT_MODEL.into(),
            }],
        }
    }
}

impl Providers {
    pub fn ensure_builtin(&mut self) {
        if !self.list.iter().any(|p| p.id == GOOGLE_AI_ID) {
            self.list.insert(0, Provider::google_ai(Vec::new()));
        }
        if !self.list.iter().any(|p| p.id == GOOGLE_STT_ID) {
            let idx = self
                .list
                .iter()
                .position(|p| p.id == GOOGLE_AI_ID)
                .map(|i| i + 1)
                .unwrap_or(0);
            self.list.insert(idx, Provider::google_stt(Vec::new()));
        }
        if !self.list.iter().any(|p| p.id == DEEPSEEK_AI_ID) {
            self.list.push(Provider::deepseek_ai(Vec::new()));
        }
        if !self.list.iter().any(|p| p.id == DEEPSEEK_STT_ID) {
            self.list.push(Provider::deepseek_stt(Vec::new()));
        }
        if !self.list.iter().any(|p| p.id == DEEPGRAM_STT_ID) {
            self.list.push(Provider::deepgram_stt(Vec::new()));
        }
        let list = std::mem::take(&mut self.list);
        let mut kept: Vec<Provider> = Vec::with_capacity(list.len());
        for mut p in list {
            if kept.len() >= MAX_PROVIDERS && !p.is_builtin() {
                tracing::warn!(provider = %p.id, "provider dropped: MAX_PROVIDERS exceeded");
                continue;
            }
            if kept.len() >= MAX_PROVIDERS {
                // Builtins always fit: replace the last custom entry instead of
                // silently discarding a key-bearing provider without a trace.
                if let Some(pos) = kept.iter().rposition(|q| !q.is_builtin()) {
                    tracing::warn!(provider = %kept[pos].id, "provider dropped for builtin");
                    kept.remove(pos);
                }
            }
            p = p.sanitised();
            kept.push(p);
        }
        self.list = kept;
        // Drop model refs pointing at unknown providers/models and duplicates.
        let list = self.list.clone();
        let prune = |refs: &Vec<ModelRef>, stt: bool| -> Vec<ModelRef> {
            let mut out: Vec<ModelRef> = Vec::new();
            for r in refs {
                let Some(p) = list.iter().find(|p| p.id == r.provider) else {
                    continue;
                };
                if p.is_stt() != stt || !p.models.contains(&r.model) {
                    continue;
                }
                let clean = ModelRef {
                    provider: p.id.clone(),
                    model: r.model.clone(),
                };
                if !out.contains(&clean) {
                    out.push(clean);
                }
            }
            out
        };
        self.ai_models = prune(&self.ai_models, false);
        self.stt_models = prune(&self.stt_models, true);
        if self.ai_models.is_empty() {
            self.ai_models.push(ModelRef {
                provider: GOOGLE_AI_ID.into(),
                model: GOOGLE_AI_MODELS[0].into(),
            });
        }
        if self.stt_models.is_empty() {
            self.stt_models.push(ModelRef {
                provider: GOOGLE_STT_ID.into(),
                model: GOOGLE_STT_MODEL.into(),
            });
        }
    }

    pub fn find_mut(&mut self, id: &str) -> Option<&mut Provider> {
        self.list.iter_mut().find(|p| p.id == id)
    }
}

/// Built-in provider ids that cannot be removed.
pub fn is_builtin_id(id: &str) -> bool {
    matches!(
        id,
        GOOGLE_AI_ID | GOOGLE_STT_ID | DEEPSEEK_AI_ID | DEEPSEEK_STT_ID | DEEPGRAM_STT_ID
    )
}

/// Slug for the local model namespace: lowercase letters, digits and `-`.
pub fn valid_prefix(prefix: &str) -> bool {
    !prefix.is_empty()
        && prefix.len() <= 24
        && prefix
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        && !prefix.starts_with('-')
        && !prefix.ends_with('-')
}

/// Public alias so state.rs can normalise user input before validating.
pub fn cap_prefix_pub(raw: &str) -> String {
    cap_prefix(raw)
}

fn cap_prefix(raw: &str) -> String {
    let slug: String = raw
        .trim()
        .to_lowercase()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' {
                c
            } else {
                '-'
            }
        })
        .take(24)
        .collect();
    slug.trim_matches('-').to_string()
}

fn cap_name(raw: &str) -> String {
    let clean: String = raw
        .trim()
        .chars()
        .filter(|c| !c.is_control())
        .take(40)
        .collect();
    if clean.is_empty() {
        "Provider".into()
    } else {
        clean
    }
}

fn cap_model(raw: &str) -> String {
    raw.trim()
        .chars()
        .filter(|c| !c.is_control() && !c.is_whitespace())
        .take(120)
        .collect()
}

/// Sanitise a model list: `cap_model` each entry, strip the `models/` prefix
/// for STT, drop empties/duplicates, cap at MAX_MODELS_PER_PROVIDER, and fall
/// back to `defaults` when nothing valid remains.
fn sanitise_models(raw: &[String], stt: bool, defaults: &[&str]) -> Vec<String> {
    let mut models: Vec<String> = Vec::new();
    for m in raw {
        let m = cap_model(m);
        let m = if stt {
            m.strip_prefix("models/").unwrap_or(&m).to_string()
        } else {
            m
        };
        if m.is_empty() {
            continue;
        }
        if !models.contains(&m) && models.len() < MAX_MODELS_PER_PROVIDER {
            models.push(m);
        }
    }
    if models.is_empty() {
        models = defaults.iter().map(|m| m.to_string()).collect();
    }
    models
}

fn clean_keys(keys: Vec<String>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for key in keys {
        for k in parse_keys(&key) {
            if !out.contains(&k) && out.len() < MAX_KEYS {
                out.push(k);
            }
        }
    }
    out
}

fn default_ai_base(format: &str) -> &'static str {
    match format {
        "anthropic" => ANTHROPIC_AI_BASE,
        "google" => GOOGLE_AI_BASE,
        "deepseek" => DEEPSEEK_AI_BASE,
        _ => OPENAI_AI_BASE,
    }
}

fn has_bad_url_chars(raw: &str) -> bool {
    raw.chars().any(|c| c.is_control() || c.is_whitespace()) || raw.contains("..")
}

/// https URL with no userinfo. Loopback http is allowed for local gateways.
fn valid_http_url(raw: &str) -> Option<url::Url> {
    if has_bad_url_chars(raw) {
        return None;
    }
    let parsed = url::Url::parse(raw).ok()?;
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return None;
    }
    let host = parsed.host_str()?;
    let scheme = parsed.scheme();
    if scheme == "https" {
        return Some(parsed);
    }
    if scheme == "http" && matches!(host, "127.0.0.1" | "localhost" | "[::1]" | "::1") {
        return Some(parsed);
    }
    None
}

fn sanitise_http_url(raw: &str) -> Option<String> {
    let parsed = valid_http_url(raw)?;
    Some(parsed.to_string().trim_end_matches('/').to_string())
}

/// Whether an explicitly supplied base URL is acceptable for this provider
/// (format/role-aware). Used by the command layer to reject invalid URLs
/// instead of silently falling back to the vendor default endpoint.
pub fn base_url_is_valid(raw: &str, format: &str, stt: bool) -> bool {
    if stt {
        if format == "google" {
            sanitise_live_url(raw).is_some()
        } else {
            sanitise_http_url(raw).is_some()
        }
    } else {
        sanitise_ai_base(raw, format).is_some()
    }
}

fn sanitise_ai_base(raw: &str, format: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let candidate = if format == "google" && valid_http_url(trimmed).is_some() {
        let t = trimmed.trim_end_matches('/');
        if t.ends_with(":generateContent") || t.contains("/models/") {
            return None;
        }
        trimmed.to_string()
    } else {
        trimmed.to_string()
    };
    sanitise_http_url(&candidate)
}

fn sanitise_live_url(raw: &str) -> Option<String> {
    if has_bad_url_chars(raw) {
        return None;
    }
    let parsed = url::Url::parse(raw).ok()?;
    if parsed.username() != "" || parsed.password().is_some() {
        return None;
    }
    let host = parsed.host_str()?;
    match parsed.scheme() {
        "wss" => Some(parsed.to_string()),
        "ws" if matches!(host, "127.0.0.1" | "localhost" | "[::1]" | "::1") => {
            Some(parsed.to_string())
        }
        _ => None,
    }
}

/// Parse an old (pre-1.6.1) providers.json: one combined provider per id with
/// `ai: {format, base_url, model, fallbacks}` and `stt: {format, base_url, model}`.
#[derive(Deserialize, Default)]
struct LegacyAi {
    #[serde(default)]
    format: String,
    #[serde(default)]
    base_url: String,
    #[serde(default)]
    model: String,
    #[serde(default)]
    fallbacks: Vec<String>,
}
#[derive(Deserialize, Default)]
struct LegacyStt {
    #[serde(default)]
    format: String,
    #[serde(default)]
    base_url: String,
    #[serde(default)]
    model: String,
}
#[derive(Deserialize)]
struct LegacyProvider {
    #[serde(default)]
    id: String,
    #[serde(default)]
    prefix: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    ai: LegacyAi,
    #[serde(default)]
    stt: LegacyStt,
    #[serde(default)]
    keys: Vec<String>,
    #[serde(default)]
    stt_keys: Vec<String>,
}
#[derive(Deserialize)]
struct LegacyProviders {
    #[serde(default)]
    list: Vec<LegacyProvider>,
}

fn migrate_legacy(raw: &str) -> Option<Providers> {
    let old: LegacyProviders = serde_json::from_str(raw).ok()?;
    if old.list.is_empty() {
        return None;
    }
    let mut out = Providers {
        list: Vec::new(),
        ai_models: Vec::new(),
        stt_models: Vec::new(),
    };
    for lp in old.list {
        if lp.id == GOOGLE_AI_ID {
            out.list.push(Provider::google_ai(lp.keys.clone()));
            out.list.push(Provider::google_stt(lp.stt_keys.clone()));
            for m in std::iter::once(lp.ai.model.clone()).chain(lp.ai.fallbacks.clone()) {
                if !m.trim().is_empty() {
                    out.ai_models.push(ModelRef {
                        provider: GOOGLE_AI_ID.into(),
                        model: m,
                    });
                }
            }
            if !lp.stt.model.trim().is_empty() || !lp.stt.format.trim().is_empty() {
                let stt_model = if lp.stt.model.trim().is_empty() {
                    GOOGLE_STT_MODEL.to_string()
                } else {
                    lp.stt.model.clone()
                };
                out.stt_models.push(ModelRef {
                    provider: GOOGLE_STT_ID.into(),
                    model: stt_model,
                });
            }
            continue;
        }
        let base_id = if lp.id.is_empty() {
            format!("p-{:06x}", legacy_stable_id(&lp.name, &lp.prefix))
        } else {
            lp.id.clone()
        };
        let prefix = if lp.prefix.is_empty() {
            cap_prefix(&lp.name)
        } else {
            lp.prefix.clone()
        };
        // Only build a half that was actually configured: never invent an
        // OpenAI endpoint (or copy AI keys onto it) for a half the file lacks.
        let has_ai = !lp.ai.format.trim().is_empty()
            || !lp.ai.base_url.trim().is_empty()
            || !lp.ai.model.trim().is_empty();
        let has_stt = !lp.stt.format.trim().is_empty()
            || !lp.stt.base_url.trim().is_empty()
            || !lp.stt.model.trim().is_empty();
        if has_ai {
            let ai = Provider {
                id: format!("{base_id}-ai"),
                prefix: prefix.clone(),
                name: lp.name.clone(),
                role: "ai".into(),
                format: lp.ai.format.clone(),
                base_url: lp.ai.base_url.clone(),
                keys: lp.keys.clone(),
                models: std::iter::once(lp.ai.model.clone())
                    .chain(lp.ai.fallbacks.clone())
                    .collect(),
            };
            let ai = ai.sanitised();
            for m in &ai.models {
                out.ai_models.push(ModelRef {
                    provider: ai.id.clone(),
                    model: m.clone(),
                });
            }
            out.list.push(ai);
        }
        if has_stt {
            let stt = Provider {
                id: format!("{base_id}-stt"),
                prefix,
                name: lp.name.clone(),
                role: "stt".into(),
                format: lp.stt.format.clone(),
                base_url: lp.stt.base_url.clone(),
                keys: lp.stt_keys.clone(),
                models: vec![lp.stt.model.clone()],
            };
            let stt = stt.sanitised();
            for m in &stt.models {
                out.stt_models.push(ModelRef {
                    provider: stt.id.clone(),
                    model: m.clone(),
                });
            }
            out.list.push(stt);
        }
    }
    Some(out)
}

/// Deterministic fallback id for legacy providers without one, so repeated
/// legacy migrations (before the first save) keep the same provider identity.
fn legacy_stable_id(name: &str, prefix: &str) -> u32 {
    let mut hash: u32 = 0x811c_9dc5;
    for b in name.bytes().chain(prefix.bytes()) {
        hash ^= b as u32;
        hash = hash.wrapping_mul(0x0100_0193);
    }
    hash & 0x00ff_ffff
}

pub(crate) fn rand_hex() -> u32 {
    use std::sync::atomic::{AtomicU32, Ordering};
    static STATE: AtomicU32 = AtomicU32::new(0);
    let mut x = STATE.load(Ordering::Relaxed);
    if x == 0 {
        let t = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos() as u32)
            .unwrap_or(0x9e3779b9);
        x = t ^ (std::process::id() << 16) ^ 0xa5a5_5a5a;
    }
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    STATE.store(x, Ordering::Relaxed);
    x & 0x00ff_ffff
}

/// Load providers. A legacy install without `providers.json` migrates its
/// Gemini keys into the built-in Google providers.
pub fn load_providers() -> Providers {
    let (env, stored, _source) = env_and_stored_google();
    load_providers_in(&config_dir(), &env, &stored)
}

fn load_providers_in(dir: &Path, env: &[String], stored: &[String]) -> Providers {
    let mut migrated_from_legacy = false;
    let mut out = if let Ok(raw) = fs::read_to_string(dir.join("providers.json")) {
        // New format always carries `ai_models`/`stt_models`; a legacy file has
        // only `list` with nested `ai`/`stt` objects (and would parse as empty
        // defaults otherwise, losing the legacy fields).
        let parsed_value = serde_json::from_str::<serde_json::Value>(&raw).ok();
        let is_new = parsed_value
            .as_ref()
            .and_then(|v| v.as_object())
            .is_some_and(|o| o.contains_key("ai_models") || o.contains_key("stt_models"));
        // A file without the rotation keys is only a legacy file when its
        // providers actually carry the legacy nested ai/stt objects; anything
        // else would be dropped by migrate_legacy and overwritten.
        let looks_legacy = parsed_value
            .as_ref()
            .and_then(|v| v.get("list"))
            .and_then(|l| l.as_array())
            .is_some_and(|arr| {
                arr.iter().any(|e| {
                    e.get("ai").is_some_and(|a| a.is_object())
                        || e.get("stt").is_some_and(|a| a.is_object())
                })
            });
        if is_new {
            if let Ok(mut loaded) = serde_json::from_str::<Providers>(&raw) {
                loaded.list = loaded
                    .list
                    .into_iter()
                    .map(|p| {
                        if p.role == "ai" || p.role == "stt" {
                            p.sanitised()
                        } else {
                            p
                        }
                    })
                    .collect();
                loaded.ensure_builtin();
                loaded
            } else {
                backup_corrupt_providers(dir);
                let mut d = Providers::default();
                d.ensure_builtin();
                d
            }
        } else if looks_legacy && matches!(migrate_legacy(&raw), Some(ref l) if !l.list.is_empty())
        {
            let mut loaded = migrate_legacy(&raw).unwrap();
            loaded.ensure_builtin();
            migrated_from_legacy = true;
            loaded
        } else {
            backup_corrupt_providers(dir);
            let mut d = Providers::default();
            d.ensure_builtin();
            d
        }
    } else {
        // Fresh install: the default list is missing the Deepgram builtin.
        let mut d = Providers::default();
        d.ensure_builtin();
        d
    };
    // Keys live outside providers.json: the per-provider store wins, the
    // legacy Google key store and any inline keys from older files are merged in.
    let existing_store = read_provider_keys(dir);
    let mut store = existing_store.clone().unwrap_or_default();
    // Legacy Google keys served both the AI and the Live STT half, once: after
    // the per-provider store exists it is the only source (no resurrection).
    if existing_store.is_none() {
        for id in [GOOGLE_AI_ID, GOOGLE_STT_ID] {
            let legacy = store.entry(id.to_string()).or_default();
            for k in stored {
                if !legacy.contains(k) {
                    legacy.push(k.clone());
                }
            }
        }
    }
    for p in out.list.iter_mut() {
        if let Some(mut extra) = store.remove(&p.id) {
            let mut keys = clean_keys(p.keys.clone());
            for k in extra.drain(..) {
                if !keys.contains(&k) {
                    keys.push(k);
                }
            }
            p.keys = keys;
        }
    }
    merge_env(&mut out, env);
    // A legacy file migrates once: keep the raw original aside, then persist
    // the new shape (keys go to the key store, not providers.json).
    if migrated_from_legacy {
        if let Ok(raw) = fs::read_to_string(dir.join("providers.json")) {
            let backup = dir.join(format!(
                "providers.json.legacy-{}",
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|d| d.as_secs())
                    .unwrap_or(0)
            ));
            let _ = atomic_write(&backup, raw.as_bytes(), 0o600);
        }
        let _ = save_providers_in(dir, &out, env);
    }
    out
}

/// Environment keys are runtime-only: merged for Google AI and STT so both
/// halves match the fresh-install path, never written back to disk.
fn merge_env(loaded: &mut Providers, env: &[String]) {
    for id in [GOOGLE_AI_ID, GOOGLE_STT_ID] {
        if let Some(google) = loaded.list.iter_mut().find(|p| p.id == id) {
            let mut merged = env.to_vec();
            for k in &google.keys {
                if !merged.contains(k) {
                    merged.push(k.clone());
                }
            }
            google.keys = merged;
        }
    }
}

/// Environment + legacy keychain/file keys for the Google provider.
fn env_and_stored_google() -> (Vec<String>, Vec<String>, &'static str) {
    let env = env_keys();
    let (stored, source) = load_stored_keys();
    (env, stored, source)
}

fn settings_file() -> PathBuf {
    config_dir().join("settings.json")
}

fn ensure_dir(dir: &Path) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|_| "CONFIG_DIR".to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(dir, fs::Permissions::from_mode(0o700));
    }
    Ok(())
}

/// Write a file atomically with an already-restrictive mode on Unix (no
/// write-then-chmod TOCTOU window): temp file -> fsync -> rename.
fn atomic_write(path: &Path, bytes: &[u8], mode: u32) -> Result<(), String> {
    let dir = path.parent().ok_or_else(|| "CONFIG_DIR".to_string())?;
    ensure_dir(dir)?;
    static SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("file");
    let tmp = dir.join(format!(
        ".{name}.{}.{}.tmp",
        std::process::id(),
        SEQ.fetch_add(1, std::sync::atomic::Ordering::SeqCst)
    ));
    let mut opts = fs::OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(mode);
    }
    #[cfg(not(unix))]
    let _ = mode;
    let mut file = opts.open(&tmp).map_err(|_| "CONFIG_WRITE".to_string())?;
    let write_result = (|| -> std::io::Result<()> {
        file.write_all(bytes)?;
        file.sync_all()?;
        Ok(())
    })();
    drop(file);
    if write_result.is_err() {
        let _ = fs::remove_file(&tmp);
        return Err("CONFIG_WRITE".to_string());
    }
    if fs::rename(&tmp, path).is_err() {
        let _ = fs::remove_file(&tmp);
        return Err("CONFIG_WRITE".to_string());
    }
    Ok(())
}

fn env_keys_from(keys_var: Option<String>, key_var: Option<String>) -> Vec<String> {
    // GEMINI_API_KEYS wins when non-empty; only otherwise fall back to the
    // single-key legacy variable (never merge both into an ambiguous pool).
    let raw = keys_var
        .filter(|v| !v.trim().is_empty())
        .or_else(|| key_var.filter(|v| !v.trim().is_empty()));
    raw.map(|r| {
        let mut keys = parse_keys(&r);
        keys.truncate(MAX_KEYS);
        keys
    })
    .unwrap_or_default()
}

/// Keys explicitly set in the environment, in the same formats the Node
/// connector accepted. Environment keys are read live and never persisted.
pub fn env_keys() -> Vec<String> {
    env_keys_from(
        std::env::var("GEMINI_API_KEYS").ok(),
        std::env::var("GEMINI_API_KEY").ok(),
    )
}

/// Load persisted keys. A present key file is the newer durable source (it is
/// only written when keychain storage failed), so it wins over a stale
/// keychain entry; otherwise the OS keychain is used, then "none".
pub fn load_stored_keys() -> (Vec<String>, &'static str) {
    let path = keys_file();
    if let Ok(meta) = fs::metadata(&path) {
        if meta.len() <= MAX_KEY_FILE_BYTES {
            if let Ok(raw) = fs::read_to_string(&path) {
                if raw.trim().is_empty() {
                    return (Vec::new(), "none");
                }
                let mut keys = parse_keys(&raw);
                keys.truncate(MAX_KEYS);
                if !keys.is_empty() {
                    return (keys, "file");
                }
            }
        }
    }
    if let Ok(entry) = keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT) {
        if let Ok(secret) = entry.get_password() {
            let mut keys = parse_keys(&secret);
            keys.truncate(MAX_KEYS);
            if !keys.is_empty() {
                return (keys, "keychain");
            }
        }
    }
    (Vec::new(), "none")
}

pub fn load_settings() -> Settings {
    load_settings_existing().unwrap_or_default().sanitised()
}

/// The saved settings, or None when the file is missing/unreadable/corrupt
/// (callers that must not treat "unknown" as a real default, e.g. autostart).
pub fn load_settings_existing() -> Option<Settings> {
    fs::read_to_string(settings_file())
        .ok()
        .and_then(|raw| serde_json::from_str::<Settings>(&raw).ok())
        .map(Settings::sanitised)
}

pub fn save_settings(settings: &Settings) -> Result<(), String> {
    let raw = serde_json::to_vec_pretty(settings).map_err(|_| "SETTINGS_ENCODE".to_string())?;
    atomic_write(&settings_file(), &raw, 0o644).map_err(|_| "SETTINGS_WRITE".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn custom_provider_sanitises_urls_models_and_keys() {
        let ai = Provider {
            id: "p-1".into(),
            prefix: "  My Gateway! ".into(),
            name: "  My\tGateway  ".into(),
            role: "ai".into(),
            format: "bogus".into(),
            base_url: "https://user:pw@evil.example/v1".into(),
            keys: vec!["sk-aaaa1111, sk-bbbb2222".into()],
            models: vec!["  gpt-4o-mini  ".into(), "gpt-4o-mini".into()],
        }
        .sanitised();
        assert_eq!(ai.name, "MyGateway");
        assert_eq!(ai.prefix, "my-gateway");
        assert_eq!(ai.role, "ai");
        assert_eq!(ai.format, "openai");
        assert_eq!(ai.base_url, OPENAI_AI_BASE, "bad URL falls back to default");
        assert_eq!(ai.models, vec!["gpt-4o-mini"]);
        assert_eq!(ai.keys, vec!["sk-aaaa1111", "sk-bbbb2222"]);
        assert!(valid_prefix("openai"));
        assert!(valid_prefix("my-gateway-2"));
        assert!(!valid_prefix(""));
        assert!(!valid_prefix("OpenAI"));
        assert!(!valid_prefix("-bad"));
        let stt = Provider {
            id: "p-2".into(),
            prefix: "audio".into(),
            name: "Audio".into(),
            role: "stt".into(),
            format: "bogus".into(),
            base_url: "http://evil.example".into(),
            keys: vec![],
            models: vec![],
        }
        .sanitised();
        assert_eq!(stt.role, "stt");
        assert_eq!(stt.format, "openai");
        assert_eq!(stt.base_url, OPENAI_STT_BASE);
        assert_eq!(stt.models, vec![OPENAI_STT_MODEL]);
        // Loopback http is allowed for local gateways; ../ traversal is not.
        let local = Provider {
            role: "ai".into(),
            format: "anthropic".into(),
            base_url: "http://127.0.0.1:8080/v1".into(),
            models: vec![ANTHROPIC_AI_MODEL.into()],
            ..Provider::default()
        }
        .sanitised();
        assert_eq!(local.base_url, "http://127.0.0.1:8080/v1");
        let traversal = Provider {
            role: "ai".into(),
            format: "google".into(),
            base_url: "https://generativelanguage.googleapis.com/v1beta/../../x".into(),
            ..Provider::default()
        }
        .sanitised();
        assert_ne!(
            traversal.base_url,
            "https://generativelanguage.googleapis.com/v1beta/../../x"
        );
    }

    #[test]
    fn builtin_google_ai_and_stt_are_pinned_to_defaults() {
        let ai = Provider::google_ai(vec!["gk-aaaa1111".into()]).sanitised();
        assert_eq!(ai.name, "Google AI Studio");
        assert_eq!(ai.role, "ai");
        assert_eq!(ai.format, "google");
        assert_eq!(ai.base_url, GOOGLE_AI_BASE);
        assert_eq!(ai.models, GOOGLE_AI_MODELS.to_vec());
        assert!(ai.is_builtin());
        let stt = Provider::google_stt(vec!["gk-aaaa1111".into()]).sanitised();
        assert_eq!(stt.role, "stt");
        assert_eq!(stt.base_url, GOOGLE_LIVE_WSS);
        assert_eq!(stt.models, vec![GOOGLE_STT_MODEL]);
        assert!(stt.is_builtin());
    }

    #[test]
    fn custom_google_stt_accepts_ws_loopback_or_default() {
        let base = Provider {
            id: "p-g".into(),
            prefix: "custom-google".into(),
            name: "Custom Google".into(),
            role: "stt".into(),
            format: "google".into(),
            base_url: "ws://127.0.0.1:9999/live".into(),
            keys: vec!["key-aaaa1111".into()],
            models: vec!["models/gemini-transcribe-live-1".into()],
        }
        .sanitised();
        assert_eq!(base.base_url, "ws://127.0.0.1:9999/live");
        let mut other = base.clone();
        other.base_url = "wss://proxy.example/ws".into();
        assert_eq!(other.sanitised().base_url, "wss://proxy.example/ws");
        let mut bad = base.clone();
        bad.base_url = "http://proxy.example/ws".into();
        assert_eq!(
            bad.sanitised().base_url,
            GOOGLE_LIVE_WSS,
            "invalid google ws URL falls back to the built-in default"
        );
    }

    #[test]
    fn deepseek_builtins_have_expected_endpoints_and_models() {
        let ai = Provider::deepseek_ai(vec!["ds-key-aaaa1111".into()]).sanitised();
        assert_eq!(ai.name, "DeepSeek");
        assert_eq!(ai.role, "ai");
        assert_eq!(ai.prefix, "deepseek");
        assert_eq!(ai.format, "openai");
        assert_eq!(ai.base_url, DEEPSEEK_AI_BASE);
        assert_eq!(ai.models, DEEPSEEK_AI_MODELS.to_vec());
        assert!(ai.is_builtin());
        let stt = Provider::deepseek_stt(vec!["ds-key-aaaa1111".into()]).sanitised();
        assert_eq!(stt.role, "stt");
        assert_eq!(stt.format, "deepseek");
        assert_eq!(stt.base_url, DEEPSEEK_STT_BASE);
        assert_eq!(stt.models, vec![DEEPSEEK_STT_MODEL]);
        assert!(stt.is_builtin());
        let mut p = Providers::default();
        p.ensure_builtin();
        assert!(p.list.iter().any(|x| x.id == DEEPSEEK_AI_ID));
        assert!(p.list.iter().any(|x| x.id == DEEPSEEK_STT_ID));
        assert!(is_builtin_id(DEEPSEEK_AI_ID) && is_builtin_id(DEEPSEEK_STT_ID));
    }

    #[test]
    fn ensure_builtin_prunes_rotation_entries() {
        let mut p = Providers {
            list: vec![Provider {
                id: "p-1".into(),
                prefix: "openai".into(),
                name: "OpenAI".into(),
                role: "ai".into(),
                format: "openai".into(),
                base_url: OPENAI_AI_BASE.into(),
                keys: vec!["sk-aaaa1111".into()],
                models: vec!["gpt-4o-mini".into()],
            }],
            ai_models: vec![
                ModelRef {
                    provider: "p-1".into(),
                    model: "gpt-4o-mini".into(),
                },
                ModelRef {
                    provider: "p-1".into(),
                    model: "gone".into(),
                },
                ModelRef {
                    provider: "missing".into(),
                    model: "x".into(),
                },
                ModelRef {
                    provider: "p-1".into(),
                    model: "gpt-4o-mini".into(),
                },
            ],
            stt_models: vec![],
        };
        p.ensure_builtin();
        assert!(p.list.iter().any(|x| x.id == GOOGLE_AI_ID));
        assert!(p.list.iter().any(|x| x.id == GOOGLE_STT_ID));
        assert_eq!(
            p.ai_models,
            vec![ModelRef {
                provider: "p-1".into(),
                model: "gpt-4o-mini".into()
            }]
        );
        assert_eq!(
            p.stt_models.len(),
            1,
            "empty STT rotation falls back to Google Live"
        );
        assert_eq!(p.stt_models[0].provider, GOOGLE_STT_ID);
    }

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "sela-store-{tag}-{}-{}",
            std::process::id(),
            rand_hex()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn providers_json_never_contains_keys_and_roundtrips_via_key_store() {
        let dir = temp_dir("keys");
        let mut p = Providers::default();
        p.list.push(Provider {
            id: "p-abc123".into(),
            prefix: "gw".into(),
            name: "Gateway".into(),
            role: "ai".into(),
            format: "openai".into(),
            base_url: "https://gateway.example/v1".into(),
            keys: vec!["sk-secret-aaaa1111".into(), "env-secret-bbbb2222".into()],
            models: vec!["gpt-4o-mini".into()],
        });
        p.ai_models.push(ModelRef {
            provider: "p-abc123".into(),
            model: "gpt-4o-mini".into(),
        });
        let env = vec!["env-secret-bbbb2222".to_string()];
        save_providers_in(&dir, &p, &env).unwrap();
        let raw = fs::read_to_string(dir.join("providers.json")).unwrap();
        assert!(!raw.contains("sk-secret-aaaa1111"));
        assert!(!raw.contains("env-secret-bbbb2222"));
        let stored = fs::read_to_string(dir.join("provider-keys.json")).unwrap();
        assert!(stored.contains("sk-secret-aaaa1111"));
        assert!(!stored.contains("env-secret-bbbb2222"));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(dir.join("provider-keys.json"))
                .unwrap()
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(mode, 0o600);
        }
        let loaded = load_providers_in(&dir, &[], &[]);
        let gw = loaded.list.iter().find(|p| p.id == "p-abc123").unwrap();
        assert_eq!(gw.keys, vec!["sk-secret-aaaa1111"]);
        let google = loaded.list.iter().find(|p| p.id == GOOGLE_AI_ID).unwrap();
        assert!(google.keys.is_empty());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn legacy_providers_file_migrates_once_and_keys_leave_providers_json() {
        let dir = temp_dir("legacy");
        let legacy = serde_json::json!({
            "list": [{
                "id": "openai-1",
                "prefix": "gw",
                "name": "My AI Only",
                "ai": {"format": "openai", "base_url": "https://gw.example/v1", "model": "gpt-4o-mini", "fallbacks": []},
                "stt": {},
                "keys": ["sk-ai-only-aaaa1111"],
                "stt_keys": []
            }]
        });
        fs::write(dir.join("providers.json"), legacy.to_string()).unwrap();
        let loaded = load_providers_in(&dir, &[], &[]);
        assert!(loaded.list.iter().any(|p| p.id == "openai-1-ai"));
        let stt = loaded.list.iter().find(|p| p.id == "openai-1-stt");
        assert!(
            stt.is_none(),
            "AI-only legacy provider must not grow a fake STT half"
        );
        assert!(!loaded
            .stt_models
            .iter()
            .any(|m| m.provider == "openai-1-stt"));
        assert!(!loaded
            .stt_models
            .iter()
            .any(|m| m.provider == "openai-1-stt"));
        let raw = fs::read_to_string(dir.join("providers.json")).unwrap();
        assert!(
            !raw.contains("sk-ai-only-aaaa1111"),
            "migrated file must drop inline keys"
        );
        assert!(raw.contains("openai-1-ai"));
        let second = load_providers_in(&dir, &[], &[]);
        assert_eq!(
            second.list.iter().map(|p| p.id.clone()).collect::<Vec<_>>(),
            loaded.list.iter().map(|p| p.id.clone()).collect::<Vec<_>>(),
            "second launch reads the persisted shape without re-randomising ids"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn corrupt_providers_json_is_backed_up_and_not_silently_lost() {
        let dir = temp_dir("corrupt");
        fs::write(dir.join("providers.json"), "{not-json").unwrap();
        let loaded = load_providers_in(&dir, &[], &[]);
        assert!(loaded.list.iter().any(|p| p.id == GOOGLE_AI_ID));
        let backup = fs::read_dir(&dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .find(|e| {
                e.file_name()
                    .to_string_lossy()
                    .starts_with("providers.json.corrupt-")
            })
            .expect("corrupt file is kept as a backup");
        assert_eq!(fs::read_to_string(backup.path()).unwrap(), "{not-json");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn corrupt_provider_keys_json_is_backed_up_and_legacy_keys_still_load() {
        let dir = temp_dir("corrupt-keys");
        // providers.json exists, provider-keys.json is corrupt JSON.
        let mut p = Providers::default();
        p.ensure_builtin();
        save_providers_in(&dir, &p, &[]).unwrap();
        fs::write(dir.join("provider-keys.json"), "{not-json").unwrap();
        let loaded = load_providers_in(&dir, &[], &["k1".to_string()]);
        for id in [GOOGLE_AI_ID, GOOGLE_STT_ID] {
            let keys = &loaded.list.iter().find(|x| x.id == id).unwrap().keys;
            assert!(keys.contains(&"k1".to_string()), "{id} recovers legacy key");
        }
        let backup = fs::read_dir(&dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .find(|e| {
                e.file_name()
                    .to_string_lossy()
                    .starts_with("provider-keys.json.corrupt-")
            })
            .expect("corrupt provider-keys.json backed up");
        assert_eq!(fs::read_to_string(backup.path()).unwrap(), "{not-json");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn env_keys_reach_both_google_halves_and_legacy_google_keys_migrate_once() {
        let dir = temp_dir("env");
        let env = vec!["env-key-aaaa1111".to_string()];
        let mut p = Providers::default();
        p.ensure_builtin();
        save_providers_in(&dir, &p, &env).unwrap();
        let raw = fs::read_to_string(dir.join("providers.json")).unwrap();
        assert!(!raw.contains("env-key-aaaa1111"));
        let loaded = load_providers_in(&dir, &env, &["legacy-key-bbbb2222".to_string()]);
        for id in [GOOGLE_AI_ID, GOOGLE_STT_ID] {
            let keys = &loaded.list.iter().find(|p| p.id == id).unwrap().keys;
            assert!(
                keys.contains(&"env-key-aaaa1111".to_string()),
                "{id} gets env key"
            );
            assert!(
                keys.contains(&"legacy-key-bbbb2222".to_string()),
                "{id} gets legacy key once"
            );
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn ensure_builtin_keeps_keys_when_provider_list_is_over_cap() {
        let mut p = Providers {
            list: (0..MAX_PROVIDERS)
                .map(|i| Provider {
                    id: format!("p-{i:04}"),
                    prefix: format!("p{i}"),
                    name: format!("P{i}"),
                    role: "ai".into(),
                    format: "openai".into(),
                    base_url: OPENAI_AI_BASE.into(),
                    keys: vec![format!("sk-key-{i:04}aaaa")],
                    models: vec!["gpt-4o-mini".into()],
                })
                .collect(),
            ai_models: Vec::new(),
            stt_models: Vec::new(),
        };
        p.ensure_builtin();
        assert!(p.list.len() <= MAX_PROVIDERS);
        assert!(p.list.iter().any(|x| x.id == GOOGLE_AI_ID));
        assert!(p.list.iter().any(|x| x.id == GOOGLE_STT_ID));
        assert!(p.list.iter().any(|x| x.id == DEEPSEEK_AI_ID));
        assert!(p.list.iter().any(|x| x.id == DEEPSEEK_STT_ID));
        // Knocking out custom entries keeps the list bounded, never panics.
        let kept_with_keys = p.list.iter().filter(|x| !x.keys.is_empty()).count();
        // 5 builtins now evict 5 custom entries; the rest keep their keys.
        assert!(kept_with_keys >= MAX_PROVIDERS - 5);
    }

    #[test]
    fn deepgram_builtin_is_stt_only_with_pinned_endpoint_and_nova3() {
        let stt = Provider::deepgram_stt(vec!["dg-key-aaaa1111".into()]).sanitised();
        assert_eq!(stt.id, DEEPGRAM_STT_ID);
        assert_eq!(stt.name, "Deepgram");
        assert_eq!(stt.prefix, "deepgram");
        assert_eq!(stt.role, "stt");
        assert_eq!(stt.format, "deepgram");
        assert_eq!(stt.base_url, DEEPGRAM_STT_BASE);
        assert_eq!(stt.models, vec![DEEPGRAM_STT_MODEL]);
        assert!(stt.is_builtin());
        assert!(is_builtin_id(DEEPGRAM_STT_ID));
        // Even a tampered builtin is pinned back to the canonical shape, while
        // user-added models survive sanitisation (manage-models page).
        let mut tampered = stt.clone();
        tampered.format = "openai".into();
        tampered.base_url = "https://evil.example".into();
        tampered.models = vec!["nova-3".into(), "nova-2".into()];
        let pinned = tampered.sanitised();
        assert_eq!(pinned.format, "deepgram");
        assert_eq!(pinned.base_url, DEEPGRAM_STT_BASE);
        assert_eq!(pinned.models, vec!["nova-3", "nova-2"]);
        let mut p = Providers::default();
        p.ensure_builtin();
        assert!(p.list.iter().any(|x| x.id == DEEPGRAM_STT_ID));
    }

    #[test]
    fn sanitise_models_cleans_dedupes_and_falls_back() {
        let raw = vec![
            "  nova-3 ".to_string(),
            "models/nova-2".to_string(),
            "".to_string(),
            "nova-3".to_string(),
        ];
        assert_eq!(
            sanitise_models(&raw, false, &["default"]),
            vec!["nova-3", "models/nova-2"]
        );
        assert_eq!(
            sanitise_models(&raw, true, &["default"]),
            vec!["nova-3", "nova-2"]
        );
        assert_eq!(sanitise_models(&[], false, &["a", "b"]), vec!["a", "b"]);
        let many: Vec<String> = (0..40).map(|i| format!("m{i}")).collect();
        assert_eq!(
            sanitise_models(&many, false, &["a"]).len(),
            MAX_MODELS_PER_PROVIDER
        );
    }

    #[test]
    fn custom_deepgram_stt_sanitises_format_base_and_default_model() {
        let p = Provider {
            id: "p-dg".into(),
            prefix: "dg".into(),
            name: "My Deepgram".into(),
            role: "stt".into(),
            format: "deepgram".into(),
            base_url: "".into(),
            keys: vec!["dg-key-aaaa1111".into()],
            models: vec![],
        }
        .sanitised();
        assert_eq!(p.format, "deepgram");
        assert_eq!(p.base_url, DEEPGRAM_STT_BASE);
        assert_eq!(p.models, vec![DEEPGRAM_STT_MODEL]);
        // A bad URL falls back to the Deepgram default like other providers.
        let mut bad = p.clone();
        bad.base_url = "http://evil.example/x".into();
        assert_eq!(bad.sanitised().base_url, DEEPGRAM_STT_BASE);
    }
}

#[cfg(test)]
mod contract_tests {
    use super::*;
    use std::collections::BTreeMap;

    #[test]
    fn settings_default_and_sanitised_fall_back_to_safe_values() {
        let d = Settings::default();
        assert_eq!(d.theme, "auto");
        assert_eq!(d.motion, "full");
        assert_eq!(d.ui_language, "system");
        assert!(d.notifications);
        assert!(!d.autostart);
        assert!(d.minimize_to_tray);
        assert!(!d.onboarding_done);
        assert!(d.sidebar_open);

        let bad = Settings {
            theme: "neon".into(),
            motion: "zoom".into(),
            ui_language: "fr".into(),
            notifications: false,
            autostart: true,
            minimize_to_tray: false,
            onboarding_done: true,
            sidebar_open: false,
        }
        .sanitised();
        assert_eq!(bad.theme, "auto");
        assert_eq!(bad.motion, "full");
        assert_eq!(bad.ui_language, "system");
        assert!(!bad.notifications);
        assert!(bad.autostart);
        assert!(!bad.minimize_to_tray);
        assert!(bad.onboarding_done);
        assert!(!bad.sidebar_open);

        let good = Settings {
            theme: "light".into(),
            motion: "reduced".into(),
            ui_language: "en".into(),
            ..Settings::default()
        }
        .sanitised();
        assert_eq!(good.theme, "light");
        assert_eq!(good.motion, "reduced");
        assert_eq!(good.ui_language, "en");
    }

    #[test]
    fn prefix_capture_normalises_and_trims() {
        assert_eq!(cap_prefix_pub("  My Gateway! "), "my-gateway");
        assert_eq!(cap_prefix_pub("--OpenAI--"), "openai");
        assert_eq!(cap_prefix_pub(""), "");
        assert_eq!(cap_prefix_pub("   "), "");
        assert_eq!(cap_prefix_pub(&"a".repeat(40)), "a".repeat(24));
        assert!(valid_prefix("a"));
        assert!(valid_prefix("a-1"));
        assert!(!valid_prefix("-a"));
        assert!(!valid_prefix("a-"));
        assert!(!valid_prefix("A"));
        assert!(!valid_prefix("a_b"));
        assert!(!valid_prefix(&"a".repeat(25)));
    }

    #[test]
    fn http_and_ai_base_urls_only_accept_https_or_loopback_http() {
        assert_eq!(
            sanitise_http_url("https://api.openai.com/v1/").as_deref(),
            Some("https://api.openai.com/v1")
        );
        assert_eq!(
            sanitise_http_url("http://127.0.0.1:8080/v1").as_deref(),
            Some("http://127.0.0.1:8080/v1")
        );
        assert!(sanitise_http_url("http://localhost:11434/v1").is_some());
        assert!(sanitise_http_url("http://example.com/v1").is_none());
        assert!(sanitise_http_url("ftp://example.com").is_none());
        assert!(sanitise_http_url("https://user:pw@example.com/v1").is_none());
        assert!(sanitise_http_url("").is_none());

        assert!(
            sanitise_ai_base("https://generativelanguage.googleapis.com/v1beta", "google")
                .is_some()
        );
        assert!(sanitise_ai_base(
            "https://generativelanguage.googleapis.com/v1beta/models/x:generateContent",
            "google"
        )
        .is_none());
        assert!(sanitise_ai_base("", "openai").is_none());
        assert!(sanitise_ai_base("http://evil.example/v1", "openai").is_none());
    }

    #[test]
    fn live_urls_accept_wss_and_loopback_ws_only() {
        assert_eq!(
            sanitise_live_url("wss://generativelanguage.googleapis.com/ws/x").as_deref(),
            Some("wss://generativelanguage.googleapis.com/ws/x")
        );
        assert!(sanitise_live_url("ws://127.0.0.1:43127/sela").is_some());
        assert!(sanitise_live_url("ws://localhost:43127/sela").is_some());
        assert!(sanitise_live_url("ws://example.com/ws").is_none());
        assert!(sanitise_live_url("https://example.com/ws").is_none());
        assert!(sanitise_live_url("wss://user:pw@example.com/ws").is_none());
        assert!(sanitise_live_url("wss://example.com/\u{0007}").is_none());
        assert!(sanitise_live_url("").is_none());
    }

    #[test]
    fn provider_key_map_normalises_dedupes_and_drops_empty_entries() {
        let mut input = BTreeMap::new();
        input.insert(
            "p-1".to_string(),
            vec!["sk-aaaa1111, sk-bbbb2222".into(), "sk-aaaa1111".into()],
        );
        input.insert("p-2".to_string(), vec!["  ".into()]);
        let out = normalise_provider_keys(input);
        assert_eq!(out.len(), 1);
        assert_eq!(out["p-1"], vec!["sk-aaaa1111", "sk-bbbb2222"]);
    }

    #[test]
    fn env_keys_from_prefers_the_plural_variable_and_falls_back() {
        assert!(env_keys_from(None, None).is_empty());
        assert!(env_keys_from(Some("  ".into()), Some(" ".into())).is_empty());
        assert_eq!(
            env_keys_from(Some("sk-aaaa1111, sk-bbbb2222".into()), None),
            vec!["sk-aaaa1111", "sk-bbbb2222"]
        );
        assert_eq!(
            env_keys_from(
                Some("sk-aaaa1111\nsk-bbbb2222".into()),
                Some("sk-cccc3333".into())
            ),
            vec!["sk-aaaa1111", "sk-bbbb2222"],
            "plural wins when non-empty"
        );
        assert_eq!(
            env_keys_from(Some("  ".into()), Some("sk-cccc3333".into())),
            vec!["sk-cccc3333"]
        );
        assert_eq!(
            env_keys_from(None, Some("sk-cccc3333 sk-dddd4444".into())),
            vec!["sk-cccc3333", "sk-dddd4444"]
        );
    }
}
