use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};

/// Event emitted to the frontend when the user triggers sync from the menu bar tray.
pub const TRAY_EVENT_SYNC_REQUESTED: &str = "tessel://tray-sync-requested";

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Configures the native menu bar / system tray icon and menu actions.
pub fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(app, "show", "Show Tessel", true, None::<&str>)?;
    let sync_item = MenuItem::with_id(app, "sync", "Sync Bookmarks Now", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit Tessel", true, None::<&str>)?;

    let menu = Menu::with_items(app, &[&show_item, &sync_item, &separator, &quit_item])?;

    let mut builder = TrayIconBuilder::with_id("tessel-tray")
        .menu(&menu)
        .tooltip("Tessel — Local X Bookmarks")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main_window(app),
            "sync" => {
                let _ = app.emit(TRAY_EVENT_SYNC_REQUESTED, ());
                if let Some(state) = app.try_state::<crate::AppState>() {
                    state.scheduler.request_immediate_sync();
                }
            }
            "quit" => {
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
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    builder.build(app)?;
    Ok(())
}
