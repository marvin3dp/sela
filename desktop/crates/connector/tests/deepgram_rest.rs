//! Opt-in live check against the real Deepgram pre-recorded API.
//!
//! Run with:
//!   SELA_TEST_DEEPGRAM_KEY=... cargo test -p sela-connector --test deepgram_rest -- --ignored --nocapture
//! The key is read from the environment only and never written to disk or logs.

use sela_connector::events::sink_fn;
use sela_connector::keys::{AuthMode, KeyRing, KeyRingOptions};
use sela_connector::speech::{Speech, SpeechOptions, SttBackend};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

fn key_from_env() -> String {
    std::env::var("SELA_TEST_DEEPGRAM_KEY")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .expect("SELA_TEST_DEEPGRAM_KEY is not set")
}

/// 1.2 s of a soft 440 Hz tone at 16 kHz mono s16le (the frame format Sela sends).
fn voiced_pcm() -> Vec<u8> {
    let rate = 16_000u32;
    let n = rate * 6 / 5;
    let mut out = Vec::with_capacity(n as usize * 2);
    for i in 0..n {
        let t = i as f32 / rate as f32;
        let sample =
            (0.3 * (2.0 * std::f32::consts::PI * 440.0 * t).sin() * i16::MAX as f32) as i16;
        out.extend_from_slice(&sample.to_le_bytes());
    }
    out
}

#[tokio::test]
#[ignore = "opt-in: requires SELA_TEST_DEEPGRAM_KEY with a real Deepgram API key"]
async fn real_deepgram_accepts_raw_wav_with_token_auth() {
    let key = key_from_env();
    let ring = Arc::new(
        KeyRing::new_with_auth(vec![(key, AuthMode::Token)], KeyRingOptions::default()).unwrap(),
    );
    let finals = Arc::new(Mutex::new(Vec::<String>::new()));
    let fatals = Arc::new(Mutex::new(Vec::<sela_connector::error::ErrorCode>::new()));
    let ready = Arc::new(AtomicBool::new(false));
    let f = finals.clone();
    let fa = fatals.clone();
    let r = ready.clone();
    let opts = SpeechOptions {
        stt_silence_ms: 250,
        stt_max_ms: 1200,
        stt: SttBackend::Deepgram {
            base_url: "https://api.deepgram.com".into(),
            model: "nova-3".into(),
            ring_id: "stt/deepgram/nova-3".into(),
            http: Some(Arc::new(sela_connector::text::ReqwestRestClient::new())),
        },
        ..SpeechOptions::realtime()
    };
    let speech = Speech::start(
        ring,
        Arc::new(sela_connector::speech::TungsteniteConnector),
        sela_connector::prefs::Preferences {
            host: "en".into(),
            ..sela_connector::prefs::Preferences::default()
        },
        opts,
        sink_fn(move |e| {
            if matches!(e.protocol, sela_connector::events::ProtocolEvent::Ready) {
                r.store(true, Ordering::SeqCst);
            }
        }),
        Arc::new(move |t| f.lock().unwrap().push(t)),
        Arc::new(move |c| fa.lock().unwrap().push(c)),
        None,
        None,
    );
    let start = Instant::now();
    while !ready.load(Ordering::SeqCst) && start.elapsed() < Duration::from_secs(2) {
        tokio::time::sleep(Duration::from_millis(5)).await;
    }
    assert!(ready.load(Ordering::SeqCst), "STT session became ready");
    let pcm = voiced_pcm();
    speech.push(bytes::Bytes::from(pcm));
    let silence = vec![0u8; 3200];
    for _ in 0..12 {
        speech.push(bytes::Bytes::from(silence.clone()));
        tokio::time::sleep(Duration::from_millis(30)).await;
    }
    // A 200 response with an empty transcript (tone, no speech) is still a pass:
    // the failure modes we guard against are 401 auth or 4xx body errors.
    let deadline = Instant::now() + Duration::from_secs(20);
    while finals.lock().unwrap().is_empty()
        && fatals.lock().unwrap().is_empty()
        && Instant::now() < deadline
    {
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    speech.close();
    let fatals = fatals.lock().unwrap().clone();
    assert!(
        fatals.is_empty(),
        "Deepgram call must not fail auth/config (fatals={fatals:?}); is the key valid?"
    );
    println!(
        "real_deepgram finished: finals={:?} elapsed={:?}",
        finals.lock().unwrap(),
        start.elapsed()
    );
}

/// Direct end-to-end HTTP check with a real 16 kHz WAV (path in SELA_TEST_DEEPGRAM_WAV):
/// same URL builder, `Authorization: Token`, raw `audio/wav` body, and nested transcript parser.
#[tokio::test]
#[ignore = "opt-in: requires SELA_TEST_DEEPGRAM_KEY and SELA_TEST_DEEPGRAM_WAV (16 kHz mono s16le WAV)"]
async fn real_deepgram_http_returns_transcript_from_speech() {
    let key = key_from_env();
    let wav_path = std::env::var("SELA_TEST_DEEPGRAM_WAV")
        .expect("SELA_TEST_DEEPGRAM_WAV must point to a 16 kHz mono s16le WAV");
    let wav = std::fs::read(&wav_path).expect("read wav");
    assert_eq!(&wav[0..4], b"RIFF");
    let url =
        sela_connector::stt::deepgram_request_url("https://api.deepgram.com", "nova-3", Some("en"));
    let client = reqwest::Client::new();
    let resp = client
        .post(&url)
        .header("authorization", format!("Token {key}"))
        .header("content-type", "audio/wav")
        .timeout(Duration::from_secs(60))
        .body(wav)
        .send()
        .await
        .expect("deepgram request");
    let status = resp.status().as_u16();
    let body = resp.text().await.expect("body");
    assert_eq!(
        status,
        200,
        "deepgram status body={}",
        &body[..body.len().min(300)]
    );
    let transcript = sela_connector::stt::transcript_text_deepgram(&body)
        .expect("deepgram transcript should be non-empty for speech audio");
    assert!(!transcript.is_empty());
    println!("real_deepgram transcript: {transcript}");
}
