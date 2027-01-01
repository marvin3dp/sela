//! Opt-in tests that hit the real Gemini API. They are ignored by default so
//! `cargo test` stays offline and deterministic. Run with:
//!   GEMINI_API_KEYS=... cargo test -p sela-connector --test gemini_live -- --ignored --nocapture
//! Never prints or logs the key itself.

use sela_connector::error::ErrorCode;
use sela_connector::events::{ProtocolEvent, SessionEvent, SessionSink};
use sela_connector::keys::{KeyRing, KeyRingOptions, REST_LIMITS};
use sela_connector::prefs::Preferences;
use sela_connector::speech::{Speech, SpeechOptions, TungsteniteConnector};
use sela_connector::text::{GeminiComposer, GeminiTranslator, ReqwestRestClient, TranslateItem};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio_util::sync::CancellationToken;

fn read_env_keys() -> Vec<String> {
    std::env::var("GEMINI_API_KEYS")
        .or_else(|_| std::env::var("GEMINI_API_KEY"))
        .unwrap_or_default()
        .lines()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect()
}

#[tokio::test]
#[ignore = "hits real Gemini API; requires GEMINI_API_KEYS"]
async fn real_translate_and_compose() {
    let keys = read_env_keys();
    assert!(!keys.is_empty(), "GEMINI_API_KEYS must be set");
    let ring = Arc::new(KeyRing::new(keys, KeyRingOptions::default()).expect("valid key ring"));
    let http = Arc::new(ReqwestRestClient::new());
    let translator = GeminiTranslator::new(ring.clone(), http.clone());
    let items = vec![
        TranslateItem {
            id: "h1".into(),
            kind: Some("host".into()),
            text: "Halo semuanya, selamat malam!".into(),
        },
        TranslateItem {
            id: "c1".into(),
            kind: Some("chat".into()),
            text: "Lagunya bagus banget, harga tiketnya Rp 250.000 ya?".into(),
        },
    ];
    let cancel = CancellationToken::new();
    let out = translator
        .translate(&items, "en", &[], cancel.clone())
        .await
        .expect("translation succeeds with a real key");
    eprintln!("translate => {:?}", out);
    assert_eq!(out.len(), 2, "both items translated: {out:?}");
    assert!(out.iter().all(|t| !t.text.trim().is_empty()));
    let chat = out.iter().find(|t| t.id == "c1").unwrap();
    assert!(
        chat.text.contains("250.000"),
        "number grouping preserved: {}",
        chat.text
    );

    // Invalid key must be classified as AUTH and retired without poisoning the good key.
    let bad_ring =
        Arc::new(KeyRing::new(["obviously-invalid-key"], KeyRingOptions::default()).unwrap());
    let bad = GeminiTranslator::new(bad_ring.clone(), http.clone())
        .with_attempts(1)
        .translate(&items[..1], "en", &[], cancel.clone())
        .await
        .expect_err("invalid key fails");
    assert_eq!(bad.code, ErrorCode::Auth, "bad key classified AUTH");
    assert_eq!(bad_ring.usable_for("gemini-3.1-flash-lite", REST_LIMITS), 0);

    let composer = GeminiComposer::new(ring, http);
    let composed = composer
        .compose(
            "Semangat terus ya, lagunya keren!",
            "ja",
            &["今夜も聞いてくれてありがとう".into()],
            &[],
            cancel,
        )
        .await
        .expect("compose succeeds");
    eprintln!("compose => {:?}", composed);
    assert_eq!(composed.lang, "ja");
    assert!(!composed.text.trim().is_empty());
    assert!(composed.text.chars().count() <= 150);
}

#[tokio::test]
#[ignore = "hits real Gemini Live API; requires GEMINI_API_KEYS and optional SELA_REAL_PCM"]
async fn real_live_setup_and_caption() {
    let keys = read_env_keys();
    assert!(!keys.is_empty(), "GEMINI_API_KEYS must be set");
    let ring = Arc::new(KeyRing::new(keys, KeyRingOptions::default()).expect("valid key ring"));
    let finals: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
    let events: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
    let fatals: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
    let finals_c = finals.clone();
    let events_c = events.clone();
    let fatals_c = fatals.clone();
    let fatals_sink = fatals.clone();
    let sink: SessionSink = Arc::new(move |se: SessionEvent| match se.protocol {
        ProtocolEvent::Ready => events_c.lock().unwrap().push("ready".into()),
        ProtocolEvent::Interim { text } => events_c.lock().unwrap().push(format!("interim:{text}")),
        ProtocolEvent::Warning { code } => events_c.lock().unwrap().push(format!("warn:{code}")),
        ProtocolEvent::Error { code } => fatals_sink.lock().unwrap().push(code),
        _ => {}
    });
    let settings = Preferences {
        host: "en".into(),
        target: "id".into(),
        ..Preferences::default()
    };
    let speech = Speech::start(
        ring,
        Arc::new(TungsteniteConnector),
        settings,
        SpeechOptions::realtime(),
        sink,
        Arc::new(move |text| finals_c.lock().unwrap().push(text)),
        Arc::new(move |code| fatals_c.lock().unwrap().push(code.as_str().to_string())),
        None,
        None,
    );
    let start = Instant::now();
    while !events.lock().unwrap().iter().any(|e| e == "ready") {
        assert!(
            start.elapsed() < Duration::from_secs(16),
            "setup timeout; events={:?} fatals={:?}",
            events.lock().unwrap(),
            fatals.lock().unwrap()
        );
        assert!(
            fatals.lock().unwrap().is_empty(),
            "fatal during setup: {:?}",
            fatals.lock().unwrap()
        );
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    eprintln!("live ready after {:?}", start.elapsed());

    if let Ok(path) = std::env::var("SELA_REAL_PCM") {
        let pcm = std::fs::read(&path).expect("read PCM fixture");
        let mut with_silence = pcm.clone();
        with_silence.extend(std::iter::repeat_n(0u8, 16000 * 2 * 2)); // 2 s trailing silence
        for chunk in with_silence.chunks(3200) {
            speech.push(bytes::Bytes::copy_from_slice(chunk));
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        let wait_start = Instant::now();
        while finals.lock().unwrap().len() < 3 && wait_start.elapsed() < Duration::from_secs(9) {
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        eprintln!("finals => {:?}", finals.lock().unwrap());
        eprintln!("events => {:?}", events.lock().unwrap());
        assert!(
            !finals.lock().unwrap().is_empty(),
            "real speech audio produced a caption"
        );
    } else {
        // No speech fixture: send a short silence so the socket round-trip is exercised.
        for _ in 0..5 {
            speech.push(bytes::Bytes::from(vec![0u8; 3200]));
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert!(
            fatals.lock().unwrap().is_empty(),
            "no fatal during live socket test"
        );
    }
    speech.close();
    tokio::time::sleep(Duration::from_millis(200)).await;
}
