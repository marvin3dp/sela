use crate::extension::{self, ExtensionStatus};
use crate::history::{
    default_export_dir, ExportRequest, ExportResult, HistoryPage, HistoryQuery, MetricsPage,
    MetricsQuery, UsagePage, UsageQuery,
};
use crate::state::{
    add_keys_impl, add_provider_impl, add_provider_keys_impl, add_provider_model_impl,
    build_status, lock_or_recover, probe_provider_impl, probe_provider_model_impl, remove_key_impl,
    remove_provider_impl, remove_provider_key_impl, remove_provider_model_impl, reset_stats_impl,
    save_settings_impl, shutdown_now, start_impl, stop_impl, toggle_model_impl,
    update_provider_impl, AppState, AppStatus, ProviderInput, ToggleModelInput,
};
use crate::store::Settings;
use std::sync::Arc;
use tauri::{AppHandle, State, WebviewWindow};
use tauri_plugin_opener::OpenerExt;

#[tauri::command]
pub async fn app_status(state: State<'_, Arc<AppState>>) -> Result<AppStatus, String> {
    let guard = lock_or_recover(&state.running);
    Ok(build_status(state.inner(), guard.as_ref()))
}

#[tauri::command]
pub async fn start_connector(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
) -> Result<AppStatus, String> {
    start_impl(state.inner(), &app).await
}

#[tauri::command]
pub async fn stop_connector(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
) -> Result<AppStatus, String> {
    stop_impl(state.inner(), &app).await
}

#[tauri::command]
pub async fn add_keys(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    raw: String,
) -> Result<AppStatus, String> {
    add_keys_impl(state.inner(), &app, &raw).await
}

#[tauri::command]
pub async fn remove_key(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    index: usize,
) -> Result<AppStatus, String> {
    remove_key_impl(state.inner(), &app, index).await
}

#[tauri::command]
pub async fn save_settings_cmd(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    settings: Settings,
) -> Result<AppStatus, String> {
    save_settings_impl(state.inner(), &app, settings).await
}

#[tauri::command]
pub async fn reset_stats(state: State<'_, Arc<AppState>>, app: AppHandle) -> Result<(), String> {
    reset_stats_impl(state.inner(), &app).await
}

#[tauri::command]
pub async fn window_action(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    action: String,
) -> Result<(), String> {
    let state = state.inner().clone();
    // Let the IPC callback return to the event loop before mutating native
    // windows; synchronous window calls from IPC can deadlock WebView2.
    tokio::task::yield_now().await;
    match action.as_str() {
        "minimize" => window.minimize().map_err(|e| e.to_string())?,
        "maximize" => {
            if window.is_maximized().unwrap_or(false) {
                window.unmaximize().map_err(|e| e.to_string())?;
            } else {
                window.maximize().map_err(|e| e.to_string())?;
            }
        }
        "drag" => window.start_dragging().map_err(|e| e.to_string())?,
        "hide" => window.hide().map_err(|e| e.to_string())?,
        "close" => {
            let minimize = lock_or_recover(&state.settings).minimize_to_tray;
            if minimize {
                window.hide().map_err(|e| e.to_string())?;
            } else {
                shutdown_now(&state);
                app.exit(0);
            }
        }
        _ => return Err("UNKNOWN_ACTION".into()),
    }
    Ok(())
}

fn checked_external_url(raw: &str) -> Option<String> {
    const ALLOWED_HOSTS: &[&str] = &[
        "www.tiktok.com",
        "www.twitch.tv",
        "www.youtube.com",
        "aistudio.google.com",
        "console.cloud.google.com",
        "platform.openai.com",
        "platform.claude.com",
        "platform.deepseek.com",
        "console.deepgram.com",
        "developers.deepgram.com",
        "api-docs.deepseek.com",
    ];
    if raw.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return None;
    }
    let parsed = url::Url::parse(raw).ok()?;
    if parsed.scheme() != "https" {
        return None;
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return None;
    }
    if !matches!(parsed.port(), None | Some(443)) {
        return None;
    }
    let host = parsed.host_str()?;
    if !ALLOWED_HOSTS.contains(&host) {
        return None;
    }
    Some(parsed.to_string())
}

#[tauri::command]
pub async fn history_list(
    state: State<'_, Arc<AppState>>,
    query: HistoryQuery,
) -> Result<HistoryPage, String> {
    let history = state.history.clone();
    tokio::task::spawn_blocking(move || history.query_history(&query))
        .await
        .map_err(|_| "HISTORY_TASK".to_string())?
}

#[tauri::command]
pub async fn usage_list(
    state: State<'_, Arc<AppState>>,
    query: UsageQuery,
) -> Result<UsagePage, String> {
    let history = state.history.clone();
    tokio::task::spawn_blocking(move || history.query_usage(&query))
        .await
        .map_err(|_| "HISTORY_TASK".to_string())?
}

#[tauri::command]
pub async fn export_data(
    state: State<'_, Arc<AppState>>,
    request: ExportRequest,
) -> Result<ExportResult, String> {
    let history = state.history.clone();
    tokio::task::spawn_blocking(move || history.export_to_dir(&default_export_dir(), &request))
        .await
        .map_err(|_| "HISTORY_TASK".to_string())?
}

#[tauri::command]
pub async fn metrics_list(
    state: State<'_, Arc<AppState>>,
    query: MetricsQuery,
) -> Result<MetricsPage, String> {
    let history = state.history.clone();
    tokio::task::spawn_blocking(move || history.query_metrics(&query))
        .await
        .map_err(|_| "HISTORY_TASK".to_string())?
}

#[tauri::command]
pub async fn add_provider(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    input: ProviderInput,
) -> Result<AppStatus, String> {
    add_provider_impl(state.inner(), &app, input).await
}

#[tauri::command]
pub async fn update_provider(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    id: String,
    input: ProviderInput,
) -> Result<AppStatus, String> {
    update_provider_impl(state.inner(), &app, id, input).await
}

#[tauri::command]
pub async fn remove_provider(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    id: String,
) -> Result<AppStatus, String> {
    remove_provider_impl(state.inner(), &app, id).await
}

#[tauri::command]
pub async fn add_provider_model(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    id: String,
    model: String,
) -> Result<AppStatus, String> {
    add_provider_model_impl(state.inner(), &app, id, model).await
}

#[tauri::command]
pub async fn remove_provider_model(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    id: String,
    model: String,
) -> Result<AppStatus, String> {
    remove_provider_model_impl(state.inner(), &app, id, model).await
}

/// Probe a provider's first key live (model list or tiny STT upload) and
/// refresh its tier/key status. Called on the refresh icon or when a key is
/// added.
#[tauri::command]
pub async fn probe_provider(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    id: String,
) -> Result<sela_connector::probe::ProbeResult, String> {
    probe_provider_impl(state.inner(), &app, id).await
}

/// Probe one model of a provider live (one minimal request) so the manage
/// models page can show whether that model is reachable with the stored key.
#[tauri::command]
pub async fn probe_provider_model(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    id: String,
    model: String,
) -> Result<sela_connector::probe::ProbeResult, String> {
    probe_provider_model_impl(state.inner(), &app, id, model).await
}

#[tauri::command]
pub async fn toggle_model(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    input: ToggleModelInput,
) -> Result<AppStatus, String> {
    toggle_model_impl(state.inner(), &app, input).await
}

#[tauri::command]
pub async fn add_provider_keys(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    id: String,
    raw: String,
) -> Result<AppStatus, String> {
    add_provider_keys_impl(state.inner(), &app, id, &raw).await
}

#[tauri::command]
pub async fn remove_provider_key(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    id: String,
    index: usize,
    which: String,
) -> Result<AppStatus, String> {
    remove_provider_key_impl(state.inner(), &app, id, index, which).await
}

#[tauri::command]
pub async fn clear_data(state: State<'_, Arc<AppState>>) -> Result<(), String> {
    let state = state.inner().clone();
    // Do NOT hold `state.live` across DELETE/VACUUM/checkpoint: the event loop
    // locks it for every event and would stall live captions/usage for the
    // whole vacuum. Read the active flag briefly, clear, then swap the new
    // session id (the event loop can at worst write result rows with the old
    // id in the tiny window; those rows are valid FKs until the clear runs).
    let active = lock_or_recover(&state.live).session_id.is_some();
    tokio::task::spawn_blocking(move || {
        let new_session = state.history.clear_data_preserving_session()?;
        if active {
            lock_or_recover(&state.live).session_id = new_session;
        } else if let Some(id) = new_session {
            lock_or_recover(&state.live).session_id = Some(id);
        }
        Ok::<(), String>(())
    })
    .await
    .map_err(|_| "HISTORY_TASK".to_string())?
}

#[tauri::command]
pub async fn extension_status() -> ExtensionStatus {
    // Scanning browser profiles touches the filesystem; keep it off the main thread.
    tokio::task::spawn_blocking(extension::detect)
        .await
        .unwrap_or(ExtensionStatus {
            detected: false,
            browsers: Vec::new(),
        })
}

#[tauri::command]
pub async fn set_native_language(
    state: State<'_, Arc<AppState>>,
    language: String,
) -> Result<(), String> {
    crate::state::set_native_language_impl(state.inner(), &language)
}

#[tauri::command]
pub fn open_url(app: AppHandle, url: String) -> Result<(), String> {
    let url = checked_external_url(&url).ok_or_else(|| "URL_NOT_ALLOWED".to_string())?;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::checked_external_url;

    #[test]
    fn external_url_allowlist_requires_exact_https_origin() {
        assert!(checked_external_url("https://www.tiktok.com/live").is_some());
        assert!(checked_external_url("https://www.tiktok.com.evil.example/").is_none());
        assert!(checked_external_url("https://www.tiktok.com@evil.example/").is_none());
        assert!(checked_external_url("http://www.tiktok.com/").is_none());
        assert!(checked_external_url("https://evil.example/https://www.tiktok.com/").is_none());
        assert!(checked_external_url("https://www.tiktok.com/\u{0000}").is_none());
        assert!(checked_external_url("https://www.twitch.tv.evil.example/").is_none());
        assert!(checked_external_url("https://www.youtube.com.evil.example/watch?v=x").is_none());
        assert!(checked_external_url("http://www.twitch.tv/directory").is_none());
        assert!(checked_external_url("javascript:alert(1)").is_none());
    }
}

#[cfg(test)]
mod contract_tests {
    use super::checked_external_url;

    #[test]
    fn allowlist_accepts_every_approved_host_with_https() {
        for url in [
            "https://www.tiktok.com/@someone/live",
            "https://aistudio.google.com/apikey",
            "https://console.cloud.google.com/apis/credentials",
            "https://platform.deepseek.com/api_keys",
            "https://console.deepgram.com/project/abc/keys",
            "https://platform.openai.com/settings/organization/limits",
            "https://platform.claude.com/spending/rate-limits",
            "https://developers.deepgram.com/reference/api-rate-limits",
            "https://api-docs.deepseek.com/quick_start/rate_limit",
            "https://www.tiktok.com:443/live",
            "https://www.twitch.tv/directory",
            "https://www.youtube.com/live",
        ] {
            assert!(checked_external_url(url).is_some(), "{url}");
        }
        assert_eq!(
            checked_external_url("https://www.tiktok.com/live").as_deref(),
            Some("https://www.tiktok.com/live")
        );
    }

    #[test]
    fn allowlist_rejects_every_non_https_or_foreign_origin() {
        for url in [
            "http://aistudio.google.com/apikey",
            "https://aistudio.google.com:8443/apikey",
            "https://user:pass@www.tiktok.com/live",
            "https://www.tiktok.com /live",
            "https://www.tiktok.com/\n",
            "ftp://www.tiktok.com/live",
            "data:text/html,hi",
            "https://api.openai.com/v1",
            "https://evil.example/?next=https://www.tiktok.com",
            "https://www.tiktok.com.evil.example/",
            "",
        ] {
            assert!(checked_external_url(url).is_none(), "{url:?}");
        }
    }
}
