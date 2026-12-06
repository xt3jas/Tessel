use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Generates a time-ordered UUIDv7 string for E2EE-sync-ready local records.
pub fn new_uuid_v7() -> String {
    uuid::Uuid::now_v7().to_string()
}

/// Returns the current UTC timestamp formatted as RFC 3339 / ISO-8601 (`...Z`).
pub fn now_iso_utc() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

#[derive(Debug, Error)]
pub enum DbError {
    #[error("SQLite error: {0}")]
    Sql(#[from] rusqlite::Error),
    #[error("JSON serialization error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("database lock poisoned")]
    LockPoisoned,
    #[error("invalid query or record: {0}")]
    InvalidInput(String),
}

impl From<DbError> for String {
    fn from(err: DbError) -> Self {
        err.to_string()
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookmarkRecord {
    pub id: String,
    pub external_id: String,
    pub url: String,
    pub author_name: String,
    pub author_handle: String,
    #[serde(default)]
    pub author_avatar_url: Option<String>,
    pub text: String,
    #[serde(default)]
    pub summary: Option<String>,
    #[serde(default = "default_content_type")]
    pub content_type: String,
    #[serde(default = "default_json_array")]
    pub media: serde_json::Value,
    #[serde(default = "default_json_array")]
    pub links: serde_json::Value,
    #[serde(default)]
    pub quote: Option<serde_json::Value>,
    #[serde(default = "default_json_array")]
    pub thread_tweets: serde_json::Value,
    #[serde(default)]
    pub topic_id: Option<String>,
    #[serde(default)]
    pub tag_ids: Vec<String>,
    #[serde(default)]
    pub collection_ids: Vec<String>,
    #[serde(default = "default_read_state")]
    pub read_state: String,
    #[serde(default)]
    pub is_pinned: bool,
    pub source: String,
    pub bookmarked_at: String,
    #[serde(default)]
    pub tweet_created_at: Option<String>,
    #[serde(default)]
    pub like_count: Option<i64>,
    #[serde(default)]
    pub repost_count: Option<i64>,
    #[serde(default)]
    pub reply_count: Option<i64>,
    #[serde(default)]
    pub view_count: Option<i64>,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub deleted_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TopicRecord {
    pub id: String,
    pub name: String,
    pub slug: String,
    #[serde(default)]
    pub description: Option<String>,
    pub color: String,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default)]
    pub is_system: bool,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub deleted_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagRecord {
    pub id: String,
    pub name: String,
    pub slug: String,
    #[serde(default)]
    pub color: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub deleted_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionRecord {
    pub id: String,
    pub name: String,
    pub slug: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub parent_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub deleted_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HighlightRecord {
    pub id: String,
    pub bookmark_id: String,
    pub selected_text: String,
    #[serde(default)]
    pub note: Option<String>,
    #[serde(default = "default_highlight_color")]
    pub color: String,
    #[serde(default = "default_highlight_scope")]
    pub source_scope: String,
    #[serde(default)]
    pub start_offset: Option<i64>,
    #[serde(default)]
    pub end_offset: Option<i64>,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub deleted_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartRuleRecord {
    pub id: String,
    pub name: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_priority")]
    pub priority: i64,
    #[serde(default = "default_match_mode")]
    pub match_mode: String,
    pub conditions: serde_json::Value,
    pub actions: serde_json::Value,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub deleted_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SearchQueryInput {
    #[serde(default)]
    pub text: String,
    #[serde(default = "default_search_mode")]
    pub mode: String,
    #[serde(default)]
    pub topic_ids: Option<Vec<String>>,
    #[serde(default)]
    pub tag_ids: Option<Vec<String>>,
    #[serde(default)]
    pub collection_ids: Option<Vec<String>>,
    #[serde(default)]
    pub content_types: Option<Vec<String>>,
    #[serde(default)]
    pub read_states: Option<Vec<String>>,
    #[serde(default)]
    pub pinned_only: Option<bool>,
    #[serde(default = "default_search_limit")]
    pub limit: usize,
    #[serde(default)]
    pub offset: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResultRecord {
    pub bookmark_id: String,
    pub score: f64,
    pub matched_by: String,
    #[serde(default)]
    pub snippet: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArticleCacheRecord {
    pub bookmark_id: String,
    pub url: String,
    pub title: String,
    #[serde(default)]
    pub byline: Option<String>,
    #[serde(default)]
    pub site_name: Option<String>,
    #[serde(default)]
    pub hero_image_url: Option<String>,
    pub markdown_content: String,
    pub reading_time_min: i64,
    pub fetched_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibrarySnapshot {
    pub topics: Vec<TopicRecord>,
    pub tags: Vec<TagRecord>,
    pub collections: Vec<CollectionRecord>,
    pub bookmarks: Vec<BookmarkRecord>,
    pub highlights: Vec<HighlightRecord>,
    pub smart_rules: Vec<SmartRuleRecord>,
    pub identity_packs: Vec<serde_json::Value>,
}

fn default_content_type() -> String {
    "tweet".to_string()
}

fn default_read_state() -> String {
    "inbox".to_string()
}

fn default_json_array() -> serde_json::Value {
    serde_json::Value::Array(Vec::new())
}

fn default_highlight_color() -> String {
    "yellow".to_string()
}

fn default_highlight_scope() -> String {
    "tweet".to_string()
}

fn default_true() -> bool {
    true
}

fn default_priority() -> i64 {
    100
}

fn default_match_mode() -> String {
    "all".to_string()
}

fn default_search_mode() -> String {
    "hybrid".to_string()
}

fn default_search_limit() -> usize {
    50
}
