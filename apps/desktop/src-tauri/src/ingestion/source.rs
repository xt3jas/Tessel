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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::models::new_uuid_v7;
    use serde_json::json;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct MockSource {
        pages: Vec<SyncPage>,
        calls: AtomicUsize,
    }

    #[async_trait]
    impl BookmarkSource for MockSource {
        fn source_id(&self) -> &'static str {
            "mock_x"
        }

        async fn fetch_page(
            &self,
            cursor: Option<&str>,
            _page_size: usize,
        ) -> Result<SyncPage, IngestionError> {
            self.calls.fetch_add(1, Ordering::SeqCst);
            let idx = match cursor {
                None => 0,
                Some("cursor-1") => 1,
                Some("cursor-loop") => 2,
                _ => 99,
            };
            Ok(self
                .pages
                .get(idx)
                .cloned()
                .unwrap_or(SyncPage {
                    bookmarks: vec![],
                    next_cursor: None,
                }))
        }
    }

    fn mock_bm(ext_id: &str) -> BookmarkRecord {
        let now = "2026-12-06T08:00:00Z".to_string();
        BookmarkRecord {
            id: new_uuid_v7(),
            external_id: ext_id.to_string(),
            url: format!("https://x.com/xt3jas/status/{ext_id}"),
            author_name: "Tejas".to_string(),
            author_handle: "xt3jas".to_string(),
            author_avatar_url: None,
            text: format!("Bookmark {ext_id}"),
            summary: None,
            content_type: "tweet".to_string(),
            media: json!([]),
            links: json!([]),
            quote: None,
            thread_tweets: json!([]),
            topic_id: None,
            tag_ids: vec![],
            collection_ids: vec![],
            read_state: "inbox".to_string(),
            is_pinned: false,
            source: "x_session".to_string(),
            bookmarked_at: now.clone(),
            tweet_created_at: Some(now.clone()),
            like_count: Some(1),
            repost_count: Some(0),
            reply_count: Some(0),
            view_count: Some(10),
            created_at: now.clone(),
            updated_at: now,
            deleted_at: None,
        }
    }

    #[tokio::test]
    async fn sync_source_handles_multipage_backfill_incremental_boundary_and_loop_guard() {
        let db = Database::open_in_memory().unwrap();

        let backfill_source = MockSource {
            calls: AtomicUsize::new(0),
            pages: vec![
                SyncPage {
                    bookmarks: vec![mock_bm("300"), mock_bm("299")],
                    next_cursor: Some("cursor-1".to_string()),
                },
                SyncPage {
                    bookmarks: vec![mock_bm("298")],
                    next_cursor: None,
                },
            ],
        };

        let summary = sync_source_into_db(&backfill_source, &db, SyncOptions::default())
            .await
            .unwrap();
        assert_eq!(summary.source, "mock_x");
        assert_eq!(summary.pages_fetched, 2);
        assert_eq!(summary.inserted_or_updated, 3);
        assert!(!summary.reached_known_boundary);

        let known = db.list_known_external_ids().unwrap();
        assert_eq!(known.len(), 3);

        // Second sync sees newer item "301" + known item "300" on page 1 -> stops before page 2
        let incremental_source = MockSource {
            calls: AtomicUsize::new(0),
            pages: vec![
                SyncPage {
                    bookmarks: vec![mock_bm("301"), mock_bm("300")],
                    next_cursor: Some("cursor-1".to_string()),
                },
                SyncPage {
                    bookmarks: vec![mock_bm("299")],
                    next_cursor: None,
                },
            ],
        };

        let inc_summary = sync_source_into_db(
            &incremental_source,
            &db,
            SyncOptions {
                known_external_ids: known,
                ..Default::default()
            },
        )
        .await
        .unwrap();
        assert!(inc_summary.reached_known_boundary);
        assert_eq!(inc_summary.pages_fetched, 1);
        assert_eq!(inc_summary.inserted_or_updated, 1);
        assert_eq!(incremental_source.calls.load(Ordering::SeqCst), 1);

        // Loop protection: repeating cursor must stop after 2 pages
        let loop_source = MockSource {
            calls: AtomicUsize::new(0),
            pages: vec![
                SyncPage {
                    bookmarks: vec![mock_bm("401")],
                    next_cursor: Some("cursor-loop".to_string()),
                },
                SyncPage {
                    bookmarks: vec![mock_bm("402")],
                    next_cursor: Some("cursor-loop".to_string()),
                },
                SyncPage {
                    bookmarks: vec![mock_bm("403")],
                    next_cursor: Some("cursor-loop".to_string()),
                },
            ],
        };
        let loop_summary = sync_source_into_db(
            &loop_source,
            &db,
            SyncOptions {
                max_pages: 10,
                ..Default::default()
            },
        )
        .await
        .unwrap();
        assert_eq!(loop_summary.pages_fetched, 2);
    }
}
