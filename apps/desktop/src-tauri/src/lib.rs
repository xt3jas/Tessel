use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::Manager;

pub mod db;
pub mod ingestion;
pub mod obsidian;
pub mod reader;
pub mod secrets;
pub mod tray;

use db::Database;
use ingestion::SyncScheduler;
use secrets::{OsKeychainStore, SecretStore};

/// Shared application state managed by Tauri across all IPC handlers.
pub struct AppState {
    pub secrets: Arc<dyn SecretStore>,
    pub db: Arc<Database>,
    pub scheduler: Arc<SyncScheduler>,
}

impl AppState {
    pub fn new(
        secrets: Arc<dyn SecretStore>,
        db: Arc<Database>,
        scheduler: Arc<SyncScheduler>,
    ) -> Self {
        Self {
            secrets,
            db,
            scheduler,
        }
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
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let app_data_dir = app.path().app_data_dir()?;
            let db_path = app_data_dir.join("tessel.db");
            let db = Arc::new(
                Database::open_file(&db_path)
                    .map_err(|err| std::io::Error::new(std::io::ErrorKind::Other, err.to_string()))?,
            );
            let secrets: Arc<dyn SecretStore> = Arc::new(OsKeychainStore::new());
            let scheduler = Arc::new(SyncScheduler::from_db(&db));

            app.manage(AppState::new(
                Arc::clone(&secrets),
                Arc::clone(&db),
                Arc::clone(&scheduler),
            ));
            tray::setup_tray(app)?;
            SyncScheduler::spawn_background_loop(scheduler, secrets, db, app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_info,
            secrets::keychain::set_ai_api_key,
            secrets::keychain::delete_ai_api_key,
            secrets::keychain::get_secrets_status,
            secrets::keychain::clear_x_session,
            db::commands::db_get_library_snapshot,
            db::commands::db_upsert_bookmarks_batch,
            db::commands::db_upsert_bookmark,
            db::commands::db_soft_delete_bookmark,
            db::commands::db_search_bookmarks,
            db::commands::db_upsert_topic,
            db::commands::db_upsert_tag,
            db::commands::db_upsert_collection,
            db::commands::db_upsert_highlight,
            db::commands::db_soft_delete_highlight,
            db::commands::db_upsert_smart_rule,
            db::commands::db_upsert_embedding,
            db::commands::db_get_setting,
            db::commands::db_set_setting,
            db::commands::db_save_identity_pack,
            db::commands::db_list_identity_packs,
            ingestion::commands::open_x_login_window,
            ingestion::commands::close_x_login_window,
            ingestion::commands::save_x_session_cookies,
            ingestion::commands::sync_x_bookmarks_now,
            ingestion::commands::paste_x_url_bookmark,
            ingestion::commands::import_bookmarks_json,
            ingestion::commands::import_bookmarks_file,
            ingestion::commands::start_x_api_pkce_auth,
            ingestion::commands::complete_x_api_pkce_auth,
            ingestion::commands::save_x_api_tokens,
            ingestion::commands::clear_x_api_tokens,
            ingestion::commands::sync_x_api_v2_bookmarks_now,
            ingestion::commands::get_sync_scheduler_status,
            ingestion::commands::configure_sync_scheduler,
            ingestion::commands::trigger_background_sync_now,
            reader::commands::reader_get_cached_article,
            reader::commands::reader_unfurl_article,
            obsidian::commands::obsidian_inspect_vault,
            obsidian::commands::obsidian_mirror_files,
            obsidian::commands::export_write_text_file,
            obsidian::commands::export_read_text_file,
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
