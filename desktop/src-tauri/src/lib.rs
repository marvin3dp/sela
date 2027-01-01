mod commands;
mod extension;
mod history;
mod i18n;
mod state;
mod store;

use sela_connector::events::UiEvent;
use state::{forward_event, lock_or_recover, show_main, shutdown_now, toggle_impl, AppState};
use std::sync::Arc;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, RunEvent, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_global_shortcut::ShortcutState;

fn tray_menu<R: tauri::Runtime>(
    app: &AppHandle<R>,
    lang: &str,
    system_override: Option<&str>,
) -> Result<Menu<R>, String> {
    let (show_label, toggle_label, quit_label) = i18n::tray_labels_with(lang, system_override);
    let show = MenuItem::with_id(app, "show", show_label, true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let toggle = MenuItem::with_id(app, "toggle", toggle_label, true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let quit = MenuItem::with_id(app, "quit", quit_label, true, None::<&str>)
        .map_err(|e| e.to_string())?;
    Menu::with_items(app, &[&show, &toggle, &quit]).map_err(|e| e.to_string())
}

pub fn refresh_tray_menu_with(state: &Arc<AppState>, lang: &str) -> Result<(), String> {
    let app = state.app_handle();
    let native = state.native_lang();
    refresh_tray_menu(app, lang, native)
}

pub fn refresh_tray_menu(
    app: &AppHandle,
    lang: &str,
    system_override: Option<&str>,
) -> Result<(), String> {
    let menu = tray_menu(app, lang, system_override)?;
    let tray = app
        .tray_by_id("sela-tray")
        .ok_or_else(|| "TRAY_TIDAK_ADA".to_string())?;
    tray.set_menu(Some(menu)).map_err(|e| e.to_string())
}

fn setup_tray(app: &AppHandle) -> Result<(), String> {
    let icon = app
        .default_window_icon()
        .cloned()
        .ok_or_else(|| "ICON_TIDAK_ADA".to_string())?;
    let state = app.state::<Arc<AppState>>().inner().clone();
    let language = lock_or_recover(&state.settings).ui_language.clone();
    let menu = tray_menu(app, &language, state.native_lang())?;
    TrayIconBuilder::with_id("sela-tray")
        .icon(icon)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => show_main(app),
            "toggle" => {
                let st = app.state::<Arc<AppState>>().inner().clone();
                let handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    if let Err(err) = toggle_impl(&st, &handle).await {
                        tracing::warn!(%err, "toggle failed");
                        forward_event(&handle, &st, UiEvent::Error { code: err });
                    }
                });
            }
            "quit" => {
                let st = app.state::<Arc<AppState>>().inner().clone();
                shutdown_now(&st);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        })
        .build(app)
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let filter = std::env::var("RUST_LOG")
        .unwrap_or_else(|_| "sela_desktop=info,sela_connector=info".into());
    // Third-party transport crates must never log at trace: tungstenite's
    // handshake trace prints the full request line, and the Gemini Live URL
    // carries the API key as `?key=` (the only documented Live WS auth).
    let filter = format!("{filter},tungstenite=warn,tokio_tungstenite=warn");
    let _ = tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::new(filter))
        .with_target(false)
        .try_init();

    // Registration happens in setup(), not in the plugin builder: a shortcut
    // already owned by another app must not make Builder::build fail (the app
    // would exit at launch).
    let shortcut = tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                let st = app.state::<Arc<AppState>>().inner().clone();
                let handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    if let Err(err) = toggle_impl(&st, &handle).await {
                        tracing::warn!(%err, "shortcut toggle failed");
                        forward_event(&handle, &st, UiEvent::Error { code: err });
                    }
                });
            }
        })
        .build();

    let app = match tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            // Second launch: bring the existing window forward. On macOS unhide
            // the app first (show_main does), then focus on the main thread in
            // a single ordered step.
            show_main(app);
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![]),
        ))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(shortcut)
        .setup(|app| {
            // Construct the state AFTER plugins initialize: the single-instance
            // plugin exits a second instance during plugin init, so it never
            // opens the live history.db or runs its startup session cleanup.
            let st = Arc::new(AppState::new());
            app.manage(st.clone());
            let handle = app.handle().clone();
            st.attach_app(handle.clone());
            if let Err(err) = setup_tray(&handle) {
                tracing::warn!(%err, "tray setup failed");
                // Startup notices are queued: the webview listener may not exist yet.
                st.push_notice("TRAY_GAGAL");
            }
            if let Err(err) = {
                use tauri_plugin_global_shortcut::GlobalShortcutExt;
                handle.global_shortcut().register("Alt+Shift+S")
            } {
                tracing::warn!(%err, "global shortcut unavailable");
            }
            if let Err((err, wanted)) = state::reconcile_autostart(&handle) {
                tracing::warn!(%err, wanted, "autostart reconcile failed");
                st.push_notice("AUTOSTART_SYNC_GAGAL");
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let st = window.app_handle().state::<Arc<AppState>>().inner().clone();
                let minimize = lock_or_recover(&st.settings).minimize_to_tray;
                if minimize {
                    api.prevent_close();
                    let _ = window.hide();
                } else {
                    shutdown_now(&st);
                    window.app_handle().exit(0);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_status,
            commands::start_connector,
            commands::stop_connector,
            commands::add_keys,
            commands::remove_key,
            commands::save_settings_cmd,
            commands::reset_stats,
            commands::window_action,
            commands::open_url,
            commands::extension_status,
            commands::set_native_language,
            commands::history_list,
            commands::usage_list,
            commands::export_data,
            commands::clear_data,
            commands::metrics_list,
            commands::add_provider,
            commands::update_provider,
            commands::remove_provider,
            commands::toggle_model,
            commands::add_provider_model,
            commands::remove_provider_model,
            commands::probe_provider,
            commands::probe_provider_model,
            commands::remove_provider_key,
            commands::add_provider_keys,
        ])
        .build(tauri::generate_context!())
    {
        Ok(app) => app,
        Err(err) => {
            tracing::error!(%err, "failed to build Sela");
            return;
        }
    };

    app.run(|app_handle, event| match event {
        RunEvent::Exit => {
            let st = app_handle.state::<Arc<AppState>>().inner().clone();
            shutdown_now(&st);
        }
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => show_main(app_handle),
        _ => {}
    });
}
