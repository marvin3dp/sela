//! Lightweight, deterministic performance smoke checks for the Rust connector.
//! Run with `cargo test --release -p sela-connector --test perf -- --nocapture`.
//! Timings are printed; assertions only guard against pathological regressions
//! so the test remains reliable on shared CI runners.

use async_trait::async_trait;
use sela_connector::events::EventBus;
use sela_connector::keys::{KeyRing, KeyRingOptions, REST_LIMITS};
use sela_connector::metrics::{rms_level, Metrics};
use sela_connector::queue::{BatchTranslator, QueueOptions};
use sela_connector::server::{Server, ServerDeps};
use sela_connector::speech::{
    ConnectError, LiveConnector, LiveReceiver, LiveSender, SpeechOptions,
};
use sela_connector::text::{Composed, Composer, TranslateItem, Translation};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio_util::sync::CancellationToken;

struct EchoTranslator;
#[async_trait]
impl BatchTranslator for EchoTranslator {
    async fn translate(
        &self,
        items: Vec<TranslateItem>,
        _target: &str,
        _previous: &[String],
        _cancel: CancellationToken,
    ) -> sela_connector::error::Result<Vec<Translation>> {
        Ok(items
            .into_iter()
            .map(|i| Translation {
                id: i.id,
                text: i.text,
            })
            .collect())
    }
}
struct EchoComposer;
#[async_trait]
impl Composer for EchoComposer {
    async fn compose(
        &self,
        text: &str,
        to: &str,
        _recent_host: &[String],
        _recent_chat: &[String],
        _cancel: CancellationToken,
    ) -> sela_connector::error::Result<Composed> {
        Ok(Composed {
            text: text.to_string(),
            lang: if to == "auto" { "en".into() } else { to.into() },
        })
    }
}
struct NoopLive;
struct NoopSender;
struct NoopReceiver;
#[async_trait]
impl LiveSender for NoopSender {
    async fn send_text(&mut self, _text: String) -> Result<(), ()> {
        Ok(())
    }
    async fn pong(&mut self, _payload: Vec<u8>) -> Result<(), ()> {
        Ok(())
    }
    async fn close(&mut self) {}
}
#[async_trait]
impl LiveReceiver for NoopReceiver {
    async fn recv(&mut self) -> Option<sela_connector::speech::LiveEvent> {
        tokio::time::sleep(Duration::from_secs(3600)).await;
        None
    }
}
#[async_trait]
impl LiveConnector for NoopLive {
    async fn connect(
        &self,
        _url: &str,
    ) -> Result<(Box<dyn LiveSender>, Box<dyn LiveReceiver>), ConnectError> {
        Ok((Box::new(NoopSender), Box::new(NoopReceiver)))
    }
}

#[tokio::test]
async fn server_start_rms_and_key_pool_budget() {
    let ring = Arc::new(
        KeyRing::new(
            ["dummy-key-1111", "dummy-key-2222", "dummy-key-3333"],
            KeyRingOptions::default(),
        )
        .unwrap(),
    );
    let deps = ServerDeps {
        ring: ring.clone(),
        translator: Arc::new(EchoTranslator),
        composer: Arc::new(EchoComposer),
        live: Arc::new(NoopLive),
        bus: EventBus::new(64),
        metrics: Arc::new(Metrics::new()),
        speech_opts: SpeechOptions::realtime(),
        queue_opts: QueueOptions::default(),
    };
    let started = Instant::now();
    let server = Server::start(deps, 0).await.unwrap();
    let start_ms = started.elapsed().as_secs_f64() * 1000.0;
    assert!(start_ms < 300.0, "server start took {start_ms:.2} ms");
    println!("server_start_ms={start_ms:.3} port={}", server.port());
    server.shutdown();

    // 1000 PCM frames (100 s of audio) RMS pass.
    let frame = vec![0x11u8; 3200];
    let started = Instant::now();
    let mut sum = 0.0f32;
    for _ in 0..1000 {
        sum += rms_level(&frame);
    }
    let rms_ms = started.elapsed().as_secs_f64() * 1000.0;
    assert!(rms_ms < 2000.0, "RMS 1000 frames took {rms_ms:.2} ms");
    println!("rms_1000_frames_ms={rms_ms:.3} (sum={sum:.2})");
    println!("rms_per_frame_us={:.3}", rms_ms * 1000.0 / 1000.0);

    // Key pick/ok churn.
    let started = Instant::now();
    for _ in 0..1000 {
        if let Some(lease) = ring.pick("gemini-3.1-flash-lite", REST_LIMITS) {
            ring.ok(lease.index, "gemini-3.1-flash-lite");
        } else {
            // Budgets are intentionally limited; release cycle is what we measure.
            break;
        }
    }
    let key_us = started.elapsed().as_secs_f64() * 1_000_000.0;
    println!("key_ring_ops_us={key_us:.1}");
}
