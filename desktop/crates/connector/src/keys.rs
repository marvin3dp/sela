use secrecy::{ExposeSecret, SecretString};
use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::error::ErrorCode;

pub const REST_LIMITS: BudgetLimits = BudgetLimits { rpm: 10, rpd: 500 };
pub const SPEECH_LIMITS: BudgetLimits = BudgetLimits { rpm: 30, rpd: 300 };
/// Custom providers have no documented per-key quota; keep the ring out of the way.
pub const OPEN_LIMITS: BudgetLimits = BudgetLimits {
    rpm: 10_000,
    rpd: 1_000_000,
};
pub const MAX_KEYS: usize = 64;

/// How the key is presented to an upstream API.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum AuthMode {
    /// `x-goog-api-key` (Google Gemini).
    #[default]
    Google,
    /// `Authorization: Bearer <key>` (OpenAI-compatible).
    Bearer,
    /// `x-api-key` + `anthropic-version` (Anthropic Messages API).
    Anthropic,
    /// `Authorization: Token <key>` (Deepgram).
    Token,
}

#[derive(Debug, Clone, Copy, Serialize)]
pub struct BudgetLimits {
    pub rpm: usize,
    pub rpd: usize,
}

#[derive(Clone)]
pub struct KeyRingOptions {
    pub quota_cooldown_ms: u64,
    pub quota_cap_ms: u64,
    pub network_cooldown_ms: u64,
    pub auth: AuthMode,
    pub clock: Arc<dyn Fn() -> u64 + Send + Sync>,
}

impl Default for KeyRingOptions {
    fn default() -> Self {
        Self {
            quota_cooldown_ms: 4_000,
            quota_cap_ms: 45_000,
            network_cooldown_ms: 400,
            auth: AuthMode::Google,
            clock: Arc::new(system_now_ms),
        }
    }
}

fn system_now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn valid_key_chars(key: &str) -> bool {
    (4..=512).contains(&key.len())
        && key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

/// Accept the shapes people paste: one key, comma/newline/semicolon list,
/// or a JSON-ish array (quoted or bare). Object arrays are not key lists.
pub fn parse_keys(raw: &str) -> Vec<String> {
    let text = raw.trim();
    if text.is_empty() {
        return Vec::new();
    }
    let mut out = Vec::new();
    let push = |value: &str, out: &mut Vec<String>| {
        let key = value
            .trim()
            .trim_matches(|c| c == '"' || c == '\'')
            .to_string();
        if valid_key_chars(&key) && !out.contains(&key) {
            out.push(key);
        }
    };
    if text.starts_with('[') && text.ends_with(']') {
        let inner = text[1..text.len() - 1].trim();
        if inner.is_empty() {
            return out;
        }
        if inner.starts_with('{') {
            return out;
        }
        for part in inner.split([',', '\n', ';']) {
            push(part, &mut out);
        }
        return out;
    }
    for part in text.split(|c: char| c == ',' || c == '\n' || c == ';' || c.is_whitespace()) {
        push(part, &mut out);
    }
    out
}

pub fn mask_key(key: &str) -> String {
    // Short accepted keys would be revealed in full by a 4-char tail.
    if key.chars().count() <= 8 {
        return "…".to_string();
    }
    let tail: String = key
        .chars()
        .rev()
        .take(4)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    format!("…{tail}")
}

/// Masks every key. Used for status/diagnostics, never for requests.
#[derive(Debug, Clone, Serialize)]
pub struct KeyStatus {
    pub key: usize,
    pub tail: String,
    pub ready: bool,
    pub cooldown_ms: u64,
    pub quota: u64,
    pub ok: u64,
    pub models: Vec<ModelBudgetStatus>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ModelBudgetStatus {
    pub model: String,
    pub ready: bool,
    pub inflight: u32,
    pub hits_last_minute: usize,
    pub day_hits: u64,
    pub cooldown_ms: u64,
    pub quota: u64,
}

/// Masked settlement event for local usage history. It never contains the
/// secret API key.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct UsageEvent {
    pub at_ms: u64,
    pub key_index: usize,
    pub key_tail: String,
    pub model: String,
    pub outcome: String,
    pub latency_ms: Option<u64>,
    /// "translate", "compose" or "stt" for guarded calls; empty for raw settles.
    pub role: String,
    pub input_tokens: u64,
    pub output_tokens: u64,
    /// Audio duration processed by an STT call, in milliseconds. Speech-to-text
    /// providers bill by audio duration (per second/minute), not tokens, so
    /// this is the STT usage unit; 0 for text (AI) calls.
    pub audio_ms: u64,
    /// Provider id (set by the app-level usage sink; the ring leaves it empty).
    pub provider: String,
    /// Whether the settled call used an OpenAI/Anthropic-style custom provider.
    pub custom: bool,
}

struct Budget {
    hits: VecDeque<u64>,
    day: u64,
    day_reset: u64,
    cooling_until: u64,
    failures: u32,
    inflight: u32,
    ok: u64,
    quota: u64,
    limits: BudgetLimits,
}

impl Budget {
    fn new(limits: BudgetLimits) -> Self {
        Self {
            hits: VecDeque::new(),
            day: 0,
            day_reset: 0,
            cooling_until: 0,
            failures: 0,
            inflight: 0,
            ok: 0,
            quota: 0,
            limits,
        }
    }
    fn window(&mut self, now: u64) {
        let horizon = now.saturating_sub(60_000);
        while self.hits.front().is_some_and(|t| *t < horizon) {
            self.hits.pop_front();
        }
        if self.day_reset <= now {
            self.day_reset = now + 86_400_000;
            self.day = 0;
        }
    }
}

/// Provider prefix of a namespaced ring model id (`<kind>/<prefix>/<model>`
/// → `<prefix>`); empty when the id has no namespaced shape.
fn model_scope(model: &str) -> &str {
    let mut parts = model.split('/');
    let kind = parts.next().unwrap_or("");
    let prefix = parts.next().unwrap_or("");
    if kind.is_empty() || prefix.is_empty() || parts.next().is_none() {
        ""
    } else {
        prefix
    }
}

/// A key is eligible for a model when it is unscoped or its scope equals the
/// model's provider prefix. Scoped keys never match legacy/unscoped models.
fn scope_matches(scope: &str, model_scope: &str) -> bool {
    scope.is_empty() || (!model_scope.is_empty() && scope == model_scope)
}

struct KeyEntry {
    key: SecretString,
    index: usize,
    id: String,
    disabled: bool,
    auth: AuthMode,
    /// Provider prefix this key belongs to (e.g. "google", "deepseek"). Empty
    /// means unscoped: it matches any model id.
    scope: String,
    budgets: HashMap<String, Budget>,
}

impl KeyEntry {
    fn budget_mut(&mut self, model: &str, limits: BudgetLimits) -> &mut Budget {
        if !self.budgets.contains_key(model) {
            self.budgets.insert(model.to_string(), Budget::new(limits));
        }
        self.budgets.get_mut(model).unwrap()
    }
}

struct Inner {
    entries: Vec<KeyEntry>,
    cursor: usize,
    next_index: usize,
}

type UsageSink = Arc<dyn Fn(UsageEvent) + Send + Sync>;
type TierSink = Arc<dyn Fn(&str, &str) + Send + Sync>;

/// Multi-key pool. Budgets are tracked per (key, model/endpoint) instead of
/// globally, so live speech and REST translation never starve each other.
pub struct KeyRing {
    inner: Mutex<Inner>,
    opts: KeyRingOptions,
    usage: Mutex<Option<UsageSink>>,
    /// Last tier hint observed from provider quota errors, keyed by provider
    /// prefix ("google" → "free" | "payg").
    tier_hints: Mutex<HashMap<String, String>>,
    tier_sink: Mutex<Option<TierSink>>,
    /// Per-prefix runtime ceilings (rpm, rpd) from the provider tier table.
    prefix_limits: Mutex<HashMap<String, (usize, usize)>>,
}

#[derive(Clone)]
pub struct KeyLease {
    pub index: usize,
    pub key: SecretString,
    pub model: String,
    pub auth: AuthMode,
}

impl KeyLease {
    pub fn expose(&self) -> &str {
        self.key.expose_secret()
    }
}

impl std::fmt::Debug for KeyLease {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("KeyLease")
            .field("index", &self.index)
            .field("key", &mask_key(self.expose()))
            .field("model", &self.model)
            .finish()
    }
}

/// RAII lease guard: dropping it without settling releases the in-flight slot,
/// so hedged/cancelled futures cannot leak KeyRing inflight accounting.
pub struct KeyLeaseGuard {
    ring: Arc<KeyRing>,
    lease: Option<KeyLease>,
    started: std::time::Instant,
    role: &'static str,
}

impl KeyLeaseGuard {
    pub fn index(&self) -> usize {
        self.lease.as_ref().map(|l| l.index).unwrap_or(0)
    }
    pub fn model(&self) -> &str {
        self.lease.as_ref().map(|l| l.model.as_str()).unwrap_or("")
    }
    /// Lease view for HTTP clients (auth mode + secret); never persisted.
    pub fn lease_ref(&self) -> KeyLease {
        self.lease.clone().unwrap_or_else(|| KeyLease {
            index: 0,
            key: SecretString::from(String::new()),
            model: String::new(),
            auth: self.ring.opts.auth,
        })
    }
    pub fn expose(&self) -> &str {
        self.lease.as_ref().map(|l| l.expose()).unwrap_or("")
    }
    fn elapsed_ms(&self) -> u64 {
        self.started.elapsed().as_millis() as u64
    }
    pub fn ok(self) {
        self.ok_tokens(0, 0);
    }
    /// Settle a successful call with the provider-reported token usage.
    pub fn ok_tokens(mut self, input_tokens: u64, output_tokens: u64) {
        if let Some(l) = self.lease.take() {
            self.ring.ok_with_latency(
                l.index,
                &l.model,
                Some(self.elapsed_ms()),
                self.role,
                input_tokens,
                output_tokens,
                0,
            );
        }
    }
    /// Settle a successful STT call with the audio duration it processed
    /// (speech-to-text is billed per second of audio, not per token).
    pub fn ok_audio(mut self, audio_ms: u64) {
        if let Some(l) = self.lease.take() {
            self.ring.ok_with_latency(
                l.index,
                &l.model,
                Some(self.elapsed_ms()),
                self.role,
                0,
                0,
                audio_ms,
            );
        }
    }
    pub fn fail(mut self, code: ErrorCode, retry_after_ms: u64) {
        if let Some(l) = self.lease.take() {
            self.ring.fail_with_latency(
                l.index,
                &l.model,
                code,
                retry_after_ms,
                Some(self.elapsed_ms()),
                self.role,
            );
        }
    }
    pub fn release(mut self) {
        if let Some(l) = self.lease.take() {
            self.ring.release(l.index, &l.model);
        }
    }
}

impl Drop for KeyLeaseGuard {
    fn drop(&mut self) {
        if let Some(l) = self.lease.take() {
            self.ring.release(l.index, &l.model);
        }
    }
}

impl std::fmt::Debug for KeyLeaseGuard {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("KeyLeaseGuard")
            .field("index", &self.index())
            .field("key", &mask_key(self.expose()))
            .field("model", &self.model())
            .finish()
    }
}

impl KeyRing {
    pub fn new<I, S>(keys: I, opts: KeyRingOptions) -> Result<Self, ErrorCode>
    where
        I: IntoIterator<Item = S>,
        S: AsRef<str>,
    {
        let joined = keys
            .into_iter()
            .map(|s| s.as_ref().to_string())
            .collect::<Vec<_>>()
            .join(",");
        let parsed = parse_keys(&joined);
        let auth = opts.auth;
        Self::new_with_auth(parsed.into_iter().map(|k| (k, auth)).collect(), opts)
    }

    /// Build a pool whose keys may speak different wire protocols (e.g. a
    /// custom provider with OpenAI AI and Google Live STT keys in one ring).
    pub fn new_with_auth(
        entries: Vec<(String, AuthMode)>,
        opts: KeyRingOptions,
    ) -> Result<Self, ErrorCode> {
        let scoped = entries
            .into_iter()
            .map(|(key, auth)| (key, auth, String::new()))
            .collect();
        Self::new_scoped(scoped, opts)
    }

    /// Build a pool from `(key, auth, scope)` entries. A key is only ever
    /// picked for a model whose id prefix (`<kind>/<prefix>/<model>`) equals
    /// its `scope`, so one provider's key never reaches another provider's
    /// endpoint. The MAX_KEYS cap applies per scope; unscoped entries share
    /// the global `""` scope.
    pub fn new_scoped(
        entries: Vec<(String, AuthMode, String)>,
        opts: KeyRingOptions,
    ) -> Result<Self, ErrorCode> {
        if entries.is_empty() {
            return Err(ErrorCode::Config);
        }
        let mut out: Vec<(String, AuthMode, String)> = Vec::new();
        for (key, auth, scope) in entries {
            let parsed = parse_keys(&key);
            for k in parsed {
                if out
                    .iter()
                    .any(|(seen, a, s)| *a == auth && *s == scope && seen == &k)
                {
                    continue;
                }
                out.push((k, auth, scope.clone()));
            }
        }
        if out.is_empty() {
            return Err(ErrorCode::Config);
        }
        // Per-scope ceiling: the whole ring may exceed MAX_KEYS as long as
        // every provider stays within it.
        let mut counts: HashMap<&str, usize> = HashMap::new();
        for (_, _, scope) in &out {
            let count = counts.entry(scope.as_str()).or_insert(0);
            *count += 1;
            if *count > MAX_KEYS {
                return Err(ErrorCode::Config);
            }
        }
        let entries: Vec<KeyEntry> = out
            .into_iter()
            .enumerate()
            .map(|(i, (key, auth, scope))| {
                let id = mask_key(&key);
                KeyEntry {
                    key: SecretString::from(key),
                    index: i + 1,
                    id,
                    disabled: false,
                    auth,
                    scope,
                    budgets: HashMap::new(),
                }
            })
            .collect();
        let next_index = entries.len() + 1;
        Ok(Self {
            inner: Mutex::new(Inner {
                entries,
                cursor: 0,
                next_index,
            }),
            opts,
            usage: Mutex::new(None),
            tier_hints: Mutex::new(HashMap::new()),
            tier_sink: Mutex::new(None),
            prefix_limits: Mutex::new(HashMap::new()),
        })
    }

    /// Register an observer for tier hints observed in provider error bodies
    /// (`fn(prefix, tier)`).
    pub fn set_tier_sink(&self, sink: TierSink) {
        *self.tier_sink.lock().unwrap() = Some(sink);
    }

    /// Observe a provider error body (e.g. a 429 RESOURCE_EXHAUSTED payload).
    /// Gemini labels free-tier quota ids with `-FreeTier`; a quota error
    /// without that suffix means the project is on a paid (pay-as-you-go) tier.
    pub fn note_quota_body(&self, model: &str, body: &str) {
        let prefix = model.split('/').nth(1).unwrap_or("").to_string();
        if prefix.is_empty() {
            return;
        }
        let low = body.to_ascii_lowercase();
        let hint = if low.contains("freetier") || low.contains("free tier") {
            "free"
        } else if low.contains("quotaid")
            || low.contains("rate_limit")
            || low.contains("resource_exhausted")
        {
            "payg"
        } else {
            return;
        };
        let changed = {
            let mut map = self.tier_hints.lock().unwrap();
            let prev = map.insert(prefix.clone(), hint.to_string());
            prev.as_deref() != Some(hint)
        };
        if changed {
            let sink = self.tier_sink.lock().unwrap().clone();
            if let Some(sink) = sink {
                sink(&prefix, hint);
            }
        }
    }

    /// Last tier hint for a provider prefix ("free" | "payg"), if observed.
    pub fn tier_hint(&self, prefix: &str) -> Option<String> {
        self.tier_hints.lock().unwrap().get(prefix).cloned()
    }

    /// Apply a per-prefix RPM/RPD ceiling (from the provider tier table) to
    /// every existing budget and every future budget of models that belong to
    /// a provider with that prefix (`ai/<prefix>/<model>` / `stt/<prefix>/...`).
    /// The key may be kind-qualified (`"ai/google"` / `"stt/google"`) so Google
    /// AI and Google STT ceilings never overwrite each other; a bare prefix
    /// (`"openai"`) matches any kind. Zero means "no local ceiling" (leave the
    /// existing limit untouched).
    pub fn set_prefix_limits(&self, prefix: &str, rpm: usize, rpd: usize) {
        if prefix.is_empty() || (rpm == 0 && rpd == 0) {
            return;
        }
        let now = self.now();
        // Kind-qualified keys ("ai/google") match only their own kind: the
        // model name is `"<kind>/<provider>/<model>"` so it starts with
        // `"ai/google/"`. Bare prefixes match `"/<prefix>/"` in any kind.
        let qualified = prefix.contains('/');
        let marker = format!("/{prefix}/");
        let lead = format!("{prefix}/");
        let mut inner = self.inner.lock().unwrap();
        for entry in inner.entries.iter_mut() {
            for (name, b) in entry.budgets.iter_mut() {
                let hit = if qualified {
                    name.starts_with(&lead)
                } else {
                    name.contains(&marker)
                };
                if hit {
                    b.window(now);
                    if rpm > 0 {
                        b.limits.rpm = rpm.min(OPEN_LIMITS.rpm);
                    }
                    if rpd > 0 {
                        b.limits.rpd = rpd.min(OPEN_LIMITS.rpd);
                    }
                }
            }
        }
        // Merge a partial-zero update with the stored pair so future budgets
        // keep the same nonzero component existing budgets just kept.
        let mut guard = self.prefix_limits.lock().unwrap();
        let (prev_rpm, prev_rpd) = guard.get(prefix).copied().unwrap_or((0, 0));
        guard.insert(
            prefix.to_string(),
            (
                if rpm > 0 { rpm } else { prev_rpm },
                if rpd > 0 { rpd } else { prev_rpd },
            ),
        );
    }

    fn prefix_limits_for(&self, model: &str, limits: BudgetLimits) -> BudgetLimits {
        // Models are `"<kind>/<prefix>/<rest>"` (e.g. `ai/google/model` or
        // `stt/google/model`). Look the kind-qualified key up first, then fall
        // back to the bare prefix key for legacy callers.
        let mut parts = model.split('/');
        let kind = parts.next().unwrap_or("");
        let prefix = parts.next().unwrap_or("");
        let qualified = if kind.is_empty() || prefix.is_empty() {
            None
        } else {
            Some(format!("{kind}/{prefix}"))
        };
        let guard = self.prefix_limits.lock().unwrap();
        let found = qualified
            .as_deref()
            .and_then(|k| guard.get(k).copied())
            .or_else(|| guard.get(prefix).copied());
        match found {
            Some((rpm, rpd)) => BudgetLimits {
                rpm: if rpm > 0 {
                    rpm.min(OPEN_LIMITS.rpm)
                } else {
                    limits.rpm
                },
                rpd: if rpd > 0 {
                    rpd.min(OPEN_LIMITS.rpd)
                } else {
                    limits.rpd
                },
            },
            None => limits,
        }
    }

    /// Observe provider rate-limit headers (OpenAI `x-ratelimit-limit-requests`,
    /// Anthropic `anthropic-ratelimit-requests-limit`) and remember the best
    /// observed per-minute ceiling for the provider prefix. A high ceiling
    /// (above the free REST budget) signals a paid/pay-as-you-go plan.
    /// Also applies the observed ceiling as the budget for `model` so local
    /// throttling follows the account's real limit without restarting.
    pub fn note_rate_headers(&self, model: &str, headers: &http::HeaderMap) {
        let limit = headers
            .get("x-ratelimit-limit-requests")
            .or_else(|| headers.get("anthropic-ratelimit-requests-limit"))
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.trim().parse::<usize>().ok());
        let Some(rpm) = limit.filter(|r| *r > 0) else {
            return;
        };
        let prefix = model.split('/').nth(1).unwrap_or("").to_string();
        if prefix.is_empty() {
            return;
        }
        let prev = self.tier_hints.lock().unwrap().get(&prefix).cloned();
        let high = rpm > REST_LIMITS.rpm;
        let next = if high { "payg" } else { "free" }.to_string();
        let changed = prev.as_deref() != Some(next.as_str());
        if changed {
            self.tier_hints
                .lock()
                .unwrap()
                .insert(prefix.clone(), next.clone());
            let sink = self.tier_sink.lock().unwrap().clone();
            if let Some(sink) = sink {
                sink(&prefix, &next);
            }
        }
        // Apply the provider-reported ceiling to this model's budgets (capped
        // to a sane local maximum so a stale/incorrect header cannot unthrottle
        // the ring; RPD is left to the tier table).
        let capped = rpm.min(OPEN_LIMITS.rpm);
        let now = self.now();
        let mut inner = self.inner.lock().unwrap();
        for entry in inner.entries.iter_mut() {
            if let Some(b) = entry.budgets.get_mut(model) {
                b.window(now);
                b.limits.rpm = capped;
            }
        }
    }

    pub fn from_raw(raw: &str, opts: KeyRingOptions) -> Result<Self, ErrorCode> {
        Self::new(parse_keys(raw), opts)
    }

    pub fn size(&self) -> usize {
        self.inner.lock().unwrap().entries.len()
    }

    fn now(&self) -> u64 {
        (self.opts.clock)()
    }

    pub fn usable_for(&self, model: &str, limits: BudgetLimits) -> usize {
        let limits = self.prefix_limits_for(model, limits);
        let now = self.now();
        let model_scope = model_scope(model);
        let mut inner = self.inner.lock().unwrap();
        let mut count = 0usize;
        for entry in inner.entries.iter_mut() {
            if entry.disabled || !scope_matches(&entry.scope, model_scope) {
                continue;
            }
            let b = entry.budget_mut(model, limits);
            b.window(now);
            if b.cooling_until <= now && b.hits.len() < b.limits.rpm && b.day < b.limits.rpd as u64
            {
                count += 1;
            }
        }
        count
    }

    /// Least-loaded usable key for this model, with round-robin tie-breaking.
    pub fn pick(&self, model: &str, limits: BudgetLimits) -> Option<KeyLease> {
        self.pick_auth(model, limits, None)
    }

    /// Like `pick`, restricted to keys that authenticate with `auth` when given.
    /// A mixed pool (e.g. OpenAI AI + Google STT) must never hand a Bearer key
    /// to a Google endpoint.
    pub fn pick_auth(
        &self,
        model: &str,
        limits: BudgetLimits,
        auth: Option<AuthMode>,
    ) -> Option<KeyLease> {
        let limits = self.prefix_limits_for(model, limits);
        let now = self.now();
        let model_scope = model_scope(model);
        let mut inner = self.inner.lock().unwrap();
        let len = inner.entries.len();
        let cursor = inner.cursor;
        let mut best: Option<(u32, usize, usize)> = None;
        for (pos, entry) in inner.entries.iter_mut().enumerate() {
            if entry.disabled
                || auth.is_some_and(|a| entry.auth != a)
                || !scope_matches(&entry.scope, model_scope)
            {
                continue;
            }
            let b = entry.budget_mut(model, limits);
            b.window(now);
            if b.cooling_until > now || b.hits.len() >= b.limits.rpm || b.day >= b.limits.rpd as u64
            {
                continue;
            }
            let order = (pos + cursor) % len;
            let cand = (b.inflight, order, pos);
            if best.is_none_or(|cur| (cand.0, cand.1) < (cur.0, cur.1)) {
                best = Some(cand);
            }
        }
        let (_, _, pos) = best?;
        let entry = &mut inner.entries[pos];
        let key = entry.key.clone();
        let index = entry.index;
        let auth = entry.auth;
        let b = entry.budget_mut(model, limits);
        b.hits.push_back(now);
        b.day = b.day.saturating_add(1);
        b.inflight += 1;
        inner.cursor = (cursor + 1) % len;
        Some(KeyLease {
            index,
            key,
            model: model.to_string(),
            auth,
        })
    }

    /// RAII variant of [`pick`] for async callers: releases the in-flight slot
    /// automatically if the future is dropped (hedge loser, cancellation, abort).
    pub fn pick_guard(
        self: &Arc<Self>,
        model: &str,
        limits: BudgetLimits,
    ) -> Option<KeyLeaseGuard> {
        self.pick_guard_role("translate", model, limits)
    }

    /// Like [`pick_guard`] but tags the settled usage event with a role
    /// ("translate", "compose", "stt").
    pub fn pick_guard_role(
        self: &Arc<Self>,
        role: &'static str,
        model: &str,
        limits: BudgetLimits,
    ) -> Option<KeyLeaseGuard> {
        self.pick_guard_auth(role, model, limits, None)
    }

    /// Role-tagged guard restricted to keys using `auth` (see `pick_auth`).
    pub fn pick_guard_auth(
        self: &Arc<Self>,
        role: &'static str,
        model: &str,
        limits: BudgetLimits,
        auth: Option<AuthMode>,
    ) -> Option<KeyLeaseGuard> {
        self.pick_auth(model, limits, auth)
            .map(|lease| KeyLeaseGuard {
                ring: Arc::clone(self),
                lease: Some(lease),
                started: std::time::Instant::now(),
                role,
            })
    }

    /// Earliest delay (ms) until any enabled key can serve `model`, or `None`
    /// when every eligible key is retired/disabled and no cooldown can recover it.
    /// `auth` restricts the pool to keys speaking that wire protocol (mixed-auth rings).
    pub fn next_available_ms(
        &self,
        model: &str,
        limits: BudgetLimits,
        auth: Option<AuthMode>,
    ) -> Option<u64> {
        let limits = self.prefix_limits_for(model, limits);
        let now = self.now();
        let model_scope = model_scope(model);
        let mut inner = self.inner.lock().unwrap();
        let mut any_enabled = false;
        let mut best: Option<u64> = None;
        for entry in inner.entries.iter_mut() {
            if entry.disabled
                || auth.is_some_and(|a| entry.auth != a)
                || !scope_matches(&entry.scope, model_scope)
            {
                continue;
            }
            any_enabled = true;
            let b = entry.budget_mut(model, limits);
            b.window(now);
            if b.cooling_until > now {
                let wait = b.cooling_until - now;
                best = Some(best.map_or(wait, |cur| cur.min(wait)));
                continue;
            }
            if b.hits.len() >= b.limits.rpm {
                let wait = b
                    .hits
                    .front()
                    .map(|t| t.saturating_add(60_000).saturating_sub(now).max(1))
                    .unwrap_or(60_000);
                best = Some(best.map_or(wait, |cur| cur.min(wait)));
                continue;
            }
            if b.day >= b.limits.rpd as u64 {
                let wait = b.day_reset.saturating_sub(now).max(1);
                best = Some(best.map_or(wait, |cur| cur.min(wait)));
                continue;
            }
            return Some(0);
        }
        if !any_enabled {
            return None;
        }
        Some(best.unwrap_or(0))
    }

    /// Whether the ring holds any key that authenticates with `auth` (or any
    /// key at all when `None`), enabled or disabled. Distinguishes "no key for
    /// this provider" (Config) from "every matching key was rejected" (Auth).
    pub fn has_auth(&self, auth: Option<AuthMode>) -> bool {
        let inner = self.inner.lock().unwrap();
        inner
            .entries
            .iter()
            .any(|e| auth.is_none_or(|a| e.auth == a))
    }

    /// Whether the ring holds any key (enabled or disabled) eligible for
    /// `model`'s provider scope and `auth`. Distinguishes "no key for this
    /// provider" (Config) from "every matching key was rejected" (Auth).
    pub fn has_key_for(&self, model: &str, auth: Option<AuthMode>) -> bool {
        let model_scope = model_scope(model);
        let inner = self.inner.lock().unwrap();
        inner
            .entries
            .iter()
            .any(|e| auth.is_none_or(|a| e.auth == a) && scope_matches(&e.scope, model_scope))
    }

    fn with_budget<F: FnOnce(&mut KeyEntry, u64)>(&self, index: usize, f: F) {
        let now = self.now();
        let mut inner = self.inner.lock().unwrap();
        if let Some(entry) = inner.entries.iter_mut().find(|e| e.index == index) {
            f(entry, now);
        }
    }

    pub fn release(&self, index: usize, model: &str) {
        self.with_budget(index, |entry, _| {
            if let Some(b) = entry.budgets.get_mut(model) {
                b.inflight = b.inflight.saturating_sub(1);
            }
        });
    }

    /// Register an observer for settled key outcomes (used by the native
    /// history database). The callback runs outside the ring lock and only
    /// receives masked key metadata.
    pub fn set_usage_sink(&self, sink: UsageSink) {
        *self.usage.lock().unwrap() = Some(sink);
    }

    fn report_usage(&self, event: UsageEvent) {
        let sink = self.usage.lock().unwrap().clone();
        if let Some(sink) = sink {
            sink(event);
        }
    }

    pub fn ok(&self, index: usize, model: &str) {
        self.ok_with_latency(index, model, None, "", 0, 0, 0);
    }

    #[allow(clippy::too_many_arguments)]
    fn ok_with_latency(
        &self,
        index: usize,
        model: &str,
        latency_ms: Option<u64>,
        role: &'static str,
        input_tokens: u64,
        output_tokens: u64,
        audio_ms: u64,
    ) {
        let info = {
            let now = self.now();
            let mut inner = self.inner.lock().unwrap();
            inner
                .entries
                .iter_mut()
                .find(|entry| entry.index == index)
                .and_then(|entry| {
                    let b = entry.budgets.get_mut(model)?;
                    b.inflight = b.inflight.saturating_sub(1);
                    b.ok += 1;
                    b.failures = 0;
                    Some((entry.id.clone(), now, entry.auth))
                })
        };
        if let Some((key_tail, at_ms, auth)) = info {
            self.report_usage(UsageEvent {
                at_ms,
                key_index: index,
                key_tail,
                model: model.to_string(),
                outcome: "ok".into(),
                latency_ms,
                role: role.to_string(),
                input_tokens,
                output_tokens,
                audio_ms,
                provider: String::new(),
                custom: auth != AuthMode::Google,
            });
        }
    }

    pub fn fail(&self, index: usize, model: &str, code: ErrorCode, retry_after_ms: u64) {
        self.fail_with_latency(index, model, code, retry_after_ms, None, "");
    }

    fn fail_with_latency(
        &self,
        index: usize,
        model: &str,
        code: ErrorCode,
        retry_after_ms: u64,
        latency_ms: Option<u64>,
        role: &'static str,
    ) {
        let outcome = code.as_str().to_string();
        let info = {
            let now = self.now();
            let mut inner = self.inner.lock().unwrap();
            inner
                .entries
                .iter_mut()
                .find(|entry| entry.index == index)
                .and_then(|entry| {
                    let b = entry.budgets.get_mut(model)?;
                    b.inflight = b.inflight.saturating_sub(1);
                    match code {
                        ErrorCode::Auth => entry.disabled = true,
                        ErrorCode::Quota => {
                            b.quota += 1;
                            b.failures = b.failures.saturating_add(1);
                            let exp = 2u64.saturating_pow(b.failures.saturating_sub(1).min(16));
                            let step = self
                                .opts
                                .quota_cooldown_ms
                                .saturating_mul(exp)
                                .min(self.opts.quota_cap_ms);
                            let jitter = (step as f64 * 0.2 * rand::random::<f64>()) as u64;
                            let retry_after = retry_after_ms.min(self.opts.quota_cap_ms);
                            b.cooling_until =
                                now.saturating_add(retry_after.max(step.saturating_add(jitter)));
                        }
                        ErrorCode::Network => {
                            b.cooling_until = b
                                .cooling_until
                                .max(now.saturating_add(self.opts.network_cooldown_ms));
                        }
                        // Non-rotatable request/schema/model errors do not cool down a healthy key.
                        _ => {}
                    }
                    Some((entry.id.clone(), now, entry.auth))
                })
        };
        if let Some((key_tail, at_ms, auth)) = info {
            self.report_usage(UsageEvent {
                at_ms,
                key_index: index,
                key_tail,
                model: model.to_string(),
                outcome,
                latency_ms,
                role: role.to_string(),
                input_tokens: 0,
                output_tokens: 0,
                audio_ms: 0,
                provider: String::new(),
                custom: auth != AuthMode::Google,
            });
        }
    }

    /// Add keys at runtime without restarting an active session. Returns the
    /// number of genuinely new or revived entries.
    pub fn add_keys(&self, raw: &str) -> usize {
        self.add_keys_with_auth(raw, self.opts.auth)
    }

    /// Add keys at runtime scoped to one provider prefix (see `new_scoped`).
    pub fn add_keys_scoped(&self, raw: &str, auth: AuthMode, scope: &str) -> usize {
        let parsed = parse_keys(raw);
        let mut inner = self.inner.lock().unwrap();
        let mut added = 0usize;
        for key in parsed {
            if let Some(existing) = inner
                .entries
                .iter_mut()
                .find(|e| e.key.expose_secret() == key && e.auth == auth && e.scope == scope)
            {
                if existing.disabled {
                    existing.disabled = false;
                    existing.budgets.clear();
                    added += 1;
                }
                continue;
            }
            let scope_count = inner.entries.iter().filter(|e| e.scope == scope).count();
            if scope_count >= MAX_KEYS {
                break;
            }
            let index = inner.next_index;
            inner.next_index += 1;
            let id = mask_key(&key);
            inner.entries.push(KeyEntry {
                key: SecretString::from(key),
                index,
                id,
                disabled: false,
                auth,
                scope: scope.to_string(),
                budgets: HashMap::new(),
            });
            added += 1;
        }
        added
    }

    /// Add keys for a specific wire protocol (mixed-auth rings cannot use the
    /// ring-level default auth). Unscoped: matches any model id.
    pub fn add_keys_with_auth(&self, raw: &str, auth: AuthMode) -> usize {
        self.add_keys_scoped(raw, auth, "")
    }

    /// Remove one key by its stable index.
    pub fn remove(&self, index: usize) -> bool {
        let mut inner = self.inner.lock().unwrap();
        let before = inner.entries.len();
        inner.entries.retain(|e| e.index != index);
        inner.entries.len() != before
    }

    /// Internal: copy the raw key at an index for persistent storage editing.
    pub fn key_at(&self, index: usize) -> Option<String> {
        let inner = self.inner.lock().unwrap();
        inner
            .entries
            .iter()
            .find(|e| e.index == index)
            .map(|e| e.key.expose_secret().to_string())
    }

    pub fn retry_after_ms(headers: &http::HeaderMap, fallback: u64) -> u64 {
        let Some(raw) = headers.get("retry-after").and_then(|v| v.to_str().ok()) else {
            return fallback;
        };
        if let Ok(seconds) = raw.trim().parse::<f64>() {
            if !seconds.is_finite() || seconds < 0.0 {
                return fallback;
            }
            return (seconds * 1000.0).min(u64::MAX as f64 / 4.0) as u64;
        }
        if let Ok(at) = httpdate::parse_http_date(raw.trim()) {
            if let Ok(now) = SystemTime::now().duration_since(UNIX_EPOCH) {
                let now = now.as_secs() as i64;
                let at = at
                    .duration_since(UNIX_EPOCH)
                    .map(|d| d.as_secs() as i64)
                    .unwrap_or(0);
                return ((at - now).max(0) as u64).saturating_mul(1000);
            }
        }
        fallback
    }

    /// Aggregate view across every model/endpoint budget for the GUI.
    /// Never creates a placeholder budget and never exposes raw key material.
    pub fn overview(&self) -> Vec<KeyStatus> {
        let now = self.now();
        let mut inner = self.inner.lock().unwrap();
        inner
            .entries
            .iter_mut()
            .map(|entry| {
                let disabled = entry.disabled;
                let key_index = entry.index;
                let tail = entry.id.clone();
                let mut models = Vec::new();
                for (name, mb) in entry.budgets.iter_mut() {
                    mb.window(now);
                    models.push(ModelBudgetStatus {
                        model: name.clone(),
                        ready: !disabled
                            && mb.cooling_until <= now
                            && mb.hits.len() < mb.limits.rpm
                            && mb.day < mb.limits.rpd as u64,
                        inflight: mb.inflight,
                        hits_last_minute: mb.hits.len(),
                        day_hits: mb.day,
                        cooldown_ms: mb.cooling_until.saturating_sub(now),
                        quota: mb.quota,
                    });
                }
                let ready = !disabled && (models.is_empty() || models.iter().any(|m| m.ready));
                let cooldown_ms = if ready {
                    0
                } else {
                    models.iter().map(|m| m.cooldown_ms).min().unwrap_or(0)
                };
                KeyStatus {
                    key: key_index,
                    tail,
                    ready,
                    cooldown_ms,
                    quota: models.iter().map(|m| m.quota).sum(),
                    ok: entry.budgets.values().map(|b| b.ok).sum(),
                    models,
                }
            })
            .collect()
    }

    pub fn status(&self, model: &str) -> Vec<KeyStatus> {
        let now = self.now();
        let mut inner = self.inner.lock().unwrap();
        inner
            .entries
            .iter_mut()
            .map(|entry| {
                let disabled = entry.disabled;
                let key_index = entry.index;
                let tail = entry.id.clone();
                let (ready, cooldown_ms, quota, ok) = match entry.budgets.get_mut(model) {
                    Some(b) => {
                        b.window(now);
                        (
                            !disabled
                                && b.cooling_until <= now
                                && b.hits.len() < b.limits.rpm
                                && b.day < b.limits.rpd as u64,
                            b.cooling_until.saturating_sub(now),
                            b.quota,
                            b.ok,
                        )
                    }
                    // No budget yet: the key has never been used for this model.
                    None => (!disabled, 0, 0, 0),
                };
                let models = entry
                    .budgets
                    .iter_mut()
                    .map(|(name, mb)| {
                        mb.window(now);
                        ModelBudgetStatus {
                            model: name.clone(),
                            ready: !disabled
                                && mb.cooling_until <= now
                                && mb.hits.len() < mb.limits.rpm
                                && mb.day < mb.limits.rpd as u64,
                            inflight: mb.inflight,
                            hits_last_minute: mb.hits.len(),
                            day_hits: mb.day,
                            cooldown_ms: mb.cooling_until.saturating_sub(now),
                            quota: mb.quota,
                        }
                    })
                    .collect();
                KeyStatus {
                    key: key_index,
                    tail,
                    ready,
                    cooldown_ms,
                    quota,
                    ok,
                    models,
                }
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    const A: &str = "AQ.FakeKeyForTestsAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1";
    const B: &str = "AQ.FakeKeyForTestsBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB2";

    #[test]
    fn kind_qualified_prefix_limits_keep_ai_and_stt_google_separate() {
        let now = Arc::new(AtomicU64::new(1_000_000));
        let clock = now.clone();
        let ring = KeyRing::new(
            [A],
            KeyRingOptions {
                clock: Arc::new(move || clock.load(Ordering::SeqCst)),
                ..opts()
            },
        )
        .unwrap();
        ring.set_prefix_limits("ai/google", 2, 50);
        ring.set_prefix_limits("stt/google", 4, 300);
        // Pre-existing budgets also pick up the right kind ceiling.
        let lim = OPEN_LIMITS;
        for _ in 0..2 {
            ring.pick("ai/google/x", lim).unwrap();
        }
        assert!(
            ring.pick("ai/google/x", lim).is_none(),
            "AI Google ceiling is 2 RPM"
        );
        for _ in 0..4 {
            ring.pick("stt/google/y", lim).unwrap();
        }
        assert!(
            ring.pick("stt/google/y", lim).is_none(),
            "STT Google ceiling is 4 RPM, not overwritten by AI"
        );
        // next_available_ms uses the same prefix ceiling.
        let wait = ring
            .next_available_ms("ai/google/x", lim, None)
            .expect("AI budget cools down");
        assert!(wait > 0);
        // A bare prefix still applies to every matching kind (legacy callers).
        ring.set_prefix_limits("other", 1, 10);
        ring.pick("ai/other/z", lim).unwrap();
        assert!(ring.pick("ai/other/z", lim).is_none());
        ring.pick("stt/other/z", lim).unwrap();
        assert!(ring.pick("stt/other/z", lim).is_none());
        // A newer kind ceiling updates only its own kind.
        ring.set_prefix_limits("ai/google", 10, 500);
        assert!(ring.pick("ai/google/x", lim).is_some());
        assert!(
            ring.pick("stt/google/y", lim).is_none(),
            "STT ceiling stays at 4 RPM"
        );
    }

    #[test]
    fn next_available_ms_returns_none_when_no_key_matches_auth() {
        let ring = KeyRing::new_with_auth(
            vec![("AQ.google-key-aaaa1111".to_string(), AuthMode::Google)],
            opts(),
        )
        .unwrap();
        assert!(ring.has_auth(Some(AuthMode::Google)));
        assert!(!ring.has_auth(Some(AuthMode::Bearer)));
        assert_eq!(
            ring.next_available_ms("stt/openai/whisper-1", OPEN_LIMITS, Some(AuthMode::Bearer)),
            None
        );
    }

    #[test]
    fn quota_body_hints_tier_and_rate_headers_raise_local_budget() {
        let ring = KeyRing::new_with_auth(
            vec![("sk-key-aaaa1111".to_string(), AuthMode::Bearer)],
            opts(),
        )
        .unwrap();
        ring.note_quota_body(
            "ai/openai/gpt-6.2-sol",
            r#"{"error":{"code":"rate_limit_exceeded"}}"#,
        );
        assert_eq!(ring.tier_hint("openai").as_deref(), Some("payg"));
        ring.note_quota_body(
            "ai/google/gemini-3.5-flash-lite",
            r#"{"error":{"status":"RESOURCE_EXHAUSTED","details":[{"violations":[{"quotaId":"GenerateRequestsPerMinutePerProjectPerModel-FreeTier"}]}]}}"#,
        );
        assert_eq!(ring.tier_hint("google").as_deref(), Some("free"));
        // Rate headers above the free REST budget mark the provider pay-as-you-go.
        let mut headers = http::HeaderMap::new();
        headers.insert("x-ratelimit-limit-requests", "500".parse().unwrap());
        ring.note_rate_headers("ai/openai/gpt-6.2-sol", &headers);
        assert_eq!(ring.tier_hint("openai").as_deref(), Some("payg"));
        // Per-prefix ceilings apply to existing budgets and future picks.
        ring.set_prefix_limits("openai", 3, 50);
        let lease = ring
            .pick_auth("ai/openai/gpt-6.2-sol", OPEN_LIMITS, Some(AuthMode::Bearer))
            .unwrap();
        let st = ring.overview();
        let m = st[0]
            .models
            .iter()
            .find(|m| m.model == "ai/openai/gpt-6.2-sol")
            .unwrap();
        assert!(m.ready);
        ring.ok(lease.index, "ai/openai/gpt-6.2-sol");
        let r1 = ring.pick_auth("ai/openai/gpt-6.2-sol", OPEN_LIMITS, Some(AuthMode::Bearer));
        ring.ok(r1.unwrap().index, "ai/openai/gpt-6.2-sol");
        let r2 = ring.pick_auth("ai/openai/gpt-6.2-sol", OPEN_LIMITS, Some(AuthMode::Bearer));
        ring.ok(r2.unwrap().index, "ai/openai/gpt-6.2-sol");
        // 3 hits in the minute at a 3 RPM ceiling: the next pick must wait.
        assert!(
            ring.pick_auth("ai/openai/gpt-6.2-sol", OPEN_LIMITS, Some(AuthMode::Bearer))
                .is_none(),
            "prefix RPM ceiling throttles the 4th pick"
        );
        // Other prefixes are unaffected.
        assert!(ring
            .pick_auth(
                "ai/google/gemini-3.5-flash-lite",
                REST_LIMITS,
                Some(AuthMode::Bearer)
            )
            .is_some());
    }

    #[test]
    fn balance_is_not_rotatable_and_keeps_key_enabled() {
        let ring = KeyRing::new([A], opts()).unwrap();
        let lim = BudgetLimits { rpm: 100, rpd: 100 };
        let lease = ring.pick("m", lim).unwrap();
        ring.fail(lease.index, "m", ErrorCode::Balance, 0);
        // Balance is account-wide: the key is not disabled, and no cooldown is set.
        let st = &ring.overview()[0];
        assert!(
            st.ready,
            "a BALANCE failure must not retire or cool the key"
        );
        assert_eq!(st.quota, 0);
    }

    fn opts() -> KeyRingOptions {
        KeyRingOptions::default()
    }

    #[test]
    fn parses_every_pasted_shape() {
        assert_eq!(parse_keys(A), vec![A]);
        assert_eq!(parse_keys(&format!("{A},{B}")), vec![A, B]);
        assert_eq!(parse_keys(&format!("{A}\n{B}")), vec![A, B]);
        assert_eq!(parse_keys(&format!("{A}; {B}")), vec![A, B]);
        assert_eq!(parse_keys(&format!("[{A}, {B}]")), vec![A, B]);
        assert_eq!(parse_keys(&format!("[\"{A}\",\"{B}\"]")), vec![A, B]);
        assert_eq!(parse_keys(&format!("{A},{A}")), vec![A]);
        assert!(parse_keys("   ").is_empty());
        assert!(parse_keys("[{},{}]").is_empty());
        assert!(parse_keys("abc").is_empty());
    }

    #[test]
    fn masks_keys_in_all_diagnostics() {
        let ring = KeyRing::new([A, B], opts()).unwrap();
        let status = ring.status("m");
        assert_eq!(status.len(), 2);
        let json = serde_json::to_string(&status).unwrap();
        assert!(!json.contains(A));
        assert_eq!(mask_key(A), "…AAA1");
        assert_eq!(mask_key("abcd"), "…");
        assert_eq!(mask_key("12345678"), "…");
        assert_eq!(mask_key("123456789"), "…6789");
    }

    #[test]
    fn spreads_work_across_keys() {
        let ring = KeyRing::new([A, B], opts()).unwrap();
        let a = ring.pick("m", REST_LIMITS).unwrap();
        let b = ring.pick("m", REST_LIMITS).unwrap();
        assert_ne!(a.expose(), b.expose());
        ring.ok(a.index, "m");
        ring.ok(b.index, "m");
        let mut again = vec![
            ring.pick("m", REST_LIMITS).unwrap().expose().to_string(),
            ring.pick("m", REST_LIMITS).unwrap().expose().to_string(),
        ];
        again.sort();
        let mut expected = vec![A.to_string(), B.to_string()];
        expected.sort();
        assert_eq!(again, expected);
    }

    #[test]
    fn quota_parks_only_that_key_until_cooldown() {
        let now = Arc::new(AtomicU64::new(1_000_000));
        let clock = now.clone();
        let ring = KeyRing::new(
            [A, B],
            KeyRingOptions {
                quota_cooldown_ms: 4_000,
                clock: Arc::new(move || clock.load(Ordering::SeqCst)),
                ..opts()
            },
        )
        .unwrap();
        let first = ring.pick("m", REST_LIMITS).unwrap();
        ring.fail(first.index, "m", ErrorCode::Quota, 0);
        assert_eq!(ring.usable_for("m", REST_LIMITS), 1);
        for _ in 0..4 {
            let le = ring.pick("m", REST_LIMITS).unwrap();
            assert_ne!(le.expose(), first.expose());
            ring.ok(le.index, "m");
        }
        now.fetch_add(4000 + 800 + 1, Ordering::SeqCst);
        assert!(ring.usable_for("m", REST_LIMITS) == 1 || ring.usable_for("m", REST_LIMITS) == 2);
        assert!(ring.pick("m", REST_LIMITS).is_some());
    }

    #[test]
    fn rejected_key_retires_only_itself() {
        let ring = KeyRing::new([A, B], opts()).unwrap();
        let first = ring.pick("m", REST_LIMITS).unwrap();
        ring.fail(first.index, "m", ErrorCode::Auth, 0);
        assert_eq!(ring.usable_for("m", REST_LIMITS), 1);
        let second = ring.pick("m", REST_LIMITS).unwrap();
        assert_ne!(second.expose(), first.expose());
    }

    #[test]
    fn per_minute_window_slides() {
        let now = Arc::new(AtomicU64::new(5_000_000));
        let clock = now.clone();
        let ring = KeyRing::new(
            [A],
            KeyRingOptions {
                clock: Arc::new(move || clock.load(Ordering::SeqCst)),
                ..opts()
            },
        )
        .unwrap();
        let limits = BudgetLimits { rpm: 2, rpd: 100 };
        assert!(ring.pick("m", limits).is_some());
        assert!(ring.pick("m", limits).is_some());
        assert!(ring.pick("m", limits).is_none());
        now.fetch_add(60_001, Ordering::SeqCst);
        assert!(ring.pick("m", limits).is_some());
    }

    #[test]
    fn model_budgets_are_independent() {
        let now = Arc::new(AtomicU64::new(1));
        let clock = now.clone();
        let ring = KeyRing::new(
            [A],
            KeyRingOptions {
                clock: Arc::new(move || clock.load(Ordering::SeqCst)),
                ..opts()
            },
        )
        .unwrap();
        let lim = BudgetLimits { rpm: 1, rpd: 100 };
        assert!(ring.pick("flash-3.1", lim).is_some());
        assert!(
            ring.pick("flash-3.1", lim).is_none(),
            "same model budget exhausted"
        );
        assert!(
            ring.pick("live", lim).is_some(),
            "speech budget stays independent"
        );
    }

    #[test]
    fn retry_after_header_is_honoured() {
        let mut headers = http::HeaderMap::new();
        headers.insert("retry-after", "3".parse().unwrap());
        assert_eq!(KeyRing::retry_after_ms(&headers, 0), 3000);
        headers.insert("retry-after", "not-a-date".parse().unwrap());
        assert_eq!(KeyRing::retry_after_ms(&headers, 123), 123);
    }
    #[test]
    fn pick_after_removal_spreads_and_never_picks_disabled_key() {
        let ring = KeyRing::new([A, B, "fake-key-cccc3333", "fake-key-dddd4444"], opts()).unwrap();
        assert!(ring.remove(2), "remove middle key");
        let first = ring.pick("m", REST_LIMITS).unwrap();
        assert_eq!(first.index, 1);
        ring.fail(first.index, "m", ErrorCode::Auth, 0);
        let mut seen = std::collections::HashSet::new();
        let lim = BudgetLimits { rpm: 100, rpd: 100 };
        for _ in 0..2 {
            let lease = ring.pick("m", lim).unwrap();
            seen.insert(lease.index);
        }
        assert_eq!(seen.len(), 2, "remaining keys share the load");
    }

    #[test]
    fn daily_budget_is_enforced_and_rolls_over() {
        let now = Arc::new(std::sync::atomic::AtomicU64::new(10_000));
        let clock = now.clone();
        let ring = KeyRing::new(
            [A],
            KeyRingOptions {
                clock: Arc::new(move || clock.load(std::sync::atomic::Ordering::SeqCst)),
                ..opts()
            },
        )
        .unwrap();
        let lim = BudgetLimits { rpm: 100, rpd: 2 };
        let first = ring.pick("m", lim).unwrap();
        ring.ok(first.index, "m");
        let second = ring.pick("m", lim).unwrap();
        ring.ok(second.index, "m");
        assert!(
            ring.pick("m", lim).is_none(),
            "third request exceeds daily budget"
        );
        assert_eq!(ring.status("m")[0].models[0].day_hits, 2);
        now.fetch_add(86_400_001, std::sync::atomic::Ordering::SeqCst);
        assert!(
            ring.pick("m", lim).is_some(),
            "new day resets the daily budget"
        );
    }

    #[test]
    fn lease_guard_releases_inflight_on_drop_and_settle() {
        let ring = Arc::new(KeyRing::new([A, B], opts()).unwrap());
        let lim = BudgetLimits { rpm: 100, rpd: 100 };
        let guard = ring.pick_guard("m", lim).unwrap();
        assert_eq!(ring.status("m")[0].models[0].inflight, 1);
        drop(guard);
        assert_eq!(
            ring.status("m")[0].models[0].inflight,
            0,
            "Drop releases inflight"
        );
        let guard = ring.pick_guard("m", lim).unwrap();
        guard.fail(ErrorCode::Network, 0);
        let total_inflight: u32 = ring.status("m").iter().map(|k| k.models[0].inflight).sum();
        assert_eq!(total_inflight, 0);
    }

    #[test]
    fn next_available_ms_reflects_cooldown_and_disabled_keys() {
        let now = Arc::new(std::sync::atomic::AtomicU64::new(1_000_000));
        let clock = now.clone();
        let ring = KeyRing::new(
            [A, B],
            KeyRingOptions {
                quota_cooldown_ms: 4_000,
                clock: Arc::new(move || clock.load(std::sync::atomic::Ordering::SeqCst)),
                ..opts()
            },
        )
        .unwrap();
        let lim = BudgetLimits { rpm: 100, rpd: 100 };
        let a = ring.pick("m", lim).unwrap();
        let b = ring.pick("m", lim).unwrap();
        ring.fail(a.index, "m", ErrorCode::Quota, 0);
        ring.fail(b.index, "m", ErrorCode::Auth, 0);
        let wait = ring
            .next_available_ms("m", lim, None)
            .expect("cooling key still recovers");
        assert!(wait > 3_000 && wait <= 4_800, "wait={wait}");
        now.fetch_add(5_000, std::sync::atomic::Ordering::SeqCst);
        let a2 = ring.pick("m", lim).unwrap();
        ring.fail(a2.index, "m", ErrorCode::Auth, 0);
        assert_eq!(
            ring.next_available_ms("m", lim, None),
            None,
            "all keys retired"
        );
    }

    #[test]
    fn budget_status_uses_the_limits_each_model_was_created_with() {
        let ring = Arc::new(KeyRing::new([A], opts()).unwrap());
        for _ in 0..20 {
            let g = ring.pick_guard("live", SPEECH_LIMITS).unwrap();
            g.ok();
        }
        for _ in 0..10 {
            let g = ring
                .pick_guard("gemini-3.1-flash-lite", REST_LIMITS)
                .unwrap();
            g.ok();
        }
        let st = &ring.overview()[0];
        let live = st.models.iter().find(|m| m.model == "live").unwrap();
        let flash = st
            .models
            .iter()
            .find(|m| m.model == "gemini-3.1-flash-lite")
            .unwrap();
        assert!(live.ready, "20/mnt is within the 30 RPM speech budget");
        assert!(!flash.ready, "10/mnt hits the REST 10 RPM ceiling");
    }

    #[test]
    fn usage_sink_reports_settled_masked_outcomes() {
        let ring = Arc::new(
            KeyRing::new(["super-secret-aaaa1111", "super-secret-bbbb2222"], opts()).unwrap(),
        );
        let seen = Arc::new(Mutex::new(Vec::<UsageEvent>::new()));
        let sink_seen = seen.clone();
        ring.set_usage_sink(Arc::new(move |event| {
            sink_seen.lock().unwrap().push(event);
        }));
        let lim = BudgetLimits { rpm: 100, rpd: 100 };
        let lease = ring.pick_guard("gemini-3.5-flash-lite", lim).unwrap();
        lease.ok();
        let second = ring.pick_guard("live", SPEECH_LIMITS).unwrap();
        second.fail(ErrorCode::Quota, 0);
        let third = ring.pick("live", SPEECH_LIMITS).unwrap();
        ring.ok(third.index, "live");
        let events = seen.lock().unwrap().clone();
        assert_eq!(events.len(), 3);
        assert_eq!(events[0].outcome, "ok");
        assert_eq!(events[0].model, "gemini-3.5-flash-lite");
        assert!(events[0].key_tail.starts_with('…'));
        assert!(events[0].latency_ms.is_some(), "guarded ok carries latency");
        assert_eq!(events[1].outcome, "QUOTA");
        assert_eq!(events[1].model, "live");
        assert!(
            events[1].latency_ms.is_some(),
            "guarded fail carries latency"
        );
        assert_eq!(events[2].latency_ms, None, "raw settle has no latency");
        assert!(events.iter().all(|e| !e.key_tail.contains("super-secret")));
    }

    #[test]
    fn usage_event_carries_tokens_and_role() {
        let ring = Arc::new(KeyRing::new(["super-secret-aaaa1111"], opts()).unwrap());
        let seen = Arc::new(Mutex::new(Vec::<UsageEvent>::new()));
        let sink_seen = seen.clone();
        ring.set_usage_sink(Arc::new(move |event| {
            sink_seen.lock().unwrap().push(event);
        }));
        let lim = BudgetLimits { rpm: 100, rpd: 100 };
        let guard = ring.pick_guard_role("stt", "stt:whisper-1", lim).unwrap();
        assert_eq!(guard.lease.as_ref().unwrap().auth, AuthMode::Google);
        guard.ok_tokens(120, 42);
        let events = seen.lock().unwrap().clone();
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].role, "stt");
        assert_eq!(events[0].input_tokens, 120);
        assert_eq!(events[0].output_tokens, 42);
        let bearer = KeyRing::new(
            ["custom-key-aaaa1111"],
            KeyRingOptions {
                auth: AuthMode::Bearer,
                ..opts()
            },
        )
        .unwrap();
        assert_eq!(bearer.pick("m", lim).unwrap().auth, AuthMode::Bearer);
        let lim_open = OPEN_LIMITS;
        let open = Arc::new(KeyRing::new(["custom-key-bbbb2222"], opts()).unwrap());
        for _ in 0..50 {
            assert!(open.pick("m", lim_open).is_some());
        }
    }

    #[test]
    fn next_available_ms_filters_auth_and_treats_new_model_as_available() {
        let ring = KeyRing::new_with_auth(
            vec![
                ("AQ.bearer-key-aaaa1111".to_string(), AuthMode::Bearer),
                ("AQ.google-key-bbbb2222".to_string(), AuthMode::Google),
            ],
            opts(),
        )
        .unwrap();
        let lim = SPEECH_LIMITS;
        // Entry 1 is Bearer (never picked for "live"), entry 2 is Google.
        let lim_live = lim;
        let google = ring
            .pick_auth("live", lim_live, Some(AuthMode::Google))
            .unwrap();
        assert_eq!(google.index, 2, "only the google entry is eligible");
        ring.fail(google.index, "live", ErrorCode::Auth, 0);
        let bearer_index = 1usize;
        // Old behaviour: the unused Bearer entry (no "live" budget) answered
        // Some(0) for the Google-only request. Now it is filtered out.
        assert_eq!(
            ring.next_available_ms("live", lim, Some(AuthMode::Google)),
            None,
            "google pool is retired even though a bearer key remains"
        );
        assert_eq!(
            ring.next_available_ms("live", lim, Some(AuthMode::Bearer)),
            Some(0),
            "bearer pool has an unused key"
        );
        // Without an auth filter the unused bearer key counts as available.
        assert_eq!(ring.next_available_ms("live", lim, None), Some(0));
        // A cooling bearer key is reported for its own auth only.
        ring.fail(bearer_index, "live", ErrorCode::Quota, 0);
        assert!(ring
            .next_available_ms("live", lim, Some(AuthMode::Bearer))
            .is_some());
        assert_eq!(
            ring.next_available_ms("live", lim, Some(AuthMode::Google)),
            None
        );
    }

    #[test]
    fn network_failure_keeps_a_longer_quota_cooldown() {
        let now = Arc::new(std::sync::atomic::AtomicU64::new(1_000));
        let clock = now.clone();
        let ring = KeyRing::new(
            [A],
            KeyRingOptions {
                quota_cap_ms: 45_000,
                network_cooldown_ms: 400,
                clock: Arc::new(move || clock.load(std::sync::atomic::Ordering::SeqCst)),
                ..opts()
            },
        )
        .unwrap();
        let lim = BudgetLimits { rpm: 100, rpd: 100 };
        // Two leases on one key: the first settles Quota, the second Network.
        let first = ring.pick("m", lim).unwrap();
        let second = ring.pick("m", lim).unwrap();
        ring.fail(first.index, "m", ErrorCode::Quota, 10_000);
        ring.fail(second.index, "m", ErrorCode::Network, 0);
        let wait = ring.next_available_ms("m", lim, None).unwrap();
        assert!(
            wait > 9_000,
            "quota cooldown survives network failure, wait={wait}"
        );
    }

    #[test]
    fn retry_after_is_clamped_to_quota_cap_and_rejects_overflow() {
        let ring = KeyRing::new(
            [A],
            KeyRingOptions {
                quota_cap_ms: 45_000,
                ..opts()
            },
        )
        .unwrap();
        let lim = BudgetLimits { rpm: 100, rpd: 100 };
        let a = ring.pick("m", lim).unwrap();
        ring.fail(a.index, "m", ErrorCode::Quota, u64::MAX);
        let wait = ring.next_available_ms("m", lim, None).unwrap();
        assert!(
            wait <= 45_000,
            "retry-after clamped to quota cap, wait={wait}"
        );
        let mut headers = http::HeaderMap::new();
        headers.insert("retry-after", "1e300".parse().unwrap());
        let parsed = KeyRing::retry_after_ms(&headers, 7);
        assert!(parsed <= u64::MAX / 2, "huge float does not saturate u64");
        assert_eq!(
            parsed,
            (u64::MAX as f64 / 4.0) as u64,
            "clamped to a finite ceiling"
        );
        headers.insert("retry-after", "NaN".parse().unwrap());
        assert_eq!(KeyRing::retry_after_ms(&headers, 7), 7);
    }

    #[test]
    fn usage_event_custom_follows_entry_auth_in_mixed_ring() {
        let ring = Arc::new(
            KeyRing::new_with_auth(
                vec![("AQ.bearer-key-aaaa1111".to_string(), AuthMode::Bearer)],
                opts(),
            )
            .unwrap(),
        );
        let seen = Arc::new(Mutex::new(Vec::<UsageEvent>::new()));
        let sink_seen = seen.clone();
        ring.set_usage_sink(Arc::new(move |event| sink_seen.lock().unwrap().push(event)));
        let lim = BudgetLimits { rpm: 100, rpd: 100 };
        ring.pick_guard("m", lim).unwrap().ok();
        ring.pick_guard("m", lim).unwrap().fail(ErrorCode::Quota, 0);
        let events = seen.lock().unwrap().clone();
        assert_eq!(events.len(), 2);
        assert!(
            events.iter().all(|e| e.custom),
            "bearer key is a custom auth mode"
        );
    }

    #[test]
    fn same_key_with_two_auth_modes_keeps_both_entries_and_add_keys_revives() {
        let ring = KeyRing::new_with_auth(
            vec![
                ("AQ.shared-key-aaaa1111".to_string(), AuthMode::Bearer),
                ("AQ.shared-key-aaaa1111".to_string(), AuthMode::Google),
            ],
            opts(),
        )
        .unwrap();
        assert_eq!(ring.size(), 2, "auth is part of entry identity");
        let lim = BudgetLimits { rpm: 100, rpd: 100 };
        let bearer = ring.pick_auth("m", lim, Some(AuthMode::Bearer)).unwrap();
        ring.fail(bearer.index, "m", ErrorCode::Auth, 0);
        assert!(ring.pick_auth("m", lim, Some(AuthMode::Bearer)).is_none());
        assert!(ring.pick_auth("m", lim, Some(AuthMode::Google)).is_some());
        // Re-adding the retired key revives it with a fresh index.
        let before = ring
            .status("m")
            .iter()
            .find(|k| k.key == bearer.index)
            .unwrap()
            .key;
        let added = ring.add_keys_with_auth("AQ.shared-key-aaaa1111", AuthMode::Bearer);
        assert_eq!(added, 1, "disabled entry is revived");
        let revived = ring.pick_auth("m", lim, Some(AuthMode::Bearer)).unwrap();
        assert_eq!(revived.index, before, "revived entry keeps its index");
        assert_eq!(ring.status("m").len(), 2);
    }

    #[test]
    fn scoped_keys_only_match_their_provider_prefix() {
        let ring = KeyRing::new_scoped(
            vec![
                (
                    "AQ.google-key-aaaa1111".to_string(),
                    AuthMode::Google,
                    "google".into(),
                ),
                (
                    "whisper-key-bbbb2222".to_string(),
                    AuthMode::Bearer,
                    "whisper".into(),
                ),
            ],
            opts(),
        )
        .unwrap();
        let lim = BudgetLimits { rpm: 100, rpd: 100 };
        let g = ring
            .pick_auth("ai/google/gemini", lim, Some(AuthMode::Google))
            .unwrap();
        assert_eq!(g.expose(), "AQ.google-key-aaaa1111");
        // A scoped key never serves another provider's model id.
        assert!(ring
            .pick_auth("stt/whisper/whisper-1", lim, Some(AuthMode::Google))
            .is_none());
        assert!(ring
            .pick_auth("ai/openai/gpt", lim, Some(AuthMode::Bearer))
            .is_none());
        let w = ring
            .pick_auth("stt/whisper/whisper-1", lim, Some(AuthMode::Bearer))
            .unwrap();
        assert_eq!(w.expose(), "whisper-key-bbbb2222");
        assert_eq!(
            ring.next_available_ms("ai/openai/gpt", lim, Some(AuthMode::Bearer)),
            None
        );
        assert!(ring.has_key_for("stt/whisper/whisper-1", Some(AuthMode::Bearer)));
        assert!(!ring.has_key_for("ai/openai/gpt", Some(AuthMode::Bearer)));
    }

    #[test]
    fn new_scoped_caps_keys_per_scope_not_globally() {
        let many = |prefix: &str, n: usize| -> Vec<(String, AuthMode, String)> {
            (0..n)
                .map(|i| {
                    (
                        format!("{prefix}-key-{i:04}-aaaa"),
                        AuthMode::Bearer,
                        "p1".to_string(),
                    )
                })
                .collect()
        };
        // 65 keys in one scope is rejected.
        assert!(KeyRing::new_scoped(many("one", 65), opts()).is_err());
        // 40 + 40 keys in two scopes is allowed (previously > MAX_KEYS failed).
        let mut entries = many("one", 40);
        entries.extend((0..40).map(|i| {
            (
                format!("two-key-{i:04}-bbbb"),
                AuthMode::Bearer,
                "p2".to_string(),
            )
        }));
        let ring = KeyRing::new_scoped(entries, opts()).unwrap();
        assert_eq!(ring.size(), 80);
        let lim = BudgetLimits { rpm: 100, rpd: 100 };
        for _ in 0..40 {
            assert!(ring
                .pick_auth("ai/p1/m", lim, Some(AuthMode::Bearer))
                .is_some());
        }
        // 40 picks per key are within the per-key rpm (100); p2 is a separate pool.
        assert_eq!(ring.usable_for("ai/p1/m", lim), 40);
        assert!(ring
            .pick_auth("ai/p2/m", lim, Some(AuthMode::Bearer))
            .is_some());
    }

    #[test]
    fn add_keys_scoped_uses_key_auth_scope_identity_and_scope_cap() {
        let ring = KeyRing::new_scoped(
            vec![(
                "shared-key-aaaa1111".to_string(),
                AuthMode::Bearer,
                "p1".into(),
            )],
            opts(),
        )
        .unwrap();
        // Same key under a different auth/scope is a distinct entry.
        assert_eq!(
            ring.add_keys_scoped("shared-key-aaaa1111", AuthMode::Google, "p2"),
            1
        );
        assert_eq!(ring.size(), 2);
        assert_eq!(
            ring.add_keys_scoped("shared-key-aaaa1111", AuthMode::Bearer, "p1"),
            0
        );
    }

    #[test]
    fn partial_zero_prefix_limit_update_merges_with_stored_pair() {
        let ring = KeyRing::new(["AQ.prefix-test-aaaa1111"], opts()).unwrap();
        let lim = BudgetLimits { rpm: 400, rpd: 400 };
        ring.set_prefix_limits("ai/google", 2, 50);
        let first = ring.pick_auth("ai/google/a", lim, None).unwrap();
        ring.release(first.index, "ai/google/a");
        ring.set_prefix_limits("ai/google", 0, 100);
        let second = ring.pick_auth("ai/google/b", lim, None).unwrap();
        ring.release(second.index, "ai/google/b");
        // Future budgets keep the stored nonzero rpm (2), not the caller's 400.
        assert_eq!(ring.usable_for("ai/google/b", lim), 1);
        let _ = ring.pick_auth("ai/google/b", lim, None);
        let third = ring.usable_for("ai/google/b", lim);
        assert_eq!(
            third, 0,
            "rpm ceiling of 2 still applies after partial-zero update"
        );
    }

    #[test]
    fn status_does_not_create_placeholder_budgets() {
        let ring = Arc::new(KeyRing::new([A], opts()).unwrap());
        let lim = BudgetLimits { rpm: 2, rpd: 10 };
        let _ = ring.pick("m", lim).unwrap();
        let _ = ring.status("other-model");
        assert!(
            ring.status("other-model")[0]
                .models
                .iter()
                .all(|m| m.model != "other-model"),
            "no budget invented"
        );
        let ring2 = KeyRing::new([A], opts()).unwrap();
        let _ = ring2.status("never-used");
        let _ = ring2.usable_for("never-used", lim);
        assert!(ring2.status("never-used")[0].ready);
    }
}
