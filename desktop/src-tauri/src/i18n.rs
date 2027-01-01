//! Native strings for the tray menu and system notifications (Indonesian/English).

/// Resolve using the UI's effective locale when the preference is "system".
/// On Windows/macOS the process environment has no LANG, so the webview's
/// navigator.languages is the authoritative system language.
pub fn resolve_with(preference: &str, system_override: Option<&str>) -> &'static str {
    match preference {
        "id" => "id",
        "en" => "en",
        _ => match system_override {
            Some("id") => "id",
            Some("en") => "en",
            _ => system_language(),
        },
    }
}

pub fn tray_labels_with(
    preference: &str,
    system_override: Option<&str>,
) -> (&'static str, &'static str, &'static str) {
    if resolve_with(preference, system_override) == "id" {
        ("Tampilkan Sela", "Jalankan / Hentikan", "Keluar")
    } else {
        ("Show Sela", "Start / Stop", "Quit")
    }
}

pub fn notification_body_with(
    preference: &str,
    system_override: Option<&str>,
    code: &str,
) -> &'static str {
    if resolve_with(preference, system_override) == "id" {
        match code {
            "AUTH" => "Kunci API ditolak. Periksa kembali kunci provider Anda.",
            "CONFIG" => "Konfigurasi sesi ditolak oleh layanan.",
            "MODEL" => "Model tidak tersedia untuk kunci atau provider ini.",
            "QUOTA" => "Kuota atau rate limit provider sementara habis. Sela akan mencoba lagi.",
            "BALANCE" => {
                "Saldo atau kuota akun provider habis. Isi ulang saldo atau periksa billing."
            }
            _ => "Penghubung terputus. Sela akan menyambung ulang.",
        }
    } else {
        match code {
            "AUTH" => "API key rejected. Check your provider key again.",
            "CONFIG" => "The service rejected the session configuration.",
            "MODEL" => "The model is not available for this key or provider.",
            "QUOTA" => {
                "Provider quota or rate limit is temporarily exhausted. Sela will try again."
            }
            "BALANCE" => "Provider account balance or quota is empty. Top up or check billing.",
            _ => "Bridge disconnected. Sela will reconnect.",
        }
    }
}

fn system_language() -> &'static str {
    for key in ["LC_ALL", "LC_MESSAGES", "LANG", "LANGUAGE"] {
        if let Ok(raw) = std::env::var(key) {
            for part in raw.split(':') {
                let locale = part.to_ascii_lowercase();
                if locale == "id"
                    || locale.starts_with("id-")
                    || locale.starts_with("id_")
                    || locale == "in"
                    || locale.starts_with("in-")
                    || locale.starts_with("in_")
                {
                    return "id";
                }
                if locale == "en" || locale.starts_with("en-") || locale.starts_with("en_") {
                    return "en";
                }
            }
        }
    }
    "en"
}

#[cfg(test)]
fn tray_labels(preference: &str) -> (&'static str, &'static str, &'static str) {
    tray_labels_with(preference, None)
}

#[cfg(test)]
fn notification_body(preference: &str, code: &str) -> &'static str {
    notification_body_with(preference, None, code)
}

#[cfg(test)]
fn warning_quota_body(preference: &str) -> &'static str {
    warning_quota_body_with(preference, None)
}

pub fn warning_quota_body_with(preference: &str, system_override: Option<&str>) -> &'static str {
    if resolve_with(preference, system_override) == "id" {
        "Kuota atau rate limit provider penuh; menunggu kunci tersedia kembali."
    } else {
        "Provider quota or rate limit is full; waiting for a key to become available."
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn explicit_languages_switch_tray_and_notifications() {
        assert_eq!(
            tray_labels("id"),
            ("Tampilkan Sela", "Jalankan / Hentikan", "Keluar")
        );
        assert_eq!(tray_labels("en"), ("Show Sela", "Start / Stop", "Quit"));
        assert_eq!(
            notification_body("en", "AUTH"),
            "API key rejected. Check your provider key again."
        );
        assert_eq!(
            notification_body("id", "AUTH"),
            "Kunci API ditolak. Periksa kembali kunci provider Anda."
        );
        assert_eq!(
            warning_quota_body("en"),
            "Provider quota or rate limit is full; waiting for a key to become available."
        );
    }
}

#[cfg(test)]
mod contract_tests {
    use super::*;

    #[test]
    fn resolve_with_prefers_explicit_preference_then_override() {
        assert_eq!(resolve_with("id", Some("en")), "id");
        assert_eq!(resolve_with("en", Some("id")), "en");
        assert_eq!(resolve_with("system", Some("id")), "id");
        assert_eq!(resolve_with("system", Some("en")), "en");
        let fallback = resolve_with("system", None);
        assert!(fallback == "id" || fallback == "en");
    }

    #[test]
    fn tray_and_notification_copy_covers_every_code_in_both_languages() {
        assert_eq!(
            tray_labels_with("id", None),
            ("Tampilkan Sela", "Jalankan / Hentikan", "Keluar")
        );
        assert_eq!(
            tray_labels_with("en", None),
            ("Show Sela", "Start / Stop", "Quit")
        );
        assert_eq!(tray_labels_with("system", Some("id")).0, "Tampilkan Sela");
        assert_eq!(tray_labels_with("system", Some("en")).0, "Show Sela");

        let id_cases = [
            (
                "AUTH",
                "Kunci API ditolak. Periksa kembali kunci provider Anda.",
            ),
            ("CONFIG", "Konfigurasi sesi ditolak oleh layanan."),
            (
                "MODEL",
                "Model tidak tersedia untuk kunci atau provider ini.",
            ),
            (
                "QUOTA",
                "Kuota atau rate limit provider sementara habis. Sela akan mencoba lagi.",
            ),
            (
                "BALANCE",
                "Saldo atau kuota akun provider habis. Isi ulang saldo atau periksa billing.",
            ),
            ("OTHER", "Penghubung terputus. Sela akan menyambung ulang."),
        ];
        for (code, text) in id_cases {
            assert_eq!(notification_body_with("id", None, code), text, "id {code}");
        }
        let en_cases = [
            ("AUTH", "API key rejected. Check your provider key again."),
            ("CONFIG", "The service rejected the session configuration."),
            (
                "MODEL",
                "The model is not available for this key or provider.",
            ),
            (
                "QUOTA",
                "Provider quota or rate limit is temporarily exhausted. Sela will try again.",
            ),
            (
                "BALANCE",
                "Provider account balance or quota is empty. Top up or check billing.",
            ),
            ("OTHER", "Bridge disconnected. Sela will reconnect."),
        ];
        for (code, text) in en_cases {
            assert_eq!(notification_body_with("en", None, code), text, "en {code}");
        }
        assert_eq!(
            warning_quota_body_with("id", None),
            "Kuota atau rate limit provider penuh; menunggu kunci tersedia kembali."
        );
        assert_eq!(
            warning_quota_body_with("en", Some("en")),
            "Provider quota or rate limit is full; waiting for a key to become available."
        );
        assert_eq!(
            warning_quota_body_with("system", Some("id")),
            warning_quota_body_with("id", None)
        );
    }
}
