use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Mutex;

use rusqlite::types::Value;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension};

use super::models::{
    ArticleCacheRecord, BookmarkRecord, CollectionRecord, DbError, HighlightRecord,
    LibrarySnapshot, SearchQueryInput, SearchResultRecord, SmartRuleRecord, TagRecord, TopicRecord,
};
use super::search::{
    cosine_similarity, decode_f32_vec, encode_f32_vec, rrf_fuse, sanitize_fts5_query, FtsCandidate,
    SemanticCandidate,
};

const MIGRATIONS_SQL: &str = include_str!("migrations.sql");

/// Thread-safe local SQLite WAL store with E2EE-sync-ready tombstones, FTS5, and vector search.
pub struct Database {
    conn: Mutex<Connection>,
}

impl Database {
    /// Opens (or creates) a persistent SQLite database at `path` in WAL mode and runs migrations.
    pub fn open_file(path: &Path) -> Result<Self, DbError> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(path)?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA foreign_keys = ON;
             PRAGMA busy_timeout = 5000;",
        )?;
        conn.execute_batch(MIGRATIONS_SQL)?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    /// Opens an ephemeral in-memory SQLite database (used for unit tests and headless CI).
    pub fn open_in_memory() -> Result<Self, DbError> {
        let conn = Connection::open_in_memory()?;
        conn.execute_batch("PRAGMA foreign_keys = ON;")?;
        conn.execute_batch(MIGRATIONS_SQL)?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    fn lock(&self) -> Result<std::sync::MutexGuard<'_, Connection>, DbError> {
        self.conn.lock().map_err(|_| DbError::LockPoisoned)
    }

    pub fn upsert_topic(&self, topic: &TopicRecord) -> Result<(), DbError> {
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO topics (id, name, slug, description, color, icon, is_system, created_at, updated_at, deleted_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                slug = excluded.slug,
                description = excluded.description,
                color = excluded.color,
                icon = excluded.icon,
                is_system = excluded.is_system,
                updated_at = excluded.updated_at,
                deleted_at = excluded.deleted_at",
            params![
                topic.id,
                topic.name,
                topic.slug,
                topic.description,
                topic.color,
                topic.icon,
                if topic.is_system { 1_i64 } else { 0_i64 },
                topic.created_at,
                topic.updated_at,
                topic.deleted_at,
            ],
        )?;
        Ok(())
    }

    pub fn list_topics(&self) -> Result<Vec<TopicRecord>, DbError> {
        let conn = self.lock()?;
        let mut stmt = conn.prepare(
            "SELECT id, name, slug, description, color, icon, is_system, created_at, updated_at, deleted_at
             FROM topics
             WHERE deleted_at IS NULL
             ORDER BY is_system DESC, name ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(TopicRecord {
                id: row.get(0)?,
                name: row.get(1)?,
                slug: row.get(2)?,
                description: row.get(3)?,
                color: row.get(4)?,
                icon: row.get(5)?,
                is_system: row.get::<_, i64>(6)? != 0,
                created_at: row.get(7)?,
                updated_at: row.get(8)?,
                deleted_at: row.get(9)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(DbError::from)
    }

    pub fn upsert_tag(&self, tag: &TagRecord) -> Result<(), DbError> {
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO tags (id, name, slug, color, created_at, updated_at, deleted_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                slug = excluded.slug,
                color = excluded.color,
                updated_at = excluded.updated_at,
                deleted_at = excluded.deleted_at",
            params![
                tag.id,
                tag.name,
                tag.slug,
                tag.color,
                tag.created_at,
                tag.updated_at,
                tag.deleted_at,
            ],
        )?;
        Ok(())
    }

    pub fn list_tags(&self) -> Result<Vec<TagRecord>, DbError> {
        let conn = self.lock()?;
        let mut stmt = conn.prepare(
            "SELECT id, name, slug, color, created_at, updated_at, deleted_at
             FROM tags
             WHERE deleted_at IS NULL
             ORDER BY name ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(TagRecord {
                id: row.get(0)?,
                name: row.get(1)?,
                slug: row.get(2)?,
                color: row.get(3)?,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
                deleted_at: row.get(6)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(DbError::from)
    }

    pub fn upsert_collection(&self, collection: &CollectionRecord) -> Result<(), DbError> {
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO collections (id, name, slug, description, icon, color, parent_id, created_at, updated_at, deleted_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                slug = excluded.slug,
                description = excluded.description,
                icon = excluded.icon,
                color = excluded.color,
                parent_id = excluded.parent_id,
                updated_at = excluded.updated_at,
                deleted_at = excluded.deleted_at",
            params![
                collection.id,
                collection.name,
                collection.slug,
                collection.description,
                collection.icon,
                collection.color,
                collection.parent_id,
                collection.created_at,
                collection.updated_at,
                collection.deleted_at,
            ],
        )?;
        Ok(())
    }

    pub fn list_collections(&self) -> Result<Vec<CollectionRecord>, DbError> {
        let conn = self.lock()?;
        let mut stmt = conn.prepare(
            "SELECT id, name, slug, description, icon, color, parent_id, created_at, updated_at, deleted_at
             FROM collections
             WHERE deleted_at IS NULL
             ORDER BY name ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(CollectionRecord {
                id: row.get(0)?,
                name: row.get(1)?,
                slug: row.get(2)?,
                description: row.get(3)?,
                icon: row.get(4)?,
                color: row.get(5)?,
                parent_id: row.get(6)?,
                created_at: row.get(7)?,
                updated_at: row.get(8)?,
                deleted_at: row.get(9)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(DbError::from)
    }

    fn upsert_bookmark_tx(
        tx: &rusqlite::Transaction<'_>,
        bookmark: &BookmarkRecord,
    ) -> Result<(), DbError> {
        let media_json = serde_json::to_string(&bookmark.media)?;
        let links_json = serde_json::to_string(&bookmark.links)?;
        let quote_json = bookmark
            .quote
            .as_ref()
            .map(serde_json::to_string)
            .transpose()?;
        let thread_json = serde_json::to_string(&bookmark.thread_tweets)?;

        tx.execute(
            "INSERT INTO bookmarks (
                id, external_id, url, author_name, author_handle, author_avatar_url,
                text_content, summary, content_type, media_json, links_json, quote_json,
                thread_json, topic_id, read_state, is_pinned, source, bookmarked_at,
                tweet_created_at, like_count, repost_count, reply_count, view_count,
                created_at, updated_at, deleted_at
            )
            VALUES (
                ?1, ?2, ?3, ?4, ?5, ?6,
                ?7, ?8, ?9, ?10, ?11, ?12,
                ?13, ?14, ?15, ?16, ?17, ?18,
                ?19, ?20, ?21, ?22, ?23,
                ?24, ?25, ?26
            )
            ON CONFLICT(id) DO UPDATE SET
                external_id = excluded.external_id,
                url = excluded.url,
                author_name = excluded.author_name,
                author_handle = excluded.author_handle,
                author_avatar_url = excluded.author_avatar_url,
                text_content = excluded.text_content,
                summary = excluded.summary,
                content_type = excluded.content_type,
                media_json = excluded.media_json,
                links_json = excluded.links_json,
                quote_json = excluded.quote_json,
                thread_json = excluded.thread_json,
                topic_id = excluded.topic_id,
                read_state = excluded.read_state,
                is_pinned = excluded.is_pinned,
                source = excluded.source,
                bookmarked_at = excluded.bookmarked_at,
                tweet_created_at = excluded.tweet_created_at,
                like_count = excluded.like_count,
                repost_count = excluded.repost_count,
                reply_count = excluded.reply_count,
                view_count = excluded.view_count,
                updated_at = excluded.updated_at,
                deleted_at = excluded.deleted_at",
            params![
                bookmark.id,
                bookmark.external_id,
                bookmark.url,
                bookmark.author_name,
                bookmark.author_handle,
                bookmark.author_avatar_url,
                bookmark.text,
                bookmark.summary,
                bookmark.content_type,
                media_json,
                links_json,
                quote_json,
                thread_json,
                bookmark.topic_id,
                bookmark.read_state,
                if bookmark.is_pinned { 1_i64 } else { 0_i64 },
                bookmark.source,
                bookmark.bookmarked_at,
                bookmark.tweet_created_at,
                bookmark.like_count,
                bookmark.repost_count,
                bookmark.reply_count,
                bookmark.view_count,
                bookmark.created_at,
                bookmark.updated_at,
                bookmark.deleted_at,
            ],
        )?;

        tx.execute(
            "DELETE FROM bookmark_tags WHERE bookmark_id = ?1",
            params![bookmark.id],
        )?;
        for tag_id in &bookmark.tag_ids {
            tx.execute(
                "INSERT OR IGNORE INTO bookmark_tags (bookmark_id, tag_id) VALUES (?1, ?2)",
                params![bookmark.id, tag_id],
            )?;
        }

        tx.execute(
            "DELETE FROM collection_items WHERE bookmark_id = ?1",
            params![bookmark.id],
        )?;
        for collection_id in &bookmark.collection_ids {
            tx.execute(
                "INSERT OR IGNORE INTO collection_items (collection_id, bookmark_id, added_at)
                 VALUES (?1, ?2, ?3)",
                params![collection_id, bookmark.id, bookmark.updated_at],
            )?;
        }

        Ok(())
    }

    pub fn upsert_bookmark(&self, bookmark: &BookmarkRecord) -> Result<(), DbError> {
        let mut conn = self.lock()?;
        let tx = conn.transaction()?;
        Self::upsert_bookmark_tx(&tx, bookmark)?;
        tx.commit()?;
        Ok(())
    }

    pub fn upsert_bookmarks_batch(&self, bookmarks: &[BookmarkRecord]) -> Result<usize, DbError> {
        if bookmarks.is_empty() {
            return Ok(0);
        }
        let mut conn = self.lock()?;
        let tx = conn.transaction()?;
        for bookmark in bookmarks {
            Self::upsert_bookmark_tx(&tx, bookmark)?;
        }
        tx.commit()?;
        Ok(bookmarks.len())
    }

    fn load_bookmark_relations(
        conn: &Connection,
    ) -> Result<(HashMap<String, Vec<String>>, HashMap<String, Vec<String>>), DbError> {
        let mut tags_map: HashMap<String, Vec<String>> = HashMap::new();
        {
            let mut stmt = conn.prepare(
                "SELECT bookmark_id, tag_id FROM bookmark_tags ORDER BY tag_id ASC",
            )?;
            let rows = stmt.query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })?;
            for pair in rows {
                let (bookmark_id, tag_id) = pair?;
                tags_map.entry(bookmark_id).or_default().push(tag_id);
            }
        }

        let mut collections_map: HashMap<String, Vec<String>> = HashMap::new();
        {
            let mut stmt = conn.prepare(
                "SELECT bookmark_id, collection_id FROM collection_items ORDER BY collection_id ASC",
            )?;
            let rows = stmt.query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })?;
            for pair in rows {
                let (bookmark_id, collection_id) = pair?;
                collections_map
                    .entry(bookmark_id)
                    .or_default()
                    .push(collection_id);
            }
        }

        Ok((tags_map, collections_map))
    }

    fn map_bookmark_row(
        row: &rusqlite::Row<'_>,
        tags_map: &mut HashMap<String, Vec<String>>,
        collections_map: &mut HashMap<String, Vec<String>>,
    ) -> Result<BookmarkRecord, DbError> {
        let id: String = row.get(0)?;
        let media_json: String = row.get(9)?;
        let links_json: String = row.get(10)?;
        let quote_json: Option<String> = row.get(11)?;
        let thread_json: String = row.get(12)?;

        Ok(BookmarkRecord {
            tag_ids: tags_map.remove(&id).unwrap_or_default(),
            collection_ids: collections_map.remove(&id).unwrap_or_default(),
            id,
            external_id: row.get(1)?,
            url: row.get(2)?,
            author_name: row.get(3)?,
            author_handle: row.get(4)?,
            author_avatar_url: row.get(5)?,
            text: row.get(6)?,
            summary: row.get(7)?,
            content_type: row.get(8)?,
            media: serde_json::from_str(&media_json)?,
            links: serde_json::from_str(&links_json)?,
            quote: quote_json
                .as_deref()
                .map(serde_json::from_str)
                .transpose()?,
            thread_tweets: serde_json::from_str(&thread_json)?,
            topic_id: row.get(13)?,
            read_state: row.get(14)?,
            is_pinned: row.get::<_, i64>(15)? != 0,
            source: row.get(16)?,
            bookmarked_at: row.get(17)?,
            tweet_created_at: row.get(18)?,
            like_count: row.get(19)?,
            repost_count: row.get(20)?,
            reply_count: row.get(21)?,
            view_count: row.get(22)?,
            created_at: row.get(23)?,
            updated_at: row.get(24)?,
            deleted_at: row.get(25)?,
        })
    }

    pub fn get_bookmark(&self, id: &str) -> Result<Option<BookmarkRecord>, DbError> {
        let conn = self.lock()?;
        let (mut tags_map, mut collections_map) = Self::load_bookmark_relations(&conn)?;
        let mut stmt = conn.prepare(
            "SELECT id, external_id, url, author_name, author_handle, author_avatar_url,
                    text_content, summary, content_type, media_json, links_json, quote_json,
                    thread_json, topic_id, read_state, is_pinned, source, bookmarked_at,
                    tweet_created_at, like_count, repost_count, reply_count, view_count,
                    created_at, updated_at, deleted_at
             FROM bookmarks
             WHERE id = ?1 AND deleted_at IS NULL",
        )?;
        let mut rows = stmt.query(params![id])?;
        if let Some(row) = rows.next()? {
            Ok(Some(Self::map_bookmark_row(
                row,
                &mut tags_map,
                &mut collections_map,
            )?))
        } else {
            Ok(None)
        }
    }

    fn build_candidate_filter_sql(query: &SearchQueryInput) -> (String, Vec<Value>) {
        let mut clauses = vec!["b.deleted_at IS NULL".to_string()];
        let mut values: Vec<Value> = Vec::new();

        if let Some(topic_ids) = &query.topic_ids {
            if !topic_ids.is_empty() {
                let placeholders: Vec<String> = topic_ids
                    .iter()
                    .map(|id| {
                        values.push(Value::Text(id.clone()));
                        format!("?{}", values.len())
                    })
                    .collect();
                clauses.push(format!("b.topic_id IN ({})", placeholders.join(", ")));
            }
        }

        if let Some(tag_ids) = &query.tag_ids {
            if !tag_ids.is_empty() {
                let placeholders: Vec<String> = tag_ids
                    .iter()
                    .map(|id| {
                        values.push(Value::Text(id.clone()));
                        format!("?{}", values.len())
                    })
                    .collect();
                clauses.push(format!(
                    "EXISTS (SELECT 1 FROM bookmark_tags bt WHERE bt.bookmark_id = b.id AND bt.tag_id IN ({}))",
                    placeholders.join(", ")
                ));
            }
        }

        if let Some(collection_ids) = &query.collection_ids {
            if !collection_ids.is_empty() {
                let placeholders: Vec<String> = collection_ids
                    .iter()
                    .map(|id| {
                        values.push(Value::Text(id.clone()));
                        format!("?{}", values.len())
                    })
                    .collect();
                clauses.push(format!(
                    "EXISTS (SELECT 1 FROM collection_items ci WHERE ci.bookmark_id = b.id AND ci.collection_id IN ({}))",
                    placeholders.join(", ")
                ));
            }
        }

        if let Some(content_types) = &query.content_types {
            if !content_types.is_empty() {
                let placeholders: Vec<String> = content_types
                    .iter()
                    .map(|ct| {
                        values.push(Value::Text(ct.clone()));
                        format!("?{}", values.len())
                    })
                    .collect();
                clauses.push(format!("b.content_type IN ({})", placeholders.join(", ")));
            }
        }

        if let Some(read_states) = &query.read_states {
            if !read_states.is_empty() {
                let placeholders: Vec<String> = read_states
                    .iter()
                    .map(|rs| {
                        values.push(Value::Text(rs.clone()));
                        format!("?{}", values.len())
                    })
                    .collect();
                clauses.push(format!("b.read_state IN ({})", placeholders.join(", ")));
            }
        }

        if query.pinned_only == Some(true) {
            clauses.push("b.is_pinned = 1".to_string());
        }

        (clauses.join(" AND "), values)
    }

    pub fn list_bookmarks(&self, query: &SearchQueryInput) -> Result<Vec<BookmarkRecord>, DbError> {
        let conn = self.lock()?;
        let (mut tags_map, mut collections_map) = Self::load_bookmark_relations(&conn)?;
        let (where_sql, mut params_vec) = Self::build_candidate_filter_sql(query);

        let limit = if query.limit == 0 { 50 } else { query.limit.min(200) } as i64;
        let offset = query.offset as i64;

        params_vec.push(Value::Integer(limit));
        let limit_idx = params_vec.len();
        params_vec.push(Value::Integer(offset));
        let offset_idx = params_vec.len();

        let sql = format!(
            "SELECT b.id, b.external_id, b.url, b.author_name, b.author_handle, b.author_avatar_url,
                    b.text_content, b.summary, b.content_type, b.media_json, b.links_json, b.quote_json,
                    b.thread_json, b.topic_id, b.read_state, b.is_pinned, b.source, b.bookmarked_at,
                    b.tweet_created_at, b.like_count, b.repost_count, b.reply_count, b.view_count,
                    b.created_at, b.updated_at, b.deleted_at
             FROM bookmarks b
             WHERE {where_sql}
             ORDER BY b.is_pinned DESC, b.bookmarked_at DESC
             LIMIT ?{limit_idx} OFFSET ?{offset_idx}"
        );

        let mut stmt = conn.prepare(&sql)?;
        let mut rows = stmt.query(params_from_iter(params_vec))?;
        let mut out = Vec::new();
        while let Some(row) = rows.next()? {
            out.push(Self::map_bookmark_row(
                row,
                &mut tags_map,
                &mut collections_map,
            )?);
        }
        Ok(out)
    }

    pub fn soft_delete_bookmark(&self, id: &str, deleted_at: &str) -> Result<bool, DbError> {
        let conn = self.lock()?;
        let affected = conn.execute(
            "UPDATE bookmarks
             SET deleted_at = ?2, updated_at = ?2
             WHERE id = ?1 AND deleted_at IS NULL",
            params![id, deleted_at],
        )?;
        Ok(affected > 0)
    }

    pub fn upsert_highlight(&self, highlight: &HighlightRecord) -> Result<(), DbError> {
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO highlights (
                id, bookmark_id, selected_text, note, color, source_scope,
                start_offset, end_offset, created_at, updated_at, deleted_at
            )
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
            ON CONFLICT(id) DO UPDATE SET
                selected_text = excluded.selected_text,
                note = excluded.note,
                color = excluded.color,
                source_scope = excluded.source_scope,
                start_offset = excluded.start_offset,
                end_offset = excluded.end_offset,
                updated_at = excluded.updated_at,
                deleted_at = excluded.deleted_at",
            params![
                highlight.id,
                highlight.bookmark_id,
                highlight.selected_text,
                highlight.note,
                highlight.color,
                highlight.source_scope,
                highlight.start_offset,
                highlight.end_offset,
                highlight.created_at,
                highlight.updated_at,
                highlight.deleted_at,
            ],
        )?;
        Ok(())
    }

    pub fn list_highlights(&self) -> Result<Vec<HighlightRecord>, DbError> {
        let conn = self.lock()?;
        let mut stmt = conn.prepare(
            "SELECT id, bookmark_id, selected_text, note, color, source_scope,
                    start_offset, end_offset, created_at, updated_at, deleted_at
             FROM highlights
             WHERE deleted_at IS NULL
             ORDER BY created_at DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(HighlightRecord {
                id: row.get(0)?,
                bookmark_id: row.get(1)?,
                selected_text: row.get(2)?,
                note: row.get(3)?,
                color: row.get(4)?,
                source_scope: row.get(5)?,
                start_offset: row.get(6)?,
                end_offset: row.get(7)?,
                created_at: row.get(8)?,
                updated_at: row.get(9)?,
                deleted_at: row.get(10)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(DbError::from)
    }

    pub fn soft_delete_highlight(&self, id: &str, deleted_at: &str) -> Result<bool, DbError> {
        let conn = self.lock()?;
        let affected = conn.execute(
            "UPDATE highlights
             SET deleted_at = ?2, updated_at = ?2
             WHERE id = ?1 AND deleted_at IS NULL",
            params![id, deleted_at],
        )?;
        Ok(affected > 0)
    }

    pub fn upsert_smart_rule(&self, rule: &SmartRuleRecord) -> Result<(), DbError> {
        let conn = self.lock()?;
        let conditions_json = serde_json::to_string(&rule.conditions)?;
        let actions_json = serde_json::to_string(&rule.actions)?;
        conn.execute(
            "INSERT INTO smart_rules (
                id, name, enabled, priority, match_mode, conditions_json, actions_json,
                created_at, updated_at, deleted_at
            )
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                enabled = excluded.enabled,
                priority = excluded.priority,
                match_mode = excluded.match_mode,
                conditions_json = excluded.conditions_json,
                actions_json = excluded.actions_json,
                updated_at = excluded.updated_at,
                deleted_at = excluded.deleted_at",
            params![
                rule.id,
                rule.name,
                if rule.enabled { 1_i64 } else { 0_i64 },
                rule.priority,
                rule.match_mode,
                conditions_json,
                actions_json,
                rule.created_at,
                rule.updated_at,
                rule.deleted_at,
            ],
        )?;
        Ok(())
    }

    pub fn list_smart_rules(&self) -> Result<Vec<SmartRuleRecord>, DbError> {
        let conn = self.lock()?;
        let mut stmt = conn.prepare(
            "SELECT id, name, enabled, priority, match_mode, conditions_json, actions_json,
                    created_at, updated_at, deleted_at
             FROM smart_rules
             WHERE deleted_at IS NULL
             ORDER BY priority ASC, id ASC",
        )?;
        let mut rows = stmt.query([])?;
        let mut out = Vec::new();
        while let Some(row) = rows.next()? {
            let conditions_json: String = row.get(5)?;
            let actions_json: String = row.get(6)?;
            out.push(SmartRuleRecord {
                id: row.get(0)?,
                name: row.get(1)?,
                enabled: row.get::<_, i64>(2)? != 0,
                priority: row.get(3)?,
                match_mode: row.get(4)?,
                conditions: serde_json::from_str(&conditions_json)?,
                actions: serde_json::from_str(&actions_json)?,
                created_at: row.get(7)?,
                updated_at: row.get(8)?,
                deleted_at: row.get(9)?,
            });
        }
        Ok(out)
    }

    pub fn upsert_embedding(
        &self,
        bookmark_id: &str,
        model_id: &str,
        vector: &[f32],
        updated_at: &str,
    ) -> Result<(), DbError> {
        if vector.is_empty() {
            return Err(DbError::InvalidInput(
                "embedding vector must not be empty".to_string(),
            ));
        }
        let conn = self.lock()?;
        let blob = encode_f32_vec(vector);
        conn.execute(
            "INSERT INTO bookmark_embeddings (bookmark_id, model_id, dims, vector_f32, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(bookmark_id) DO UPDATE SET
                model_id = excluded.model_id,
                dims = excluded.dims,
                vector_f32 = excluded.vector_f32,
                updated_at = excluded.updated_at",
            params![bookmark_id, model_id, vector.len() as i64, blob, updated_at],
        )?;
        Ok(())
    }

    pub fn get_embedding(&self, bookmark_id: &str) -> Result<Option<(String, Vec<f32>)>, DbError> {
        let conn = self.lock()?;
        let row: Option<(String, Vec<u8>)> = conn
            .query_row(
                "SELECT model_id, vector_f32 FROM bookmark_embeddings WHERE bookmark_id = ?1",
                params![bookmark_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;

        match row {
            Some((model_id, blob)) => {
                let vec = decode_f32_vec(&blob).ok_or_else(|| {
                    DbError::InvalidInput("corrupt f32 embedding blob length".to_string())
                })?;
                Ok(Some((model_id, vec)))
            }
            None => Ok(None),
        }
    }

    /// Searches active bookmarks using FTS5 BM25, Float32 vector cosine similarity,
    /// or Reciprocal Rank Fusion (`hybrid`) constrained by facet filters.
    pub fn search_bookmarks(
        &self,
        query: &SearchQueryInput,
        query_vector: Option<&[f32]>,
    ) -> Result<Vec<SearchResultRecord>, DbError> {
        let limit = if query.limit == 0 { 50 } else { query.limit.min(200) };
        let offset = query.offset;
        let sanitized = sanitize_fts5_query(&query.text);

        if sanitized.is_empty() && query_vector.is_none() {
            let items = self.list_bookmarks(query)?;
            return Ok(items
                .into_iter()
                .map(|bm| SearchResultRecord {
                    bookmark_id: bm.id,
                    score: 1.0,
                    matched_by: "fts".to_string(),
                    snippet: bm.summary,
                })
                .collect());
        }

        let conn = self.lock()?;
        let (where_sql, base_params) = Self::build_candidate_filter_sql(query);

        // Fetch valid candidate IDs matching facet filters once so both lexical and vector passes
        // respect topics, tags, collections, content types, read states, and pins uniformly.
        let candidate_sql = format!("SELECT b.id FROM bookmarks b WHERE {where_sql}");
        let mut candidate_stmt = conn.prepare(&candidate_sql)?;
        let candidate_ids: HashSet<String> = candidate_stmt
            .query_map(params_from_iter(base_params), |row| row.get::<_, String>(0))?
            .collect::<Result<HashSet<_>, _>>()?;

        if candidate_ids.is_empty() {
            return Ok(Vec::new());
        }

        let mode = query.mode.as_str();
        let run_fts = (mode == "fts" || mode == "hybrid") && !sanitized.is_empty();
        let run_semantic = (mode == "semantic" || mode == "hybrid") && query_vector.is_some();

        let mut fts_candidates: Vec<FtsCandidate> = Vec::new();
        if run_fts {
            let fts_sql = "SELECT bookmark_id, bm25(bookmarks_fts) AS rank_score,
                                  snippet(bookmarks_fts, 3, '<mark>', '</mark>', '…', 18) AS snip
                           FROM bookmarks_fts
                           WHERE bookmarks_fts MATCH ?1
                           ORDER BY rank_score ASC
                           LIMIT 250";
            let mut stmt = conn.prepare(fts_sql)?;
            let mut rows = stmt.query(params![sanitized])?;
            while let Some(row) = rows.next()? {
                let bookmark_id: String = row.get(0)?;
                if !candidate_ids.contains(&bookmark_id) {
                    continue;
                }
                fts_candidates.push(FtsCandidate {
                    bookmark_id,
                    bm25_score: row.get(1)?,
                    snippet: row.get(2)?,
                });
            }
        }

        let mut semantic_candidates: Vec<SemanticCandidate> = Vec::new();
        if run_semantic {
            if let Some(qvec) = query_vector {
                let mut stmt =
                    conn.prepare("SELECT bookmark_id, vector_f32 FROM bookmark_embeddings")?;
                let mut rows = stmt.query([])?;
                while let Some(row) = rows.next()? {
                    let bookmark_id: String = row.get(0)?;
                    if !candidate_ids.contains(&bookmark_id) {
                        continue;
                    }
                    let blob: Vec<u8> = row.get(1)?;
                    if let Some(vec) = decode_f32_vec(&blob) {
                        let sim = cosine_similarity(qvec, &vec);
                        if sim > 0.05 {
                            semantic_candidates.push(SemanticCandidate {
                                bookmark_id,
                                similarity: sim,
                            });
                        }
                    }
                }
                semantic_candidates.sort_by(|a, b| {
                    b.similarity
                        .total_cmp(&a.similarity)
                        .then_with(|| a.bookmark_id.cmp(&b.bookmark_id))
                });
                semantic_candidates.truncate(250);
            }
        }

        Ok(rrf_fuse(&fts_candidates, &semantic_candidates, limit, offset))
    }

    pub fn get_setting(&self, key: &str) -> Result<Option<serde_json::Value>, DbError> {
        let conn = self.lock()?;
        let raw: Option<String> = conn
            .query_row(
                "SELECT value_json FROM app_settings WHERE key = ?1",
                params![key],
                |r| r.get(0),
            )
            .optional()?;
        match raw {
            Some(json) => Ok(Some(serde_json::from_str(&json)?)),
            None => Ok(None),
        }
    }

    pub fn set_setting(
        &self,
        key: &str,
        value: &serde_json::Value,
        updated_at: &str,
    ) -> Result<(), DbError> {
        let conn = self.lock()?;
        let serialized = serde_json::to_string(value)?;
        conn.execute(
            "INSERT INTO app_settings (key, value_json, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(key) DO UPDATE SET
                value_json = excluded.value_json,
                updated_at = excluded.updated_at",
            params![key, serialized, updated_at],
        )?;
        Ok(())
    }

    pub fn save_identity_pack(
        &self,
        id: &str,
        pack: &serde_json::Value,
        updated_at: &str,
    ) -> Result<(), DbError> {
        let conn = self.lock()?;
        let serialized = serde_json::to_string(pack)?;
        conn.execute(
            "INSERT INTO identity_packs (id, pack_json, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET
                pack_json = excluded.pack_json,
                updated_at = excluded.updated_at",
            params![id, serialized, updated_at],
        )?;
        Ok(())
    }

    pub fn list_identity_packs(&self) -> Result<Vec<serde_json::Value>, DbError> {
        let conn = self.lock()?;
        let mut stmt =
            conn.prepare("SELECT pack_json FROM identity_packs ORDER BY updated_at DESC")?;
        let mut rows = stmt.query([])?;
        let mut out = Vec::new();
        while let Some(row) = rows.next()? {
            let raw: String = row.get(0)?;
            out.push(serde_json::from_str(&raw)?);
        }
        Ok(out)
    }

    pub fn list_known_external_ids(&self) -> Result<HashSet<String>, DbError> {
        let conn = self.lock()?;
        let mut stmt = conn.prepare("SELECT external_id FROM bookmarks")?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
        rows.collect::<Result<HashSet<_>, _>>()
            .map_err(DbError::from)
    }

    pub fn upsert_article_cache(&self, record: &ArticleCacheRecord) -> Result<(), DbError> {
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO article_cache (
                bookmark_id, url, title, byline, site_name,
                hero_image_url, markdown_content, reading_time_min, fetched_at
             )
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(bookmark_id) DO UPDATE SET
                url = excluded.url,
                title = excluded.title,
                byline = excluded.byline,
                site_name = excluded.site_name,
                hero_image_url = excluded.hero_image_url,
                markdown_content = excluded.markdown_content,
                reading_time_min = excluded.reading_time_min,
                fetched_at = excluded.fetched_at",
            params![
                record.bookmark_id,
                record.url,
                record.title,
                record.byline,
                record.site_name,
                record.hero_image_url,
                record.markdown_content,
                record.reading_time_min,
                record.fetched_at,
            ],
        )?;
        Ok(())
    }

    pub fn get_article_cache(
        &self,
        bookmark_id: &str,
    ) -> Result<Option<ArticleCacheRecord>, DbError> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT bookmark_id, url, title, byline, site_name, hero_image_url,
                    markdown_content, reading_time_min, fetched_at
             FROM article_cache
             WHERE bookmark_id = ?1",
            params![bookmark_id],
            |row| {
                Ok(ArticleCacheRecord {
                    bookmark_id: row.get(0)?,
                    url: row.get(1)?,
                    title: row.get(2)?,
                    byline: row.get(3)?,
                    site_name: row.get(4)?,
                    hero_image_url: row.get(5)?,
                    markdown_content: row.get(6)?,
                    reading_time_min: row.get(7)?,
                    fetched_at: row.get(8)?,
                })
            },
        )
        .optional()
        .map_err(DbError::from)
    }

    pub fn get_library_snapshot(&self) -> Result<LibrarySnapshot, DbError> {
        let topics = self.list_topics()?;
        let tags = self.list_tags()?;
        let collections = self.list_collections()?;
        let bookmarks = self.list_bookmarks(&SearchQueryInput {
            limit: 200,
            ..Default::default()
        })?;
        let highlights = self.list_highlights()?;
        let smart_rules = self.list_smart_rules()?;
        let identity_packs = self.list_identity_packs()?;

        Ok(LibrarySnapshot {
            topics,
            tags,
            collections,
            bookmarks,
            highlights,
            smart_rules,
            identity_packs,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::models::{new_uuid_v7, now_iso_utc};
    use serde_json::json;

    const NOW: &str = "2026-12-06T08:00:00Z";

    fn sample_topic(id: &str, slug: &str, name: &str) -> TopicRecord {
        TopicRecord {
            id: id.to_string(),
            name: name.to_string(),
            slug: slug.to_string(),
            description: Some(format!("{name} desc")),
            color: "#3B82F6".to_string(),
            icon: Some("terminal".to_string()),
            is_system: true,
            created_at: NOW.to_string(),
            updated_at: NOW.to_string(),
            deleted_at: None,
        }
    }

    fn sample_bookmark(
        id: &str,
        ext_id: &str,
        text: &str,
        topic_id: Option<&str>,
        read_state: &str,
        is_pinned: bool,
    ) -> BookmarkRecord {
        BookmarkRecord {
            id: id.to_string(),
            external_id: ext_id.to_string(),
            url: format!("https://x.com/xt3jas/status/{ext_id}"),
            author_name: "Tejas".to_string(),
            author_handle: "xt3jas".to_string(),
            author_avatar_url: None,
            text: text.to_string(),
            summary: Some(format!("Summary: {text}")),
            content_type: "tweet".to_string(),
            media: json!([]),
            links: json!([]),
            quote: None,
            thread_tweets: json!([]),
            topic_id: topic_id.map(str::to_string),
            tag_ids: vec![],
            collection_ids: vec![],
            read_state: read_state.to_string(),
            is_pinned,
            source: "x_session".to_string(),
            bookmarked_at: NOW.to_string(),
            tweet_created_at: Some(NOW.to_string()),
            like_count: Some(10),
            repost_count: Some(2),
            reply_count: Some(1),
            view_count: Some(500),
            created_at: NOW.to_string(),
            updated_at: NOW.to_string(),
            deleted_at: None,
        }
    }

    #[test]
    fn migrations_crud_and_library_snapshot() {
        let db = Database::open_in_memory().unwrap();
        let topic_id = new_uuid_v7();
        let tag_id = new_uuid_v7();
        let col_id = new_uuid_v7();
        let bm_id = new_uuid_v7();
        let hl_id = new_uuid_v7();
        let rule_id = new_uuid_v7();
        let ts = now_iso_utc();

        db.upsert_topic(&sample_topic(&topic_id, "dev-tools", "Dev Tools"))
            .unwrap();
        db.upsert_tag(&TagRecord {
            id: tag_id.clone(),
            name: "rust".to_string(),
            slug: "rust".to_string(),
            color: Some("#F97316".to_string()),
            created_at: ts.clone(),
            updated_at: ts.clone(),
            deleted_at: None,
        })
        .unwrap();
        db.upsert_collection(&CollectionRecord {
            id: col_id.clone(),
            name: "Tauri".to_string(),
            slug: "tauri".to_string(),
            description: None,
            icon: None,
            color: None,
            parent_id: None,
            created_at: ts.clone(),
            updated_at: ts.clone(),
            deleted_at: None,
        })
        .unwrap();

        let mut bm = sample_bookmark(
            &bm_id,
            "1890001",
            "Building Tessel with SQLite FTS5 and Rust",
            Some(&topic_id),
            "inbox",
            true,
        );
        bm.tag_ids = vec![tag_id.clone()];
        bm.collection_ids = vec![col_id.clone()];
        db.upsert_bookmarks_batch(&[bm]).unwrap();

        db.upsert_highlight(&HighlightRecord {
            id: hl_id.clone(),
            bookmark_id: bm_id.clone(),
            selected_text: "SQLite FTS5 and Rust".to_string(),
            note: Some("Fast local search".to_string()),
            color: "yellow".to_string(),
            source_scope: "tweet".to_string(),
            start_offset: None,
            end_offset: None,
            created_at: ts.clone(),
            updated_at: ts.clone(),
            deleted_at: None,
        })
        .unwrap();

        db.upsert_smart_rule(&SmartRuleRecord {
            id: rule_id.clone(),
            name: "GitHub Rule".to_string(),
            enabled: true,
            priority: 10,
            match_mode: "all".to_string(),
            conditions: json!([{"field":"domain","operator":"equals","value":"github.com"}]),
            actions: json!([{"type":"assign_topic","topicId": topic_id}]),
            created_at: ts.clone(),
            updated_at: ts.clone(),
            deleted_at: None,
        })
        .unwrap();

        db.set_setting("workspacePreset", &json!("auto-topics"), &ts)
            .unwrap();
        assert_eq!(
            db.get_setting("workspacePreset").unwrap(),
            Some(json!("auto-topics"))
        );

        db.save_identity_pack("custom-warm", &json!({"id": "custom-warm"}), &ts)
            .unwrap();

        let snapshot = db.get_library_snapshot().unwrap();
        assert_eq!(snapshot.topics.len(), 1);
        assert_eq!(snapshot.tags.len(), 1);
        assert_eq!(snapshot.collections.len(), 1);
        assert_eq!(snapshot.bookmarks.len(), 1);
        assert_eq!(snapshot.bookmarks[0].tag_ids, vec![tag_id]);
        assert_eq!(snapshot.bookmarks[0].collection_ids, vec![col_id]);
        assert_eq!(snapshot.highlights.len(), 1);
        assert_eq!(snapshot.smart_rules.len(), 1);
        assert_eq!(snapshot.identity_packs.len(), 1);
    }

    #[test]
    fn fts5_search_and_soft_delete_tombstone_removes_from_fts_and_lists() {
        let db = Database::open_in_memory().unwrap();
        let bm_id = new_uuid_v7();
        let bm = sample_bookmark(
            &bm_id,
            "1890002",
            "Local-first encrypted sync using Rust and SQLite",
            None,
            "inbox",
            false,
        );
        db.upsert_bookmark(&bm).unwrap();

        let hits = db
            .search_bookmarks(
                &SearchQueryInput {
                    text: "encrypted sqlite".to_string(),
                    mode: "fts".to_string(),
                    limit: 20,
                    ..Default::default()
                },
                None,
            )
            .unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].bookmark_id, bm_id);
        assert_eq!(hits[0].matched_by, "fts");
        assert!(hits[0].snippet.as_deref().unwrap_or("").contains("<mark>"));

        // Soft-delete should remove from FTS5 index & active listings while keeping tombstone row
        assert!(db.soft_delete_bookmark(&bm_id, "2026-12-06T09:00:00Z").unwrap());
        assert!(db.get_bookmark(&bm_id).unwrap().is_none());
        assert!(db
            .search_bookmarks(
                &SearchQueryInput {
                    text: "encrypted".to_string(),
                    mode: "fts".to_string(),
                    limit: 20,
                    ..Default::default()
                },
                None,
            )
            .unwrap()
            .is_empty());

        let conn = db.lock().unwrap();
        let (deleted_at, fts_count): (Option<String>, i64) = (
            conn.query_row(
                "SELECT deleted_at FROM bookmarks WHERE id = ?1",
                params![bm_id],
                |r| r.get(0),
            )
            .unwrap(),
            conn.query_row(
                "SELECT COUNT(*) FROM bookmarks_fts WHERE bookmark_id = ?1",
                params![bm_id],
                |r| r.get(0),
            )
            .unwrap(),
        );
        assert_eq!(deleted_at.as_deref(), Some("2026-12-06T09:00:00Z"));
        assert_eq!(fts_count, 0);
    }

    #[test]
    fn hybrid_search_combines_fts_and_embeddings_with_facet_filters() {
        let db = Database::open_in_memory().unwrap();
        let topic_dev = "10000000-0000-4000-8000-000000000002";
        let topic_design = "10000000-0000-4000-8000-000000000003";
        db.upsert_topic(&sample_topic(topic_dev, "dev-tools", "Dev Tools"))
            .unwrap();
        db.upsert_topic(&sample_topic(topic_design, "design-ui", "Design"))
            .unwrap();

        let bm1 = sample_bookmark(
            "40000000-0000-4000-8000-000000000001",
            "2001",
            "Tauri native vibrancy in Rust",
            Some(topic_dev),
            "inbox",
            true,
        );
        let bm2 = sample_bookmark(
            "40000000-0000-4000-8000-000000000002",
            "2002",
            "Desktop window glass architecture",
            Some(topic_dev),
            "later",
            false,
        );
        let bm3 = sample_bookmark(
            "40000000-0000-4000-8000-000000000003",
            "2003",
            "Vibrancy typography study in Figma",
            Some(topic_design),
            "inbox",
            true,
        );
        db.upsert_bookmarks_batch(&[bm1.clone(), bm2.clone(), bm3.clone()])
            .unwrap();

        // Store embeddings: query vector [1, 0, 0] matches bm1 strongly and bm2 strongly
        db.upsert_embedding(&bm1.id, "nomic-embed-text", &[0.95, 0.31, 0.0], NOW)
            .unwrap();
        db.upsert_embedding(&bm2.id, "nomic-embed-text", &[0.99, 0.14, 0.0], NOW)
            .unwrap();
        db.upsert_embedding(&bm3.id, "nomic-embed-text", &[0.0, 1.0, 0.0], NOW)
            .unwrap();

        assert!(db.get_embedding(&bm1.id).unwrap().is_some());

        let results = db
            .search_bookmarks(
                &SearchQueryInput {
                    text: "vibrancy".to_string(),
                    mode: "hybrid".to_string(),
                    topic_ids: Some(vec![topic_dev.to_string()]),
                    limit: 10,
                    ..Default::default()
                },
                Some(&[1.0_f32, 0.0, 0.0]),
            )
            .unwrap();

        // Both bm1 (hybrid: FTS + semantic) and bm2 (semantic only) match topic_dev; bm3 excluded by topic filter
        assert_eq!(results.len(), 2);
        assert_eq!(results[0].bookmark_id, bm1.id);
        assert_eq!(results[0].matched_by, "hybrid");
        assert_eq!(results[1].bookmark_id, bm2.id);
        assert_eq!(results[1].matched_by, "semantic");

        // Pinned-only empty-text query
        let pinned = db
            .search_bookmarks(
                &SearchQueryInput {
                    pinned_only: Some(true),
                    read_states: Some(vec!["inbox".to_string()]),
                    limit: 10,
                    ..Default::default()
                },
                None,
            )
            .unwrap();
        assert_eq!(pinned.len(), 2);
    }
}
