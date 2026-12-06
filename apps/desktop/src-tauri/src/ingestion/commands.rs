use std::path::PathBuf;
use std::sync::Arc;

use crate::db::BookmarkRecord;
use crate::secrets::{compute_secrets_status, SecretKey, SecretsStatus};
use crate::AppState;

use super::json_import::{
    import_bookmarks_from_file, import_bookmarks_from_str, JsonImportReport,
};
use super::login_window::{close_x_login_webview, open_x_login_webview};
use super::paste_url::fetch_and_store_pasted_url;
use super::scheduler::{SchedulerConfig, SchedulerStatus};
use super::source::SyncSummary;
use super::x_api_v2::{create_pkce_challenge, exchange_pkce_code, PkceChallenge, XApiV2Source};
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
    let source = XSessionSource::new(Arc::clone(&state.secrets));
    state
        .scheduler
        .run_sync_with_source(&source, state.db.as_ref(), max_pages.unwrap_or(10))
        .await
        .map_err(String::from)
}

#[tauri::command]
pub async fn paste_x_url_bookmark(
    state: tauri::State<'_, AppState>,
    url_or_id: String,
) -> Result<BookmarkRecord, String> {
    fetch_and_store_pasted_url(&url_or_id, state.secrets.as_ref(), state.db.as_ref())
        .await
        .map_err(String::from)
}

#[tauri::command]
pub fn import_bookmarks_json(
    state: tauri::State<'_, AppState>,
    raw_json: String,
) -> Result<JsonImportReport, String> {
    import_bookmarks_from_str(&raw_json, state.db.as_ref()).map_err(String::from)
}

#[tauri::command]
pub fn import_bookmarks_file(
    state: tauri::State<'_, AppState>,
    file_path: String,
) -> Result<JsonImportReport, String> {
    import_bookmarks_from_file(&PathBuf::from(file_path), state.db.as_ref()).map_err(String::from)
}

#[tauri::command]
pub fn start_x_api_pkce_auth(
    client_id: String,
    redirect_uri: String,
    scopes: Option<Vec<String>>,
) -> Result<PkceChallenge, String> {
    let scope_refs: Option<Vec<&str>> = scopes
        .as_ref()
        .map(|items| items.iter().map(String::as_str).collect());
    create_pkce_challenge(&client_id, &redirect_uri, scope_refs.as_deref()).map_err(String::from)
}

#[tauri::command]
pub async fn complete_x_api_pkce_auth(
    state: tauri::State<'_, AppState>,
    client_id: String,
    redirect_uri: String,
    code: String,
    code_verifier: String,
) -> Result<SecretsStatus, String> {
    let client = reqwest::Client::builder()
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());
    let token = exchange_pkce_code(&client, &client_id, &redirect_uri, &code, &code_verifier)
        .await
        .map_err(String::from)?;

    state
        .secrets
        .set(&SecretKey::XApiAccessToken, &token.access_token)?;
    if let Some(refresh) = token.refresh_token.as_deref() {
        if !refresh.trim().is_empty() {
            state.secrets.set(&SecretKey::XApiRefreshToken, refresh)?;
        }
    }

    compute_secrets_status(state.secrets.as_ref()).map_err(String::from)
}

#[tauri::command]
pub fn save_x_api_tokens(
    state: tauri::State<'_, AppState>,
    access_token: String,
    refresh_token: Option<String>,
) -> Result<SecretsStatus, String> {
    state
        .secrets
        .set(&SecretKey::XApiAccessToken, &access_token)?;
    if let Some(refresh) = refresh_token.as_deref() {
        if !refresh.trim().is_empty() {
            state.secrets.set(&SecretKey::XApiRefreshToken, refresh)?;
        }
    }
    compute_secrets_status(state.secrets.as_ref()).map_err(String::from)
}

#[tauri::command]
pub fn clear_x_api_tokens(state: tauri::State<'_, AppState>) -> Result<SecretsStatus, String> {
    state.secrets.delete(&SecretKey::XApiAccessToken)?;
    state.secrets.delete(&SecretKey::XApiRefreshToken)?;
    compute_secrets_status(state.secrets.as_ref()).map_err(String::from)
}

#[tauri::command]
pub async fn sync_x_api_v2_bookmarks_now(
    state: tauri::State<'_, AppState>,
    max_pages: Option<usize>,
) -> Result<SyncSummary, String> {
    let source = XApiV2Source::new(Arc::clone(&state.secrets));
    state
        .scheduler
        .run_sync_with_source(&source, state.db.as_ref(), max_pages.unwrap_or(10))
        .await
        .map_err(String::from)
}

#[tauri::command]
pub fn get_sync_scheduler_status(
    state: tauri::State<'_, AppState>,
) -> Result<SchedulerStatus, String> {
    Ok(state.scheduler.status())
}

#[tauri::command]
pub fn configure_sync_scheduler(
    state: tauri::State<'_, AppState>,
    config: SchedulerConfig,
) -> Result<SchedulerStatus, String> {
    state
        .scheduler
        .configure(state.db.as_ref(), config)
        .map_err(String::from)
}

#[tauri::command]
pub async fn trigger_background_sync_now(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    max_pages: Option<usize>,
) -> Result<SyncSummary, String> {
    state
        .scheduler
        .run_configured_sync(
            Arc::clone(&state.secrets),
            Arc::clone(&state.db),
            Some(&app),
            max_pages.unwrap_or(10),
        )
        .await
        .map_err(String::from)
}
