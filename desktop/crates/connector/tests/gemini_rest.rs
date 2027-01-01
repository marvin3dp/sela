use sela_connector::keys::{KeyRing, KeyRingOptions};
use sela_connector::text::{GeminiComposer, GeminiTranslator, ReqwestRestClient, TranslateItem};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio_util::sync::CancellationToken;

fn keys_from_env() -> Vec<String> {
    let raw = std::env::var("SELA_TEST_GEMINI_KEYS").unwrap_or_default();
    raw.split([',', '\n', ';'])
        .map(str::trim)
        .filter(|k| !k.is_empty())
        .map(str::to_string)
        .collect()
}

fn batch_items(n: usize) -> Vec<TranslateItem> {
    let samples = [
        (
            "halo semuanya selamat malam! harga promo cuma Rp 50.000 hari ini",
            None,
        ),
        (
            "drop your questions below, don't forget to follow @sela_live",
            None,
        ),
        (
            "新商品が入荷しました！今なら20%オフ、URLはこちら https://shop.example/item",
            Some("chat"),
        ),
        ("ขอบคุณทุกคนที่เข้ามาในไลฟ์วันนี้นะคะ ราคา 199 บาท", Some("chat")),
        (
            "gracias por venir, compré 2 boletos por $30 ayer",
            Some("chat"),
        ),
    ];
    (0..n)
        .map(|i| {
            let (text, kind) = samples[i % samples.len()];
            TranslateItem {
                id: format!("b{i}"),
                kind: kind.map(str::to_string),
                text: format!("{text} #{i}"),
            }
        })
        .collect()
}

#[tokio::test]
#[ignore = "opt-in: requires SELA_TEST_GEMINI_KEYS with real Gemini API keys"]
async fn real_gemini_batch_compose_and_key_fallback() {
    let keys = keys_from_env();
    assert!(!keys.is_empty(), "SELA_TEST_GEMINI_KEYS is not set");
    let ring = Arc::new(KeyRing::new(keys.clone(), KeyRingOptions::default()).unwrap());
    let http = Arc::new(ReqwestRestClient::new());

    let only = std::env::var("SELA_TEST_MODEL").ok();
    for model in ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"] {
        if only.as_deref().is_some_and(|m| m != model) {
            continue;
        }
        let translator = GeminiTranslator::new(ring.clone(), http.clone())
            .with_models(vec![model.to_string()])
            .with_attempts(2)
            .with_hedge_ms(0);
        let sizes: Vec<usize> = match std::env::var("SELA_TEST_SIZES") {
            Ok(raw) => raw
                .split(',')
                .filter_map(|x| x.trim().parse().ok())
                .collect(),
            Err(_) if std::env::var("SELA_TEST_BIG").is_ok() => vec![1, 8, 20, 32],
            Err(_) => vec![1, 8, 20],
        };
        for size in sizes {
            let items = batch_items(size);
            let started = Instant::now();
            let out = tokio::time::timeout(
                Duration::from_secs(30),
                translator.translate(
                    &items,
                    "id",
                    &["Live malam ini".to_string()],
                    CancellationToken::new(),
                ),
            )
            .await
            .expect("request timeout")
            .unwrap_or_else(|e| panic!("{model} batch {size} failed: {e:?}"));
            let ms = started.elapsed().as_millis();
            assert_eq!(out.len(), size, "{model} batch {size} must return every id");
            assert!(out.iter().all(|t| !t.text.trim().is_empty()));
            println!(
                "model={model} batch={size} ms={ms} ok={}/{}",
                out.len(),
                size
            );
        }
        let composer = GeminiComposer::new(ring.clone(), http.clone())
            .with_models(vec![model.to_string()])
            .with_attempts(2);
        let started = Instant::now();
        let composed = tokio::time::timeout(
            Duration::from_secs(30),
            composer.compose(
                "Halo semua, apa kabar malam ini?",
                "en",
                &["Selamat datang di LIVE".to_string()],
                &[],
                CancellationToken::new(),
            ),
        )
        .await
        .expect("compose timeout")
        .unwrap_or_else(|e| panic!("{model} compose failed: {e:?}"));
        assert!(!composed.text.trim().is_empty());
        println!(
            "model={model} compose ms={} ok",
            started.elapsed().as_millis()
        );
    }

    // Key rotation: an invalid first key must be retired and the healthy key succeeds.
    let mut mixed = vec!["invalid-key-0000".to_string()];
    mixed.push(keys[0].clone());
    let mixed_ring = Arc::new(KeyRing::new(mixed, KeyRingOptions::default()).unwrap());
    let translator = GeminiTranslator::new(mixed_ring, http)
        .with_models(vec!["gemini-3.1-flash-lite".to_string()])
        .with_attempts(2)
        .with_hedge_ms(0);
    let items = batch_items(1);
    let out = tokio::time::timeout(
        Duration::from_secs(30),
        translator.translate(&items, "en", &[], CancellationToken::new()),
    )
    .await
    .expect("fallback timeout")
    .expect("healthy key must succeed after invalid key");
    assert_eq!(out.len(), 1);
    println!("fallback ok=true");
}
