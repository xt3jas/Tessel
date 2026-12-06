use crate::AppState;

use super::models::{
    BookmarkRecord, CollectionRecord, HighlightRecord, LibrarySnapshot, SearchQueryInput,
    SearchResultRecord, SmartRuleRecord, TagRecord, TopicRecord,
};

#[tauri::command]
pub fn db_get_library_snapshot(state: tauri::State<'_, AppState>) -> Result<LibrarySnapshot, String> {
    state.db.get_library_snapshot().map_err(String::from)
}

#[tauri::command]
pub fn db_upsert_bookmarks_batch(
    state: tauri::State<'_, AppState>,
    bookmarks: Vec<BookmarkRecord>,
) -> Result<usize, String> {
    state
        .db
        .upsert_bookmarks_batch(&bookmarks)
        .map_err(String::from)
}

#[tauri::command]
pub fn db_upsert_bookmark(
    state: tauri::State<'_, AppState>,
    bookmark: BookmarkRecord,
) -> Result<(), String> {
    state.db.upsert_bookmark(&bookmark).map_err(String::from)
}

#[tauri::command]
pub fn db_soft_delete_bookmark(
    state: tauri::State<'_, AppState>,
    id: String,
    deleted_at: String,
) -> Result<bool, String> {
    state
        .db
        .soft_delete_bookmark(&id, &deleted_at)
        .map_err(String::from)
}

#[tauri::command]
pub fn db_search_bookmarks(
    state: tauri::State<'_, AppState>,
    query: SearchQueryInput,
    query_vector: Option<Vec<f32>>,
) -> Result<Vec<SearchResultRecord>, String> {
    state
        .db
        .search_bookmarks(&query, query_vector.as_deref())
        .map_err(String::from)
}

#[tauri::command]
pub fn db_upsert_topic(
    state: tauri::State<'_, AppState>,
    topic: TopicRecord,
) -> Result<(), String> {
    state.db.upsert_topic(&topic).map_err(String::from)
}

#[tauri::command]
pub fn db_upsert_tag(state: tauri::State<'_, AppState>, tag: TagRecord) -> Result<(), String> {
    state.db.upsert_tag(&tag).map_err(String::from)
}

#[tauri::command]
pub fn db_upsert_collection(
    state: tauri::State<'_, AppState>,
    collection: CollectionRecord,
) -> Result<(), String> {
    state
        .db
        .upsert_collection(&collection)
        .map_err(String::from)
}

#[tauri::command]
pub fn db_upsert_highlight(
    state: tauri::State<'_, AppState>,
    highlight: HighlightRecord,
) -> Result<(), String> {
    state.db.upsert_highlight(&highlight).map_err(String::from)
}

#[tauri::command]
pub fn db_soft_delete_highlight(
    state: tauri::State<'_, AppState>,
    id: String,
    deleted_at: String,
) -> Result<bool, String> {
    state
        .db
        .soft_delete_highlight(&id, &deleted_at)
        .map_err(String::from)
}

#[tauri::command]
pub fn db_upsert_smart_rule(
    state: tauri::State<'_, AppState>,
    rule: SmartRuleRecord,
) -> Result<(), String> {
    state.db.upsert_smart_rule(&rule).map_err(String::from)
}

#[tauri::command]
pub fn db_upsert_embedding(
    state: tauri::State<'_, AppState>,
    bookmark_id: String,
    model_id: String,
    vector: Vec<f32>,
    updated_at: String,
) -> Result<(), String> {
    state
        .db
        .upsert_embedding(&bookmark_id, &model_id, &vector, &updated_at)
        .map_err(String::from)
}

#[tauri::command]
pub fn db_get_setting(
    state: tauri::State<'_, AppState>,
    key: String,
) -> Result<Option<serde_json::Value>, String> {
    state.db.get_setting(&key).map_err(String::from)
}

#[tauri::command]
pub fn db_set_setting(
    state: tauri::State<'_, AppState>,
    key: String,
    value: serde_json::Value,
    updated_at: String,
) -> Result<(), String> {
    state
        .db
        .set_setting(&key, &value, &updated_at)
        .map_err(String::from)
}

#[tauri::command]
pub fn db_save_identity_pack(
    state: tauri::State<'_, AppState>,
    id: String,
    pack: serde_json::Value,
    updated_at: String,
) -> Result<(), String> {
    state
        .db
        .save_identity_pack(&id, &pack, &updated_at)
        .map_err(String::from)
}

#[tauri::command]
pub fn db_list_identity_packs(
    state: tauri::State<'_, AppState>,
) -> Result<Vec<serde_json::Value>, String> {
    state.db.list_identity_packs().map_err(String::from)
}
