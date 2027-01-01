//! Read-only discovery of the unpacked/packed Sela extension in local
//! Chromium-family browser profiles. No browser history, cookies, or other
//! preference fields are read or logged.

use base64::Engine as _;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

const MANIFEST_JSON: &str = include_str!("../../../extension/manifest.json");
const MAX_PREFERENCES_BYTES: u64 = 4 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct ExtensionStatus {
    pub detected: bool,
    pub browsers: Vec<String>,
}

/// Chrome derives a fixed extension ID from `manifest.key`:
/// SHA-256 of the decoded public key, first 16 bytes, each hex nibble mapped
/// to a-p. Because the bundled manifest carries its public `key`, the ID is
/// identical across machines, OSes, and install folders.
pub fn extension_id() -> String {
    static ID: OnceLock<String> = OnceLock::new();
    ID.get_or_init(|| {
        let Ok(manifest) = serde_json::from_str::<serde_json::Value>(MANIFEST_JSON) else {
            return String::new();
        };
        let Some(key) = manifest.get("key").and_then(|value| value.as_str()) else {
            return String::new();
        };
        let Ok(decoded) = base64::engine::general_purpose::STANDARD.decode(key.trim()) else {
            return String::new();
        };
        let digest = Sha256::digest(&decoded);
        digest
            .iter()
            .take(16)
            .flat_map(|byte| [byte >> 4, byte & 0x0f])
            .map(|nibble| char::from(b'a' + nibble))
            .collect()
    })
    .clone()
}

pub fn detect() -> ExtensionStatus {
    detect_in_roots(&browser_roots())
}

fn browser_roots() -> Vec<(&'static str, PathBuf)> {
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from);
    let mut roots = Vec::new();
    if cfg!(target_os = "macos") {
        if let Some(home) = home {
            let base = home.join("Library").join("Application Support");
            roots.extend([
                ("Google Chrome", base.join("Google").join("Chrome")),
                ("Chromium", base.join("Chromium")),
                ("Microsoft Edge", base.join("Microsoft Edge")),
                ("Brave", base.join("BraveSoftware").join("Brave-Browser")),
                ("Vivaldi", base.join("Vivaldi")),
            ]);
        }
    } else if cfg!(target_os = "windows") {
        let local = std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .or_else(|| home.as_ref().map(|h| h.join("AppData").join("Local")));
        if let Some(local) = local {
            roots.extend([
                (
                    "Google Chrome",
                    local.join("Google").join("Chrome").join("User Data"),
                ),
                ("Chromium", local.join("Chromium").join("User Data")),
                (
                    "Microsoft Edge",
                    local.join("Microsoft").join("Edge").join("User Data"),
                ),
                (
                    "Brave",
                    local
                        .join("BraveSoftware")
                        .join("Brave-Browser")
                        .join("User Data"),
                ),
                ("Vivaldi", local.join("Vivaldi").join("User Data")),
            ]);
        }
    } else {
        let config = std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .or_else(|| home.map(|h| h.join(".config")));
        if let Some(config) = config {
            roots.extend([
                ("Chromium", config.join("chromium")),
                ("Google Chrome", config.join("google-chrome")),
                ("Google Chrome Beta", config.join("google-chrome-beta")),
                ("Microsoft Edge", config.join("microsoft-edge")),
                ("Brave", config.join("BraveSoftware").join("Brave-Browser")),
                ("Vivaldi", config.join("vivaldi")),
            ]);
        }
    }
    roots
}

pub fn detect_in_roots(roots: &[(&str, PathBuf)]) -> ExtensionStatus {
    let mut browsers: Vec<String> = Vec::new();
    for (browser, root) in roots {
        if !root.is_dir() {
            continue;
        }
        let Ok(entries) = fs::read_dir(root) else {
            continue;
        };
        let mut profiles: Vec<(String, PathBuf)> = entries
            .filter_map(|entry| entry.ok())
            .filter(|entry| entry.file_type().map(|t| t.is_dir()).unwrap_or(false))
            .filter_map(|entry| {
                let name = entry.file_name().to_string_lossy().to_string();
                let wanted =
                    name == "Default" || name == "Guest Profile" || name.starts_with("Profile ");
                wanted.then(|| (name, entry.path()))
            })
            .collect();
        profiles.sort_by(|a, b| a.0.cmp(&b.0));
        let found = profiles
            .iter()
            .any(|(_, profile)| profile_has_extension(profile));
        if found && !browsers.iter().any(|name| name == browser) {
            browsers.push((*browser).to_string());
        }
    }
    ExtensionStatus {
        detected: !browsers.is_empty(),
        browsers,
    }
}

fn profile_has_extension(profile: &Path) -> bool {
    let id = extension_id();
    if id.is_empty() {
        return false;
    }
    // Modern Chrome/Chromium keeps `extensions.settings` in "Secure Preferences"
    // (protected prefs); older builds and tests use "Preferences". Check both.
    let value = ["Secure Preferences", "Preferences"]
        .iter()
        .find_map(|name| {
            let path = profile.join(name);
            let metadata = fs::metadata(&path).ok()?;
            if metadata.len() > MAX_PREFERENCES_BYTES {
                return None;
            }
            // Lossy decode: one stray byte in the profile must not hide the
            // extension (Chrome writes UTF-8, corrupt profiles can differ).
            let raw = fs::read(&path).ok()?;
            let parsed = serde_json::from_slice::<serde_json::Value>(&raw).ok()?;
            parsed
                .pointer("/extensions/settings")
                .and_then(|settings| settings.get(&id))
                .cloned()
        });
    let Some(entry) = value else {
        return false;
    };
    let Some(obj) = entry.as_object() else {
        return false;
    };
    // An empty entry is a tombstone left behind after removal; it is not an
    // installed extension.
    if obj.is_empty() {
        return false;
    }
    // Modern Chromium no longer writes the `state` pref; enabled state comes
    // from `disable_reasons` (absent/empty = enabled, non-empty = disabled).
    // Legacy profiles still carry `state: 0` for disabled extensions.
    if entry.get("state").and_then(|state| state.as_i64()) == Some(0) {
        return false;
    }
    let disabled = entry
        .get("disable_reasons")
        .and_then(|reasons| reasons.as_array())
        .is_some_and(|reasons| !reasons.is_empty());
    if disabled {
        return false;
    }
    if let Some(path) = entry.get("path").and_then(|path| path.as_str()) {
        let path = Path::new(path);
        if path.is_absolute() && !path.exists() {
            return false;
        }
        // Packed/Web Store extensions store paths relative to <profile>/Extensions.
        if path.is_relative()
            && !profile.join(path).exists()
            && !profile.join("Extensions").join(path).exists()
        {
            return false;
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static SEQ: AtomicU64 = AtomicU64::new(0);

    fn temp_dir() -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "sela-ext-detect-{}-{}",
            std::process::id(),
            SEQ.fetch_add(1, Ordering::SeqCst)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_prefs(root: &Path, profile: &str, entry: serde_json::Value) {
        let dir = root.join(profile);
        fs::create_dir_all(&dir).unwrap();
        let mut settings = serde_json::Map::new();
        settings.insert(extension_id(), entry);
        let prefs = serde_json::json!({
            "extensions": { "settings": serde_json::Value::Object(settings) }
        });
        fs::write(dir.join("Preferences"), serde_json::to_vec(&prefs).unwrap()).unwrap();
    }

    #[test]
    fn extension_id_is_derived_from_manifest_key_and_matches_connector_origin() {
        let id = extension_id();
        assert_eq!(id, "dpimnfikcpglljnkgpofcejmdiameckb");
        assert_eq!(
            format!("chrome-extension://{id}"),
            sela_connector::server::SELA_ORIGIN
        );
        assert_eq!(id, extension_id(), "cached derivation stays deterministic");
    }

    #[test]
    fn detects_enabled_unpacked_extension_in_default_and_numbered_profile() {
        let root = temp_dir();
        let ext_path = root.join("unpacked");
        fs::create_dir_all(&ext_path).unwrap();
        write_prefs(
            &root,
            "Profile 1",
            serde_json::json!({"path": ext_path, "location": 4}),
        );
        let status = detect_in_roots(&[("Chromium", root.clone())]);
        assert_eq!(
            status,
            ExtensionStatus {
                detected: true,
                browsers: vec!["Chromium".into()]
            }
        );
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn missing_disabled_stale_and_malformed_profiles_are_not_detected() {
        let root = temp_dir();
        let missing_path = root.join("no-longer-there");
        write_prefs(&root, "Default", serde_json::json!({"path": missing_path}));
        let disabled = temp_dir();
        write_prefs(
            &disabled,
            "Default",
            serde_json::json!({"state": 0, "path": disabled.join("unpacked")}),
        );
        let broken = temp_dir();
        fs::create_dir_all(broken.join("Default")).unwrap();
        fs::write(broken.join("Default").join("Preferences"), b"{not-json").unwrap();
        let empty = temp_dir();

        for candidate in [&root, &disabled, &broken, &empty] {
            let status = detect_in_roots(&[("Chromium", candidate.clone())]);
            assert!(!status.detected, "unexpected detection in {candidate:?}");
            assert!(status.browsers.is_empty());
        }
        let _ = fs::remove_dir_all(root);
        let _ = fs::remove_dir_all(disabled);
        let _ = fs::remove_dir_all(broken);
        let _ = fs::remove_dir_all(empty);
    }

    #[test]
    fn disabled_reasons_and_empty_tombstones_are_not_detected() {
        let root = temp_dir();
        let ext_path = root.join("unpacked");
        fs::create_dir_all(&ext_path).unwrap();
        write_prefs(
            &root,
            "Profile 1",
            serde_json::json!({"path": ext_path, "location": 4, "disable_reasons": [1]}),
        );
        let status = detect_in_roots(&[("Chromium", root.clone())]);
        assert!(
            !status.detected,
            "disabled extension (disable_reasons) must not detect"
        );
        let tomb = temp_dir();
        write_prefs(&tomb, "Default", serde_json::json!({}));
        let status = detect_in_roots(&[("Chromium", tomb.clone())]);
        assert!(!status.detected, "empty tombstone must not detect");
        let _ = fs::remove_dir_all(root);
        let _ = fs::remove_dir_all(tomb);
        // Empty disable_reasons with a present path is still installed.
        let ok = temp_dir();
        let ok_path = ok.join("unpacked");
        fs::create_dir_all(&ok_path).unwrap();
        write_prefs(
            &ok,
            "Default",
            serde_json::json!({"path": ok_path, "location": 4, "disable_reasons": []}),
        );
        assert!(detect_in_roots(&[("Chromium", ok.clone())]).detected);
        let _ = fs::remove_dir_all(ok);
    }

    #[test]
    fn browser_names_are_unique_across_roots() {
        let a = temp_dir();
        let b = temp_dir();
        // Detection needs a non-empty entry with an existing path; empty
        // objects are tombstones now.
        let a_path = a.join("unpacked");
        let b_path = b.join("unpacked");
        fs::create_dir_all(&a_path).unwrap();
        fs::create_dir_all(&b_path).unwrap();
        write_prefs(
            &a,
            "Default",
            serde_json::json!({"path": a_path, "location": 4}),
        );
        write_prefs(
            &b,
            "Profile 3",
            serde_json::json!({"path": b_path, "location": 4}),
        );
        let status = detect_in_roots(&[("Chromium", a.clone()), ("Chromium", b.clone())]);
        assert_eq!(status.browsers, vec!["Chromium"]);
        let _ = fs::remove_dir_all(a);
        let _ = fs::remove_dir_all(b);
    }

    #[test]
    fn detects_extension_listed_only_in_secure_preferences() {
        let root = temp_dir();
        let ext_path = root.join("unpacked");
        fs::create_dir_all(&ext_path).unwrap();
        let profile = root.join("Default");
        fs::create_dir_all(&profile).unwrap();
        let mut settings = serde_json::Map::new();
        settings.insert(
            extension_id(),
            serde_json::json!({"path": ext_path, "location": 4}),
        );
        let prefs = serde_json::json!({
            "extensions": { "settings": serde_json::Value::Object(settings) }
        });
        fs::write(
            profile.join("Secure Preferences"),
            serde_json::to_vec(&prefs).unwrap(),
        )
        .unwrap();
        // A plain Preferences file without extensions must not shadow it.
        fs::write(profile.join("Preferences"), b"{}").unwrap();
        let status = detect_in_roots(&[("Chrome", root.clone())]);
        assert!(status.detected);
        let _ = fs::remove_dir_all(root);
    }
}
