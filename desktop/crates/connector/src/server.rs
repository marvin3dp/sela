use crate::error::ErrorCode;
use crate::events::{protocol_to_ui, EventBus, ProtocolEvent, SessionEvent, SessionSink, UiEvent};
use crate::keys::KeyRing;
use crate::lang::detect_language;
use crate::metrics::Metrics;
use crate::prefs::{preferences, valid_compose, valid_rows, valid_start, Preferences};
use crate::queue::{BatchTranslator, QueueItem, QueueOptions, Translations};
use crate::speech::{LiveConnector, Speech, SpeechOptions, SttBackend, TungsteniteConnector};
use crate::text::{AiTarget, Composer, GeminiComposer, GeminiTranslator, ReqwestRestClient};
use futures_util::{SinkExt, StreamExt};
use http::StatusCode;
use serde_json::Value;
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{mpsc, Semaphore};
use tokio::task::{JoinHandle, JoinSet};
use tokio_tungstenite::tungstenite::handshake::server::{ErrorResponse, Request, Response};
use tokio_tungstenite::tungstenite::protocol::WebSocketConfig;
use tokio_tungstenite::tungstenite::Message;
use tokio_util::sync::CancellationToken;

pub const SELA_ORIGIN: &str = "chrome-extension://dpimnfikcpglljnkgpofcejmdiameckb";
pub const DEFAULT_PORT: u16 = 43127;
const MAX_PAYLOAD: usize = 65_536;
const PCM_FRAME: usize = 3200;

#[derive(Clone)]
pub struct ServerDeps {
    pub ring: Arc<KeyRing>,
    pub translator: Arc<dyn BatchTranslator>,
    pub composer: Arc<dyn Composer>,
    pub live: Arc<dyn LiveConnector>,
    pub bus: EventBus,
    pub metrics: Arc<Metrics>,
    pub speech_opts: SpeechOptions,
    pub queue_opts: QueueOptions,
}

impl ServerDeps {
    /// Production wiring: pooled HTTP/2 + rustls REST client, Gemini Live over
    /// rustls WebSocket, and per-(key,model) budgets.
    pub fn production(ring: Arc<KeyRing>) -> Self {
        Self::production_for(
            ring,
            vec![
                AiTarget::google("gemini-3.5-flash-lite"),
                AiTarget::google("gemini-3.1-flash-lite"),
            ],
            SttBackend::default(),
            Arc::new(ReqwestRestClient::new()),
        )
    }

    /// Production wiring for a configured provider: one OpenAI/Anthropic/Google
    /// target list for translation+compose and the chosen STT backend.
    pub fn production_for(
        ring: Arc<KeyRing>,
        targets: Vec<AiTarget>,
        stt: SttBackend,
        http: Arc<dyn crate::text::RestClient>,
    ) -> Self {
        Self::production_for_stt(ring, targets, vec![stt], http)
    }

    /// Like `production_for` with an ordered STT rotation: the first backend is
    /// primary, the rest are fallbacks tried on a fatal Config/Model error.
    pub fn production_for_stt(
        ring: Arc<KeyRing>,
        targets: Vec<AiTarget>,
        mut stt_chain: Vec<SttBackend>,
        http: Arc<dyn crate::text::RestClient>,
    ) -> Self {
        let bus = EventBus::new(512);
        let metrics = Arc::new(Metrics::new());
        let translator = Arc::new(
            GeminiTranslator::new(ring.clone(), http.clone()).with_targets(targets.clone()),
        );
        let composer = Arc::new(GeminiComposer::new(ring.clone(), http).with_targets(targets));
        let mut speech_opts = SpeechOptions::realtime();
        speech_opts.stt = if stt_chain.is_empty() {
            SttBackend::default()
        } else {
            stt_chain.remove(0)
        };
        // Google Live fallbacks need the actor path; only non-Google backends
        // can rotate after a non-Google primary.
        speech_opts.stt_fallbacks = stt_chain
            .into_iter()
            .filter(|b| !matches!(b, SttBackend::Google(_)))
            .collect();
        Self {
            ring,
            translator,
            composer,
            live: Arc::new(TungsteniteConnector),
            bus,
            metrics,
            speech_opts,
            queue_opts: QueueOptions::default(),
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct ServerLimits {
    pub handshake_ms: u64,
    pub idle_ms: u64,
    pub ping_ms: u64,
    pub pong_timeout_ms: u64,
    pub writer_close_ms: u64,
    pub outbound_capacity: usize,
    pub max_connections: usize,
}

impl Default for ServerLimits {
    fn default() -> Self {
        Self {
            handshake_ms: 5_000,
            idle_ms: 5_000,
            ping_ms: 15_000,
            pong_timeout_ms: 32_000,
            writer_close_ms: 600,
            outbound_capacity: 256,
            max_connections: 32,
        }
    }
}

pub struct Server {
    pub deps: Arc<ServerDeps>,
    shutdown_token: CancellationToken,
    port: u16,
    active: Arc<Mutex<Option<u64>>>,
    next_id: Arc<AtomicU64>,
    accept_task: Mutex<Option<JoinHandle<()>>>,
    ticker_task: Mutex<Option<JoinHandle<()>>>,
}

/// Everything a connection task needs, cloned out of `Server` so spawned tasks
/// never hold an `Arc<Server>` (which would prevent `Drop for Server` from ever
/// running when the last public handle is dropped).
#[derive(Clone)]
struct ConnCtx {
    port: u16,
    limits: ServerLimits,
    deps: Arc<ServerDeps>,
    active: Arc<Mutex<Option<u64>>>,
    next_id: Arc<AtomicU64>,
    shutdown_token: CancellationToken,
}

impl Drop for Server {
    fn drop(&mut self) {
        self.shutdown_token.cancel();
        if let Some(handle) = self.accept_task.lock().unwrap().take() {
            handle.abort();
        }
        if let Some(handle) = self.ticker_task.lock().unwrap().take() {
            handle.abort();
        }
    }
}

enum Out {
    Text(String),
    Ping(Vec<u8>),
    Pong(Vec<u8>),
    Close,
}

enum Control {
    Finish(Option<ErrorCode>),
}

struct SessionShared {
    host_auto: bool,
    target: String,
    detected_host: String,
    count: u64,
    recent_host: Vec<String>,
    recent_chat: Vec<String>,
    last_detect: Instant,
}

struct Conn {
    id: u64,
    deps: Arc<ServerDeps>,
    active: Arc<Mutex<Option<u64>>>,
    out_tx: mpsc::Sender<Out>,
    close_signal: Arc<tokio::sync::Notify>,
    closed: Arc<AtomicBool>,
    shared: Arc<Mutex<SessionShared>>,
    emit: SessionSink,
    session: Option<Preferences>,
    queue: Option<Translations>,
    speech: Option<Speech>,
    compose_cancel: Option<CancellationToken>,
    active_owned: bool,
    finished: bool,
    /// `ConnCtx::handle` stores a receiver here when finish() hands the
    /// teardown to the speech drain task; it awaits the receiver (bounded)
    /// before waiting on the writer.
    drain_done: Option<tokio::sync::oneshot::Receiver<()>>,
}

impl Drop for Conn {
    fn drop(&mut self) {
        self.finish(None);
    }
}

impl Conn {
    fn finish(&mut self, code: Option<ErrorCode>) {
        if self.finished {
            return;
        }
        if let Some(code) = code {
            (self.emit)(SessionEvent::protocol(ProtocolEvent::Error {
                code: code.as_str().into(),
            }));
        }
        self.finished = true;
        if self.active_owned {
            let mut active = self.active.lock().unwrap();
            if *active == Some(self.id) {
                *active = None;
            }
            drop(active);
            self.active_owned = false;
        }
        if let Some(cancel) = self.compose_cancel.take() {
            cancel.cancel();
        }
        // With a speech backend the drain task owns the rest of teardown: it
        // waits for the closing STT flush to deliver its final caption (which
        // the `closed` gate below would otherwise drop) before closing the
        // sink, queue and writer.
        if let Some(speech) = self.speech.take() {
            self.drain_done = Some(self.start_speech_drain(speech));
            return;
        }
        self.teardown();
    }

    /// Close the emit sink, queue, session UI event and writer. Idempotent.
    fn teardown(&mut self) {
        if self.closed.swap(true, Ordering::SeqCst) {
            return;
        }
        if let Some(queue) = self.queue.take() {
            queue.close();
        }
        if self.session.take().is_some() {
            self.deps.bus.emit(UiEvent::Session {
                active: false,
                room: None,
                host: None,
                target: None,
                audio: None,
                chat: None,
            });
        }
        // Always wake the writer so the close frame is sent even when the queue is full.
        let _ = self.out_tx.try_send(Out::Close);
        self.close_signal.notify_one();
    }

    /// Request the closing STT flush and spawn a task that waits (bounded) for
    /// it, then runs teardown. Returns the completion receiver for the
    /// connection task to await before waiting on the writer.
    fn start_speech_drain(&mut self, speech: Speech) -> tokio::sync::oneshot::Receiver<()> {
        let (done_tx, done_rx) = tokio::sync::oneshot::channel();
        let out_tx = self.out_tx.clone();
        let close_signal = self.close_signal.clone();
        let closed = self.closed.clone();
        let queue = self.queue.take();
        let session_active = self.session.take().is_some();
        let bus = self.deps.bus.clone();
        let Ok(handle) = tokio::runtime::Handle::try_current() else {
            // No runtime (Drop outside tokio): immediate teardown, flush skipped.
            drop(speech);
            closed.store(true, Ordering::SeqCst);
            if let Some(queue) = queue {
                queue.close();
            }
            if session_active {
                bus.emit(UiEvent::Session {
                    active: false,
                    room: None,
                    host: None,
                    target: None,
                    audio: None,
                    chat: None,
                });
            }
            let _ = out_tx.try_send(Out::Close);
            close_signal.notify_one();
            let _ = done_tx.send(());
            return done_rx;
        };
        handle.spawn(async move {
            speech.close();
            let _ = tokio::time::timeout(Duration::from_secs(20), speech.wait_closed()).await;
            drop(speech);
            closed.store(true, Ordering::SeqCst);
            if let Some(queue) = queue {
                queue.close();
            }
            if session_active {
                bus.emit(UiEvent::Session {
                    active: false,
                    room: None,
                    host: None,
                    target: None,
                    audio: None,
                    chat: None,
                });
            }
            let _ = out_tx.try_send(Out::Close);
            close_signal.notify_one();
            let _ = done_tx.send(());
        });
        done_rx
    }
}

fn note_host(shared: &Arc<Mutex<SessionShared>>, text: &str, is_final: bool) {
    let clean_full = text.trim();
    if clean_full.is_empty() {
        return;
    }
    let chars: Vec<char> = clean_full.chars().collect();
    let clean: String = if chars.len() > 320 {
        chars[chars.len() - 320..].iter().collect()
    } else {
        clean_full.to_string()
    };
    let mut sh = shared.lock().unwrap();
    if sh.host_auto {
        // Recognition is throttled for interim text; finals always detect.
        let now = Instant::now();
        if is_final || sh.last_detect.elapsed() >= Duration::from_millis(300) {
            let found = detect_language(&clean);
            if !found.is_empty() {
                sh.detected_host = found.to_string();
            }
            sh.last_detect = now;
        }
    }
    if is_final && sh.recent_host.last() != Some(&clean) {
        sh.recent_host.push(clean);
        if sh.recent_host.len() > 4 {
            sh.recent_host.remove(0);
        }
    }
}

fn majority_language(langs: &[String]) -> Option<String> {
    let mut order: Vec<String> = Vec::new();
    let mut counts: HashMap<String, usize> = HashMap::new();
    for lang in langs {
        if !counts.contains_key(lang) {
            order.push(lang.clone());
        }
        *counts.entry(lang.clone()).or_insert(0) += 1;
    }
    let mut best: Option<String> = None;
    let mut best_count = 0usize;
    for lang in order {
        let c = counts[&lang];
        // Ties go to the most recent language, matching the extension.
        if c >= best_count {
            best_count = c;
            best = Some(lang);
        }
    }
    best
}

impl Server {
    pub async fn start(deps: ServerDeps, port: u16) -> std::io::Result<Arc<Server>> {
        Self::start_with(deps, port, ServerLimits::default()).await
    }

    pub async fn start_with(
        deps: ServerDeps,
        port: u16,
        limits: ServerLimits,
    ) -> std::io::Result<Arc<Server>> {
        let listener = TcpListener::bind(("127.0.0.1", port)).await?;
        let local_port = listener.local_addr()?.port();
        let server = Arc::new(Server {
            deps: Arc::new(deps),
            shutdown_token: CancellationToken::new(),
            port: local_port,
            active: Arc::new(Mutex::new(None)),
            next_id: Arc::new(AtomicU64::new(1)),
            accept_task: Mutex::new(None),
            ticker_task: Mutex::new(None),
        });
        server.deps.bus.emit(UiEvent::Server {
            running: true,
            port: Some(local_port),
            error: None,
        });
        let ctx = ConnCtx {
            port: local_port,
            limits,
            deps: server.deps.clone(),
            active: server.active.clone(),
            next_id: server.next_id.clone(),
            shutdown_token: server.shutdown_token.clone(),
        };
        let task_shutdown = server.shutdown_token.clone();
        let max_connections = limits.max_connections;
        let task = tokio::spawn(async move {
            let semaphore = Arc::new(Semaphore::new(max_connections));
            let mut conns: JoinSet<()> = JoinSet::new();
            loop {
                tokio::select! {
                    _ = task_shutdown.cancelled() => break,
                    Some(_) = conns.join_next(), if !conns.is_empty() => {}
                    accepted = listener.accept() => {
                        match accepted {
                            Ok((stream, _peer)) => {
                                let _ = stream.set_nodelay(true);
                                let Ok(permit) = Arc::clone(&semaphore).try_acquire_owned() else {
                                    // Over connection cap: drop the stream immediately.
                                    drop(stream);
                                    continue;
                                };
                                let srv = ctx.clone();
                                conns.spawn(async move {
                                    let _permit = permit;
                                    if let Err(err) = srv.handle(stream).await {
                                        tracing::debug!(%err, "connection closed");
                                    }
                                });
                            }
                            Err(err) => {
                                tracing::warn!(%err, "accept failed");
                                tokio::time::sleep(Duration::from_millis(50)).await;
                            }
                        }
                    }
                }
            }
            // Grace period for active connections to finish cleanly, then abort.
            let deadline = tokio::time::Instant::now() + Duration::from_millis(1_200);
            while !conns.is_empty() {
                match tokio::time::timeout_at(deadline, conns.join_next()).await {
                    Ok(Some(_)) => {}
                    Ok(None) => break,
                    Err(_) => {
                        conns.abort_all();
                        while conns.join_next().await.is_some() {}
                        break;
                    }
                }
            }
        });
        *server.accept_task.lock().unwrap() = Some(task);

        let ticker_metrics = server.deps.metrics.clone();
        let ticker_ring = server.deps.ring.clone();
        let ticker_bus = server.deps.bus.clone();
        let ticker_shutdown = server.shutdown_token.clone();
        let ticker = tokio::spawn(async move {
            let mut tick = tokio::time::interval(Duration::from_millis(500));
            loop {
                tokio::select! {
                    _ = ticker_shutdown.cancelled() => break,
                    _ = tick.tick() => {
                        let snap = ticker_metrics.snapshot();
                        ticker_bus.emit(UiEvent::Metrics {
                            requests: snap.requests,
                            quota: snap.quota,
                            latency_p50_ms: snap.latency_p50_ms,
                            queued: snap.queued,
                            dropped: snap.dropped,
                        });
                        ticker_bus.emit(UiEvent::Keys {
                            keys: ticker_ring.overview(),
                        });
                    }
                }
            }
        });
        *server.ticker_task.lock().unwrap() = Some(ticker);
        Ok(server)
    }

    pub fn port(&self) -> u16 {
        self.port
    }

    pub fn addr(&self) -> SocketAddr {
        SocketAddr::from(([127, 0, 0, 1], self.port))
    }

    /// Stop accepting, ask every active connection/session to clean up.
    pub fn shutdown(&self) {
        self.shutdown_token.cancel();
        self.deps.bus.emit(UiEvent::Server {
            running: false,
            port: Some(self.port),
            error: None,
        });
    }

    /// Shutdown and wait until the accept loop + connections have exited, so the
    /// loopback port is guaranteed free before returning.
    pub async fn shutdown_and_wait(&self, timeout: Duration) {
        self.shutdown();
        let accept = self.accept_task.lock().unwrap().take();
        if let Some(mut handle) = accept {
            if tokio::time::timeout(timeout, &mut handle).await.is_err() {
                // Timed out: abort so the listener (port) is released instead of
                // detaching a task that still holds it.
                handle.abort();
                let _ = handle.await;
            }
        }
        if let Some(ticker) = self.ticker_task.lock().unwrap().take() {
            ticker.abort();
        }
    }

    pub fn is_active(&self) -> bool {
        self.active.lock().unwrap().is_some()
    }
}

impl ConnCtx {
    async fn handle(self, stream: TcpStream) -> Result<(), String> {
        let port = self.port;
        let expected_host = format!("127.0.0.1:{port}");
        let callback =
            move |req: &Request, response: Response| -> Result<Response, ErrorResponse> {
                let path = req.uri().path();
                let origin = req.headers().get("origin").and_then(|v| v.to_str().ok());
                let host = req.headers().get("host").and_then(|v| v.to_str().ok());
                if path == "/sela"
                    && origin == Some(SELA_ORIGIN)
                    && host == Some(expected_host.as_str())
                {
                    Ok(response)
                } else {
                    let mut res = http::Response::new(Some("Forbidden".to_string()));
                    *res.status_mut() = StatusCode::FORBIDDEN;
                    Err(res)
                }
            };
        let config = WebSocketConfig::default()
            .max_message_size(Some(MAX_PAYLOAD))
            .max_frame_size(Some(MAX_PAYLOAD));
        let ws = tokio::time::timeout(
            Duration::from_millis(self.limits.handshake_ms),
            tokio_tungstenite::accept_hdr_async_with_config(stream, callback, Some(config)),
        )
        .await
        .map_err(|_| "handshake timeout".to_string())?
        .map_err(|e| e.to_string())?;
        let (mut sink, mut ws_stream) = ws.split();
        let (out_tx, mut out_rx) = mpsc::channel::<Out>(self.limits.outbound_capacity);
        let (control_tx, mut control_rx) = mpsc::channel::<Control>(16);
        let close_signal = Arc::new(tokio::sync::Notify::new());
        let close_notify = close_signal.clone();

        let writer_control = control_tx.clone();
        let writer = tokio::spawn(async move {
            loop {
                let out = tokio::select! {
                    biased;
                    out = out_rx.recv() => match out {
                        Some(out) => out,
                        None => break,
                    },
                    _ = close_notify.notified() => {
                        // Close requested even if the queue was full: drain briefly
                        // (already-queued frames) then send the close frame if it
                        // was not queued, so the client sees a clean close.
                        break;
                    }
                };
                let result = match out {
                    Out::Text(text) => sink.send(Message::Text(text.into())).await,
                    Out::Ping(payload) => sink.send(Message::Ping(payload.into())).await,
                    Out::Pong(payload) => sink.send(Message::Pong(payload.into())).await,
                    Out::Close => {
                        let _ =
                            tokio::time::timeout(Duration::from_millis(300), sink.close()).await;
                        return;
                    }
                };
                if result.is_err() {
                    // Wake the connection loop; otherwise a dead writer leaks the socket.
                    let _ = writer_control.try_send(Control::Finish(None));
                    return;
                }
            }
            let _ = tokio::time::timeout(Duration::from_millis(300), sink.close()).await;
        });

        let closed = Arc::new(AtomicBool::new(false));
        let shared = Arc::new(Mutex::new(SessionShared {
            host_auto: false,
            target: "id".into(),
            detected_host: String::new(),
            count: 0,
            recent_host: Vec::new(),
            recent_chat: Vec::new(),
            last_detect: Instant::now() - Duration::from_secs(1),
        }));
        let emit: SessionSink = {
            let out = out_tx.clone();
            let control = control_tx.clone();
            let close_signal = close_signal.clone();
            let bus = self.deps.bus.clone();
            let closed = closed.clone();
            let shared = shared.clone();
            let metrics = self.deps.metrics.clone();
            Arc::new(move |se: SessionEvent| {
                if closed.load(Ordering::SeqCst) {
                    return;
                }
                match &se.protocol {
                    ProtocolEvent::Host { text, .. } => note_host(&shared, text, true),
                    ProtocolEvent::Interim { text } => note_host(&shared, text, false),
                    _ => {}
                }
                let text = se.protocol.to_json_string();
                if let Err(mpsc::error::TrySendError::Full(_)) = out.try_send(Out::Text(text)) {
                    // Slow/stalled client: bound memory and terminate the connection.
                    // The event was not delivered to the extension, so the UI must
                    // not show it either; `closed` stops further events right away.
                    // Notify the connection loop directly too: the control channel
                    // may itself be full, which would otherwise leave the connection
                    // hung until the ping timeout (~32s).
                    metrics.inc_dropped();
                    closed.store(true, Ordering::SeqCst);
                    let _ = control.try_send(Control::Finish(None));
                    close_signal.notify_one();
                    return;
                }
                if bus.has_receivers() {
                    bus.emit(protocol_to_ui(&se));
                }
            })
        };
        let mut conn = Conn {
            id: self.next_id.fetch_add(1, Ordering::SeqCst),
            deps: self.deps.clone(),
            active: self.active.clone(),
            out_tx: out_tx.clone(),
            close_signal: close_signal.clone(),
            closed,
            shared,
            emit,
            session: None,
            queue: None,
            speech: None,
            compose_cancel: None,
            active_owned: false,
            finished: false,
            drain_done: None,
        };

        let mut ping = tokio::time::interval(Duration::from_millis(self.limits.ping_ms));
        ping.tick().await; // consume immediate first tick
        let mut last_pong = Instant::now();
        let idle = tokio::time::sleep(Duration::from_millis(self.limits.idle_ms));
        tokio::pin!(idle);

        loop {
            if conn.finished {
                break;
            }
            tokio::select! {
                _ = close_signal.notified() => {
                    conn.finish(None);
                    break;
                }
                _ = self.shutdown_token.cancelled() => {
                    conn.finish(None);
                    break;
                }
                ctrl = control_rx.recv() => {
                    match ctrl {
                        Some(Control::Finish(code)) => conn.finish(code),
                        None => conn.finish(None),
                    }
                    break;
                }
                _ = &mut idle, if conn.session.is_none() && !conn.finished => {
                    conn.finish(Some(ErrorCode::Protocol));
                    break;
                }
                _ = ping.tick() => {
                    if last_pong.elapsed() > Duration::from_millis(self.limits.pong_timeout_ms) {
                        conn.finish(None);
                        break;
                    }
                    // A full outbound queue is backpressure, not a dead
                    // connection: skip this ping and let the pong timeout decide
                    // (the writer is still draining, so queue space returns).
                    let _ = conn.out_tx.try_send(Out::Ping(Vec::new()));
                }
                incoming = ws_stream.next() => {
                    match incoming {
                        Some(Ok(Message::Pong(_))) => {
                            last_pong = Instant::now();
                        }
                        Some(Ok(Message::Ping(payload))) => {
                            let _ = conn.out_tx.try_send(Out::Pong(payload.to_vec()));
                        }
                        Some(Ok(Message::Text(text))) => {
                            handle_text(&mut conn, text.as_str(), &control_tx).await;
                        }
                        Some(Ok(Message::Binary(data))) => {
                            let ok = match (&conn.session, &conn.speech) {
                                (Some(prefs), Some(speech)) if prefs.audio && data.len() == PCM_FRAME => {
                                    speech.push(data);
                                    true
                                }
                                _ => false,
                            };
                            if !ok {
                                conn.finish(Some(ErrorCode::Protocol));
                            }
                        }
                        Some(Ok(Message::Close(_))) | Some(Err(_)) | None => {
                            conn.finish(None);
                        }
                        _ => {}
                    }
                }
            }
        }
        conn.finish(None);
        if let Some(done) = conn.drain_done.take() {
            let _ = tokio::time::timeout(Duration::from_secs(21), done).await;
        }
        let mut writer = writer;
        if tokio::time::timeout(
            Duration::from_millis(self.limits.writer_close_ms),
            &mut writer,
        )
        .await
        .is_err()
        {
            writer.abort();
        }
        Ok(())
    }
}

async fn handle_text(conn: &mut Conn, text: &str, control_tx: &mpsc::Sender<Control>) {
    let Ok(message) = serde_json::from_str::<Value>(text) else {
        conn.finish(Some(ErrorCode::Protocol));
        return;
    };
    let kind = message.get("type").and_then(|v| v.as_str()).unwrap_or("");
    if kind == "stop" {
        conn.finish(None);
        return;
    }
    if conn.session.is_none() && kind == "check" {
        (conn.emit)(SessionEvent::protocol(ProtocolEvent::Available));
        conn.finish(None);
        return;
    }
    if conn.session.is_none() && kind == "start" && valid_start(&message) {
        let mut active = conn.active.lock().unwrap();
        if active.is_some() {
            drop(active);
            conn.finish(Some(ErrorCode::Busy));
            return;
        }
        *active = Some(conn.id);
        drop(active);
        conn.active_owned = true;

        let prefs = preferences(Some(&message));
        {
            let mut sh = conn.shared.lock().unwrap();
            sh.host_auto = prefs.host == "auto";
            sh.target = prefs.target.clone();
            sh.detected_host = if prefs.host != "auto" {
                prefs.host.clone()
            } else {
                String::new()
            };
            sh.count = 0;
            sh.recent_host.clear();
            sh.recent_chat.clear();
        }
        let bus = conn.deps.bus.clone();
        let deps = conn.deps.clone();
        let emit = conn.emit.clone();
        let fatal: Arc<dyn Fn(ErrorCode) + Send + Sync> = {
            let tx = control_tx.clone();
            Arc::new(move |code: ErrorCode| {
                let _ = tx.try_send(Control::Finish(Some(code)));
            })
        };
        let queue = Translations::new(
            prefs.clone(),
            deps.translator.clone(),
            emit.clone(),
            fatal.clone(),
            deps.queue_opts.clone(),
            Some(deps.metrics.clone()),
        );
        conn.queue = Some(queue.clone());
        conn.session = Some(prefs.clone());
        bus.emit(UiEvent::Session {
            active: true,
            room: message
                .get("room")
                .and_then(|v| v.as_str())
                .map(|r| {
                    r.chars()
                        .filter(|c| !c.is_control())
                        .take(120)
                        .collect::<String>()
                })
                .filter(|r| !r.is_empty()),
            host: Some(prefs.host.clone()),
            target: Some(prefs.target.clone()),
            audio: Some(prefs.audio),
            chat: Some(prefs.chat),
        });
        if prefs.audio {
            let emit_final = emit.clone();
            let queue_final = queue.clone();
            let shared_final = conn.shared.clone();
            let on_final: Arc<dyn Fn(String) + Send + Sync> = Arc::new(move |caption: String| {
                let id = {
                    let mut sh = shared_final.lock().unwrap();
                    sh.count += 1;
                    format!("h{}", sh.count)
                };
                emit_final(SessionEvent {
                    protocol: ProtocolEvent::Host {
                        id: id.clone(),
                        text: caption.clone(),
                    },
                    original: None,
                    kind: Some("host".into()),
                });
                queue_final.add(QueueItem::host(id, caption));
            });
            let on_level: Arc<dyn Fn(f32) + Send + Sync> = {
                let bus = bus.clone();
                Arc::new(move |level| bus.emit(UiEvent::Level { level }))
            };
            let speech = Speech::start(
                deps.ring.clone(),
                deps.live.clone(),
                prefs,
                deps.speech_opts.clone(),
                emit,
                on_final,
                fatal,
                Some(on_level),
                Some(deps.metrics.clone()),
            );
            conn.speech = Some(speech);
        } else {
            (conn.emit)(SessionEvent::protocol(ProtocolEvent::Ready));
        }
        return;
    }
    let Some(prefs) = conn.session.clone() else {
        conn.finish(Some(ErrorCode::Protocol));
        return;
    };
    if prefs.chat && kind == "chat" {
        if let Some(rows) = valid_rows(&message) {
            let Some(queue) = conn.queue.clone() else {
                conn.finish(Some(ErrorCode::Protocol));
                return;
            };
            for (id, text) in rows {
                let clean = text.trim().to_string();
                {
                    let mut sh = conn.shared.lock().unwrap();
                    let capped: String = clean.chars().take(240).collect();
                    sh.recent_chat.push(capped);
                    if sh.recent_chat.len() > 8 {
                        sh.recent_chat.remove(0);
                    }
                }
                queue.add(QueueItem::chat(id, clean));
            }
            return;
        }
        conn.finish(Some(ErrorCode::Protocol));
        return;
    }
    if kind == "compose" {
        if let Some((id, text, to_req)) = valid_compose(&message) {
            let (recent_host, recent_chat, detected, host_auto) = {
                let sh = conn.shared.lock().unwrap();
                (
                    sh.recent_host.clone(),
                    sh.recent_chat.clone(),
                    sh.detected_host.clone(),
                    sh.host_auto,
                )
            };
            // Only an auto-target compose infers the host language; an explicit
            // target must not poison detected_host.
            let inferred = to_req == "auto";
            let mut to = to_req;
            if to == "auto" {
                if !host_auto {
                    to = prefs.host.clone();
                } else if !detected.is_empty() {
                    to = detected;
                } else {
                    let langs: Vec<String> = recent_chat
                        .iter()
                        .map(|t| detect_language(t))
                        .filter(|s| !s.is_empty())
                        .map(str::to_string)
                        .collect();
                    let foreign: Vec<String> = langs
                        .iter()
                        .filter(|l| **l != prefs.target)
                        .cloned()
                        .collect();
                    let near = if !foreign.is_empty() { foreign } else { langs };
                    if let Some(best) = majority_language(&near) {
                        to = best;
                    }
                }
            }
            if to == "auto" {
                // Auto could not resolve a target language from host audio or chat.
                (conn.emit)(SessionEvent {
                    protocol: ProtocolEvent::Composed {
                        id,
                        text: None,
                        lang: None,
                        reason: Some("NO_LANG".into()),
                    },
                    original: Some(text),
                    kind: Some("compose".into()),
                });
                return;
            }
            if let Some(cancel) = conn.compose_cancel.take() {
                cancel.cancel();
            }
            let cancel = CancellationToken::new();
            conn.compose_cancel = Some(cancel.clone());
            let composer = conn.deps.composer.clone();
            let emit = conn.emit.clone();
            let control = control_tx.clone();
            let shared = conn.shared.clone();
            let closed = conn.closed.clone();
            let clean = text.trim().to_string();
            tokio::spawn(async move {
                let result = composer
                    .compose(&clean, &to, &recent_host, &recent_chat, cancel.clone())
                    .await;
                if closed.load(Ordering::SeqCst) || cancel.is_cancelled() {
                    return;
                }
                match result {
                    Ok(res) => {
                        if host_auto && inferred && !res.lang.is_empty() {
                            let mut sh = shared.lock().unwrap();
                            if sh.detected_host.is_empty() {
                                sh.detected_host = res.lang.clone();
                            }
                        }
                        emit(SessionEvent {
                            protocol: ProtocolEvent::Composed {
                                id,
                                text: Some(res.text),
                                lang: Some(res.lang),
                                reason: None,
                            },
                            original: Some(clean),
                            kind: Some("compose".into()),
                        });
                    }
                    Err(err) => {
                        if err.code == ErrorCode::Aborted {
                            return;
                        }
                        if err.code == ErrorCode::Auth {
                            let _ = control.try_send(Control::Finish(Some(ErrorCode::Auth)));
                            return;
                        }
                        emit(SessionEvent {
                            protocol: ProtocolEvent::Composed {
                                id,
                                text: None,
                                lang: None,
                                reason: Some(err.code.as_str().into()),
                            },
                            original: Some(clean),
                            kind: Some("compose".into()),
                        });
                    }
                }
            });
            return;
        }
        conn.finish(Some(ErrorCode::Protocol));
        return;
    }
    conn.finish(Some(ErrorCode::Protocol));
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::events::sink_fn;
    use crate::keys::{KeyRingOptions, SPEECH_LIMITS};
    use crate::lang::is_valid_target;
    use crate::prefs::Preferences;
    use crate::text::{Composed, Composer, TranslateItem, Translation};
    use async_trait::async_trait;
    use futures_util::{SinkExt, StreamExt};
    use serde_json::json;
    use std::time::Instant;
    use tokio_tungstenite::tungstenite::client::IntoClientRequest;
    use tokio_tungstenite::tungstenite::http::HeaderValue;

    struct EchoTranslator;
    #[async_trait]
    impl BatchTranslator for EchoTranslator {
        async fn translate(
            &self,
            items: Vec<TranslateItem>,
            _target: &str,
            _previous: &[String],
            _cancel: CancellationToken,
        ) -> crate::error::Result<Vec<Translation>> {
            Ok(items
                .into_iter()
                .map(|i| Translation {
                    id: i.id,
                    text: format!("T {}", i.text),
                })
                .collect())
        }
    }

    struct EchoComposer {
        seen: Arc<Mutex<Vec<(String, String)>>>,
    }
    #[async_trait]
    impl Composer for EchoComposer {
        async fn compose(
            &self,
            text: &str,
            to: &str,
            recent_host: &[String],
            _recent_chat: &[String],
            _cancel: CancellationToken,
        ) -> crate::error::Result<Composed> {
            self.seen
                .lock()
                .unwrap()
                .push((to.to_string(), text.to_string()));
            Ok(Composed {
                text: format!("C {text}"),
                lang: if to == "auto" {
                    recent_host
                        .last()
                        .map(|h| detect_language(h))
                        .filter(|l| !l.is_empty())
                        .unwrap_or("en")
                        .to_string()
                } else {
                    to.to_string()
                },
            })
        }
    }

    struct DummyLive;
    struct DummySender;
    struct DummyReceiver {
        rx: mpsc::UnboundedReceiver<crate::speech::LiveEvent>,
    }
    #[async_trait]
    impl crate::speech::LiveSender for DummySender {
        async fn send_text(&mut self, _text: String) -> Result<(), ()> {
            Ok(())
        }
        async fn pong(&mut self, _payload: Vec<u8>) -> Result<(), ()> {
            Ok(())
        }
        async fn close(&mut self) {}
    }
    #[async_trait]
    impl crate::speech::LiveReceiver for DummyReceiver {
        async fn recv(&mut self) -> Option<crate::speech::LiveEvent> {
            self.rx.recv().await
        }
    }
    static DUMMY_TX: Mutex<Option<mpsc::UnboundedSender<crate::speech::LiveEvent>>> =
        Mutex::new(None);
    #[async_trait]
    impl LiveConnector for DummyLive {
        async fn connect(
            &self,
            _url: &str,
        ) -> Result<
            (
                Box<dyn crate::speech::LiveSender>,
                Box<dyn crate::speech::LiveReceiver>,
            ),
            crate::speech::ConnectError,
        > {
            let (tx, rx) = mpsc::unbounded_channel();
            *DUMMY_TX.lock().unwrap() = Some(tx.clone());
            Ok((Box::new(DummySender), Box::new(DummyReceiver { rx })))
        }
    }

    struct Setup {
        server: Arc<Server>,
        port: u16,
        seen: Arc<Mutex<Vec<(String, String)>>>,
        bus_events: Arc<Mutex<Vec<UiEvent>>>,
    }

    async fn setup() -> Setup {
        setup_with_limits(ServerLimits::default(), 0).await
    }

    async fn setup_with_limits(limits: ServerLimits, port: u16) -> Setup {
        let ring = Arc::new(
            KeyRing::new(
                ["dummy-key-1111", "dummy-key-2222"],
                KeyRingOptions::default(),
            )
            .unwrap(),
        );
        let seen = Arc::new(Mutex::new(Vec::new()));
        let deps = ServerDeps {
            ring,
            translator: Arc::new(EchoTranslator),
            composer: Arc::new(EchoComposer { seen: seen.clone() }),
            live: Arc::new(DummyLive),
            bus: EventBus::new(128),
            metrics: Arc::new(Metrics::new()),
            speech_opts: SpeechOptions {
                pause_ms: 10,
                idle_ms: 10,
                sentence_ms: 10,
                settle_ms: 10,
                ..SpeechOptions::realtime()
            },
            queue_opts: QueueOptions {
                chat_wait_ms: 10,
                host_wait_ms: 1,
                interval_ms: 1,
                ..QueueOptions::default()
            },
        };
        let mut rx = deps.bus.subscribe();
        let bus_events = Arc::new(Mutex::new(Vec::new()));
        let bus_events_clone = bus_events.clone();
        tokio::spawn(async move {
            while let Ok(ev) = rx.recv().await {
                bus_events_clone.lock().unwrap().push(ev);
            }
        });
        let server = Server::start_with(deps, port, limits).await.unwrap();
        let port = server.port();
        Setup {
            server,
            port,
            seen,
            bus_events,
        }
    }

    async fn connect(
        port: u16,
        origin: &str,
        path: &str,
        host_override: Option<&str>,
    ) -> Result<
        tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<TcpStream>>,
        tokio_tungstenite::tungstenite::Error,
    > {
        let url = format!("ws://127.0.0.1:{port}{path}");
        let mut req = url.into_client_request().unwrap();
        req.headers_mut()
            .insert("origin", HeaderValue::from_str(origin).unwrap());
        if let Some(host) = host_override {
            req.headers_mut()
                .insert("host", HeaderValue::from_str(host).unwrap());
        } else if !req.headers().contains_key("host") {
            req.headers_mut().insert(
                "host",
                HeaderValue::from_str(&format!("127.0.0.1:{port}")).unwrap(),
            );
        }
        tokio_tungstenite::connect_async(req)
            .await
            .map(|(ws, _)| ws)
    }

    async fn next_json(
        ws: &mut tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<TcpStream>>,
    ) -> Option<Value> {
        let deadline = Instant::now() + Duration::from_millis(800);
        loop {
            let left = deadline.checked_duration_since(Instant::now())?;
            let msg = tokio::time::timeout(left, ws.next()).await.ok()??;
            match msg.ok()? {
                Message::Text(text) => return serde_json::from_str(text.as_str()).ok(),
                Message::Close(_) => return None,
                _ => continue,
            }
        }
    }

    async fn send(
        ws: &mut tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<TcpStream>>,
        v: Value,
    ) {
        ws.send(Message::Text(v.to_string().into())).await.unwrap();
    }

    #[tokio::test]
    async fn rejects_wrong_origin_path_and_host() {
        let s = setup().await;
        assert!(connect(s.port, "https://evil.example", "/sela", None)
            .await
            .is_err());
        assert!(connect(s.port, SELA_ORIGIN, "/other", None).await.is_err());
        assert!(connect(s.port, SELA_ORIGIN, "/sela", Some("evil.example"))
            .await
            .is_err());
        assert!(connect(s.port, SELA_ORIGIN, "/sela", None).await.is_ok());
        s.server.shutdown();
    }

    #[tokio::test]
    async fn check_answers_available_and_closes() {
        let s = setup().await;
        let mut ws = connect(s.port, SELA_ORIGIN, "/sela", None).await.unwrap();
        send(&mut ws, json!({"type": "check"})).await;
        assert_eq!(next_json(&mut ws).await, Some(json!({"type": "available"})));
        assert!(
            next_json(&mut ws).await.is_none(),
            "check connection closes after answer"
        );
        s.server.shutdown();
    }

    #[tokio::test]
    async fn chat_only_session_translates_and_composes() {
        let s = setup().await;
        let mut ws = connect(s.port, SELA_ORIGIN, "/sela", None).await.unwrap();
        send(
            &mut ws,
            json!({"type": "start","audio":false,"chat":true,"host":"id","target":"en"}),
        )
        .await;
        assert_eq!(next_json(&mut ws).await, Some(json!({"type": "ready"})));
        send(
            &mut ws,
            json!({"type":"chat","rows":[{"id":"c1","text":" halo "}]}),
        )
        .await;
        let result = next_json(&mut ws).await.unwrap();
        assert_eq!(result, json!({"type":"result","id":"c1","text":"T halo"}));
        send(
            &mut ws,
            json!({"type":"compose","id":"d1","text":"Halo juga","to":"auto"}),
        )
        .await;
        let composed = next_json(&mut ws).await.unwrap();
        assert_eq!(
            composed,
            json!({"type":"composed","id":"d1","text":"C Halo juga","lang":"id"})
        );
        assert_eq!(s.seen.lock().unwrap()[0].0, "id");
        send(&mut ws, json!({"type":"stop"})).await;
        assert!(next_json(&mut ws).await.is_none());
        s.server.shutdown();
    }

    #[tokio::test]
    async fn compose_without_context_reports_no_lang() {
        let s = setup().await;
        let mut ws = connect(s.port, SELA_ORIGIN, "/sela", None).await.unwrap();
        send(
            &mut ws,
            json!({"type": "start","audio":false,"chat":true,"host":"auto","target":"en"}),
        )
        .await;
        assert_eq!(next_json(&mut ws).await, Some(json!({"type":"ready"})));
        send(
            &mut ws,
            json!({"type":"compose","id":"d1","text":"Halo","to":"auto"}),
        )
        .await;
        assert_eq!(
            next_json(&mut ws).await,
            Some(json!({"type":"composed","id":"d1","reason":"NO_LANG"}))
        );
        s.server.shutdown();
    }

    #[tokio::test]
    async fn second_session_is_busy_and_bad_frames_are_protocol_errors() {
        let s = setup().await;
        let mut a = connect(s.port, SELA_ORIGIN, "/sela", None).await.unwrap();
        send(
            &mut a,
            json!({"type":"start","audio":false,"chat":true,"host":"id","target":"en"}),
        )
        .await;
        assert_eq!(next_json(&mut a).await, Some(json!({"type":"ready"})));
        let mut b = connect(s.port, SELA_ORIGIN, "/sela", None).await.unwrap();
        send(
            &mut b,
            json!({"type":"start","audio":false,"chat":true,"host":"id","target":"en"}),
        )
        .await;
        assert_eq!(
            next_json(&mut b).await,
            Some(json!({"type":"error","code":"BUSY"}))
        );
        assert!(next_json(&mut b).await.is_none());
        a.send(Message::Binary(vec![0u8; 10].into())).await.unwrap();
        assert_eq!(
            next_json(&mut a).await,
            Some(json!({"type":"error","code":"PROTOCOL"}))
        );
        s.server.shutdown();
    }

    #[tokio::test]
    async fn audio_session_becomes_ready_on_setup_and_accepts_pcm() {
        let s = setup().await;
        let mut ws = connect(s.port, SELA_ORIGIN, "/sela", None).await.unwrap();
        send(
            &mut ws,
            json!({"type":"start","audio":true,"chat":true,"host":"id","target":"en"}),
        )
        .await;
        // Give the speech actor a moment to establish the fake live socket.
        let mut got_ready = false;
        for _ in 0..40 {
            if let Some(tx) = DUMMY_TX.lock().unwrap().as_ref() {
                let _ = tx.send(crate::speech::LiveEvent::Text(
                    json!({"setupComplete": {}}).to_string(),
                ));
                break;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        if let Some(msg) = next_json(&mut ws).await {
            if msg == json!({"type":"ready"}) {
                got_ready = true;
            }
        }
        assert!(got_ready, "speech setupComplete must produce ready");
        ws.send(Message::Binary(vec![0u8; 3200].into()))
            .await
            .unwrap();
        tokio::time::sleep(Duration::from_millis(20)).await;
        // Host caption from the fake live stream flows through bridge -> host -> queue -> result.
        if let Some(tx) = DUMMY_TX.lock().unwrap().as_ref() {
            let _ = tx.send(crate::speech::LiveEvent::Text(
                json!({
                    "serverContent": {"inputTranscription": {"text": "Halo semua"}}
                })
                .to_string(),
            ));
        }
        let mut saw_host = false;
        let mut saw_result = false;
        for _ in 0..6 {
            let Some(msg) = next_json(&mut ws).await else {
                break;
            };
            if msg.get("type") == Some(&json!("host")) && msg.get("id") == Some(&json!("h1")) {
                saw_host = true;
            }
            if msg.get("type") == Some(&json!("result")) && msg.get("id") == Some(&json!("h1")) {
                assert_eq!(msg.get("text"), Some(&json!("T Halo semua")));
                saw_result = true;
                break;
            }
        }
        assert!(saw_host && saw_result, "expected host + translated result");
        s.server.shutdown();
    }

    #[tokio::test]
    async fn metrics_and_key_overview_events_reach_ui_bus_without_secrets() {
        let s = setup().await;
        tokio::time::sleep(Duration::from_millis(650)).await;
        let events = s.bus_events.lock().unwrap();
        assert!(events.iter().any(|e| matches!(e, UiEvent::Metrics { .. })));
        let keys_event = events
            .iter()
            .find_map(|e| match e {
                UiEvent::Keys { keys } => Some(keys),
                _ => None,
            })
            .expect("keys event");
        let serialized = serde_json::to_string(keys_event).unwrap();
        assert!(!serialized.contains("dummy-key"));
        // Sanity checks on shared constants/traits used by production wiring.
        assert!(is_valid_target("id"));
        let _ = Preferences::default();
        let _ = SPEECH_LIMITS;
        s.server.shutdown();
    }

    #[tokio::test]
    async fn stop_cleans_session_and_server_accepts_next_start() {
        let s = setup().await;
        let mut a = connect(s.port, SELA_ORIGIN, "/sela", None).await.unwrap();
        send(
            &mut a,
            json!({"type":"start","audio":false,"chat":true,"host":"id","target":"en"}),
        )
        .await;
        assert_eq!(next_json(&mut a).await, Some(json!({"type":"ready"})));
        send(&mut a, json!({"type":"stop"})).await;
        assert!(next_json(&mut a).await.is_none());
        tokio::time::sleep(Duration::from_millis(40)).await;
        let mut b = connect(s.port, SELA_ORIGIN, "/sela", None).await.unwrap();
        send(
            &mut b,
            json!({"type":"start","audio":false,"chat":true,"host":"id","target":"en"}),
        )
        .await;
        assert_eq!(next_json(&mut b).await, Some(json!({"type":"ready"})));
        s.server.shutdown();
    }
    #[allow(dead_code)]
    fn _sink(_: SessionSink) {
        let _ = sink_fn(|_| {});
    }
    #[tokio::test]
    async fn handshake_timeout_connection_cap_shutdown_and_check_parity() {
        let limits = ServerLimits {
            handshake_ms: 80,
            max_connections: 2,
            ..ServerLimits::default()
        };
        let s = setup_with_limits(limits, 0).await;

        // Incomplete HTTP handshake must be closed promptly.
        let mut raw = TcpStream::connect(("127.0.0.1", s.port)).await.unwrap();
        use tokio::io::AsyncWriteExt;
        raw.write_all(b"GET /sela HTTP/1.1\r\nHost: 127.0.0.1\r\n")
            .await
            .unwrap();
        let mut buf = [0u8; 64];
        let read = tokio::time::timeout(
            Duration::from_millis(500),
            tokio::io::AsyncReadExt::read(&mut raw, &mut buf),
        )
        .await;
        assert!(
            matches!(read, Ok(Ok(0)) | Ok(Err(_))),
            "handshake timeout should close: {read:?}"
        );

        // Two live sockets fill the cap; the third is dropped.
        let a = connect(s.port, SELA_ORIGIN, "/sela", None).await.unwrap();
        let _b = connect(s.port, SELA_ORIGIN, "/sela", None).await.unwrap();
        let third = tokio::time::timeout(
            Duration::from_millis(400),
            connect(s.port, SELA_ORIGIN, "/sela", None),
        )
        .await;
        assert!(
            matches!(third, Ok(Err(_)) | Err(_)),
            "third connection over cap must fail: {third:?}"
        );
        drop(a);
        drop(_b);
        tokio::time::sleep(Duration::from_millis(80)).await;

        // keep-alive/start session then `check` still answers available (extension parity).
        let mut c = connect(s.port, SELA_ORIGIN, "/sela", None).await.unwrap();
        send(
            &mut c,
            json!({"type":"start","audio":false,"chat":true,"host":"id","target":"en"}),
        )
        .await;
        assert_eq!(next_json(&mut c).await, Some(json!({"type":"ready"})));
        let mut d = connect(s.port, SELA_ORIGIN, "/sela", None).await.unwrap();
        send(&mut d, json!({"type":"check"})).await;
        assert_eq!(next_json(&mut d).await, Some(json!({"type":"available"})));
        let port = s.port;
        s.server.shutdown_and_wait(Duration::from_secs(3)).await;
        let rebound = TcpListener::bind(("127.0.0.1", port)).await;
        assert!(
            rebound.is_ok(),
            "shutdown_and_wait must release the port: {rebound:?}"
        );
    }

    #[tokio::test]
    async fn dropping_last_handle_shuts_down_listener_and_tasks() {
        let s = setup().await;
        let port = s.port;
        // Hold a bus receiver so we can also prove the ticker stopped.
        let mut rx = s.server.deps.bus.subscribe();
        tokio::time::sleep(Duration::from_millis(650)).await;
        drop(s);
        // The port must be reboundable promptly without calling shutdown().
        let mut rebound = None;
        for _ in 0..40 {
            match TcpListener::bind(("127.0.0.1", port)).await {
                Ok(listener) => {
                    rebound = Some(listener);
                    break;
                }
                Err(_) => tokio::time::sleep(Duration::from_millis(50)).await,
            }
        }
        assert!(
            rebound.is_some(),
            "dropping the last Server handle must release the listening port"
        );
        drop(rebound);
        // Drain anything already queued, then make sure no further ticker events arrive.
        while rx.try_recv().is_ok() {}
        tokio::time::sleep(Duration::from_millis(700)).await;
        assert!(
            rx.try_recv().is_err(),
            "ticker task must stop once the last Server handle is dropped"
        );
    }

    #[tokio::test]
    async fn compose_auto_with_undetectable_context_returns_no_lang() {
        let s = setup().await;
        let mut ws = connect(s.port, SELA_ORIGIN, "/sela", None).await.unwrap();
        send(
            &mut ws,
            json!({"type":"start","audio":false,"chat":true,"host":"auto","target":"id"}),
        )
        .await;
        assert_eq!(next_json(&mut ws).await, Some(json!({"type":"ready"})));
        send(
            &mut ws,
            json!({"type":"chat","rows":[{"id":"c1","text":"123 !!!"}]}),
        )
        .await;
        let r = next_json(&mut ws).await.unwrap();
        assert_eq!(r["type"], "result");
        send(
            &mut ws,
            json!({"type":"compose","id":"d1","text":"halo","to":"auto"}),
        )
        .await;
        let c = next_json(&mut ws).await.unwrap();
        assert_eq!(c, json!({"type":"composed","id":"d1","reason":"NO_LANG"}));
        s.server.shutdown();
    }
}
