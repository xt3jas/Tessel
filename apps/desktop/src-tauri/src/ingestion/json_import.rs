use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::db::models::{new_uuid_v7, now_iso_utc};
use crate::db::{BookmarkRecord, Database};

use super::source::IngestionError;
use super::x_session::{
    infer_content_type, normalize_domain_from_url, parse_bookmarks_graphql_response,
    parse_twitter_timestamp,
};

const MAX_IMPORT_FILE_BYTES: u64 = 50 * 1024 * 1024;

/// Summary of an offline JSON or X Archive bookmark import.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JsonImportReport {
    pub imported: usize,
    pub skipped: usize,
    pub format_detected: String,
    pub synced_at: String,
}

/// Strips optional `window.YTD.<dataset>.part<N> = ` prefix and trailing semicolon from X Archive `.js` files.
pub fn strip_ytd_js_wrapper(raw: &str) -> &str {
    let trimmed = raw.trim().trim_start_matches('\u{feff}');
    let without_prefix = if trimmed.starts_with("window.YTD.") {
        if let Some(eq_idx) = trimmed.find('=') {
            trimmed[eq_idx + 1..].trim_start()
        } else {
            trimmed
        }
    } else {
        trimmed
    };

    without_prefix.strip_suffix(';').unwrap_or(without_prefix).trim()
}

fn value_as_non_empty_str(val: Option<&Value>) -> Option<String> {
    val.and_then(|v| match v {
        Value::String(s) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            }
        }
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    })
}

fn value_as_i64(val: Option<&Value>) -> Option<i64> {
    val.and_then(|v| match v {
        Value::Number(n) => n.as_i64(),
        Value::String(s) => s.trim().parse::<i64>().ok(),
        _ => None,
    })
}

fn extract_id_from_url(raw_url: &str) -> Option<String> {
    let status_idx = raw_url.find("/status/")?;
    let tail = &raw_url[status_idx + "/status/".len()..];
    let digits: String = tail.chars().take_while(|c| c.is_ascii_digit()).collect();
    if digits.len() >= 10 {
        Some(digits)
    } else {
        None
    }
}

fn parse_tessel_record(item: &Value) -> Option<BookmarkRecord> {
    let mut cloned = item.clone();
    if let Some(obj) = cloned.as_object_mut() {
        if !obj.contains_key("id") {
            obj.insert("id".to_string(), json!(new_uuid_v7()));
        }
        let now = now_iso_utc();
        if !obj.contains_key("createdAt") {
            obj.insert("createdAt".to_string(), json!(now));
        }
        if !obj.contains_key("updatedAt") {
            obj.insert("updatedAt".to_string(), json!(now));
        }
        if !obj.contains_key("bookmarkedAt") {
            obj.insert("bookmarkedAt".to_string(), json!(now));
        }
        if !obj.contains_key("source") {
            obj.insert("source".to_string(), json!("json_import"));
        }
    }

    let mut record = serde_json::from_value::<BookmarkRecord>(cloned).ok()?;
    if record.external_id.trim().is_empty() || record.url.trim().is_empty() {
        return None;
    }
    record.source = "json_import".to_string();
    Some(record)
}

fn parse_archive_bookmark_stub(item: &Value, now: &str) -> Option<BookmarkRecord> {
    let bookmark = item.get("bookmark")?;
    let tweet_id = value_as_non_empty_str(
        bookmark
            .get("tweetId")
            .or_else(|| bookmark.get("tweet_id"))
            .or_else(|| bookmark.get("id")),
    )?;
    let url = format!("https://x.com/i/status/{tweet_id}");
    let text = value_as_non_empty_str(bookmark.get("text"))
        .unwrap_or_else(|| format!("Bookmarked X post {tweet_id}"));

    Some(BookmarkRecord {
        id: new_uuid_v7(),
        external_id: tweet_id,
        url,
        author_name: "Unknown".to_string(),
        author_handle: "unknown".to_string(),
        author_avatar_url: None,
        text,
        summary: None,
        content_type: "tweet".to_string(),
        media: Value::Array(Vec::new()),
        links: Value::Array(Vec::new()),
        quote: None,
        thread_tweets: Value::Array(Vec::new()),
        topic_id: None,
        tag_ids: Vec::new(),
        collection_ids: Vec::new(),
        read_state: "inbox".to_string(),
        is_pinned: false,
        source: "json_import".to_string(),
        bookmarked_at: now.to_string(),
        tweet_created_at: None,
        like_count: None,
        repost_count: None,
        reply_count: None,
        view_count: None,
        created_at: now.to_string(),
        updated_at: now.to_string(),
        deleted_at: None,
    })
}

fn parse_generic_tweet_item(raw_item: &Value, now: &str) -> Option<BookmarkRecord> {
    let item = raw_item.get("tweet").unwrap_or(raw_item);
    let url_candidate = value_as_non_empty_str(
        item.get("url")
            .or_else(|| item.get("tweet_url"))
            .or_else(|| item.get("link"))
            .or_else(|| item.get("permalink")),
    );

    let external_id = value_as_non_empty_str(
        item.get("id_str")
            .or_else(|| item.get("tweet_id"))
            .or_else(|| item.get("rest_id"))
            .or_else(|| item.get("id")),
    )
    .or_else(|| url_candidate.as_deref().and_then(extract_id_from_url))?;

    let text = value_as_non_empty_str(
        item.get("full_text")
            .or_else(|| item.get("text"))
            .or_else(|| item.get("content")),
    )
    .unwrap_or_default();

    let user = item.get("user").unwrap_or(&Value::Null);
    let author_handle = value_as_non_empty_str(
        item.get("author_handle")
            .or_else(|| item.get("screen_name"))
            .or_else(|| item.get("username"))
            .or_else(|| item.get("authorHandle"))
            .or_else(|| user.get("screen_name"))
            .or_else(|| user.get("username")),
    )
    .unwrap_or_else(|| "unknown".to_string())
    .trim_start_matches('@')
    .to_string();

    let author_name = value_as_non_empty_str(
        item.get("author_name")
            .or_else(|| item.get("name"))
            .or_else(|| item.get("authorName"))
            .or_else(|| user.get("name")),
    )
    .unwrap_or_else(|| author_handle.clone());

    let author_avatar_url = value_as_non_empty_str(
        item.get("author_avatar_url")
            .or_else(|| item.get("avatar_url"))
            .or_else(|| user.get("profile_image_url_https")),
    );

    let url = url_candidate
        .unwrap_or_else(|| format!("https://x.com/{author_handle}/status/{external_id}"));

    let mut media = Vec::new();
    let media_sources = item
        .pointer("/extended_entities/media")
        .or_else(|| item.pointer("/entities/media"))
        .or_else(|| item.get("media"))
        .and_then(Value::as_array);
    if let Some(arr) = media_sources {
        for (idx, m) in arr.iter().enumerate() {
            if let Some(s) = m.as_str() {
                media.push(json!({
                    "id": format!("imp-media-{idx}"),
                    "type": "image",
                    "url": s,
                }));
            } else if let Some(url_str) = m
                .get("media_url_https")
                .or_else(|| m.get("url"))
                .and_then(Value::as_str)
            {
                let kind = match m.get("type").and_then(Value::as_str) {
                    Some("video") => "video",
                    Some("animated_gif") | Some("gif") => "gif",
                    _ => "image",
                };
                media.push(json!({
                    "id": m.get("id_str").or_else(|| m.get("id")).and_then(Value::as_str).unwrap_or("imp-media"),
                    "type": kind,
                    "url": url_str,
                }));
            }
        }
    }

    let mut links = Vec::new();
    let link_sources = item
        .pointer("/entities/urls")
        .or_else(|| item.get("urls"))
        .or_else(|| item.get("links"))
        .and_then(Value::as_array);
    if let Some(arr) = link_sources {
        for l in arr {
            let expanded = l
                .as_str()
                .or_else(|| l.get("expanded_url").and_then(Value::as_str))
                .or_else(|| l.get("expandedUrl").and_then(Value::as_str))
                .or_else(|| l.get("url").and_then(Value::as_str));
            let Some(expanded_url) = expanded else {
                continue;
            };
            let Some(domain) = normalize_domain_from_url(expanded_url) else {
                continue;
            };
            let short = l.get("url").and_then(Value::as_str).unwrap_or(expanded_url);
            links.push(json!({
                "url": short,
                "expandedUrl": expanded_url,
                "domain": domain,
            }));
        }
    }

    let tweet_created_at = item
        .get("created_at")
        .or_else(|| item.get("tweet_created_at"))
        .and_then(Value::as_str)
        .and_then(parse_twitter_timestamp);

    let content_type = infer_content_type(&text, &media, &links, false).to_string();

    Some(BookmarkRecord {
        id: new_uuid_v7(),
        external_id,
        url,
        author_name,
        author_handle,
        author_avatar_url,
        text,
        summary: value_as_non_empty_str(item.get("summary")),
        content_type,
        media: Value::Array(media),
        links: Value::Array(links),
        quote: None,
        thread_tweets: Value::Array(Vec::new()),
        topic_id: None,
        tag_ids: Vec::new(),
        collection_ids: Vec::new(),
        read_state: "inbox".to_string(),
        is_pinned: false,
        source: "json_import".to_string(),
        bookmarked_at: now.to_string(),
        tweet_created_at,
        like_count: value_as_i64(item.get("favorite_count").or_else(|| item.get("like_count"))),
        repost_count: value_as_i64(item.get("retweet_count").or_else(|| item.get("repost_count"))),
        reply_count: value_as_i64(item.get("reply_count")),
        view_count: value_as_i64(item.get("view_count")),
        created_at: now.to_string(),
        updated_at: now.to_string(),
        deleted_at: None,
    })
}

/// Auto-detects and parses Tessel JSON, X Archive `.js/.json`, X GraphQL dumps, or
/// generic community exporter bookmark arrays into `(format_detected, records, skipped)`.
pub fn parse_bookmarks_import_payload(
    raw_text: &str,
) -> Result<(String, Vec<BookmarkRecord>, usize), IngestionError> {
    let cleaned = strip_ytd_js_wrapper(raw_text);
    if cleaned.is_empty() {
        return Err(IngestionError::Parse("import payload is empty".to_string()));
    }

    let parsed: Value = serde_json::from_str(cleaned)
        .map_err(|e| IngestionError::Parse(format!("invalid JSON payload: {e}")))?;

    if parsed.pointer("/data/bookmark_timeline_v2").is_some()
        || parsed.pointer("/data/bookmark_timeline").is_some()
    {
        let mut page = parse_bookmarks_graphql_response(&parsed)?;
        for rec in &mut page.bookmarks {
            rec.source = "json_import".to_string();
        }
        return Ok(("x_graphql_dump".to_string(), page.bookmarks, 0));
    }

    let (items, container_hint) = if let Some(arr) = parsed.as_array() {
        (arr, "array")
    } else if let Some(arr) = parsed.get("bookmarks").and_then(Value::as_array) {
        (arr, "tessel_export")
    } else if let Some(arr) = parsed.get("data").and_then(Value::as_array) {
        (arr, "data_array")
    } else {
        return Err(IngestionError::Parse(
            "expected a JSON array, `{ bookmarks: [...] }`, X Archive `window.YTD`, or GraphQL dump"
                .to_string(),
        ));
    };

    let now = now_iso_utc();
    let mut records = Vec::with_capacity(items.len());
    let mut skipped = 0_usize;
    let mut detected = container_hint.to_string();

    for item in items {
        if item.get("bookmark").is_some() {
            detected = "x_archive_bookmarks".to_string();
            if let Some(rec) = parse_archive_bookmark_stub(item, &now) {
                records.push(rec);
            } else {
                skipped += 1;
            }
            continue;
        }

        if item.get("tweet").is_some() {
            detected = "x_archive_tweets".to_string();
            if let Some(rec) = parse_generic_tweet_item(item, &now) {
                records.push(rec);
            } else {
                skipped += 1;
            }
            continue;
        }

        if item.get("externalId").is_some() && item.get("authorHandle").is_some() {
            detected = "tessel_export".to_string();
            if let Some(rec) = parse_tessel_record(item) {
                records.push(rec);
                continue;
            }
        }

        if let Some(rec) = parse_generic_tweet_item(item, &now) {
            if detected == "array" || detected == "data_array" {
                detected = "generic_json".to_string();
            }
            records.push(rec);
        } else {
            skipped += 1;
        }
    }

    Ok((detected, records, skipped))
}

/// Parses an import string and upserts valid bookmarks into SQLite.
pub fn import_bookmarks_from_str(
    raw_text: &str,
    db: &Database,
) -> Result<JsonImportReport, IngestionError> {
    let (format_detected, records, skipped) = parse_bookmarks_import_payload(raw_text)?;
    let imported = if records.is_empty() {
        0
    } else {
        db.upsert_bookmarks_batch(&records)?
    };

    Ok(JsonImportReport {
        imported,
        skipped,
        format_detected,
        synced_at: now_iso_utc(),
    })
}

/// Reads a JSON / X Archive `.js` file from disk (bounded at 50 MB) and imports bookmarks into SQLite.
pub fn import_bookmarks_from_file(
    path: &Path,
    db: &Database,
) -> Result<JsonImportReport, IngestionError> {
    let metadata = fs::metadata(path)
        .map_err(|e| IngestionError::Parse(format!("cannot read import file metadata: {e}")))?;
    if metadata.len() > MAX_IMPORT_FILE_BYTES {
        return Err(IngestionError::Parse(format!(
            "import file exceeds {} MB limit",
            MAX_IMPORT_FILE_BYTES / (1024 * 1024)
        )));
    }

    let raw_text = fs::read_to_string(path)
        .map_err(|e| IngestionError::Parse(format!("failed to read import file: {e}")))?;
    import_bookmarks_from_str(&raw_text, db)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn imports_x_archive_js_wrappers_and_counts_malformed_items() {
        let db = Database::open_in_memory().unwrap();

        let archive_bookmarks = r#"window.YTD.bookmarks.part0 = [
            { "bookmark": { "tweetId": "1880001112223" } },
            { "bookmark": {} }
        ];"#;
        let report = import_bookmarks_from_str(archive_bookmarks, &db).unwrap();
        assert_eq!(report.format_detected, "x_archive_bookmarks");
        assert_eq!(report.imported, 1);
        assert_eq!(report.skipped, 1);

        let archive_tweets = r#"window.YTD.tweets.part0 = [
            {
                "tweet": {
                    "id_str": "1880009998887",
                    "full_text": "Local knowledge graph architecture notes",
                    "created_at": "Fri Dec 04 18:10:00 +0000 2026",
                    "favorite_count": "35",
                    "user": { "name": "Tejas", "screen_name": "xt3jas" },
                    "entities": {
                        "urls": [{ "expanded_url": "https://arxiv.org/abs/2401.00001" }]
                    }
                }
            }
        ];"#;
        let tweet_report = import_bookmarks_from_str(archive_tweets, &db).unwrap();
        assert_eq!(tweet_report.format_detected, "x_archive_tweets");
        assert_eq!(tweet_report.imported, 1);

        let known = db.list_known_external_ids().unwrap();
        assert!(known.contains("1880001112223"));
        assert!(known.contains("1880009998887"));
    }

    #[test]
    fn imports_tessel_native_generic_json_and_graphql_dumps() {
        let db = Database::open_in_memory().unwrap();

        let tessel_export = r#"{
            "bookmarks": [
                {
                    "externalId": "1770001",
                    "url": "https://x.com/xt3jas/status/1770001",
                    "authorName": "Tejas",
                    "authorHandle": "xt3jas",
                    "text": "Exported from Tessel"
                }
            ]
        }"#;
        let r1 = import_bookmarks_from_str(tessel_export, &db).unwrap();
        assert_eq!(r1.format_detected, "tessel_export");
        assert_eq!(r1.imported, 1);

        let generic_json = r#"[
            {
                "id": "1770002",
                "screen_name": "karpathy",
                "name": "Andrej",
                "full_text": "LLMs as operating systems",
                "url": "https://x.com/karpathy/status/1770002"
            },
            { "missing": "id" }
        ]"#;
        let r2 = import_bookmarks_from_str(generic_json, &db).unwrap();
        assert_eq!(r2.format_detected, "generic_json");
        assert_eq!(r2.imported, 1);
        assert_eq!(r2.skipped, 1);

        let graphql_dump = r#"{
            "data": {
                "bookmark_timeline_v2": {
                    "timeline": {
                        "instructions": [
                            {
                                "entries": [
                                    {
                                        "entryId": "tweet-1770003",
                                        "content": {
                                            "itemContent": {
                                                "tweet_results": {
                                                    "result": {
                                                        "__typename": "Tweet",
                                                        "rest_id": "1770003",
                                                        "core": {
                                                            "user_results": {
                                                                "result": {
                                                                    "legacy": {
                                                                        "name": "Tauri",
                                                                        "screen_name": "TauriApps"
                                                                    }
                                                                }
                                                            }
                                                        },
                                                        "legacy": {
                                                            "created_at": "Thu Dec 03 10:00:00 +0000 2026",
                                                            "full_text": "Tauri 2 GraphQL dump item"
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                ]
                            }
                        ]
                    }
                }
            }
        }"#;
        let r3 = import_bookmarks_from_str(graphql_dump, &db).unwrap();
        assert_eq!(r3.format_detected, "x_graphql_dump");
        assert_eq!(r3.imported, 1);

        let snapshot = db.get_library_snapshot().unwrap();
        assert_eq!(snapshot.bookmarks.len(), 3);
        assert!(snapshot.bookmarks.iter().all(|b| b.source == "json_import"));
    }
}
