//! Public-contract tests for the connector crate: wire serialization of
//! ProtocolEvent/UiEvent, error-code mapping, the event bus, language helpers,
//! prefs validators and metrics. Uses only the crate's public API.

use sela_connector::error::{ConnectorError, ErrorCode};
use sela_connector::events::{
    protocol_sink, protocol_to_ui, sink_fn, EventBus, ProtocolEvent, SessionEvent, UiEvent,
};
use sela_connector::lang::{
    clamp_comment, detect_language, host_label, is_valid_host, is_valid_target, locale_for_host,
    target, HOST_AUTO_LABEL,
};
use sela_connector::metrics::{rms_level, Metrics};
use sela_connector::prefs::{preferences, valid_compose, valid_rows, valid_start, vocabulary};
use serde_json::{json, Value};

#[test]
fn protocol_events_serialize_with_omitted_optional_fields() {
    let cases = [
        (ProtocolEvent::Ready, json!({"type": "ready"})),
        (ProtocolEvent::Available, json!({"type": "available"})),
        (
            ProtocolEvent::Host {
                id: "h1".into(),
                text: "hi".into(),
            },
            json!({"type": "host", "id": "h1", "text": "hi"}),
        ),
        (
            ProtocolEvent::Interim { text: "par".into() },
            json!({"type": "interim", "text": "par"}),
        ),
        (
            ProtocolEvent::Result {
                id: "c1".into(),
                text: Some("Halo".into()),
                reason: None,
            },
            json!({"type": "result", "id": "c1", "text": "Halo"}),
        ),
        (
            ProtocolEvent::Result {
                id: "c2".into(),
                text: None,
                reason: None,
            },
            json!({"type": "result", "id": "c2", "reason": "FORMAT"}),
        ),
        (
            ProtocolEvent::Result {
                id: "c3".into(),
                text: None,
                reason: Some("QUOTA".into()),
            },
            json!({"type": "result", "id": "c3", "reason": "QUOTA"}),
        ),
        (
            ProtocolEvent::Warning {
                code: "RECONNECT".into(),
            },
            json!({"type": "warning", "code": "RECONNECT"}),
        ),
        (
            ProtocolEvent::Composed {
                id: "d1".into(),
                text: Some("こんにちは".into()),
                lang: Some("ja".into()),
                reason: None,
            },
            json!({"type": "composed", "id": "d1", "text": "こんにちは", "lang": "ja"}),
        ),
        (
            ProtocolEvent::Composed {
                id: "d2".into(),
                text: Some("x".into()),
                lang: None,
                reason: None,
            },
            json!({"type": "composed", "id": "d2", "text": "x", "lang": ""}),
        ),
        (
            ProtocolEvent::Composed {
                id: "d3".into(),
                text: None,
                lang: None,
                reason: None,
            },
            json!({"type": "composed", "id": "d3", "reason": "NETWORK"}),
        ),
        (
            ProtocolEvent::Composed {
                id: "d4".into(),
                text: None,
                lang: None,
                reason: Some("NO_LANG".into()),
            },
            json!({"type": "composed", "id": "d4", "reason": "NO_LANG"}),
        ),
        (
            ProtocolEvent::Error {
                code: "AUTH".into(),
            },
            json!({"type": "error", "code": "AUTH"}),
        ),
    ];
    for (event, expected) in cases {
        assert_eq!(event.to_value(), expected, "to_value: {event:?}");
        let parsed: Value = serde_json::from_str(&event.to_json_string()).unwrap();
        assert_eq!(parsed, expected, "json string: {event:?}");
        // Optional fields are omitted rather than serialized as null.
        if let Value::Object(map) = parsed {
            assert!(
                map.values().all(|v| !v.is_null()),
                "no null fields in {event:?}"
            );
        }
    }
}

#[test]
fn protocol_events_map_to_ui_events() {
    let notice_for = |mine: ProtocolEvent, expected: &str| {
        let ui = protocol_to_ui(&SessionEvent::protocol(mine));
        match ui {
            UiEvent::Notice { message } => assert_eq!(message, expected),
            other => panic!("expected Notice {{ message: {expected} }}, got {other:?}"),
        }
    };
    notice_for(ProtocolEvent::Ready, "ready");
    notice_for(ProtocolEvent::Available, "available");
    let host = protocol_to_ui(&SessionEvent::protocol(ProtocolEvent::Host {
        id: "h1".into(),
        text: "hello".into(),
    }));
    match host {
        UiEvent::Host { id, text } => {
            assert_eq!(id, "h1");
            assert_eq!(text, "hello");
        }
        other => panic!("expected Host, got {other:?}"),
    }
    match protocol_to_ui(&SessionEvent::protocol(ProtocolEvent::Interim {
        text: "par".into(),
    })) {
        UiEvent::Interim { text } => assert_eq!(text, "par"),
        other => panic!("expected Interim, got {other:?}"),
    }
    match protocol_to_ui(&SessionEvent::protocol(ProtocolEvent::Result {
        id: "c1".into(),
        text: Some("ok".into()),
        reason: None,
    })) {
        UiEvent::Result {
            id,
            original,
            text,
            reason,
            kind,
        } => {
            assert_eq!(id, "c1");
            assert_eq!(original, None);
            assert_eq!(text.as_deref(), Some("ok"));
            assert_eq!(reason, None);
            assert_eq!(kind, None);
        }
        other => panic!("expected Result, got {other:?}"),
    }
    match protocol_to_ui(&SessionEvent::protocol(ProtocolEvent::Warning {
        code: "QUOTA".into(),
    })) {
        UiEvent::Warning { code } => assert_eq!(code, "QUOTA"),
        other => panic!("expected Warning, got {other:?}"),
    }
    match protocol_to_ui(&SessionEvent::protocol(ProtocolEvent::Composed {
        id: "d1".into(),
        text: Some("hi".into()),
        lang: Some("en".into()),
        reason: None,
    })) {
        UiEvent::Composed {
            id,
            original,
            text,
            lang,
            reason,
        } => {
            assert_eq!(id, "d1");
            assert_eq!(original, None);
            assert_eq!(text.as_deref(), Some("hi"));
            assert_eq!(lang.as_deref(), Some("en"));
            assert_eq!(reason, None);
        }
        other => panic!("expected Composed, got {other:?}"),
    }
    match protocol_to_ui(&SessionEvent::protocol(ProtocolEvent::Error {
        code: "AUTH".into(),
    })) {
        UiEvent::Error { code } => assert_eq!(code, "AUTH"),
        other => panic!("expected Error, got {other:?}"),
    }
}

#[test]
fn session_event_extras_flow_into_ui_result() {
    let event = SessionEvent {
        protocol: ProtocolEvent::Result {
            id: "h1".into(),
            text: Some("Halo".into()),
            reason: None,
        },
        original: Some("Hello".into()),
        kind: Some("host".into()),
    };
    match protocol_to_ui(&event) {
        UiEvent::Result {
            id,
            original,
            text,
            kind,
            ..
        } => {
            assert_eq!(id, "h1");
            assert_eq!(original.as_deref(), Some("Hello"));
            assert_eq!(text.as_deref(), Some("Halo"));
            assert_eq!(kind.as_deref(), Some("host"));
        }
        other => panic!("expected Result, got {other:?}"),
    }
}

#[test]
fn ui_events_serialize_with_snake_case_tags_and_optional_fields() {
    let cases = [
        (
            UiEvent::Server {
                running: true,
                port: Some(43127),
                error: None,
            },
            json!({"type": "server", "running": true, "port": 43127, "error": null}),
        ),
        (
            UiEvent::Session {
                active: true,
                room: Some("@taro".into()),
                host: Some("ja".into()),
                target: Some("id".into()),
                audio: Some(true),
                chat: Some(false),
            },
            json!({"type": "session", "active": true, "room": "@taro", "host": "ja", "target": "id", "audio": true, "chat": false}),
        ),
        (
            UiEvent::Host {
                id: "h1".into(),
                text: "こんにちは".into(),
            },
            json!({"type": "host", "id": "h1", "text": "こんにちは"}),
        ),
        (
            UiEvent::Interim { text: "par".into() },
            json!({"type": "interim", "text": "par"}),
        ),
        (
            UiEvent::Result {
                id: "c1".into(),
                original: None,
                text: Some("Halo".into()),
                reason: None,
                kind: Some("comment".into()),
            },
            json!({"type": "result", "id": "c1", "original": null, "text": "Halo", "reason": null, "kind": "comment"}),
        ),
        (
            UiEvent::Composed {
                id: "d1".into(),
                original: None,
                text: Some("hi".into()),
                lang: Some("en".into()),
                reason: None,
            },
            json!({"type": "composed", "id": "d1", "original": null, "text": "hi", "lang": "en", "reason": null}),
        ),
        (
            UiEvent::Warning {
                code: "QUOTA".into(),
            },
            json!({"type": "warning", "code": "QUOTA"}),
        ),
        (
            UiEvent::Error {
                code: "AUTH".into(),
            },
            json!({"type": "error", "code": "AUTH"}),
        ),
        (
            UiEvent::Level { level: 0.25 },
            json!({"type": "level", "level": 0.25}),
        ),
        (
            UiEvent::Metrics {
                requests: 10,
                quota: 1,
                latency_p50_ms: 300,
                queued: 2,
                dropped: 3,
            },
            json!({"type": "metrics", "requests": 10, "quota": 1, "latency_p50_ms": 300, "queued": 2, "dropped": 3}),
        ),
        (
            UiEvent::Keys { keys: vec![] },
            json!({"type": "keys", "keys": []}),
        ),
        (
            UiEvent::Notice {
                message: "server ready".into(),
            },
            json!({"type": "notice", "message": "server ready"}),
        ),
        (
            UiEvent::Usage {
                provider: "google".into(),
                model: "gemini-3.5-flash-lite".into(),
                role: "translate".into(),
                status: "ok".into(),
                input_tokens: 320,
                output_tokens: 90,
                latency_ms: Some(640),
                at_ms: 1766400500000,
                audio_ms: 0,
            },
            json!({"type": "usage", "provider": "google", "model": "gemini-3.5-flash-lite", "role": "translate", "status": "ok", "input_tokens": 320, "output_tokens": 90, "latency_ms": 640, "at_ms": 1766400500000_i64, "audio_ms": 0}),
        ),
    ];
    for (event, expected) in cases {
        assert_eq!(serde_json::to_value(&event).unwrap(), expected, "{event:?}");
    }
}

#[test]
fn error_codes_map_strings_statuses_and_rotatability() {
    let codes = [
        (ErrorCode::Auth, "AUTH", true),
        (ErrorCode::Quota, "QUOTA", true),
        (ErrorCode::Network, "NETWORK", true),
        (ErrorCode::Config, "CONFIG", false),
        (ErrorCode::Model, "MODEL", false),
        (ErrorCode::Format, "FORMAT", false),
        (ErrorCode::Aborted, "ABORTED", false),
        (ErrorCode::Protocol, "PROTOCOL", false),
        (ErrorCode::Busy, "BUSY", false),
        (ErrorCode::NoLang, "NO_LANG", false),
        (ErrorCode::ModelUnavailable, "MODEL", false),
        (ErrorCode::Balance, "BALANCE", false),
    ];
    for (code, text, rotatable) in codes {
        assert_eq!(code.as_str(), text);
        assert_eq!(code.to_string(), text);
        assert_eq!(code.is_rotatable(), rotatable, "{code:?}");
    }
    for (status, expected) in [
        (400, ErrorCode::Config),
        (401, ErrorCode::Auth),
        (402, ErrorCode::Balance),
        (403, ErrorCode::Auth),
        (404, ErrorCode::Model),
        (413, ErrorCode::Config),
        (415, ErrorCode::Config),
        (422, ErrorCode::Config),
        (429, ErrorCode::Quota),
        (500, ErrorCode::Network),
        (503, ErrorCode::Network),
        (0, ErrorCode::Network),
    ] {
        assert_eq!(ErrorCode::from_status(status), expected, "status {status}");
    }
    let err = ConnectorError::new(ErrorCode::Quota);
    assert_eq!(err.code, ErrorCode::Quota);
    assert_eq!(err.to_string(), "QUOTA");
}

#[test]
fn event_bus_delivers_to_subscribers_and_reports_receivers() {
    let bus = EventBus::new(4);
    assert!(!bus.has_receivers());
    let mut rx = bus.subscribe();
    assert!(bus.has_receivers());
    bus.emit(UiEvent::Interim { text: "hi".into() });
    let got = rx.try_recv().expect("message delivered");
    assert_eq!(
        serde_json::to_value(&got).unwrap(),
        json!({"type": "interim", "text": "hi"})
    );
}

#[test]
fn sinks_forward_session_and_protocol_events() {
    let sessions = std::sync::Arc::new(std::sync::Mutex::new(Vec::<String>::new()));
    let sink = sink_fn({
        let sessions = sessions.clone();
        move |ev: SessionEvent| sessions.lock().unwrap().push(ev.protocol.to_json_string())
    });
    sink(SessionEvent {
        protocol: ProtocolEvent::Host {
            id: "h1".into(),
            text: "x".into(),
        },
        original: Some("orig".into()),
        kind: Some("host".into()),
    });
    assert_eq!(
        sessions.lock().unwrap().as_slice(),
        ["{\"type\":\"host\",\"id\":\"h1\",\"text\":\"x\"}"]
    );
    let protocols = std::sync::Arc::new(std::sync::Mutex::new(Vec::<String>::new()));
    let protocol = protocol_sink({
        let protocols = protocols.clone();
        move |ev: ProtocolEvent| protocols.lock().unwrap().push(ev.to_json_string())
    });
    protocol(SessionEvent::protocol(ProtocolEvent::Error {
        code: "NETWORK".into(),
    }));
    assert_eq!(
        protocols.lock().unwrap().as_slice(),
        ["{\"type\":\"error\",\"code\":\"NETWORK\"}"]
    );
}

#[test]
fn lang_helpers_cover_targets_hosts_and_comment_clamping() {
    assert_eq!(HOST_AUTO_LABEL, "Otomatis");
    assert!(is_valid_target("id"));
    assert!(is_valid_target("ja"));
    assert!(is_valid_target("my"));
    assert!(!is_valid_target("xx"));
    assert!(!is_valid_target(""));
    assert!(is_valid_host("auto"));
    assert!(is_valid_host("ko"));
    assert!(!is_valid_host("xx"));
    assert_eq!(host_label("auto"), "Otomatis");
    assert_eq!(host_label("ja"), "Jepang");
    assert_eq!(host_label("en"), "Inggris");
    assert_eq!(host_label("xx"), "Otomatis");
    assert_eq!(locale_for_host("ja"), Some("ja-JP"));
    assert_eq!(locale_for_host("id"), Some("id-ID"));
    assert_eq!(locale_for_host("auto"), None);
    assert_eq!(locale_for_host("xx"), None);
    assert_eq!(target("ja").map(|t| t.code), Some("ja"));
    assert_eq!(target("xx"), None);
    assert_eq!(clamp_comment("  hello   world ", 150), "hello world");
    assert_eq!(clamp_comment("abc", 2), "ab");
    assert_eq!(clamp_comment("", 150), "");
    assert_eq!(detect_language("こんにちは元気ですか"), "ja");
    assert_eq!(detect_language("안녕하세요"), "ko");
    assert_eq!(detect_language("привет как дела"), "ru");
    assert_eq!(detect_language(""), "");
}

#[test]
fn prefs_validators_accept_valid_packets_and_reject_malformed_ones() {
    assert!(valid_start(
        &json!({"type": "start", "audio": true, "chat": false, "host": "ja", "target": "id"})
    ));
    assert!(valid_start(
        &json!({"type": "start", "audio": false, "chat": true, "host": "auto", "target": "en"})
    ));
    assert!(!valid_start(
        &json!({"type": "start", "audio": false, "chat": false, "host": "auto", "target": "id"})
    ));
    assert!(!valid_start(
        &json!({"type": "start", "audio": true, "chat": true, "host": "auto", "target": "xx"})
    ));
    assert!(!valid_start(
        &json!({"type": "start", "audio": true, "chat": true, "host": "xx", "target": "id"})
    ));
    assert!(!valid_start(&json!({"type": "chat"})));

    let rows = valid_rows(
        &json!({"type": "chat", "rows": [{"id": "c1", "text": "hi"}, {"id": "c2", "text": "yo"}]}),
    )
    .expect("valid rows");
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[0].0, "c1");
    assert!(valid_rows(&json!({"type": "chat", "rows": "nope"})).is_none());
    assert!(valid_rows(&json!({"type": "chat", "rows": []})).is_none());
    assert!(valid_rows(&json!({"type": "chat", "rows": [{"id": "x", "text": "hi"}]})).is_none());
    assert!(valid_rows(
        &json!({"type": "chat", "rows": [{"id": "c1", "text": "a"}, {"id": "c1", "text": "b"}]})
    )
    .is_none());
    assert!(valid_rows(&json!({"type": "chat", "rows": [{"id": "c1", "text": "  "}]})).is_none());
    assert!(valid_rows(&json!({"type": "rows", "rows": [{"id": "c1", "text": "hi"}]})).is_none());

    let compose =
        valid_compose(&json!({"type": "compose", "id": "d1", "text": "halo", "to": "ja"}))
            .expect("compose");
    assert_eq!(compose.0, "d1");
    assert_eq!(compose.1, "halo");
    assert_eq!(compose.2, "ja");
    assert!(
        valid_compose(&json!({"type": "compose", "id": "d1", "text": "", "to": "ja"})).is_none()
    );
    assert!(
        valid_compose(&json!({"type": "compose", "id": "d0", "text": "x", "to": "ja"})).is_none()
    );
    assert!(
        valid_compose(&json!({"type": "compose", "id": "x1", "text": "x", "to": "ja"})).is_none()
    );
    assert!(
        valid_compose(&json!({"type": "compose", "id": "d1", "text": "x", "to": "xx"})).is_none()
    );

    let prefs = preferences(Some(
        &json!({"host": "ko", "target": "en", "audio": false, "size": "large"}),
    ));
    assert_eq!(prefs.host, "ko");
    assert_eq!(prefs.target, "en");
    assert!(!prefs.audio);
    assert_eq!(prefs.size, "large");
    assert_eq!(
        vocabulary(Some(&json!(" Keiko, Shibuya , Keiko "))),
        vec!["Keiko", "Shibuya"]
    );
    assert!(vocabulary(None::<&Value>).is_empty());
}

#[test]
fn metrics_record_latency_percentiles_and_drop_counters() {
    let m = Metrics::new();
    for ms in 10..=100 {
        m.record_latency(ms);
    }
    m.inc_requests();
    m.inc_quota();
    m.inc_dropped();
    m.set_queued(2);
    let snap = m.snapshot();
    assert_eq!(snap.requests, 1);
    assert_eq!(snap.quota, 1);
    assert_eq!(snap.dropped, 1);
    assert_eq!(snap.queued, 2);
    assert_eq!(snap.latency_p50_ms, 55);
    assert_eq!(snap.latency_p95_ms, 96);
    m.reset();
    let empty = m.snapshot();
    assert_eq!(empty.requests, 0);
    assert_eq!(empty.latency_p50_ms, 0);
    assert!(rms_level(&[]) == 0.0);
    let mut pcm = Vec::new();
    for _ in 0..10 {
        pcm.extend_from_slice(&[0x00, 0x40]);
    }
    let level = rms_level(&pcm);
    assert!(level > 0.2 && level < 0.6, "rms {level}");
}
