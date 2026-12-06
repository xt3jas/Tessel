use std::sync::Arc;

use crate::secrets::{compute_secrets_status, SecretKey, SecretsStatus};
use crate::AppState;

use super::login_window::{close_x_login_webview, open_x_login_webview};
use super::source::{sync_source_into_db, SyncOptions, SyncSummary};
use super::x_session::XSessionSource;

#[tauri::command]
pub fn open_x_login_window(app: tauri::AppHandle) -> Result<(), String> {
    open_x_login_webview(&app)
}

#[tauri::command]
pub fn close_x_login_window(app: tauri::AppHandle) -> Result<(), String> {
    close_x_login_webview(&app)
}

#[tauri::command]
pub fn save_x_session_cookies(
    state: tauri::State<'_, AppState>,
    auth_token: String,
    ct0: String,
) -> Result<SecretsStatus, String> {
    state
        .secrets
        .set(&SecretKey::XSessionAuthToken, &auth_token)?;
    state.secrets.set(&SecretKey::XSessionCt0, &ct0)?;
    compute_secrets_status(state.secrets.as_ref()).map_err(String::from)
}

#[tauri::command]
pub async fn sync_x_bookmarks_now(
    state: tauri::State<'_, AppState>,
    max_pages: Option<usize>,
) -> Result<SyncSummary, String> {
    let known_external_ids = state.db.list_known_external_ids().map_err(String::from)?;
    let source = XSessionSource::new(Arc::clone(&state.secrets));
    let options = SyncOptions {
        max_pages: max_pages.unwrap_or(10).clamp(1, 50),
        page_size: 20,
        known_external_ids,
    };

    sync_source_into_db(&source, state.db.as_ref(), options)
        .await
        .map_err(String::from)
}
