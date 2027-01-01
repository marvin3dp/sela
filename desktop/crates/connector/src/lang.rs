use regex::Regex;
use std::sync::OnceLock;
use unicode_segmentation::UnicodeSegmentation;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LangInfo {
    pub code: &'static str,
    pub label: &'static str,
    pub name: &'static str,
    pub locale: &'static str,
}

/// The same 20 targets as `extension/shared.js`. Order is stable for UI lists.
pub const TARGETS: &[LangInfo] = &[
    LangInfo {
        code: "id",
        label: "Indonesia",
        name: "Indonesian",
        locale: "id-ID",
    },
    LangInfo {
        code: "en",
        label: "Inggris",
        name: "English",
        locale: "en-US",
    },
    LangInfo {
        code: "zh",
        label: "Mandarin",
        name: "Simplified Chinese",
        locale: "cmn-Hans-CN",
    },
    LangInfo {
        code: "ja",
        label: "Jepang",
        name: "Japanese",
        locale: "ja-JP",
    },
    LangInfo {
        code: "ko",
        label: "Korea",
        name: "Korean",
        locale: "ko-KR",
    },
    LangInfo {
        code: "th",
        label: "Thai",
        name: "Thai",
        locale: "th-TH",
    },
    LangInfo {
        code: "vi",
        label: "Vietnam",
        name: "Vietnamese",
        locale: "vi-VN",
    },
    LangInfo {
        code: "ms",
        label: "Melayu",
        name: "Malay",
        locale: "ms-MY",
    },
    LangInfo {
        code: "fil",
        label: "Filipina",
        name: "Filipino",
        locale: "fil-PH",
    },
    LangInfo {
        code: "ar",
        label: "Arab",
        name: "Arabic",
        locale: "ar-EG",
    },
    LangInfo {
        code: "es",
        label: "Spanyol",
        name: "Spanish",
        locale: "es-419",
    },
    LangInfo {
        code: "fr",
        label: "Prancis",
        name: "French",
        locale: "fr-FR",
    },
    LangInfo {
        code: "de",
        label: "Jerman",
        name: "German",
        locale: "de-DE",
    },
    LangInfo {
        code: "pt",
        label: "Portugis",
        name: "Portuguese",
        locale: "pt-BR",
    },
    LangInfo {
        code: "hi",
        label: "Hindi",
        name: "Hindi",
        locale: "hi-IN",
    },
    LangInfo {
        code: "it",
        label: "Italia",
        name: "Italian",
        locale: "it-IT",
    },
    LangInfo {
        code: "ru",
        label: "Rusia",
        name: "Russian",
        locale: "ru-RU",
    },
    LangInfo {
        code: "tr",
        label: "Turki",
        name: "Turkish",
        locale: "tr-TR",
    },
    LangInfo {
        code: "km",
        label: "Khmer",
        name: "Khmer",
        locale: "km-KH",
    },
    LangInfo {
        code: "my",
        label: "Myanmar",
        name: "Burmese",
        locale: "my-MM",
    },
];

pub const HOST_AUTO_LABEL: &str = "Otomatis";

pub fn target(code: &str) -> Option<&'static LangInfo> {
    TARGETS.iter().find(|l| l.code == code)
}

pub fn is_valid_target(code: &str) -> bool {
    target(code).is_some()
}

pub fn is_valid_host(code: &str) -> bool {
    code == "auto" || is_valid_target(code)
}

pub fn host_label(code: &str) -> &'static str {
    if code == "auto" {
        HOST_AUTO_LABEL
    } else {
        target(code).map(|l| l.label).unwrap_or(HOST_AUTO_LABEL)
    }
}

pub fn locale_for_host(host: &str) -> Option<&'static str> {
    if host == "auto" {
        None
    } else {
        target(host).map(|l| l.locale)
    }
}

/// Collapse whitespace, strip zero-width marks, and clamp to `max` Unicode
/// grapheme clusters without splitting emoji/combining sequences.
fn is_invisible_control(c: char) -> bool {
    // ZWJ (U+200D) and ZWNJ (U+200C) are preserved: they join emoji sequences
    // and Indic/Persian words, so stripping them corrupts visible text.
    matches!(
        c,
        '\u{200B}' | '\u{200E}' | '\u{200F}'
            | '\u{202A}'..='\u{202E}'
            | '\u{2060}'..='\u{206F}'
            | '\u{FEFF}'
            | '\u{FFF9}'..='\u{FFFB}'
            | '\u{00AD}'
    ) || (c.is_control() && !c.is_whitespace())
}

pub fn clamp_comment(raw: &str, max: usize) -> String {
    let cleaned: String = raw.chars().filter(|c| !is_invisible_control(*c)).collect();
    let collapsed = whitespace_re().replace_all(cleaned.trim(), " ");
    if collapsed.is_empty() {
        return String::new();
    }
    let units: Vec<&str> = collapsed.graphemes(true).collect();
    if units.len() <= max {
        return collapsed.into_owned();
    }
    units[..max].join("").trim().to_string()
}

fn whitespace_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\s+").unwrap())
}

fn mention_or_url_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?i)@[\p{L}\p{N}_.]+|https?://\S+").unwrap())
}

fn script_re() -> &'static [(&'static str, Regex)] {
    static RE: OnceLock<Vec<(&'static str, Regex)>> = OnceLock::new();
    RE.get_or_init(|| {
        vec![
            (
                "ja",
                Regex::new(r"[\u{3040}-\u{309F}\u{30A0}-\u{30FF}\u{31F0}-\u{31FF}]").unwrap(),
            ),
            (
                "ko",
                Regex::new(r"[\u{AC00}-\u{D7AF}\u{1100}-\u{11FF}\u{3130}-\u{318F}]").unwrap(),
            ),
            ("zh", Regex::new(r"\p{Han}").unwrap()),
            ("th", Regex::new(r"\p{Thai}").unwrap()),
            ("ar", Regex::new(r"\p{Arabic}").unwrap()),
            ("hi", Regex::new(r"\p{Devanagari}").unwrap()),
            ("ru", Regex::new(r"\p{Cyrillic}").unwrap()),
            ("km", Regex::new(r"\p{Khmer}").unwrap()),
            ("my", Regex::new(r"\p{Myanmar}").unwrap()),
        ]
    })
}

struct LatinHint {
    code: &'static str,
    chars: Option<Regex>,
    words: Regex,
}

fn latin_hints() -> &'static [LatinHint] {
    static HINTS: OnceLock<Vec<LatinHint>> = OnceLock::new();
    HINTS.get_or_init(|| {
        let mk = |code, chars: Option<&str>, words: &str| LatinHint {
            code,
            chars: chars.map(|p| Regex::new(&format!("(?i){}", p)).unwrap()),
            words: Regex::new(&format!(r"(?i){}", words)).unwrap(),
        };
        vec![
            mk("vi", Some(r"(?i)[ăâđêôơưảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]"), r"\b(không|cảm|ơn|bài|hát|quá|rất|bạn|được|nhé|ơi)\b"),
            mk("tr", Some(r"[ğışİ]"), r"\b(çok|teşekkürler|güzel|şarkı|merhaba|değil|için|evet)\b"),
            mk("es", Some(r"[¿¡ñ]"), r"\b(hola|gracias|qué|esta|está|canción|muy|para|por|buenas)\b"),
            mk("pt", Some(r"[ãõ]"), r"\b(você|não|obrigado|obrigada|música|muito|linda|bom|isso)\b"),
            mk("de", Some(r"[ß]"), r"\b(danke|schön|nicht|ich|und|bitte|sehr|lied|guten|abend)\b"),
            mk("fr", Some(r"[œ]"), r"\b(bonjour|merci|beaucoup|très|cette|chanson|est|pas|vous|bien)\b"),
            mk("it", None, r"\b(ciao|grazie|molto|questa|canzone|bella|sono|tutti|buonasera)\b"),
            mk("fil", None, r"\b(salamat|maganda|kanta|naman|ang|mga|ako|ikaw|po|sobra)\b"),
            mk("id", None, r"\b(aku|saya|kamu|kalian|tidak|banget|terima|kasih|lagu|lagunya|suara|suaramu|bagus|enak|keren|kak|dong|nya|ini|itu|yang|untuk|bisa)\b"),
            mk("ms", None, r"\b(awak|tak|sangat|sedap|lagu|terima|kasih|boleh|macam|bestnya)\b"),
            mk("en", None, r"\b(the|what|this|that|your|you|song|voice|love|thank|thanks|please|really|good|great|night|from|when|where|how|are|is)\b"),
        ]
    })
}

/// Deterministic language detection ported from `extension/shared.js`.
pub fn detect_language(raw: &str) -> &'static str {
    let stripped = mention_or_url_re().replace_all(raw, " ");
    let clean = stripped.trim();
    if clean.is_empty() {
        return "";
    }
    for (code, re) in script_re() {
        if re.is_match(clean) {
            return code;
        }
    }
    let letter_count = clean.chars().filter(|c| c.is_alphabetic()).count();
    if letter_count < 4 {
        return "";
    }
    let mut best = "";
    let mut best_score = 0.0f64;
    let mut runner_up = 0.0f64;
    for hint in latin_hints() {
        let mut score = 0.0f64;
        if hint.chars.as_ref().is_some_and(|re| re.is_match(clean)) {
            score += 2.5;
        }
        if let Some(m) = hint.words.find_iter(clean).count().checked_mul(1) {
            score += m as f64 * 1.2;
        }
        if score > best_score {
            runner_up = best_score;
            best_score = score;
            best = hint.code;
        } else if score > runner_up {
            runner_up = score;
        }
    }
    if best_score >= 1.2 && best_score > runner_up {
        best
    } else {
        ""
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tables_match_contract() {
        assert_eq!(TARGETS.len(), 20);
        assert_eq!(target("id").unwrap().locale, "id-ID");
        assert_eq!(target("zh").unwrap().name, "Simplified Chinese");
        assert!(is_valid_host("auto"));
        assert!(!is_valid_target("auto"));
        assert_eq!(locale_for_host("auto"), None);
        assert_eq!(locale_for_host("ja"), Some("ja-JP"));
    }

    #[test]
    fn detects_scripts_and_latin_languages() {
        assert_eq!(detect_language("今夜まだ起きている"), "ja");
        assert_eq!(detect_language("어쿠스틱 버전"), "ko");
        assert_eq!(detect_language("晚上聽這首歌"), "zh");
        assert_eq!(detect_language("ชอบเรื่องนี้จัง"), "th");
        assert_eq!(detect_language("شكرا جزيلا"), "ar");
        assert_eq!(detect_language("धन्यवाद दोस्त"), "hi");
        assert_eq!(detect_language("спасибо большое"), "ru");
        assert_eq!(detect_language("អរគុណច្រើន"), "km");
        assert_eq!(detect_language("ကျေးဇူးတင်ပါတယ်"), "my");
        assert_eq!(detect_language("Lagunya enak banget terima kasih"), "id");
        assert_eq!(detect_language("What is the name of this song"), "en");
        assert_eq!(detect_language("Bonjour merci beaucoup"), "fr");
        assert_eq!(detect_language("Hola gracias por la canción"), "es");
        assert_eq!(detect_language("123 🔥 @aoi"), "");
    }

    #[test]
    fn clamps_comment_safely_by_grapheme() {
        assert_eq!(clamp_comment("  halo   dunia  ", 150), "halo dunia");
        let family = "👨‍👩‍👧‍👦";
        let text = format!("a{}b", family.repeat(6));
        let cut = clamp_comment(&text, 5);
        assert_eq!(cut.graphemes(true).count(), 5);
        assert!(cut.starts_with('a'));
        assert!(!cut.contains('b'));
        assert_eq!(clamp_comment("", 150), "");
    }

    #[test]
    fn clamp_comment_preserves_zwj_and_zwnj() {
        let family = "👨‍👩‍👧‍👦";
        assert_eq!(clamp_comment(family, 150), family);
        assert_eq!(clamp_comment("می\u{200C}خواهم", 150), "می\u{200C}خواهم");
        assert_eq!(clamp_comment("a\u{200B}b\u{FEFF}c", 150), "abc");
    }

    #[test]
    fn uppercase_accented_latin_hints_are_case_insensitive() {
        assert_eq!(detect_language("SEÑOR"), "es");
        assert_eq!(detect_language("CORAÇÃO"), "pt");
        assert_eq!(detect_language("ĞÜZEL"), "tr");
        assert_eq!(detect_language("STRAẞE"), "de");
        assert_eq!(detect_language("ŒUVRE"), "fr");
    }
}
