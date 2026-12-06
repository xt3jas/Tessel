use crate::db::ArticleCacheRecord;
use crate::AppState;

use super::unfurl::unfurl_article_for_bookmark;

#[tauri::command]
pub fn reader_get_cached_article(
    state: tauri::State<'_, AppState>,
    bookmark_id: String,
) -> Result<Option<ArticleCacheRecord>, String> {
    state.db.get_article_cache(&bookmark_id).map_err(String::from)
}

#[tauri::command]
pub async fn reader_unfurl_article(
    state: tauri::State<'_, AppState>,
    bookmark_id: String,
    url: String,
    force_refresh: Option<bool>,
) -> Result<ArticleCacheRecord, String> {
    unfurl_article_for_bookmark(
        state.db.as_ref(),
        &bookmark_id,
        &url,
        force_refresh.unwrap_or(false),
    )
    .await
    .map_err(String::from)
}
