use std::sync::Arc;

use serde::{Deserialize, Serialize};

pub mod secrets;
pub mod tray;

use secrets::{OsKeychainStore, SecretStore};

/// Shared application state managed by Tauri across all IPC handlers.
pub struct AppState {
    pub secrets: Arc<dyn SecretStore>,
}

impl AppState {
    pub fn new(secrets: Arc<dyn SecretStore>) -> Self {
        Self { secrets }
    }
}

/// Basic runtime metadata exposed to the frontend shell.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub platform: String,
    pub arch: String,
}

mod commands {
    use super::AppInfo;

    #[tauri::command]
    pub fn get_app_info() -> AppInfo {
        AppInfo {
            name: "Tessel".to_string(),
            version: env!("CARGO_PKG_VERSION").to_string(),
            platform: std::env::consts::OS.to_string(),
            arch: std::env::consts::ARCH.to_string(),
        }
    }
}

pub use commands::get_app_info;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let state = AppState::new(Arc::new(OsKeychainStore::new()));

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(state)
        .setup(|app| {
            tray::setup_tray(app)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_info,
            secrets::keychain::set_ai_api_key,
            secrets::keychain::delete_ai_api_key,
            secrets::keychain::get_secrets_status,
            secrets::keychain::clear_x_session,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Tessel desktop application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn get_app_info_returns_tessel_metadata() {
        let info = get_app_info();
        assert_eq!(info.name, "Tessel");
        assert!(!info.version.is_empty());
        assert!(!info.platform.is_empty());
        assert!(!info.arch.is_empty());
    }
}
