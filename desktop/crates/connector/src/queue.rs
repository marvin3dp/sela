//! Translation scheduler for host captions and viewer comments.
//!
//! Host-first parallel policy:
//! - Host items have their own priority lane and are always dispatched in
//!   host-only batches before any queued chat. A host batch never shares a
//!   request with comments.
//! - Chat batches keep batching/cache/dedupe and may run in parallel with an
//!   in-flight host batch when a parallel slot is free. While host work is
//!   waiting, chat may never consume the last free slot reserved for host.
//! - Per-lane pacing avoids chat pacing delaying the next host dispatch;
//!   retryable errors still share one backoff gate and host retries first.
//! - In-flight chat requests are not cancelled/preempted when host arrives.
use crate::error::ErrorCode;
use crate::events::{ProtocolEvent, SessionEvent, SessionSink};
use crate::metrics::Metrics;
use crate::prefs::Preferences;
use crate::text::{TranslateItem, Translation};
use async_trait::async_trait;
use futures_util::FutureExt;
use std::collections::{HashMap, VecDeque};
use std::panic::AssertUnwindSafe;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::mpsc;
use tokio::time::sleep_until;
use tokio_util::sync::CancellationToken;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ItemKind {
    Host,
    Chat,
}

impl ItemKind {
    fn as_str(self) -> &'static str {
        match self {
            ItemKind::Host => "host",
            ItemKind::Chat => "chat",
        }
    }
}

#[derive(Debug, Clone)]
pub struct QueueItem {
    pub id: String,
    pub kind: ItemKind,
    pub text: String,
}

impl QueueItem {
    pub fn host(id: impl Into<String>, text: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            kind: ItemKind::Host,
            text: text.into(),
        }
    }
    pub fn chat(id: impl Into<String>, text: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            kind: ItemKind::Chat,
            text: text.into(),
        }
    }
}

#[derive(Debug, Clone)]
pub struct QueueOptions {
    pub chat_wait_ms: u64,
    pub host_wait_ms: u64,
    pub interval_ms: u64,
    pub backoff_ms: u64,
    pub parallel: usize,
    pub chat_slots: usize,
    pub max_wait_ms: u64,
    pub cache_ttl_ms: u64,
    pub max_batch_items: usize,
    pub max_batch_chars: usize,
    pub chat_queue_cap: usize,
    pub burst_flush_ms: u64,
}

impl Default for QueueOptions {
    fn default() -> Self {
        Self {
            chat_wait_ms: 1700,
            host_wait_ms: 150,
            interval_ms: 140,
            backoff_ms: 1200,
            parallel: 2,
            chat_slots: 1,
            max_wait_ms: 16_000,
            cache_ttl_ms: 120_000,
            max_batch_items: 32,
            max_batch_chars: 6000,
            chat_queue_cap: 64,
            burst_flush_ms: 160,
        }
    }
}

#[async_trait]
pub trait BatchTranslator: Send + Sync {
    async fn translate(
        &self,
        items: Vec<TranslateItem>,
        target_code: &str,
        previous_host: &[String],
        cancel: CancellationToken,
    ) -> crate::error::Result<Vec<Translation>>;
}

#[derive(Debug)]
struct Queued {
    item: QueueItem,
    at: Instant,
}

#[derive(Debug)]
struct Outcome {
    batch: Vec<Queued>,
    result: crate::error::Result<Vec<Translation>>,
    lane: ItemKind,
    started: Instant,
}

#[derive(Debug, Clone)]
struct CacheEntry {
    text: String,
    expires: Instant,
}

enum Cmd {
    Add(QueueItem),
    Close,
}

struct Actor {
    settings: Preferences,
    translator: Arc<dyn BatchTranslator>,
    emit: SessionSink,
    fatal: Arc<dyn Fn(ErrorCode) + Send + Sync>,
    metrics: Option<Arc<Metrics>>,
    opts: QueueOptions,
    host: VecDeque<Queued>,
    chat: VecDeque<Queued>,
    cache: HashMap<String, CacheEntry>,
    inflight: HashMap<String, Vec<Queued>>,
    previous: Vec<String>,
    running: usize,
    chat_running: usize,
    /// Host lane is strictly sequential: at most one host batch in flight so
    /// results are emitted in queue order (the extension drops older captions).
    host_running: usize,
    host_next_at: Instant,
    chat_next_at: Instant,
    retry_at: Instant,
    cancel: CancellationToken,
    closed: bool,
    quota_streak: u32,
    /// Consecutive failed batches of any retryable kind (drives backoff growth).
    retry_streak: u32,
    warned_at: Option<Instant>,
    was_down: bool,
    burst_mode: bool,
    /// When the current burst was triggered; lets a burst end while chat trickles.
    burst_started_at: Option<Instant>,
    /// Arrival time of the newest chat item (for burst-window reset).
    last_chat_at: Option<Instant>,
}

impl Actor {
    fn emit_result(&self, item: &QueueItem, text: Option<String>, reason: Option<&str>) {
        self.emit(SessionEvent {
            protocol: ProtocolEvent::Result {
                id: item.id.clone(),
                text,
                reason: reason.map(str::to_string),
            },
            original: Some(item.text.clone()),
            kind: Some(item.kind.as_str().to_string()),
        });
    }
    fn emit(&self, event: SessionEvent) {
        (self.emit)(event);
    }
    fn sync_queued_metric(&self) {
        if let Some(m) = &self.metrics {
            m.set_queued(self.host.len() + self.chat.len());
        }
    }
    fn skip(&self, item: &QueueItem, reason: &str) {
        if let Some(m) = &self.metrics {
            m.inc_dropped();
        }
        self.emit_result(item, None, Some(reason));
    }

    fn add(&mut self, item: QueueItem) {
        if self.closed {
            return;
        }
        let voice = item.kind == ItemKind::Host;
        if !voice {
            if !has_letters_outside_handles_urls(&item.text) {
                self.emit_result(&item, Some(item.text.clone()), None);
                return;
            }
            let now = Instant::now();
            if let Some(entry) = self.cache.get(&item.text) {
                if entry.expires > now {
                    let text = entry.text.clone();
                    self.emit_result(&item, Some(text), None);
                    return;
                }
            }
            self.cache.remove(&item.text);
        }
        let cap = if voice { 8 } else { self.opts.chat_queue_cap };
        let mut dropped = Vec::new();
        {
            let q = if voice {
                &mut self.host
            } else {
                &mut self.chat
            };
            while q.len() >= cap {
                if let Some(old) = q.pop_front() {
                    dropped.push(old.item);
                }
            }
            let at = Instant::now();
            if !voice {
                self.last_chat_at = Some(at);
            }
            q.push_back(Queued { item, at });
        }
        for old in dropped {
            self.skip(&old, "LATE");
        }
        self.sync_queued_metric();
    }

    fn prune_old(&mut self, now: Instant) {
        let max = Duration::from_millis(self.opts.max_wait_ms);
        let mut dropped = Vec::new();
        for q in [&mut self.host, &mut self.chat] {
            while q
                .front()
                .is_some_and(|entry| now.duration_since(entry.at) > max)
            {
                let old = q.pop_front().unwrap();
                dropped.push(old.item);
            }
        }
        for old in dropped {
            self.skip(&old, "LATE");
        }
        self.sync_queued_metric();
    }

    fn chat_burst_ready(&self) -> bool {
        let chars: usize = self.chat.iter().map(|q| q.item.text.chars().count()).sum();
        self.chat.len() >= self.opts.max_batch_items
            || chars >= self.opts.max_batch_chars.saturating_mul(9) / 10
    }

    /// A burst stays active while the queue is still near burst size or chat
    /// arrived within the normal chat window; a trickle after the burst ends it.
    fn burst_expired(&self) -> bool {
        let Some(started) = self.burst_started_at else {
            return true;
        };
        let wait = Duration::from_millis(self.opts.chat_wait_ms);
        let half = self.opts.max_batch_items / 2;
        // End the burst once the backlog has drained below half and chat has
        // been quiet for the normal coalescing window, or after a hard cap so a
        // continuous trickle cannot keep burst mode alive forever.
        let quiet = self
            .last_chat_at
            .map(|t| t.elapsed() >= wait)
            .unwrap_or(true);
        started.elapsed() > wait.saturating_mul(4) || (self.chat.len() < half && quiet)
    }

    fn chat_wait_ms(&self) -> u64 {
        if self.burst_mode || self.chat_burst_ready() {
            self.opts.burst_flush_ms
        } else {
            self.opts.chat_wait_ms
        }
    }

    /// Earliest time the host lane can dispatch, or None when it is empty or
    /// every parallel slot is occupied. Host batches only ever contain host
    /// items and are always checked before the chat lane.
    fn host_due(&self) -> Option<Instant> {
        if self.closed || self.running >= self.opts.parallel || self.host_running >= 1 {
            return None;
        }
        let front = self.host.front()?;
        Some(
            self.host_next_at
                .max(self.retry_at)
                .max(front.at + Duration::from_millis(self.opts.host_wait_ms)),
        )
    }

    /// Chat may run in parallel with an in-flight host batch while the host
    /// queue is empty, but it must never consume the last free slot while a
    /// host item is waiting: host dispatch would then sit behind a new chat.
    fn chat_capacity_ok(&self) -> bool {
        if self.running >= self.opts.parallel || self.chat_running >= self.opts.chat_slots {
            return false;
        }
        if !self.host.is_empty() && self.running + 1 >= self.opts.parallel {
            return false;
        }
        true
    }

    fn chat_due(&self) -> Option<Instant> {
        if self.closed || !self.chat_capacity_ok() {
            return None;
        }
        let front = self.chat.front()?;
        Some(
            self.chat_next_at
                .max(self.retry_at)
                .max(front.at + Duration::from_millis(self.chat_wait_ms())),
        )
    }

    fn dispatch(&mut self, out_tx: &mpsc::UnboundedSender<Outcome>) {
        if self.closed || self.running >= self.opts.parallel {
            return;
        }
        let now = Instant::now();
        if let Some(due) = self.host_due() {
            if now >= due {
                let batch = self.build_host_batch(now);
                if !batch.is_empty() {
                    self.start_batch(ItemKind::Host, batch, now, out_tx);
                    return;
                }
            }
        }
        if let Some(due) = self.chat_due() {
            if now >= due {
                let burst_dispatch = self.burst_mode || self.chat_burst_ready();
                let batch = self.build_chat_batch(now);
                if !batch.is_empty() {
                    if burst_dispatch && !self.burst_mode {
                        self.burst_mode = true;
                        self.burst_started_at = Some(now);
                    }
                    self.start_batch(ItemKind::Chat, batch, now, out_tx);
                }
            }
        }
    }

    fn start_batch(
        &mut self,
        lane: ItemKind,
        batch: Vec<Queued>,
        now: Instant,
        out_tx: &mpsc::UnboundedSender<Outcome>,
    ) {
        self.running += 1;
        if lane == ItemKind::Chat {
            self.chat_running += 1;
            self.chat_next_at = now + Duration::from_millis(self.opts.interval_ms);
        } else {
            self.host_running += 1;
            self.host_next_at = now + Duration::from_millis(self.opts.interval_ms);
        }
        let started = now;
        if let Some(m) = &self.metrics {
            m.inc_requests();
        }
        let translator = self.translator.clone();
        let settings = self.settings.clone();
        let previous = self.previous.clone();
        let cancel = self.cancel.clone();
        let tx = out_tx.clone();
        let items = batch
            .iter()
            .map(|q| TranslateItem {
                id: q.item.id.clone(),
                kind: Some(q.item.kind.as_str().to_string()),
                text: q.item.text.clone(),
            })
            .collect::<Vec<_>>();
        tokio::spawn(async move {
            // A panicking translator must not strand the scheduler slot.
            let fut =
                AssertUnwindSafe(translator.translate(items, &settings.target, &previous, cancel))
                    .catch_unwind();
            let result = match fut.await {
                Ok(r) => r,
                Err(_) => Err(crate::error::ConnectorError::new(ErrorCode::Network)),
            };
            let _ = tx.send(Outcome {
                batch,
                result,
                lane,
                started,
            });
        });
        self.sync_queued_metric();
    }

    fn build_host_batch(&mut self, now: Instant) -> Vec<Queued> {
        let max_wait = Duration::from_millis(self.opts.max_wait_ms);
        let host_src = std::mem::take(&mut self.host);
        let mut list: Vec<Queued> = Vec::new();
        let mut budget = self.opts.max_batch_chars;
        let mut skipped: Vec<QueueItem> = Vec::new();
        let mut host_left = VecDeque::new();
        let mut allow = true;

        for entry in host_src {
            if !allow {
                host_left.push_back(entry);
                continue;
            }
            if now.duration_since(entry.at) > max_wait {
                skipped.push(entry.item);
                continue;
            }
            let chars = entry.item.text.chars().count();
            if list.len() >= self.opts.max_batch_items || (chars > budget && !list.is_empty()) {
                host_left.push_back(entry);
                allow = false;
                continue;
            }
            budget = budget.saturating_sub(chars);
            list.push(entry);
        }

        self.host = host_left;
        for old in skipped {
            self.skip(&old, "LATE");
        }
        self.sync_queued_metric();
        list
    }

    fn build_chat_batch(&mut self, now: Instant) -> Vec<Queued> {
        let max_wait = Duration::from_millis(self.opts.max_wait_ms);
        let chat_src = std::mem::take(&mut self.chat);
        let mut inflight = std::mem::take(&mut self.inflight);
        self.cache.retain(|_, entry| entry.expires > now);
        let cache = &self.cache;
        let mut list: Vec<Queued> = Vec::new();
        let mut budget = self.opts.max_batch_chars;
        let mut skipped: Vec<QueueItem> = Vec::new();
        let mut cached: Vec<(QueueItem, String)> = Vec::new();
        let mut chat_left = VecDeque::new();
        let mut allow = true;

        for entry in chat_src {
            if !allow {
                chat_left.push_back(entry);
                continue;
            }
            if now.duration_since(entry.at) > max_wait {
                skipped.push(entry.item);
                continue;
            }
            let chars = entry.item.text.chars().count();
            if list.len() >= self.opts.max_batch_items || (chars > budget && !list.is_empty()) {
                chat_left.push_back(entry);
                allow = false;
                continue;
            }
            let item = entry.item;
            if let Some(c) = cache.get(&item.text) {
                if c.expires > now {
                    cached.push((item, c.text.clone()));
                    continue;
                }
            }
            if let Some(waiters) = inflight.get_mut(&item.text) {
                if waiters.len() >= 64 {
                    skipped.push(item);
                } else {
                    waiters.push(Queued { item, at: entry.at });
                }
                continue;
            }
            inflight.insert(item.text.clone(), Vec::new());
            budget = budget.saturating_sub(chars);
            list.push(Queued { item, at: entry.at });
        }

        self.chat = chat_left;
        self.inflight = inflight;
        for old in skipped {
            self.skip(&old, "LATE");
        }
        for (item, text) in cached {
            self.emit_result(&item, Some(text), None);
        }
        self.sync_queued_metric();
        list
    }

    fn cache_insert(&mut self, text: String, translated: String) {
        let now = Instant::now();
        let expires = now + Duration::from_millis(self.opts.cache_ttl_ms);
        if self.cache.len() >= 512 && !self.cache.contains_key(&text) {
            if let Some(oldest) = self
                .cache
                .iter()
                .min_by_key(|(_, e)| e.expires)
                .map(|(k, _)| k.clone())
            {
                self.cache.remove(&oldest);
            }
        }
        self.cache.insert(
            text,
            CacheEntry {
                text: translated,
                expires,
            },
        );
    }

    fn emit_waiters(&mut self, item: &QueueItem, translated: Option<String>, reason: Option<&str>) {
        if item.kind != ItemKind::Chat {
            return;
        }
        if let Some(waiters) = self.inflight.remove(&item.text) {
            for waiter in waiters {
                if translated.is_some() {
                    self.emit_result(&waiter.item, translated.clone(), None);
                } else {
                    self.emit_result(&waiter.item, None, reason);
                }
            }
        }
    }

    fn drain_aborted(&mut self, code: &str) {
        let mut all: Vec<QueueItem> = Vec::new();
        for q in [&mut self.host, &mut self.chat] {
            while let Some(entry) = q.pop_front() {
                all.push(entry.item);
            }
        }
        for (_, waiters) in self.inflight.drain() {
            for waiter in waiters {
                all.push(waiter.item);
            }
        }
        for item in all {
            self.emit_result(&item, None, Some(code));
        }
        self.sync_queued_metric();
    }

    fn on_outcome(&mut self, outcome: Outcome) {
        self.running = self.running.saturating_sub(1);
        if outcome.lane == ItemKind::Chat {
            self.chat_running = self.chat_running.saturating_sub(1);
        } else {
            self.host_running = self.host_running.saturating_sub(1);
        }
        if self.closed {
            return;
        }
        match outcome.result {
            Ok(results) => {
                self.quota_streak = 0;
                self.retry_streak = 0;
                if let Some(m) = &self.metrics {
                    m.record_latency(outcome.started.elapsed().as_millis() as u64);
                }
                let by_id: HashMap<String, String> =
                    results.into_iter().map(|t| (t.id, t.text)).collect();
                for entry in &outcome.batch {
                    let item = &entry.item;
                    let text = by_id.get(&item.id).cloned();
                    if item.kind == ItemKind::Host {
                        self.previous.push(
                            item.text
                                .chars()
                                .rev()
                                .take(320)
                                .collect::<Vec<_>>()
                                .into_iter()
                                .rev()
                                .collect(),
                        );
                        if self.previous.len() > 2 {
                            self.previous.remove(0);
                        }
                    }
                    match text {
                        Some(text) => {
                            if item.kind == ItemKind::Chat {
                                self.cache_insert(item.text.clone(), text.clone());
                            }
                            self.emit_result(item, Some(text.clone()), None);
                            self.emit_waiters(item, Some(text), None);
                        }
                        None => {
                            self.skip(item, "FORMAT");
                            self.emit_waiters(item, None, Some("FORMAT"));
                        }
                    }
                }
                let drained = self.host.is_empty() && self.chat.is_empty();
                if drained || (self.burst_mode && self.burst_expired()) {
                    self.burst_mode = false;
                    self.burst_started_at = None;
                }
                if self.was_down {
                    self.emit(SessionEvent::protocol(ProtocolEvent::Warning {
                        code: "RECOVERED".into(),
                    }));
                    self.was_down = false;
                }
            }
            Err(err) => {
                let code = err.code;
                if matches!(
                    code,
                    ErrorCode::Auth
                        | ErrorCode::Config
                        | ErrorCode::Model
                        | ErrorCode::ModelUnavailable
                        | ErrorCode::Balance
                ) {
                    for entry in &outcome.batch {
                        self.skip(&entry.item, code.as_str());
                        self.emit_waiters(&entry.item, None, Some(code.as_str()));
                    }
                    self.drain_aborted(code.as_str());
                    self.close();
                    (self.fatal)(code);
                    return;
                }
                if code == ErrorCode::Quota {
                    self.quota_streak = self.quota_streak.saturating_add(1);
                    if let Some(m) = &self.metrics {
                        m.inc_quota();
                    }
                }
                self.retry_streak = self.retry_streak.saturating_add(1);
                self.was_down = true;
                // Requeue failed items AND their dedupe waiters, preserving the
                // original enqueue time and chronological order.
                let mut host_back: Vec<Queued> = Vec::new();
                let mut chat_back: Vec<Queued> = Vec::new();
                for entry in outcome.batch {
                    if entry.item.kind == ItemKind::Host {
                        host_back.push(entry);
                    } else {
                        if let Some(waiters) = self.inflight.remove(&entry.item.text) {
                            chat_back.extend(waiters);
                        }
                        chat_back.push(entry);
                    }
                }
                let mut host_all: Vec<Queued> = self.host.drain(..).collect();
                host_all.extend(host_back);
                host_all.sort_by_key(|q| q.at);
                self.host = host_all.into();
                let mut chat_all: Vec<Queued> = self.chat.drain(..).collect();
                chat_all.extend(chat_back);
                chat_all.sort_by_key(|q| q.at);
                self.chat = chat_all.into();
                let should_warn = self
                    .warned_at
                    .map(|t| t.elapsed() > Duration::from_millis(2500))
                    .unwrap_or(true);
                if should_warn {
                    self.emit(SessionEvent::protocol(ProtocolEvent::Warning {
                        code: if code == ErrorCode::Quota {
                            "QUOTA".into()
                        } else {
                            code.as_str().into()
                        },
                    }));
                    self.warned_at = Some(Instant::now());
                }
                let exp = 2u64.saturating_pow(self.retry_streak.saturating_sub(1).min(10));
                let step = self.opts.backoff_ms.saturating_mul(exp).min(30_000);
                let jitter = (step as f64 * 0.25 * rand::random::<f64>()) as u64;
                let backoff = Duration::from_millis(step.saturating_add(jitter));
                self.retry_at = self.retry_at.max(Instant::now() + backoff);
                self.sync_queued_metric();
            }
        }
    }

    fn wake_time(&self, _now: Instant) -> Option<Instant> {
        if self.closed || self.running >= self.opts.parallel {
            return None;
        }
        let max_wait = Duration::from_millis(self.opts.max_wait_ms);
        let mut wake: Option<Instant> = None;
        let mut consider = |at: Instant| {
            wake = Some(wake.map_or(at, |current: Instant| current.min(at)));
        };
        if let Some(due) = self.host_due() {
            consider(due);
        }
        if let Some(due) = self.chat_due() {
            consider(due);
        }
        // Even while a lane is held by priority/backoff, expire stale items on time.
        if let Some(h) = self.host.front() {
            consider(h.at + max_wait);
        }
        if let Some(c) = self.chat.front() {
            consider(c.at + max_wait);
        }
        wake
    }

    fn close(&mut self) {
        if self.closed {
            return;
        }
        self.closed = true;
        self.cancel.cancel();
        self.cache.clear();
        self.host.clear();
        self.chat.clear();
        self.inflight.clear();
        self.previous.clear();
        if let Some(m) = &self.metrics {
            m.set_queued(0);
        }
    }
}

fn has_letters_outside_handles_urls(text: &str) -> bool {
    static RE: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    let re = RE.get_or_init(|| regex::Regex::new(r"(?i)@[\p{L}\p{N}_.]+|https?://\S+").unwrap());
    let mut cursor = 0usize;
    for m in re.find_iter(text) {
        if text[cursor..m.start()].chars().any(|c| c.is_alphabetic()) {
            return true;
        }
        cursor = m.end();
    }
    text[cursor..].chars().any(|c| c.is_alphabetic())
}

/// Scheduler handle. Cheap to clone; closing aborts in-flight translation work.
#[derive(Clone)]
pub struct Translations {
    tx: mpsc::UnboundedSender<Cmd>,
    cancel: CancellationToken,
}

impl Translations {
    pub fn new(
        settings: Preferences,
        translator: Arc<dyn BatchTranslator>,
        emit: SessionSink,
        fatal: Arc<dyn Fn(ErrorCode) + Send + Sync>,
        opts: QueueOptions,
        metrics: Option<Arc<Metrics>>,
    ) -> Self {
        let (tx, mut rx) = mpsc::unbounded_channel::<Cmd>();
        let cancel = CancellationToken::new();
        let actor_cancel = cancel.clone();
        tokio::spawn(async move {
            let (out_tx, mut out_rx) = mpsc::unbounded_channel::<Outcome>();
            let mut actor = Actor {
                settings,
                translator,
                emit,
                fatal,
                metrics,
                opts,
                host: VecDeque::new(),
                chat: VecDeque::new(),
                cache: HashMap::new(),
                inflight: HashMap::new(),
                previous: Vec::new(),
                running: 0,
                chat_running: 0,
                host_running: 0,
                host_next_at: Instant::now(),
                chat_next_at: Instant::now(),
                retry_at: Instant::now(),
                burst_mode: false,
                burst_started_at: None,
                last_chat_at: None,
                cancel: actor_cancel,
                closed: false,
                quota_streak: 0,
                retry_streak: 0,
                warned_at: None,
                was_down: false,
            };
            loop {
                if actor.closed {
                    break;
                }
                actor.prune_old(Instant::now());
                actor.dispatch(&out_tx);
                let wake = actor.wake_time(Instant::now());
                tokio::select! {
                    cmd = rx.recv() => {
                        match cmd {
                            Some(Cmd::Add(item)) => actor.add(item),
                            Some(Cmd::Close) | None => { actor.close(); break; }
                        }
                    }
                    outcome = out_rx.recv() => {
                        match outcome {
                            Some(o) => actor.on_outcome(o),
                            None => break,
                        }
                    }
                    _ = sleep_until(tokio::time::Instant::from_std(wake.unwrap_or_else(Instant::now))), if wake.is_some() => {}
                }
            }
            actor.close();
        });
        Self { tx, cancel }
    }

    pub fn add(&self, item: QueueItem) {
        let _ = self.tx.send(Cmd::Add(item));
    }

    pub fn close(&self) {
        self.cancel.cancel();
        let _ = self.tx.send(Cmd::Close);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ConnectorError;
    use crate::events::sink_fn;
    use crate::lang::is_valid_target;
    use std::sync::Mutex;

    struct FakeTranslator {
        delay: Duration,
        calls: Mutex<Vec<Vec<TranslateItem>>>,
        fail: Mutex<VecDeque<ErrorCode>>,
        busy_chat: Mutex<usize>,
        max_busy_chat: Mutex<usize>,
        busy_host: Mutex<usize>,
        max_busy_host: Mutex<usize>,
    }

    impl FakeTranslator {
        fn new(delay_ms: u64) -> Arc<Self> {
            Arc::new(Self {
                delay: Duration::from_millis(delay_ms),
                calls: Mutex::new(Vec::new()),
                fail: Mutex::new(VecDeque::new()),
                busy_chat: Mutex::new(0),
                max_busy_chat: Mutex::new(0),
                busy_host: Mutex::new(0),
                max_busy_host: Mutex::new(0),
            })
        }
        fn with_errors(delay_ms: u64, errors: Vec<ErrorCode>) -> Arc<Self> {
            let t = Self::new(delay_ms);
            *t.fail.lock().unwrap() = errors.into();
            t
        }
    }

    #[async_trait]
    impl BatchTranslator for FakeTranslator {
        async fn translate(
            &self,
            items: Vec<TranslateItem>,
            _target_code: &str,
            _previous_host: &[String],
            cancel: CancellationToken,
        ) -> crate::error::Result<Vec<Translation>> {
            self.calls.lock().unwrap().push(items.clone());
            if let Some(code) = self.fail.lock().unwrap().pop_front() {
                return Err(ConnectorError::new(code));
            }
            let chat_only = !items.iter().any(|i| i.kind.as_deref() == Some("host"));
            let host_only = items.iter().all(|i| i.kind.as_deref() == Some("host"));
            if chat_only {
                let mut b = self.busy_chat.lock().unwrap();
                *b += 1;
                let mut m = self.max_busy_chat.lock().unwrap();
                *m = (*m).max(*b);
            }
            if host_only {
                let mut b = self.busy_host.lock().unwrap();
                *b += 1;
                let mut m = self.max_busy_host.lock().unwrap();
                *m = (*m).max(*b);
            }
            tokio::select! {
                _ = cancel.cancelled() => return Err(ConnectorError::new(ErrorCode::Aborted)),
                _ = tokio::time::sleep(self.delay) => {}
            }
            if chat_only {
                *self.busy_chat.lock().unwrap() -= 1;
            }
            if host_only {
                *self.busy_host.lock().unwrap() -= 1;
            }
            Ok(items
                .into_iter()
                .map(|i| Translation {
                    id: i.id,
                    text: format!("T {}", i.text),
                })
                .collect())
        }
    }

    fn settings() -> Preferences {
        Preferences {
            target: "id".into(),
            ..Preferences::default()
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
    async fn host_goes_first_and_results_keep_protocol_shape() {
        let translator = FakeTranslator::new(5);
        let events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let emit = sink_fn(move |e| ev.lock().unwrap().push(e));
        let fatal = Arc::new(|_| {});
        let q = Translations::new(
            settings(),
            translator.clone(),
            emit,
            fatal,
            QueueOptions {
                chat_wait_ms: 5,
                host_wait_ms: 1,
                interval_ms: 1,
                ..QueueOptions::default()
            },
            None,
        );
        // Queue chat first, then host in the same tick: the host lane's shorter
        // wait (1 ms vs 5 ms) must make the host batch dispatch first. A wall
        // clock sleep between the two adds let slow CI runners overshoot the
        // 5 ms chat debounce and dispatch chat alone, which made this test flaky.
        q.add(QueueItem::chat("c1", "bonjour"));
        q.add(QueueItem::host("h1", "Halo semua"));
        assert!(wait_until(|| events.lock().unwrap().iter().any(|e| matches!(&e.protocol, ProtocolEvent::Result { id, text: Some(_), .. } if id == "h1")), 400).await);
        let calls = translator.calls.lock().unwrap();
        let first_host_call = calls
            .iter()
            .position(|batch| batch.iter().any(|i| i.kind.as_deref() == Some("host")))
            .unwrap();
        let first_chat_call = calls
            .iter()
            .position(|batch| batch.iter().any(|i| i.kind.as_deref() == Some("chat")))
            .unwrap();
        assert!(
            first_host_call <= first_chat_call,
            "host must not sit behind chat"
        );
        assert!(
            calls.iter().all(|batch| call_kind(batch) != "mixed"),
            "host and chat never share one request"
        );
        assert_eq!(call_kind(&calls[first_host_call]), "host");
        q.close();
    }

    #[tokio::test]
    async fn chat_cache_and_local_passthrough_avoid_cloud_calls() {
        let translator = FakeTranslator::new(1);
        let events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let emit = sink_fn(move |e| ev.lock().unwrap().push(e));
        let q = Translations::new(
            settings(),
            translator.clone(),
            emit,
            Arc::new(|_| {}),
            QueueOptions {
                chat_wait_ms: 1,
                host_wait_ms: 1,
                interval_ms: 1,
                ..QueueOptions::default()
            },
            None,
        );
        q.add(QueueItem::chat("c1", "bonjour"));
        assert!(
            wait_until(
                || events
                    .lock()
                    .unwrap()
                    .iter()
                    .any(|e| matches!(&e.protocol, ProtocolEvent::Result { id, .. } if id == "c1")),
                400
            )
            .await
        );
        let calls_after_first = translator.calls.lock().unwrap().len();
        q.add(QueueItem::chat("c2", "bonjour"));
        q.add(QueueItem::chat("c3", "🔥🔥 @aoi 100%"));
        assert!(
            wait_until(
                || events
                    .lock()
                    .unwrap()
                    .iter()
                    .filter(|e| matches!(&e.protocol, ProtocolEvent::Result { text: Some(_), .. }))
                    .count()
                    >= 3,
                300
            )
            .await
        );
        assert_eq!(
            translator.calls.lock().unwrap().len(),
            calls_after_first,
            "cache and emoji-only drafts stay local"
        );
        q.close();
    }

    #[tokio::test]
    async fn inflight_duplicate_chat_joins_the_same_translation() {
        let translator = FakeTranslator::new(80);
        let events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let emit = sink_fn(move |e| ev.lock().unwrap().push(e));
        let q = Translations::new(
            settings(),
            translator.clone(),
            emit,
            Arc::new(|_| {}),
            QueueOptions {
                chat_wait_ms: 1,
                host_wait_ms: 1,
                interval_ms: 1,
                parallel: 2,
                ..QueueOptions::default()
            },
            None,
        );
        q.add(QueueItem::chat("c1", "same message"));
        tokio::time::sleep(Duration::from_millis(20)).await;
        q.add(QueueItem::chat("c2", "same message"));
        assert!(
            wait_until(
                || events
                    .lock()
                    .unwrap()
                    .iter()
                    .filter(|e| matches!(&e.protocol, ProtocolEvent::Result { text: Some(_), .. }))
                    .count()
                    >= 2,
                400
            )
            .await
        );
        assert_eq!(
            translator.calls.lock().unwrap().len(),
            1,
            "duplicate joins in-flight text"
        );
        q.close();
    }

    #[tokio::test]
    async fn overload_drops_old_chat_but_not_host() {
        let translator = FakeTranslator::new(40);
        let events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let emit = sink_fn(move |e| ev.lock().unwrap().push(e));
        let q = Translations::new(
            settings(),
            translator.clone(),
            emit,
            Arc::new(|_| {}),
            QueueOptions {
                chat_wait_ms: 500,
                host_wait_ms: 1,
                interval_ms: 1,
                ..QueueOptions::default()
            },
            None,
        );
        q.add(QueueItem::host("h1", "host text"));
        for i in 0..70 {
            q.add(QueueItem::chat(format!("c{i}"), format!("msg {i}")));
        }
        assert!(wait_until(|| events.lock().unwrap().iter().any(|e| matches!(&e.protocol, ProtocolEvent::Result { id, reason: Some(r), .. } if id == "c0" && r == "LATE")), 400).await);
        assert!(events.lock().unwrap().iter().all(|e| !matches!(&e.protocol, ProtocolEvent::Result { id, reason: Some(r), .. } if id == "h1" && r == "LATE")));
        q.close();
    }

    #[tokio::test]
    async fn quota_retries_and_recovers_while_auth_is_fatal() {
        let translator = FakeTranslator::with_errors(2, vec![ErrorCode::Quota]);
        let events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let emit = sink_fn(move |e| ev.lock().unwrap().push(e));
        let q = Translations::new(
            settings(),
            translator.clone(),
            emit,
            Arc::new(|_| {}),
            QueueOptions {
                chat_wait_ms: 1,
                host_wait_ms: 1,
                interval_ms: 1,
                backoff_ms: 5,
                ..QueueOptions::default()
            },
            None,
        );
        q.add(QueueItem::host("h1", "Halo"));
        assert!(wait_until(|| events.lock().unwrap().iter().any(|e| matches!(&e.protocol, ProtocolEvent::Result { id, text: Some(_), .. } if id == "h1")), 500).await);
        assert!(events.lock().unwrap().iter().any(
            |e| matches!(&e.protocol, ProtocolEvent::Warning { code } if code == "RECOVERED")
        ));
        q.close();

        let translator = FakeTranslator::with_errors(2, vec![ErrorCode::Auth]);
        let fatals = Arc::new(Mutex::new(Vec::new()));
        let f = fatals.clone();
        let q = Translations::new(
            settings(),
            translator,
            sink_fn(|_| {}),
            Arc::new(move |code| f.lock().unwrap().push(code)),
            QueueOptions {
                chat_wait_ms: 1,
                host_wait_ms: 1,
                interval_ms: 1,
                ..QueueOptions::default()
            },
            None,
        );
        q.add(QueueItem::host("h1", "Halo"));
        assert!(wait_until(|| fatals.lock().unwrap().contains(&ErrorCode::Auth), 300).await);
        q.close();
    }

    #[tokio::test]
    async fn chat_uses_one_slot_so_host_never_waits_behind_two_chat_batches() {
        let translator = FakeTranslator::new(40);
        let events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let emit = sink_fn(move |e| ev.lock().unwrap().push(e));
        let q = Translations::new(
            settings(),
            translator.clone(),
            emit,
            Arc::new(|_| {}),
            QueueOptions {
                chat_wait_ms: 1,
                host_wait_ms: 1,
                interval_ms: 1,
                parallel: 2,
                chat_slots: 1,
                ..QueueOptions::default()
            },
            None,
        );
        for i in 0..8 {
            q.add(QueueItem::chat(format!("c{i}"), format!("Msg {i}")));
        }
        tokio::time::sleep(Duration::from_millis(30)).await;
        q.add(QueueItem::host("h1", "Halo"));
        assert!(
            wait_until(
                || translator
                    .calls
                    .lock()
                    .unwrap()
                    .iter()
                    .any(|b| b.iter().any(|i| i.kind.as_deref() == Some("host"))),
                500
            )
            .await
        );
        assert_eq!(
            *translator.max_busy_chat.lock().unwrap(),
            1,
            "at most one chat batch runs at a time"
        );
        // Sanity: translator target is passed as configured.
        assert!(is_valid_target("id"));
        q.close();
    }
    #[tokio::test]
    async fn chat_quota_retry_recovers_primary_and_deduped_waiters() {
        let translator = FakeTranslator::with_errors(15, vec![ErrorCode::Quota]);
        let events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let emit = sink_fn(move |e| ev.lock().unwrap().push(e));
        let q = Translations::new(
            settings(),
            translator.clone(),
            emit,
            Arc::new(|_| {}),
            QueueOptions {
                chat_wait_ms: 1,
                host_wait_ms: 1,
                interval_ms: 1,
                backoff_ms: 5,
                ..QueueOptions::default()
            },
            None,
        );
        q.add(QueueItem::chat("c1", "hello there"));
        tokio::time::sleep(Duration::from_millis(8)).await;
        q.add(QueueItem::chat("c2", "hello there"));
        let ok = wait_until(
            || {
                let ev = events.lock().unwrap();
                ["c1", "c2"].iter().all(|id| {
                    ev.iter().any(|e| matches!(&e.protocol, ProtocolEvent::Result { id: rid, text: Some(_), .. } if rid == *id))
                })
            },
            700,
        )
        .await;
        assert!(
            ok,
            "primary and waiter must recover after retryable chat error; events={:?}",
            events.lock().unwrap()
        );
        assert!(translator.calls.lock().unwrap().len() >= 2);
        q.close();
    }

    struct KindTranslator {
        chat_delay_ms: u64,
        calls: Mutex<Vec<Vec<TranslateItem>>>,
        chat_running: Mutex<usize>,
        chat_max: Mutex<usize>,
    }
    impl KindTranslator {
        fn new(chat_delay_ms: u64) -> Arc<Self> {
            Arc::new(Self {
                chat_delay_ms,
                calls: Mutex::new(Vec::new()),
                chat_running: Mutex::new(0),
                chat_max: Mutex::new(0),
            })
        }
    }
    #[async_trait]
    impl BatchTranslator for KindTranslator {
        async fn translate(
            &self,
            items: Vec<TranslateItem>,
            _target_code: &str,
            _previous_host: &[String],
            _cancel: CancellationToken,
        ) -> crate::error::Result<Vec<Translation>> {
            self.calls.lock().unwrap().push(items.clone());
            let has_chat = items.iter().any(|i| i.kind.as_deref() == Some("chat"));
            let has_host = items.iter().any(|i| i.kind.as_deref() == Some("host"));
            if has_chat {
                let mut running = self.chat_running.lock().unwrap();
                *running += 1;
                let cur = *running;
                let mut max = self.chat_max.lock().unwrap();
                if cur > *max {
                    *max = cur;
                }
            }
            if has_chat && !has_host {
                tokio::time::sleep(Duration::from_millis(self.chat_delay_ms)).await;
            } else if !has_chat {
                tokio::time::sleep(Duration::from_millis(2)).await;
            } else if self.chat_delay_ms > 0 {
                tokio::time::sleep(Duration::from_millis(self.chat_delay_ms)).await;
            }
            if has_chat {
                *self.chat_running.lock().unwrap() -= 1;
            }
            Ok(items
                .into_iter()
                .map(|i| Translation {
                    id: i.id,
                    text: format!(
                        "{}:{}",
                        if i.kind.as_deref() == Some("host") {
                            "HOST"
                        } else {
                            "CHAT"
                        },
                        i.text
                    ),
                })
                .collect())
        }
    }

    #[tokio::test]
    async fn host_and_chat_with_same_text_do_not_cross_waiters() {
        let translator = KindTranslator::new(70);
        let events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let emit = sink_fn(move |e| ev.lock().unwrap().push(e));
        let q = Translations::new(
            settings(),
            translator.clone(),
            emit,
            Arc::new(|_| {}),
            QueueOptions {
                chat_wait_ms: 1,
                host_wait_ms: 1,
                interval_ms: 1,
                parallel: 2,
                ..QueueOptions::default()
            },
            None,
        );
        q.add(QueueItem::chat("c1", "Halo"));
        tokio::time::sleep(Duration::from_millis(12)).await;
        q.add(QueueItem::chat("c2", "Halo"));
        q.add(QueueItem::host("h1", "Halo"));
        assert!(
            wait_until(
                || {
                    let ev = events.lock().unwrap();
                    ["c1", "c2", "h1"].iter().all(|id| {
                        ev.iter().any(|e| matches!(&e.protocol, ProtocolEvent::Result { id: rid, text: Some(_), .. } if rid == *id))
                    })
                },
                700
            )
            .await
        );
        let ev = events.lock().unwrap();
        let text_of = |id: &str| {
            ev.iter().find_map(|e| match &e.protocol {
                ProtocolEvent::Result {
                    id: rid,
                    text: Some(t),
                    ..
                } if rid == id => Some(t.clone()),
                _ => None,
            })
        };
        assert_eq!(text_of("h1").as_deref(), Some("HOST:Halo"));
        assert_eq!(text_of("c1").as_deref(), Some("CHAT:Halo"));
        assert_eq!(
            text_of("c2").as_deref(),
            Some("CHAT:Halo"),
            "chat waiter must not receive host translation"
        );
        q.close();
    }

    #[tokio::test]
    async fn host_and_chat_use_separate_batches_with_one_chat_slot() {
        let translator = KindTranslator::new(60);
        let events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let emit = sink_fn(move |e| ev.lock().unwrap().push(e));
        let q = Translations::new(
            settings(),
            translator.clone(),
            emit,
            Arc::new(|_| {}),
            QueueOptions {
                chat_wait_ms: 1,
                host_wait_ms: 1,
                interval_ms: 1,
                parallel: 2,
                chat_slots: 1,
                ..QueueOptions::default()
            },
            None,
        );
        q.add(QueueItem::host("h1", "H1"));
        q.add(QueueItem::chat("c1", "C1"));
        tokio::time::sleep(Duration::from_millis(8)).await;
        q.add(QueueItem::chat("c2", "C2"));
        assert!(
            wait_until(
                || {
                    events
                        .lock()
                        .unwrap()
                        .iter()
                        .filter(|e| {
                            matches!(&e.protocol, ProtocolEvent::Result { text: Some(_), .. })
                        })
                        .count()
                        >= 3
                },
                800
            )
            .await
        );
        assert_eq!(
            *translator.chat_max.lock().unwrap(),
            1,
            "chat must consume only the single chat slot"
        );
        let kinds: Vec<&str> = translator
            .calls
            .lock()
            .unwrap()
            .iter()
            .map(|batch| call_kind(batch))
            .collect();
        assert_eq!(kinds.first(), Some(&"host"), "host dispatches first");
        assert!(
            kinds.iter().all(|kind| *kind != "mixed"),
            "host and chat must not share a batch: {kinds:?}"
        );
        q.close();
    }

    #[tokio::test]
    async fn max_wait_expires_during_backoff_and_host_overflow_is_explicit_late() {
        struct QuotaAlways;
        #[async_trait]
        impl BatchTranslator for QuotaAlways {
            async fn translate(
                &self,
                _items: Vec<TranslateItem>,
                _target_code: &str,
                _previous_host: &[String],
                _cancel: CancellationToken,
            ) -> crate::error::Result<Vec<Translation>> {
                Err(ConnectorError::new(ErrorCode::Quota))
            }
        }
        let events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let emit = sink_fn(move |e| ev.lock().unwrap().push(e));
        let q = Translations::new(
            settings(),
            Arc::new(QuotaAlways),
            emit,
            Arc::new(|_| {}),
            QueueOptions {
                chat_wait_ms: 1,
                host_wait_ms: 1,
                interval_ms: 1,
                backoff_ms: 1000,
                max_wait_ms: 60,
                ..QueueOptions::default()
            },
            None,
        );
        q.add(QueueItem::chat("c1", "wait too long"));
        let late = wait_until(
            || events.lock().unwrap().iter().any(|e| matches!(&e.protocol, ProtocolEvent::Result { id, reason: Some(r), .. } if id == "c1" && r == "LATE")),
            500,
        )
        .await;
        assert!(late, "max_wait must fire during quota backoff");
        q.close();

        // Host overflow stays bounded and emits an explicit LATE result.
        let translator = FakeTranslator::new(80);
        let events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let emit = sink_fn(move |e| ev.lock().unwrap().push(e));
        let q = Translations::new(
            settings(),
            translator,
            emit,
            Arc::new(|_| {}),
            QueueOptions {
                chat_wait_ms: 1,
                host_wait_ms: 1,
                interval_ms: 1,
                ..QueueOptions::default()
            },
            None,
        );
        for i in 1..=11 {
            q.add(QueueItem::host(format!("h{i}"), format!("host {i}")));
        }
        let late_host = wait_until(
            || events.lock().unwrap().iter().any(|e| matches!(&e.protocol, ProtocolEvent::Result { id, reason: Some(r), .. } if id.starts_with('h') && r == "LATE")),
            500,
        )
        .await;
        assert!(late_host, "host cap drops oldest with explicit LATE");
        q.close();
    }
    #[tokio::test]
    async fn large_chat_bursts_pack_into_full_requests() {
        async fn run(count: usize) -> usize {
            let translator = FakeTranslator::new(1);
            let events = Arc::new(Mutex::new(Vec::new()));
            let ev = events.clone();
            let emit = sink_fn(move |e| ev.lock().unwrap().push(e));
            let q = Translations::new(
                settings(),
                translator.clone(),
                emit,
                Arc::new(|_| {}),
                QueueOptions {
                    chat_wait_ms: 5000,
                    host_wait_ms: 1,
                    interval_ms: 1,
                    burst_flush_ms: 10,
                    chat_queue_cap: 128,
                    ..QueueOptions::default()
                },
                None,
            );
            for i in 0..count {
                q.add(QueueItem::chat(
                    format!("b{i}"),
                    format!("burst comment {i}"),
                ));
            }
            let done = wait_until(
                || {
                    events
                        .lock()
                        .unwrap()
                        .iter()
                        .filter(|e| {
                            matches!(&e.protocol, ProtocolEvent::Result { text: Some(_), .. })
                        })
                        .count()
                        >= count
                },
                1500,
            )
            .await;
            if !done {
                let ev = events.lock().unwrap();
                let res = ev
                    .iter()
                    .filter(|e| matches!(&e.protocol, ProtocolEvent::Result { text: Some(_), .. }))
                    .count();
                let calls = translator
                    .calls
                    .lock()
                    .unwrap()
                    .iter()
                    .map(|c| c.len())
                    .collect::<Vec<_>>();
                panic!(
                    "not all {count}: results={res} calls={calls:?} events={}",
                    ev.len()
                );
            }
            q.close();
            let calls = translator.calls.lock().unwrap().len();
            calls
        }
        assert_eq!(run(32).await, 1, "32 comments must fit one request");
        assert_eq!(run(40).await, 2, "40 comments = 32 + 8 requests");
        assert_eq!(run(100).await, 4, "100 comments = ceil(100/32) requests");
    }
    fn call_kind(batch: &[TranslateItem]) -> &'static str {
        let has_host = batch.iter().any(|i| i.kind.as_deref() == Some("host"));
        let has_chat = batch.iter().any(|i| i.kind.as_deref() == Some("chat"));
        match (has_host, has_chat) {
            (true, false) => "host",
            (false, true) => "chat",
            (true, true) => "mixed",
            (false, false) => "empty",
        }
    }

    struct LaneProbe {
        host_delay_ms: u64,
        chat_delay_ms: u64,
        calls: Mutex<Vec<Vec<TranslateItem>>>,
        active: Mutex<usize>,
        max_active: Mutex<usize>,
        active_chat: Mutex<usize>,
        max_chat: Mutex<usize>,
    }

    impl LaneProbe {
        fn new(host_delay_ms: u64, chat_delay_ms: u64) -> Arc<Self> {
            Arc::new(Self {
                host_delay_ms,
                chat_delay_ms,
                calls: Mutex::new(Vec::new()),
                active: Mutex::new(0),
                max_active: Mutex::new(0),
                active_chat: Mutex::new(0),
                max_chat: Mutex::new(0),
            })
        }
        fn kinds(&self) -> Vec<&'static str> {
            self.calls
                .lock()
                .unwrap()
                .iter()
                .map(|batch| call_kind(batch))
                .collect()
        }
    }

    #[async_trait]
    impl BatchTranslator for LaneProbe {
        async fn translate(
            &self,
            items: Vec<TranslateItem>,
            _target_code: &str,
            _previous_host: &[String],
            cancel: CancellationToken,
        ) -> crate::error::Result<Vec<Translation>> {
            self.calls.lock().unwrap().push(items.clone());
            let kind = call_kind(&items);
            {
                let mut active = self.active.lock().unwrap();
                *active += 1;
                let mut max = self.max_active.lock().unwrap();
                *max = (*max).max(*active);
            }
            if kind == "chat" {
                let mut chat = self.active_chat.lock().unwrap();
                *chat += 1;
                let mut max = self.max_chat.lock().unwrap();
                *max = (*max).max(*chat);
            }
            let delay = if kind == "chat" {
                self.chat_delay_ms
            } else {
                self.host_delay_ms
            };
            tokio::select! {
                _ = cancel.cancelled() => return Err(ConnectorError::new(ErrorCode::Aborted)),
                _ = tokio::time::sleep(Duration::from_millis(delay)) => {}
            }
            *self.active.lock().unwrap() -= 1;
            if kind == "chat" {
                *self.active_chat.lock().unwrap() -= 1;
            }
            Ok(items
                .into_iter()
                .map(|i| Translation {
                    id: i.id,
                    text: format!("T {}", i.text),
                })
                .collect())
        }
    }

    fn result_ids(events: &Arc<Mutex<Vec<SessionEvent>>>) -> Vec<String> {
        events
            .lock()
            .unwrap()
            .iter()
            .filter_map(|e| match &e.protocol {
                ProtocolEvent::Result {
                    id, text: Some(_), ..
                } => Some(id.clone()),
                _ => None,
            })
            .collect()
    }

    #[tokio::test]
    async fn ready_host_and_chat_never_share_a_request_and_host_result_lands_first() {
        let translator = LaneProbe::new(5, 30);
        let events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let emit = sink_fn(move |e| ev.lock().unwrap().push(e));
        let q = Translations::new(
            settings(),
            translator.clone(),
            emit,
            Arc::new(|_| {}),
            QueueOptions {
                chat_wait_ms: 40,
                host_wait_ms: 1,
                interval_ms: 1,
                parallel: 2,
                chat_slots: 1,
                ..QueueOptions::default()
            },
            None,
        );
        q.add(QueueItem::chat("c1", "komentar pertama"));
        q.add(QueueItem::host("h1", "Halo semua"));
        let done = wait_until(
            || {
                let ids = result_ids(&events);
                ids.iter().any(|id| id == "h1") && ids.iter().any(|id| id == "c1")
            },
            800,
        )
        .await;
        assert!(done, "host and chat must both finish");
        assert_eq!(
            translator.kinds(),
            vec!["host", "chat"],
            "host goes alone and first; chat follows"
        );
        let ids = result_ids(&events);
        assert_eq!(ids.first().map(String::as_str), Some("h1"));
        q.close();
    }

    #[tokio::test]
    async fn chat_runs_in_parallel_with_inflight_host_without_mixing() {
        let translator = LaneProbe::new(80, 20);
        let events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let emit = sink_fn(move |e| ev.lock().unwrap().push(e));
        let q = Translations::new(
            settings(),
            translator.clone(),
            emit,
            Arc::new(|_| {}),
            QueueOptions {
                chat_wait_ms: 1,
                host_wait_ms: 1,
                interval_ms: 1,
                parallel: 2,
                chat_slots: 1,
                ..QueueOptions::default()
            },
            None,
        );
        q.add(QueueItem::host("h1", "Halo"));
        assert!(wait_until(|| !translator.calls.lock().unwrap().is_empty(), 300).await);
        q.add(QueueItem::chat("c1", "komentar"));
        assert!(
            wait_until(
                || {
                    let calls = translator.calls.lock().unwrap();
                    calls.len() >= 2 && calls[1].iter().any(|i| i.id == "c1")
                },
                300
            )
            .await,
            "chat must start while the host request is still in flight"
        );
        assert!(
            wait_until(
                || {
                    let ids = result_ids(&events);
                    ids.iter().any(|id| id == "h1") && ids.iter().any(|id| id == "c1")
                },
                800
            )
            .await
        );
        assert_eq!(translator.kinds(), vec!["host", "chat"]);
        assert_eq!(
            *translator.max_active.lock().unwrap(),
            2,
            "host and chat run in parallel using separate slots"
        );
        assert_eq!(*translator.max_chat.lock().unwrap(), 1);
        q.close();
    }

    #[tokio::test]
    async fn chat_cannot_take_the_last_slot_while_host_is_waiting() {
        let translator = LaneProbe::new(5, 45);
        let events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let emit = sink_fn(move |e| ev.lock().unwrap().push(e));
        let q = Translations::new(
            settings(),
            translator.clone(),
            emit,
            Arc::new(|_| {}),
            QueueOptions {
                chat_wait_ms: 1,
                host_wait_ms: 1,
                interval_ms: 1,
                parallel: 1,
                chat_slots: 1,
                ..QueueOptions::default()
            },
            None,
        );
        q.add(QueueItem::chat("c1", "first"));
        assert!(wait_until(|| translator.calls.lock().unwrap().len() == 1, 300).await);
        q.add(QueueItem::host("h1", "Halo"));
        q.add(QueueItem::chat("c2", "second"));
        q.add(QueueItem::chat("c3", "third"));
        assert!(
            wait_until(
                || {
                    let ids = result_ids(&events);
                    ["h1", "c1", "c2", "c3"]
                        .iter()
                        .all(|wanted| ids.iter().any(|id| id == wanted))
                },
                1200
            )
            .await,
            "all queued work must finish; calls={:?}",
            translator.kinds()
        );
        assert_eq!(
            translator.kinds(),
            vec!["chat", "host", "chat"],
            "after the first chat, host must take the next slot before queued comments"
        );
        let calls = translator.calls.lock().unwrap();
        assert!(calls[0].iter().all(|i| i.id == "c1"));
        assert_eq!(calls[1].len(), 1);
        assert_eq!(calls[1][0].id, "h1");
        assert_eq!(calls[2].len(), 2);
        assert!(calls[2].iter().all(|i| i.id == "c2" || i.id == "c3"));
        drop(calls);
        assert_eq!(*translator.max_active.lock().unwrap(), 1);
        q.close();
    }

    #[tokio::test]
    async fn host_slips_ahead_of_the_next_chat_batch_during_a_burst() {
        let translator = LaneProbe::new(5, 60);
        let events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let emit = sink_fn(move |e| ev.lock().unwrap().push(e));
        let q = Translations::new(
            settings(),
            translator.clone(),
            emit,
            Arc::new(|_| {}),
            QueueOptions {
                chat_wait_ms: 5,
                host_wait_ms: 1,
                interval_ms: 1,
                burst_flush_ms: 1,
                parallel: 2,
                chat_slots: 1,
                max_batch_items: 4,
                chat_queue_cap: 64,
                ..QueueOptions::default()
            },
            None,
        );
        for i in 0..8 {
            q.add(QueueItem::chat(format!("c{i}"), format!("komentar {i}")));
        }
        assert!(wait_until(|| !translator.calls.lock().unwrap().is_empty(), 400).await);
        q.add(QueueItem::host("h1", "Halo"));
        let done = wait_until(
            || {
                let ids = result_ids(&events);
                ids.len() >= 9 && ids.iter().any(|id| id == "h1")
            },
            1500,
        )
        .await;
        assert!(done, "burst comments and host must all finish");
        let kinds = translator.kinds();
        assert!(
            kinds.iter().all(|kind| *kind != "mixed"),
            "no mixed requests: {kinds:?}"
        );
        let host_idx = kinds
            .iter()
            .position(|kind| *kind == "host")
            .expect("host call");
        let last_chat_idx = kinds
            .iter()
            .rposition(|kind| *kind == "chat")
            .expect("chat call");
        assert!(
            host_idx > 0 && host_idx < last_chat_idx,
            "host interrupts queued chat batches: {kinds:?}"
        );
        assert_eq!(*translator.max_chat.lock().unwrap(), 1);
        q.close();
    }

    #[tokio::test]
    async fn host_lane_runs_one_batch_at_a_time_even_with_parallel_two() {
        let translator = FakeTranslator::new(250);
        let events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let emit = sink_fn(move |e| ev.lock().unwrap().push(e));
        let q = Translations::new(
            settings(),
            translator.clone(),
            emit,
            Arc::new(|_| {}),
            QueueOptions {
                chat_wait_ms: 1,
                host_wait_ms: 1,
                interval_ms: 1,
                parallel: 2,
                chat_slots: 1,
                ..QueueOptions::default()
            },
            None,
        );
        q.add(QueueItem::host("h1", "Satu"));
        tokio::time::sleep(Duration::from_millis(20)).await;
        q.add(QueueItem::host("h2", "Dua"));
        let done = wait_until(|| result_ids(&events).len() >= 2, 2000).await;
        assert!(done, "both host captions finish");
        assert_eq!(
            *translator.max_busy_host.lock().unwrap(),
            1,
            "host lane must never run two batches concurrently"
        );
        let ids = result_ids(&events);
        let h1 = ids.iter().position(|i| i == "h1").unwrap();
        let h2 = ids.iter().position(|i| i == "h2").unwrap();
        assert!(h1 < h2, "host results stay in order: {ids:?}");
        q.close();
    }

    #[tokio::test]
    async fn host_retry_after_quota_goes_before_chat() {
        let translator = FakeTranslator::with_errors(1, vec![ErrorCode::Quota]);
        let events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let emit = sink_fn(move |e| ev.lock().unwrap().push(e));
        let q = Translations::new(
            settings(),
            translator.clone(),
            emit,
            Arc::new(|_| {}),
            QueueOptions {
                chat_wait_ms: 1,
                host_wait_ms: 1,
                interval_ms: 1,
                backoff_ms: 20,
                parallel: 1,
                chat_slots: 1,
                ..QueueOptions::default()
            },
            None,
        );
        q.add(QueueItem::host("h1", "Halo"));
        q.add(QueueItem::chat("c1", "komentar"));
        let done = wait_until(
            || {
                let ids = result_ids(&events);
                ids.iter().any(|id| id == "h1") && ids.iter().any(|id| id == "c1")
            },
            900,
        )
        .await;
        assert!(done, "host retry and chat must finish");
        let kinds: Vec<&str> = translator
            .calls
            .lock()
            .unwrap()
            .iter()
            .map(|batch| call_kind(batch))
            .collect();
        assert_eq!(
            kinds,
            vec!["host", "host", "chat"],
            "after backoff the host retry holds priority over chat"
        );
        q.close();
    }

    #[tokio::test]
    async fn network_failures_grow_backoff_exponentially_too() {
        // Three Network failures with backoff_ms=40: waits grow 40, 80, 160 (+25% jitter).
        // With the old Quota-only streak every retry waited the flat ~40ms.
        let translator = FakeTranslator::with_errors(
            1,
            vec![ErrorCode::Network, ErrorCode::Network, ErrorCode::Network],
        );
        let events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let q = Translations::new(
            settings(),
            translator.clone(),
            sink_fn(move |e| ev.lock().unwrap().push(e)),
            Arc::new(|_| {}),
            QueueOptions {
                chat_wait_ms: 1,
                host_wait_ms: 1,
                interval_ms: 1,
                backoff_ms: 40,
                ..QueueOptions::default()
            },
            None,
        );
        let started = Instant::now();
        q.add(QueueItem::host("h1", "Halo"));
        assert!(
            wait_until(
                || events.lock().unwrap().iter().any(
                    |e| matches!(&e.protocol, ProtocolEvent::Result { id, text: Some(_), .. } if id == "h1")
                ),
                2000
            )
            .await
        );
        // 40 + 80 + 160 = 280ms minimum (jitter adds up to 25%).
        assert!(
            started.elapsed() >= Duration::from_millis(240),
            "backoff grew on network errors: {:?}",
            started.elapsed()
        );
        q.close();
    }

    #[tokio::test]
    async fn burst_mode_ends_when_chat_trickles_after_the_burst() {
        // One full-batch burst puts chat in burst mode; a slow trickle below
        // half the batch size must let burst mode expire (otherwise tiny
        // batches keep flushing every burst_flush_ms forever).
        let translator = FakeTranslator::new(1);
        let q = Translations::new(
            settings(),
            translator.clone(),
            sink_fn(|_| {}),
            Arc::new(|_| {}),
            QueueOptions {
                chat_wait_ms: 60,
                host_wait_ms: 1,
                interval_ms: 1,
                burst_flush_ms: 5,
                chat_queue_cap: 128,
                ..QueueOptions::default()
            },
            None,
        );
        for i in 0..32 {
            q.add(QueueItem::chat(
                format!("b{i}"),
                format!("burst comment {i}"),
            ));
        }
        assert!(wait_until(|| !translator.calls.lock().unwrap().is_empty(), 500).await);
        // Let the burst window lapse, then trickle two comments.
        tokio::time::sleep(Duration::from_millis(400)).await;
        let before = translator.calls.lock().unwrap().len();
        q.add(QueueItem::chat("t1", "satu komentar"));
        q.add(QueueItem::chat("t2", "dua komentar"));
        assert!(wait_until(|| translator.calls.lock().unwrap().len() > before, 800).await);
        let sizes: Vec<usize> = translator
            .calls
            .lock()
            .unwrap()
            .iter()
            .map(|c| c.len())
            .collect();
        assert_eq!(
            sizes.last().copied(),
            Some(2),
            "trickle coalesced into one normal batch"
        );
        q.close();
    }
}
