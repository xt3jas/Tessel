use std::collections::HashSet;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::db::models::now_iso_utc;
use crate::db::{BookmarkRecord, Database, DbError};

#[derive(Debug, Error)]
pub enum IngestionError {
    #[error("missing credentials: {0}")]
    MissingCredentials(String),
    #[error("X session expired or unauthorized; please sign in again")]
    AuthExpired,
    #[error("rate limited by X API (retry after {retry_after_secs:?}s)")]
    RateLimited { retry_after_secs: Option<u64> },
    #[error("network error: {0}")]
    Network(String),
    #[error("failed to parse source payload: {0}")]
    Parse(String),
    #[error("could not resolve X GraphQL query ID: {0}")]
    QueryIdUnavailable(String),
    #[error("database error: {0}")]
    Database(#[from] DbError),
    #[error("unsupported operation: {0}")]
    Unsupported(String),
}

impl From<IngestionError> for String {
    fn from(err: IngestionError) -> Self {
        err.to_string()
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct SyncPage {
    pub bookmarks: Vec<BookmarkRecord>,
    pub next_cursor: Option<String>,
}

#[derive(Debug, Clone)]
pub struct SyncOptions {
    pub max_pages: usize,
    pub page_size: usize,
    pub known_external_ids: HashSet<String>,
}

impl Default for SyncOptions {
    fn default() -> Self {
        Self {
            max_pages: 10,
            page_size: 20,
            known_external_ids: HashSet::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncSummary {
    pub source: String,
    pub fetched: usize,
    pub inserted_or_updated: usize,
    pub pages_fetched: usize,
    pub reached_known_boundary: bool,
    pub synced_at: String,
}

/// Pluggable ingestion contract implemented by X Session GraphQL, Official X API v2, and importers.
#[async_trait]
pub trait BookmarkSource: Send + Sync {
    fn source_id(&self) -> &'static str;

    async fn fetch_page(
        &self,
        cursor: Option<&str>,
        page_size: usize,
    ) -> Result<SyncPage, IngestionError>;
}

/// Incrementally syncs pages from `source` into `db`, stopping cleanly when hitting
/// known `external_id`s, `max_pages`, or repeated pagination cursors.
pub async fn sync_source_into_db(
    source: &dyn BookmarkSource,
    db: &Database,
    options: SyncOptions,
) -> Result<SyncSummary, IngestionError> {
    let mut cursor: Option<String> = None;
    let mut seen_cursors: HashSet<String> = HashSet::new();
    let mut fetched = 0_usize;
    let mut inserted_or_updated = 0_usize;
    let mut pages_fetched = 0_usize;
    let mut reached_known_boundary = false;

    for _ in 0..options.max_pages {
        let page = source.fetch_page(cursor.as_deref(), options.page_size).await?;
        pages_fetched += 1;
        fetched += page.bookmarks.len();

        let hit_known = !options.known_external_ids.is_empty()
            && page
                .bookmarks
                .iter()
                .any(|bm| options.known_external_ids.contains(&bm.external_id));

        if hit_known {
            let new_on_page: Vec<BookmarkRecord> = page
                .bookmarks
                .into_iter()
                .filter(|bm| !options.known_external_ids.contains(&bm.external_id))
                .collect();

            if !new_on_page.is_empty() {
                inserted_or_updated += db.upsert_bookmarks_batch(&new_on_page)?;
            }
            reached_known_boundary = true;
            break;
        }

        if !page.bookmarks.is_empty() {
            inserted_or_updated += db.upsert_bookmarks_batch(&page.bookmarks)?;
        }

        match page.next_cursor {
            Some(next) if !next.is_empty() && seen_cursors.insert(next.clone()) => {
                cursor = Some(next);
            }
            _ => break,
        }
    }

    Ok(SyncSummary {
        source: source.source_id().to_string(),
        fetched,
        inserted_or_updated,
        pages_fetched,
        reached_known_boundary,
        synced_at: now_iso_utc(),
    })
}
