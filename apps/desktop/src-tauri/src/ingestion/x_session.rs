use std::sync::{Arc, RwLock};

use async_trait::async_trait;
use chrono::{DateTime, NaiveDateTime, SecondsFormat, Utc};
use regex::Regex;
use reqwest::header::{AUTHORIZATION, COOKIE, USER_AGENT};
use reqwest::StatusCode;
use serde_json::{json, Value};
use url::Url;

use crate::db::models::{new_uuid_v7, now_iso_utc};
use crate::db::BookmarkRecord;
use crate::secrets::{SecretKey, SecretStore};

use super::login_window::XSessionCookies;
use super::source::{BookmarkSource, IngestionError, SyncPage};

/// X's public web application bearer token used by logged-in browser clients.
pub const X_PUBLIC_BEARER_TOKEN: &str = "AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA";
pub const DEFAULT_BOOKMARKS_QUERY_ID: &str = "-LGfdImkePPQETSrBotd5A";
const X_BOOKMARKS_PAGE_URL: &str = "https://x.com/i/bookmarks";
pub(crate) const WEB_USER_AGENT: &str =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

pub(crate) const BOOKMARKS_FEATURES_JSON: &str = r#"{"graphql_timeline_v2_bookmark_timeline":true,"rweb_tipjar_consumption_enabled":true,"responsive_web_graphql_exclude_directive_enabled":true,"verified_phone_label_enabled":false,"creator_subscriptions_tweet_preview_api_enabled":true,"responsive_web_graphql_timeline_navigation_enabled":true,"responsive_web_graphql_skip_user_profile_image_extensions_enabled":false,"communities_web_enable_tweet_community_results_fetch":true,"c9s_tweet_anatomy_moderator_badge_enabled":true,"articles_preview_enabled":true,"responsive_web_edit_tweet_api_enabled":true,"graphql_is_translatable_rweb_tweet_is_translatable_enabled":true,"view_counts_everywhere_api_enabled":true,"longform_notetweets_consumption_enabled":true,"responsive_web_twitter_article_tweet_consumption_enabled":true,"tweet_awards_web_tipping_enabled":false,"creator_subscriptions_quote_tweet_preview_enabled":false,"freedom_of_speech_not_reach_fetch_enabled":true,"standardized_nudges_misinfo":true,"tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled":true,"rweb_video_timestamps_enabled":true,"longform_notetweets_rich_text_read_enabled":true,"longform_notetweets_inline_media_enabled":true,"responsive_web_enhance_cards_enabled":false}"#;

/// Extracts a GraphQL `queryId` for `operation_name` from X's minified client-web JS bundle.
pub fn extract_query_id_from_js_bundle(js_source: &str, operation_name: &str) -> Option<String> {
    let escaped = regex::escape(operation_name);
    let forward = format!(
        r#"queryId\s*:\s*["']([A-Za-z0-9_-]+)["']\s*,\s*operationName\s*:\s*["']{escaped}["']"#
    );
    if let Ok(re) = Regex::new(&forward) {
        if let Some(caps) = re.captures(js_source) {
            if let Some(m) = caps.get(1) {
                return Some(m.as_str().to_string());
            }
        }
    }

    let reverse = format!(
        r#"operationName\s*:\s*["']{escaped}["']\s*,\s*queryId\s*:\s*["']([A-Za-z0-9_-]+)["']"#
    );
    if let Ok(re) = Regex::new(&reverse) {
        if let Some(caps) = re.captures(js_source) {
            if let Some(m) = caps.get(1) {
                return Some(m.as_str().to_string());
            }
        }
    }

    None
}

/// Parses X's Twitter-style timestamp (`"Wed Dec 04 18:10:00 +0000 2026"`) or RFC 3339
/// into canonical UTC ISO-8601 (`...Z`).
pub fn parse_twitter_timestamp(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }

    if let Ok(dt) = DateTime::parse_from_str(trimmed, "%a %b %d %H:%M:%S %z %Y") {
        return Some(dt.with_timezone(&Utc).to_rfc3339_opts(SecondsFormat::Secs, true));
    }

    if let Ok(dt) = DateTime::parse_from_rfc3339(trimmed) {
        return Some(dt.with_timezone(&Utc).to_rfc3339_opts(SecondsFormat::Secs, true));
    }

    if let Ok(ndt) = NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%d %H:%M:%S") {
        return Some(
            DateTime::<Utc>::from_naive_utc_and_offset(ndt, Utc)
                .to_rfc3339_opts(SecondsFormat::Secs, true),
        );
    }

    None
}

pub(crate) fn normalize_domain_from_url(raw_url: &str) -> Option<String> {
    let parsed = Url::parse(raw_url).ok()?;
    let host = parsed.host_str()?.to_ascii_lowercase();
    Some(host.trim_start_matches("www.").to_string())
}

fn unwrap_tweet_result(node: &Value) -> Option<&Value> {
    let typename = node.get("__typename").and_then(Value::as_str);
    match typename {
        Some("TweetTombstone") | Some("TweetUnavailable") => None,
        Some("TweetWithVisibilityResults") => node.get("tweet").or(Some(node)),
        _ => {
            if node.get("tweet").is_some() && node.get("legacy").is_none() {
                node.get("tweet")
            } else {
                Some(node)
            }
        }
    }
}

fn extract_author(tweet_node: &Value) -> (String, String, Option<String>) {
    let user_result = tweet_node
        .pointer("/core/user_results/result")
        .unwrap_or(&Value::Null);
    let legacy = user_result.get("legacy").unwrap_or(&Value::Null);
    let core = user_result.get("core").unwrap_or(&Value::Null);
    let avatar_obj = user_result.get("avatar").unwrap_or(&Value::Null);

    let name = core
        .get("name")
        .or_else(|| legacy.get("name"))
        .and_then(Value::as_str)
        .unwrap_or("Unknown")
        .to_string();

    let handle = core
        .get("screen_name")
        .or_else(|| legacy.get("screen_name"))
        .and_then(Value::as_str)
        .unwrap_or("unknown")
        .trim_start_matches('@')
        .to_string();

    let avatar = avatar_obj
        .get("image_url")
        .or_else(|| legacy.get("profile_image_url_https"))
        .and_then(Value::as_str)
        .map(str::to_string);

    (name, handle, avatar)
}

fn extract_media(legacy: &Value) -> Vec<Value> {
    let media_arr = legacy
        .pointer("/extended_entities/media")
        .or_else(|| legacy.pointer("/entities/media"))
        .and_then(Value::as_array);

    let Some(items) = media_arr else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for item in items {
        let raw_type = item.get("type").and_then(Value::as_str).unwrap_or("photo");
        let id = item
            .get("id_str")
            .or_else(|| item.get("media_key"))
            .and_then(Value::as_str)
            .unwrap_or("media")
            .to_string();
        let media_url_https = item
            .get("media_url_https")
            .and_then(Value::as_str)
            .unwrap_or("");
        let width = item
            .pointer("/original_info/width")
            .and_then(Value::as_i64);
        let height = item
            .pointer("/original_info/height")
            .and_then(Value::as_i64);
        let alt_text = item
            .get("ext_alt_text")
            .and_then(Value::as_str)
            .map(str::to_string);

        match raw_type {
            "video" | "animated_gif" => {
                let kind = if raw_type == "animated_gif" {
                    "gif"
                } else {
                    "video"
                };
                let variants = item
                    .pointer("/video_info/variants")
                    .and_then(Value::as_array);
                let best_mp4 = variants.and_then(|vars| {
                    vars.iter()
                        .filter(|v| v.get("content_type").and_then(Value::as_str) == Some("video/mp4"))
                        .max_by_key(|v| v.get("bitrate").and_then(Value::as_i64).unwrap_or(0))
                        .and_then(|v| v.get("url").and_then(Value::as_str))
                });
                let final_url = best_mp4.unwrap_or(media_url_https);
                if final_url.is_empty() {
                    continue;
                }
                let duration_ms = item
                    .pointer("/video_info/duration_millis")
                    .and_then(Value::as_i64);

                let mut obj = json!({
                    "id": id,
                    "type": kind,
                    "url": final_url,
                });
                if !media_url_https.is_empty() {
                    obj["previewUrl"] = json!(media_url_https);
                }
                if let Some(w) = width {
                    obj["width"] = json!(w);
                }
                if let Some(h) = height {
                    obj["height"] = json!(h);
                }
                if let Some(alt) = alt_text {
                    obj["altText"] = json!(alt);
                }
                if let Some(dur) = duration_ms {
                    obj["durationMs"] = json!(dur);
                }
                out.push(obj);
            }
            _ => {
                if media_url_https.is_empty() {
                    continue;
                }
                let mut obj = json!({
                    "id": id,
                    "type": "image",
                    "url": media_url_https,
                });
                if let Some(w) = width {
                    obj["width"] = json!(w);
                }
                if let Some(h) = height {
                    obj["height"] = json!(h);
                }
                if let Some(alt) = alt_text {
                    obj["altText"] = json!(alt);
                }
                out.push(obj);
            }
        }
    }

    out
}

fn extract_links(tweet_node: &Value, legacy: &Value) -> Vec<Value> {
    let mut url_nodes: Vec<&Value> = Vec::new();
    if let Some(arr) = legacy.pointer("/entities/urls").and_then(Value::as_array) {
        url_nodes.extend(arr.iter());
    }
    if let Some(arr) = tweet_node
        .pointer("/note_tweet/note_tweet_results/result/entity_set/urls")
        .and_then(Value::as_array)
    {
        url_nodes.extend(arr.iter());
    }

    let mut out = Vec::new();
    let mut seen_expanded = std::collections::HashSet::new();

    for item in url_nodes {
        let Some(expanded) = item.get("expanded_url").and_then(Value::as_str) else {
            continue;
        };
        let Some(domain) = normalize_domain_from_url(expanded) else {
            continue;
        };
        if !seen_expanded.insert(expanded.to_string()) {
            continue;
        }
        let short_url = item
            .get("url")
            .and_then(Value::as_str)
            .unwrap_or(expanded);
        let display_url = item.get("display_url").and_then(Value::as_str);

        let mut obj = json!({
            "url": short_url,
            "expandedUrl": expanded,
            "domain": domain,
        });
        if let Some(display) = display_url {
            obj["displayUrl"] = json!(display);
        }
        out.push(obj);
    }

    out
}

fn extract_quote(tweet_node: &Value) -> Option<Value> {
    let raw_quote = tweet_node.pointer("/quoted_status_result/result")?;
    let quote_tweet = unwrap_tweet_result(raw_quote)?;
    let external_id = quote_tweet.get("rest_id").and_then(Value::as_str)?;
    let legacy = quote_tweet.get("legacy").unwrap_or(&Value::Null);
    let (author_name, author_handle, author_avatar) = extract_author(quote_tweet);

    let text = quote_tweet
        .pointer("/note_tweet/note_tweet_results/result/text")
        .and_then(Value::as_str)
        .or_else(|| legacy.get("full_text").and_then(Value::as_str))
        .unwrap_or("")
        .to_string();

    let created_at = legacy
        .get("created_at")
        .and_then(Value::as_str)
        .and_then(parse_twitter_timestamp);

    let media = extract_media(legacy);

    let mut obj = json!({
        "externalId": external_id,
        "url": format!("https://x.com/{author_handle}/status/{external_id}"),
        "authorName": author_name,
        "authorHandle": author_handle,
        "text": text,
        "media": media,
    });
    if let Some(avatar) = author_avatar {
        obj["authorAvatarUrl"] = json!(avatar);
    }
    if let Some(ts) = created_at {
        obj["createdAt"] = json!(ts);
    }
    Some(obj)
}

pub(crate) fn infer_content_type(
    text: &str,
    media: &[Value],
    links: &[Value],
    has_quote: bool,
) -> &'static str {
    let matches_any_domain = |roots: &[&str]| {
        links.iter().any(|l| {
            let domain = l.get("domain").and_then(Value::as_str).unwrap_or("");
            roots
                .iter()
                .any(|root| domain == *root || domain.ends_with(&format!(".{root}")))
        })
    };

    if matches_any_domain(&["github.com", "gitlab.com", "codeberg.org", "sr.ht"]) {
        return "repo";
    }
    if media
        .iter()
        .any(|m| m.get("type").and_then(Value::as_str) == Some("video"))
        || matches_any_domain(&["youtube.com", "youtu.be", "vimeo.com", "loom.com", "twitch.tv"])
    {
        return "video";
    }
    if matches_any_domain(&[
        "substack.com",
        "medium.com",
        "paulgraham.com",
        "arxiv.org",
        "inkandswitch.com",
        "stratechery.com",
    ]) || text.chars().count() > 600
    {
        return "article";
    }
    if has_quote {
        return "quote";
    }
    if media.iter().any(|m| {
        matches!(
            m.get("type").and_then(Value::as_str),
            Some("image") | Some("gif")
        )
    }) {
        return "image";
    }
    "tweet"
}

pub(crate) fn parse_tweet_entry_with_source(
    tweet_node: &Value,
    now: &str,
    source: &str,
) -> Option<BookmarkRecord> {
    let tweet = unwrap_tweet_result(tweet_node)?;
    let external_id = tweet.get("rest_id").and_then(Value::as_str)?.to_string();
    let legacy = tweet.get("legacy")?;

    let (author_name, author_handle, author_avatar_url) = extract_author(tweet);

    let text = tweet
        .pointer("/note_tweet/note_tweet_results/result/text")
        .and_then(Value::as_str)
        .or_else(|| legacy.get("full_text").and_then(Value::as_str))
        .unwrap_or("")
        .to_string();

    let media = extract_media(legacy);
    let links = extract_links(tweet, legacy);
    let quote = extract_quote(tweet);
    let content_type = infer_content_type(&text, &media, &links, quote.is_some()).to_string();

    let tweet_created_at = legacy
        .get("created_at")
        .and_then(Value::as_str)
        .and_then(parse_twitter_timestamp);

    let view_count = tweet
        .pointer("/views/count")
        .and_then(|v| match v {
            Value::Number(n) => n.as_i64(),
            Value::String(s) => s.parse::<i64>().ok(),
            _ => None,
        });

    Some(BookmarkRecord {
        id: new_uuid_v7(),
        external_id: external_id.clone(),
        url: format!("https://x.com/{author_handle}/status/{external_id}"),
        author_name,
        author_handle,
        author_avatar_url,
        text,
        summary: None,
        content_type,
        media: Value::Array(media),
        links: Value::Array(links),
        quote,
        thread_tweets: Value::Array(Vec::new()),
        topic_id: None,
        tag_ids: Vec::new(),
        collection_ids: Vec::new(),
        read_state: "inbox".to_string(),
        is_pinned: false,
        source: source.to_string(),
        bookmarked_at: now.to_string(),
        tweet_created_at,
        like_count: legacy.get("favorite_count").and_then(Value::as_i64),
        repost_count: legacy.get("retweet_count").and_then(Value::as_i64),
        reply_count: legacy.get("reply_count").and_then(Value::as_i64),
        view_count,
        created_at: now.to_string(),
        updated_at: now.to_string(),
        deleted_at: None,
    })
}

fn parse_tweet_entry(tweet_node: &Value, now: &str) -> Option<BookmarkRecord> {
    parse_tweet_entry_with_source(tweet_node, now, "x_session")
}

/// Parses X's GraphQL `Bookmarks` timeline payload into a `SyncPage`.
pub fn parse_bookmarks_graphql_response(body: &Value) -> Result<SyncPage, IngestionError> {
    let instructions = body
        .pointer("/data/bookmark_timeline_v2/timeline/instructions")
        .or_else(|| body.pointer("/data/bookmark_timeline/timeline/instructions"))
        .and_then(Value::as_array);

    let Some(instructions) = instructions else {
        if let Some(errors) = body.get("errors").and_then(Value::as_array) {
            let msg = errors
                .first()
                .and_then(|e| e.get("message"))
                .and_then(Value::as_str)
                .unwrap_or("GraphQL error without timeline payload");
            return Err(IngestionError::Parse(msg.to_string()));
        }
        return Err(IngestionError::Parse(
            "missing bookmark_timeline_v2.timeline.instructions in X GraphQL response".to_string(),
        ));
    };

    let now = now_iso_utc();
    let mut bookmarks = Vec::new();
    let mut next_cursor: Option<String> = None;

    for instruction in instructions {
        let Some(entries) = instruction.get("entries").and_then(Value::as_array) else {
            continue;
        };

        for entry in entries {
            let entry_id = entry.get("entryId").and_then(Value::as_str).unwrap_or("");
            let content = entry.get("content").unwrap_or(&Value::Null);
            let cursor_type = content.get("cursorType").and_then(Value::as_str);

            if entry_id.starts_with("cursor-bottom-") || cursor_type == Some("Bottom") {
                if let Some(val) = content.get("value").and_then(Value::as_str) {
                    if !val.trim().is_empty() {
                        next_cursor = Some(val.to_string());
                    }
                }
                continue;
            }

            if let Some(tweet_result) = content.pointer("/itemContent/tweet_results/result") {
                if let Some(record) = parse_tweet_entry(tweet_result, &now) {
                    bookmarks.push(record);
                }
                continue;
            }

            if let Some(items) = content.get("items").and_then(Value::as_array) {
                for module_item in items {
                    if let Some(tweet_result) =
                        module_item.pointer("/item/itemContent/tweet_results/result")
                    {
                        if let Some(record) = parse_tweet_entry(tweet_result, &now) {
                            bookmarks.push(record);
                        }
                    }
                }
            }
        }
    }

    Ok(SyncPage {
        bookmarks,
        next_cursor,
    })
}

/// Loads X web-session `auth_token` and `ct0` cookies from the SecretStore.
pub(crate) fn load_x_session_cookies(
    secrets: &dyn SecretStore,
) -> Result<XSessionCookies, IngestionError> {
    let auth_token = secrets
        .get(&SecretKey::XSessionAuthToken)
        .map_err(|e| IngestionError::MissingCredentials(e.to_string()))?
        .ok_or_else(|| {
            IngestionError::MissingCredentials("X session auth_token not found".to_string())
        })?;
    let ct0 = secrets
        .get(&SecretKey::XSessionCt0)
        .map_err(|e| IngestionError::MissingCredentials(e.to_string()))?
        .ok_or_else(|| {
            IngestionError::MissingCredentials("X session ct0 CSRF token not found".to_string())
        })?;

    Ok(XSessionCookies { auth_token, ct0 })
}

/// Discovers a GraphQL `queryId` for `operation_name` from X's client-web JS bundles.
pub(crate) async fn discover_operation_query_id(
    client: &reqwest::Client,
    cookies: &XSessionCookies,
    operation_name: &str,
) -> Result<String, IngestionError> {
    let cookie_header = format!("auth_token={}; ct0={}", cookies.auth_token, cookies.ct0);
    let html = client
        .get(X_BOOKMARKS_PAGE_URL)
        .header(USER_AGENT, WEB_USER_AGENT)
        .header(COOKIE, cookie_header)
        .send()
        .await
        .map_err(|e| IngestionError::Network(e.to_string()))?
        .text()
        .await
        .map_err(|e| IngestionError::Network(e.to_string()))?;

    let bundle_re = Regex::new(
        r#"https://abs\.twimg\.com/responsive-web/client-web[^"'\s<>]+\.js"#,
    )
    .map_err(|e| IngestionError::QueryIdUnavailable(e.to_string()))?;

    let mut bundle_urls: Vec<String> = bundle_re
        .find_iter(&html)
        .map(|m| m.as_str().to_string())
        .collect();
    bundle_urls.sort_by_key(|u| if u.contains("main.") { 0 } else { 1 });
    bundle_urls.dedup();

    for bundle_url in bundle_urls.into_iter().take(5) {
        let Ok(resp) = client
            .get(&bundle_url)
            .header(USER_AGENT, WEB_USER_AGENT)
            .send()
            .await
        else {
            continue;
        };
        let Ok(js_source) = resp.text().await else {
            continue;
        };
        if let Some(found_id) = extract_query_id_from_js_bundle(&js_source, operation_name) {
            return Ok(found_id);
        }
    }

    Err(IngestionError::QueryIdUnavailable(format!(
        "{operation_name} operation was not found in X client-web JS bundles"
    )))
}

/// Authenticated X web-session GraphQL `Bookmarks` source using cookies from OS Keychain.
pub struct XSessionSource {
    secrets: Arc<dyn SecretStore>,
    client: reqwest::Client,
    query_id: RwLock<String>,
}

impl XSessionSource {
    pub fn new(secrets: Arc<dyn SecretStore>) -> Self {
        let client = reqwest::Client::builder()
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            secrets,
            client,
            query_id: RwLock::new(DEFAULT_BOOKMARKS_QUERY_ID.to_string()),
        }
    }

    fn load_cookies(&self) -> Result<XSessionCookies, IngestionError> {
        load_x_session_cookies(self.secrets.as_ref())
    }

    async fn execute_bookmarks_request(
        &self,
        cookies: &XSessionCookies,
        query_id: &str,
        cursor: Option<&str>,
        page_size: usize,
    ) -> Result<reqwest::Response, IngestionError> {
        let mut variables = json!({
            "count": page_size.clamp(1, 100),
            "includePromotedContent": false,
        });
        if let Some(c) = cursor {
            variables["cursor"] = json!(c);
        }

        let endpoint = format!("https://x.com/i/api/graphql/{query_id}/Bookmarks");
        let url = Url::parse_with_params(
            &endpoint,
            &[
                ("variables", variables.to_string()),
                ("features", BOOKMARKS_FEATURES_JSON.to_string()),
            ],
        )
        .map_err(|e| IngestionError::Network(e.to_string()))?;

        let cookie_header = format!("auth_token={}; ct0={}", cookies.auth_token, cookies.ct0);

        self.client
            .get(url)
            .header(AUTHORIZATION, format!("Bearer {X_PUBLIC_BEARER_TOKEN}"))
            .header("x-csrf-token", &cookies.ct0)
            .header("x-twitter-auth-type", "OAuth2Session")
            .header("x-twitter-active-user", "yes")
            .header(USER_AGENT, WEB_USER_AGENT)
            .header(COOKIE, cookie_header)
            .send()
            .await
            .map_err(|e| IngestionError::Network(e.to_string()))
    }

    /// Discovers the current `Bookmarks` GraphQL query ID from X's client-web JS bundles.
    async fn discover_bookmarks_query_id(
        &self,
        cookies: &XSessionCookies,
    ) -> Result<String, IngestionError> {
        let found_id = discover_operation_query_id(&self.client, cookies, "Bookmarks").await?;
        if let Ok(mut guard) = self.query_id.write() {
            *guard = found_id.clone();
        }
        Ok(found_id)
    }
}

#[async_trait]
impl BookmarkSource for XSessionSource {
    fn source_id(&self) -> &'static str {
        "x_session"
    }

    async fn fetch_page(
        &self,
        cursor: Option<&str>,
        page_size: usize,
    ) -> Result<SyncPage, IngestionError> {
        let cookies = self.load_cookies()?;
        let current_query_id = self
            .query_id
            .read()
            .map(|g| g.clone())
            .unwrap_or_else(|_| DEFAULT_BOOKMARKS_QUERY_ID.to_string());

        let mut response = self
            .execute_bookmarks_request(&cookies, &current_query_id, cursor, page_size)
            .await?;

        if response.status() == StatusCode::NOT_FOUND {
            let refreshed_id = self.discover_bookmarks_query_id(&cookies).await?;
            response = self
                .execute_bookmarks_request(&cookies, &refreshed_id, cursor, page_size)
                .await?;
        }

        match response.status() {
            StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => {
                return Err(IngestionError::AuthExpired);
            }
            StatusCode::TOO_MANY_REQUESTS => {
                let retry_after_secs = response
                    .headers()
                    .get("retry-after")
                    .and_then(|v| v.to_str().ok())
                    .and_then(|s| s.parse::<u64>().ok());
                return Err(IngestionError::RateLimited { retry_after_secs });
            }
            status if !status.is_success() => {
                return Err(IngestionError::Network(format!(
                    "X GraphQL Bookmarks returned HTTP {status}"
                )));
            }
            _ => {}
        }

        let body: Value = response
            .json()
            .await
            .map_err(|e| IngestionError::Parse(e.to_string()))?;

        parse_bookmarks_graphql_response(&body)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_twitter_timestamp_normalizes_to_utc_iso8601() {
        assert_eq!(
            parse_twitter_timestamp("Fri Dec 04 18:10:00 +0000 2026").as_deref(),
            Some("2026-12-04T18:10:00Z")
        );
        assert_eq!(
            parse_twitter_timestamp("2026-12-06T12:30:00+05:30").as_deref(),
            Some("2026-12-06T07:00:00Z")
        );
        assert_eq!(parse_twitter_timestamp("   "), None);
    }

    #[test]
    fn extract_query_id_from_js_bundle_handles_both_key_orderings() {
        let bundle_forward =
            r#"e.exports={queryId:"AbCd_1234-xyz",operationName:"Bookmarks",operationType:"query"}"#;
        assert_eq!(
            extract_query_id_from_js_bundle(bundle_forward, "Bookmarks").as_deref(),
            Some("AbCd_1234-xyz")
        );

        let bundle_reverse =
            r#"operationName:'Bookmarks',queryId:'ZyXw9876_id',metadata:{}"#;
        assert_eq!(
            extract_query_id_from_js_bundle(bundle_reverse, "Bookmarks").as_deref(),
            Some("ZyXw9876_id")
        );

        assert_eq!(
            extract_query_id_from_js_bundle(bundle_forward, "HomeTimeline"),
            None
        );
    }

    #[test]
    fn parse_bookmarks_graphql_response_handles_visibility_notetweet_media_quote_and_cursor() {
        let fixture: Value = serde_json::from_str(
            r#"{
                "data": {
                    "bookmark_timeline_v2": {
                        "timeline": {
                            "instructions": [
                                {
                                    "type": "TimelineAddEntries",
                                    "entries": [
                                        {
                                            "entryId": "tweet-1890001",
                                            "content": {
                                                "itemContent": {
                                                    "tweet_results": {
                                                        "result": {
                                                            "__typename": "TweetWithVisibilityResults",
                                                            "tweet": {
                                                                "rest_id": "1890001",
                                                                "core": {
                                                                    "user_results": {
                                                                        "result": {
                                                                            "core": {
                                                                                "name": "Tejas",
                                                                                "screen_name": "xt3jas"
                                                                            },
                                                                            "avatar": {
                                                                                "image_url": "https://pbs.twimg.com/profile_images/1/avatar.jpg"
                                                                            }
                                                                        }
                                                                    }
                                                                },
                                                                "views": { "count": "4250" },
                                                                "note_tweet": {
                                                                    "note_tweet_results": {
                                                                        "result": {
                                                                            "text": "Long-form note_tweet text exceeding 280 characters explaining how Tessel syncs X bookmarks locally into SQLite FTS5 with zero telemetry and optional Obsidian vault mirroring.",
                                                                            "entity_set": {
                                                                                "urls": [
                                                                                    {
                                                                                        "url": "https://t.co/gh1",
                                                                                        "expanded_url": "https://www.github.com/xt3jas/Tessel",
                                                                                        "display_url": "github.com/xt3jas/Tessel"
                                                                                    }
                                                                                ]
                                                                            }
                                                                        }
                                                                    }
                                                                },
                                                                "legacy": {
                                                                    "created_at": "Fri Dec 04 18:10:00 +0000 2026",
                                                                    "full_text": "Truncated text...",
                                                                    "favorite_count": 120,
                                                                    "retweet_count": 18,
                                                                    "reply_count": 7,
                                                                    "entities": { "urls": [] },
                                                                    "extended_entities": {
                                                                        "media": [
                                                                            {
                                                                                "id_str": "m1",
                                                                                "type": "photo",
                                                                                "media_url_https": "https://pbs.twimg.com/media/shot.png",
                                                                                "original_info": { "width": 1200, "height": 800 },
                                                                                "ext_alt_text": "Tessel screenshot"
                                                                            }
                                                                        ]
                                                                    }
                                                                },
                                                                "quoted_status_result": {
                                                                    "result": {
                                                                        "__typename": "Tweet",
                                                                        "rest_id": "1890000",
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
                                                                            "full_text": "Tauri 2 native desktop."
                                                                        }
                                                                    }
                                                                }
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                        },
                                        {
                                            "entryId": "tweet-1890002",
                                            "content": {
                                                "itemContent": {
                                                    "tweet_results": {
                                                        "result": {
                                                            "__typename": "Tweet",
                                                            "rest_id": "1890002",
                                                            "core": {
                                                                "user_results": {
                                                                    "result": {
                                                                        "legacy": {
                                                                            "name": "Video Demo",
                                                                            "screen_name": "videodev"
                                                                        }
                                                                    }
                                                                }
                                                            },
                                                            "legacy": {
                                                                "created_at": "Fri Dec 04 19:00:00 +0000 2026",
                                                                "full_text": "Shader animation demo",
                                                                "extended_entities": {
                                                                    "media": [
                                                                        {
                                                                            "id_str": "vid1",
                                                                            "type": "video",
                                                                            "media_url_https": "https://pbs.twimg.com/ext_tw_video_thumb/1.jpg",
                                                                            "video_info": {
                                                                                "duration_millis": 15000,
                                                                                "variants": [
                                                                                    { "content_type": "application/x-mpegURL", "url": "https://video.twimg.com/1.m3u8" },
                                                                                    { "bitrate": 832000, "content_type": "video/mp4", "url": "https://video.twimg.com/low.mp4" },
                                                                                    { "bitrate": 2176000, "content_type": "video/mp4", "url": "https://video.twimg.com/high.mp4" }
                                                                                ]
                                                                            }
                                                                        }
                                                                    ]
                                                                }
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                        },
                                        {
                                            "entryId": "tweet-tombstone",
                                            "content": {
                                                "itemContent": {
                                                    "tweet_results": {
                                                        "result": {
                                                            "__typename": "TweetTombstone"
                                                        }
                                                    }
                                                }
                                            }
                                        },
                                        {
                                            "entryId": "cursor-bottom-123",
                                            "content": {
                                                "cursorType": "Bottom",
                                                "value": "DAABCgAB-next-cursor-xyz"
                                            }
                                        }
                                    ]
                                }
                            ]
                        }
                    }
                }
            }"#,
        )
        .unwrap();

        let page = parse_bookmarks_graphql_response(&fixture).unwrap();
        assert_eq!(page.next_cursor.as_deref(), Some("DAABCgAB-next-cursor-xyz"));
        assert_eq!(page.bookmarks.len(), 2);

        let first = &page.bookmarks[0];
        assert_eq!(first.external_id, "1890001");
        assert_eq!(first.tweet_created_at.as_deref(), Some("2026-12-04T18:10:00Z"));
        assert_eq!(first.author_handle, "xt3jas");
        assert!(first.text.starts_with("Long-form note_tweet text"));
        assert_eq!(first.content_type, "repo");
        assert_eq!(first.view_count, Some(4250));
        assert_eq!(first.like_count, Some(120));
        assert_eq!(first.links[0]["domain"], "github.com");
        assert_eq!(first.media[0]["type"], "image");
        assert_eq!(
            first.quote.as_ref().unwrap()["authorHandle"],
            "TauriApps"
        );

        let second = &page.bookmarks[1];
        assert_eq!(second.external_id, "1890002");
        assert_eq!(second.content_type, "video");
        assert_eq!(second.media[0]["url"], "https://video.twimg.com/high.mp4");
        assert_eq!(second.media[0]["durationMs"], 15000);
    }
}
