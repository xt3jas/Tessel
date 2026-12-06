CREATE TABLE IF NOT EXISTS topics (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    description TEXT,
    color TEXT NOT NULL,
    icon TEXT,
    is_system INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS tags (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    color TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS collections (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    description TEXT,
    icon TEXT,
    color TEXT,
    parent_id TEXT REFERENCES collections(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS bookmarks (
    id TEXT PRIMARY KEY,
    external_id TEXT NOT NULL UNIQUE,
    url TEXT NOT NULL,
    author_name TEXT NOT NULL,
    author_handle TEXT NOT NULL,
    author_avatar_url TEXT,
    text_content TEXT NOT NULL,
    summary TEXT,
    content_type TEXT NOT NULL DEFAULT 'tweet',
    media_json TEXT NOT NULL DEFAULT '[]',
    links_json TEXT NOT NULL DEFAULT '[]',
    quote_json TEXT,
    thread_json TEXT NOT NULL DEFAULT '[]',
    topic_id TEXT REFERENCES topics(id) ON DELETE SET NULL,
    read_state TEXT NOT NULL DEFAULT 'inbox',
    is_pinned INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL,
    bookmarked_at TEXT NOT NULL,
    tweet_created_at TEXT,
    like_count INTEGER,
    repost_count INTEGER,
    reply_count INTEGER,
    view_count INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS bookmark_tags (
    bookmark_id TEXT NOT NULL REFERENCES bookmarks(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (bookmark_id, tag_id)
);

CREATE TABLE IF NOT EXISTS collection_items (
    collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    bookmark_id TEXT NOT NULL REFERENCES bookmarks(id) ON DELETE CASCADE,
    added_at TEXT NOT NULL,
    PRIMARY KEY (collection_id, bookmark_id)
);

CREATE TABLE IF NOT EXISTS highlights (
    id TEXT PRIMARY KEY,
    bookmark_id TEXT NOT NULL REFERENCES bookmarks(id) ON DELETE CASCADE,
    selected_text TEXT NOT NULL,
    note TEXT,
    color TEXT NOT NULL DEFAULT 'yellow',
    source_scope TEXT NOT NULL DEFAULT 'tweet',
    start_offset INTEGER,
    end_offset INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS smart_rules (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    priority INTEGER NOT NULL DEFAULT 100,
    match_mode TEXT NOT NULL DEFAULT 'all',
    conditions_json TEXT NOT NULL,
    actions_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS article_cache (
    bookmark_id TEXT PRIMARY KEY REFERENCES bookmarks(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    title TEXT NOT NULL,
    byline TEXT,
    site_name TEXT,
    hero_image_url TEXT,
    markdown_content TEXT NOT NULL,
    reading_time_min INTEGER NOT NULL,
    fetched_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bookmark_embeddings (
    bookmark_id TEXT PRIMARY KEY REFERENCES bookmarks(id) ON DELETE CASCADE,
    model_id TEXT NOT NULL,
    dims INTEGER NOT NULL,
    vector_f32 BLOB NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS identity_packs (
    id TEXT PRIMARY KEY,
    pack_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE VIRTUAL TABLE IF NOT EXISTS bookmarks_fts USING fts5(
    bookmark_id UNINDEXED,
    author_name,
    author_handle,
    text_content,
    summary,
    links_text,
    tokenize = 'porter unicode61'
);

CREATE TRIGGER IF NOT EXISTS bookmarks_fts_ai
AFTER INSERT ON bookmarks
WHEN NEW.deleted_at IS NULL
BEGIN
    INSERT INTO bookmarks_fts (
        bookmark_id,
        author_name,
        author_handle,
        text_content,
        summary,
        links_text
    )
    VALUES (
        NEW.id,
        NEW.author_name,
        NEW.author_handle,
        NEW.text_content,
        COALESCE(NEW.summary, ''),
        COALESCE(NEW.links_json, '')
    );
END;

CREATE TRIGGER IF NOT EXISTS bookmarks_fts_au
AFTER UPDATE ON bookmarks
BEGIN
    DELETE FROM bookmarks_fts WHERE bookmark_id = OLD.id;
    INSERT INTO bookmarks_fts (
        bookmark_id,
        author_name,
        author_handle,
        text_content,
        summary,
        links_text
    )
    SELECT
        NEW.id,
        NEW.author_name,
        NEW.author_handle,
        NEW.text_content,
        COALESCE(NEW.summary, ''),
        COALESCE(NEW.links_json, '')
    WHERE NEW.deleted_at IS NULL;
END;

CREATE TRIGGER IF NOT EXISTS bookmarks_fts_ad
AFTER DELETE ON bookmarks
BEGIN
    DELETE FROM bookmarks_fts WHERE bookmark_id = OLD.id;
END;

CREATE INDEX IF NOT EXISTS idx_bookmarks_bookmarked_at ON bookmarks(bookmarked_at DESC);
CREATE INDEX IF NOT EXISTS idx_bookmarks_topic_id ON bookmarks(topic_id);
CREATE INDEX IF NOT EXISTS idx_bookmarks_read_state ON bookmarks(read_state);
CREATE INDEX IF NOT EXISTS idx_bookmarks_deleted_at ON bookmarks(deleted_at);
CREATE INDEX IF NOT EXISTS idx_highlights_bookmark_id ON highlights(bookmark_id);
