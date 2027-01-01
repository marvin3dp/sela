use crate::lang::{is_valid_host, is_valid_target};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use unicode_segmentation::UnicodeSegmentation;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Preferences {
    pub host: String,
    pub target: String,
    pub audio: bool,
    pub chat: bool,
    pub original: bool,
    pub overlay: bool,
    pub size: String,
    pub motion: String,
    pub pace: String,
    pub position: String,
    pub theme: String,
    pub terms: Vec<String>,
}

impl Default for Preferences {
    fn default() -> Self {
        Self {
            host: "auto".into(),
            target: "id".into(),
            audio: true,
            chat: true,
            original: true,
            overlay: true,
            size: "medium".into(),
            motion: "word".into(),
            pace: "normal".into(),
            position: "auto".into(),
            theme: "auto".into(),
            terms: Vec::new(),
        }
    }
}

fn pick_one(value: Option<&Value>, allowed: &[&str], fallback: &str) -> String {
    match value.and_then(|v| v.as_str()) {
        Some(v) if allowed.contains(&v) => v.to_string(),
        _ => fallback.to_string(),
    }
}

/// Mirrors `vocabulary()` in `extension/shared.js`: strings are cut to 900
/// chars then split; array items stay whole and are NOT charged against the
/// 900-char budget (JS never slices arrays). Terms are cleaned first, then
/// deduped case-sensitively (JS `Set`) and capped at 12.
pub fn vocabulary(raw: Option<&Value>) -> Vec<String> {
    let parts: Vec<String> = match raw {
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(|v| v.as_str())
            .map(str::to_string)
            .collect(),
        Some(Value::String(s)) => s
            .chars()
            .take(900)
            .collect::<String>()
            .split([',', ';', '\n'])
            .map(str::to_string)
            .collect(),
        _ => return Vec::new(),
    };
    let mut out: Vec<String> = Vec::new();
    for part in parts {
        let clean = part.split_whitespace().collect::<Vec<_>>().join(" ");
        if clean.is_empty() || clean.chars().count() > 48 {
            continue;
        }
        if !clean.chars().any(|c| c.is_alphanumeric()) {
            continue;
        }
        if !out.contains(&clean) {
            out.push(clean);
        }
        if out.len() == 12 {
            break;
        }
    }
    out
}

/// Mirrors `preferences()` in `extension/shared.js` so the extension and the
/// Rust connector interpret the same start payload identically.
pub fn preferences(input: Option<&Value>) -> Preferences {
    let obj = input.and_then(|v| v.as_object());
    let get = |key: &str| obj.and_then(|o| o.get(key));
    let host = match get("host").and_then(|v| v.as_str()) {
        Some(v) if is_valid_host(v) => v.to_string(),
        _ => "auto".into(),
    };
    let target = match get("target").and_then(|v| v.as_str()) {
        Some(v) if is_valid_target(v) => v.to_string(),
        _ => "id".into(),
    };
    let flag = |key: &str, default: bool| get(key).and_then(|v| v.as_bool()).unwrap_or(default);
    Preferences {
        host,
        target,
        audio: flag("audio", true),
        chat: flag("chat", true),
        original: flag("original", true),
        overlay: flag("overlay", true),
        size: pick_one(get("size"), &["small", "medium", "large"], "medium"),
        motion: pick_one(get("motion"), &["word", "letter", "instant"], "word"),
        pace: pick_one(get("pace"), &["slow", "normal", "fast"], "normal"),
        position: pick_one(get("position"), &["low", "auto", "high"], "auto"),
        theme: pick_one(get("theme"), &["light", "dark"], "auto"),
        terms: vocabulary(get("terms")),
    }
}

pub fn valid_start(m: &Value) -> bool {
    let Some(obj) = m.as_object() else {
        return false;
    };
    if obj.get("type").and_then(|v| v.as_str()) != Some("start") {
        return false;
    }
    let audio = obj.get("audio").and_then(|v| v.as_bool());
    let chat = obj.get("chat").and_then(|v| v.as_bool());
    let host = obj.get("host").and_then(|v| v.as_str());
    let target = obj.get("target").and_then(|v| v.as_str());
    let (Some(audio), Some(chat), Some(host), Some(target)) = (audio, chat, host, target) else {
        return false;
    };
    (audio || chat) && is_valid_host(host) && is_valid_target(target)
}

pub fn valid_rows(m: &Value) -> Option<Vec<(String, String)>> {
    let obj = m.as_object()?;
    if obj.get("type").and_then(|v| v.as_str()) != Some("chat") {
        return None;
    }
    let rows = obj.get("rows")?.as_array()?;
    if rows.is_empty() || rows.len() > 20 {
        return None;
    }
    let mut out = Vec::with_capacity(rows.len());
    let mut seen = std::collections::HashSet::new();
    for row in rows {
        let r = row.as_object()?;
        let id = r.get("id")?.as_str()?;
        let text = r.get("text")?.as_str()?;
        if !valid_row_id(id) || text.trim().is_empty() || text.chars().count() > 600 {
            return None;
        }
        if !seen.insert(id.to_string()) {
            return None;
        }
        out.push((id.to_string(), text.to_string()));
    }
    Some(out)
}

fn valid_row_id(id: &str) -> bool {
    let Some(rest) = id.strip_prefix('c') else {
        return false;
    };
    if rest.is_empty() || rest.len() > 10 || rest.starts_with('0') {
        return false;
    }
    rest.chars().all(|c| c.is_ascii_digit())
}

pub fn valid_compose(m: &Value) -> Option<(String, String, String)> {
    let obj = m.as_object()?;
    if obj.get("type").and_then(|v| v.as_str()) != Some("compose") {
        return None;
    }
    let id = obj.get("id")?.as_str()?;
    let rest = id.strip_prefix('d')?;
    if rest.is_empty()
        || rest.len() > 10
        || rest.starts_with('0')
        || !rest.chars().all(|c| c.is_ascii_digit())
    {
        return None;
    }
    let text = obj.get("text")?.as_str()?;
    // The extension clamps drafts by grapheme cluster; count the same unit so
    // emoji-heavy drafts are not rejected as protocol errors.
    if text.trim().is_empty() || text.graphemes(true).count() > 500 {
        return None;
    }
    let to = obj.get("to")?.as_str()?;
    if to != "auto" && !is_valid_target(to) {
        return None;
    }
    Some((id.to_string(), text.to_string(), to.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn preferences_match_extension_defaults_and_normalise() {
        let p = preferences(None);
        assert_eq!(p.host, "auto");
        assert_eq!(p.target, "id");
        assert!(p.audio && p.chat && p.original && p.overlay);
        let p = preferences(Some(&json!({
            "host":"xx","target":"ja","audio":false,"size":"huge","motion":"letter",
            "terms":"  Mina , Moon Cake; Mina, !!!, Aoi  , ",
            "theme":"dark"
        })));
        assert_eq!(p.host, "auto");
        assert_eq!(p.target, "ja");
        assert!(!p.audio);
        assert!(p.chat);
        assert_eq!(p.size, "medium");
        assert_eq!(p.motion, "letter");
        assert_eq!(p.theme, "dark");
        assert_eq!(p.terms, vec!["Mina", "Moon Cake", "Aoi"]);
    }

    #[test]
    fn start_validation_requires_real_channels_and_languages() {
        assert!(valid_start(
            &json!({"type":"start","audio":true,"chat":false,"host":"auto","target":"id"})
        ));
        assert!(!valid_start(&json!({"type":"start"})));
        assert!(!valid_start(
            &json!({"type":"start","audio":false,"chat":false,"host":"auto","target":"id"})
        ));
        assert!(!valid_start(
            &json!({"type":"start","audio":true,"chat":false,"host":"auto","target":"attack"})
        ));
    }

    #[test]
    fn row_and_compose_validation_matches_protocol() {
        assert_eq!(
            valid_rows(&json!({"type":"chat","rows":[{"id":"c1","text":" halo "}]})),
            Some(vec![("c1".into(), " halo ".into())])
        );
        assert!(valid_rows(&json!({"type":"chat","rows":[]})).is_none());
        assert!(valid_rows(&json!({"type":"chat","rows":[{"id":"x1","text":"hi"}]})).is_none());
        assert!(valid_rows(&json!({"type":"chat","rows":[{"id":"c0","text":"hi"}]})).is_none());
        assert!(
            valid_compose(&json!({"type":"compose","id":"d2","text":"Halo","to":"ja"})).is_some()
        );
        assert!(
            valid_compose(&json!({"type":"compose","id":"d2","text":"Halo","to":"auto"})).is_some()
        );
        assert!(
            valid_compose(&json!({"type":"compose","id":"d0","text":"Halo","to":"ja"})).is_none()
        );
        assert!(valid_compose(&json!({"type":"compose","id":"d2","text":" ","to":"ja"})).is_none());
        // 100 family emoji = 700 chars but 100 graphemes: must validate.
        let emoji = "👨‍👩‍👧‍👦".repeat(100);
        assert!(
            valid_compose(&json!({"type":"compose","id":"d2","text": emoji,"to":"ja"})).is_some()
        );
        let over = "a".repeat(501);
        assert!(
            valid_compose(&json!({"type":"compose","id":"d2","text": over,"to":"ja"})).is_none()
        );
    }

    #[test]
    fn vocabulary_array_keeps_items_whole() {
        let terms = vocabulary(Some(&json!(["a,b", "c"])));
        assert_eq!(terms, vec!["a,b", "c"]);
    }

    #[test]
    fn vocabulary_matches_extension_order_dedupe_and_array_budget() {
        // Array items are not charged to the 900-char budget in JS: long invalid
        // items must not push out later valid terms.
        let long = "x".repeat(200);
        let terms = vocabulary(Some(&json!([
            long.clone(),
            long.clone(),
            long.clone(),
            long.clone(),
            long.clone(),
            "Aoi"
        ])));
        assert_eq!(terms, vec!["Aoi"]);
        // Case-sensitive dedupe (JS Set) keeps both spellings.
        let terms = vocabulary(Some(&json!(["Mina", "mina", "Mina"])));
        assert_eq!(terms, vec!["Mina", "mina"]);
    }
}
