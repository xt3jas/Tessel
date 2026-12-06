use regex::Regex;
use reqwest::header::{AUTHORIZATION, COOKIE, USER_AGENT};
use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use url::Url;

use crate::db::models::{new_uuid_v7, now_iso_utc};
use crate::db::{BookmarkRecord, Database};
use crate::secrets::SecretStore;

use super::login_window::XSessionCookies;
use super::source::IngestionError;
use super::x_session::{
    discover_operation_query_id, infer_content_type, load_x_session_cookies,
    normalize_domain_from_url, parse_tweet_entry_with_source, parse_twitter_timestamp,
    BOOKMARKS_FEATURES_JSON, WEB_USER_AGENT, X_PUBLIC_BEARER_TOKEN,
};

pub const DEFAULT_TWEET_DETAIL_QUERY_ID: &str = "nBS-WpgA6ZG0CyNHD517JQ";

const ALLOWED_X_HOSTS: [&str; 11] = [
    "x.com",
    "www.x.com",
    "mobile.x.com",
    "twitter.com",
    "www.twitter.com",
    "mobile.twitter.com",
    "vxtwitter.com",
    "fxtwitter.com",
    "fixupx.com",
    "twittpr.com",
    "girlcockx.com",
];

/// Parsed X/Twitter status URL or bare numeric tweet ID.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedStatusUrl {
    pub tweet_id: String,
    pub author_handle: Option<String>,
    pub canonical_url: String,
}

fn is_valid_tweet_id(candidate: &str) -> bool {
    let len = candidate.len();
    (10..=25).contains(&len) && candidate.chars().all(|c| c.is_ascii_digit())
}

/// Parses an X/Twitter status URL (or bare numeric tweet ID) into canonical parts.
pub fn parse_x_status_url(input: &str) -> Result<ParsedStatusUrl, IngestionError> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err(IngestionError::Parse(
            "X status URL or tweet ID cannot be empty".to_string(),
        ));
    }

    if is_valid_tweet_id(trimmed) {
        return Ok(ParsedStatusUrl {
            tweet_id: trimmed.to_string(),
            author_handle: None,
            canonical_url: format!("https://x.com/i/status/{trimmed}"),
        });
    }

    let with_scheme = if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    };

    let parsed = Url::parse(&with_scheme)
        .map_err(|e| IngestionError::Parse(format!("invalid X URL: {e}")))?;

    let host = parsed
        .host_str()
        .map(str::to_ascii_lowercase)
        .ok_or_else(|| IngestionError::Parse("X URL is missing a host".to_string()))?;

    if !ALLOWED_X_HOSTS.contains(&host.as_str()) {
        return Err(IngestionError::Parse(format!(
            "unsupported host `{host}`: expected x.com or twitter.com status URL"
        )));
    }

    let segments: Vec<&str> = parsed
        .path_segments()
        .map(|s| s.filter(|seg| !seg.is_empty()).collect())
        .unwrap_or_default();

    for (idx, seg) in segments.iter().enumerate() {
        if (*seg == "status" || *seg == "statuses") && idx + 1 < segments.len() {
            let tweet_id = segments[idx + 1];
            if !is_valid_tweet_id(tweet_id) {
                return Err(IngestionError::Parse(format!(
                    "invalid tweet ID `{tweet_id}` in status URL"
                )));
            }

            let author_handle = if idx >= 1 {
                let candidate = segments[idx - 1];
                if candidate != "i" && !candidate.is_empty() {
                    Some(candidate.trim_start_matches('@').to_string())
                } else {
                    None
                }
            } else {
                None
            };

            let canonical_url = match &author_handle {
                Some(handle) => format!("https://x.com/{handle}/status/{tweet_id}"),
                None => format!("https://x.com/i/status/{tweet_id}"),
            };

            return Ok(ParsedStatusUrl {
                tweet_id: tweet_id.to_string(),
                author_handle,
                canonical_url,
            });
        }
    }

    Err(IngestionError::Parse(
        "URL path does not point to an X status (`/handle/status/<id>`)".to_string(),
    ))
}

fn to_base36(mut integer: u64) -> String {
    const DIGITS: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    if integer == 0 {
        return "0".to_string();
    }
    let mut buf = Vec::new();
    while integer > 0 {
        buf.push(DIGITS[(integer % 36) as usize]);
        integer /= 36;
    }
    buf.reverse();
    String::from_utf8(buf).unwrap_or_else(|_| "0".to_string())
}

/// Computes X's lightweight syndication token parameter (`((id / 1e15) * PI)` in base-36).
pub fn compute_syndication_token(tweet_id: &str) -> String {
    let Ok(id_num) = tweet_id.parse::<f64>() else {
        return "0".to_string();
    };
    let value = (id_num / 1e15_f64) * std::f64::consts::PI;
    if !value.is_finite() || value <= 0.0 {
        return "0".to_string();
    }

    let integer_part = value.trunc() as u64;
    let mut frac = value.fract();
    let mut frac_chars = String::new();
    const DIGITS: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    for _ in 0..8 {
        frac *= 36.0;
        let digit = frac.trunc() as usize;
        frac -= frac.trunc();
        if let Some(&ch) = DIGITS.get(digit) {
            frac_chars.push(ch as char);
        }
    }

    let combined = format!("{}{}", to_base36(integer_part), frac_chars);
    let stripped: String = combined.chars().filter(|c| *c != '0' && *c != '.').collect();
    if stripped.is_empty() {
        "1".to_string()
    } else {
        stripped
    }
}

fn build_thread_tweet_json(record: &BookmarkRecord, bookmark_id: &str, position: usize) -> Value {
    json!({
        "id": new_uuid_v7(),
        "bookmarkId": bookmark_id,
        "externalId": record.external_id,
        "position": position,
        "text": record.text,
        "media": record.media,
        "links": record.links,
        "createdAt": record.tweet_created_at.clone().unwrap_or_else(|| record.created_at.clone()),
    })
}

/// Parses X's GraphQL `TweetDetail` conversation payload, extracting the focal tweet and
/// stitching same-author self-replies into `thread_tweets`.
pub fn parse_tweet_detail_graphql_response(
    body: &Value,
    target_tweet_id: &str,
) -> Result<BookmarkRecord, IngestionError> {
    let instructions = body
        .pointer("/data/threaded_conversation_with_injections_v2/instructions")
        .and_then(Value::as_array)
        .ok_or_else(|| {
            IngestionError::Parse(
                "missing threaded_conversation_with_injections_v2.instructions in TweetDetail response".to_string(),
            )
        })?;

    let now = now_iso_utc();
    let mut collected: Vec<BookmarkRecord> = Vec::new();
    let mut seen_ids = std::collections::HashSet::new();

    let mut push_tweet = |node: &Value| {
        if let Some(rec) = parse_tweet_entry_with_source(node, &now, "paste_url") {
            if seen_ids.insert(rec.external_id.clone()) {
                collected.push(rec);
            }
        }
    };

    for instruction in instructions {
        let Some(entries) = instruction.get("entries").and_then(Value::as_array) else {
            continue;
        };

        for entry in entries {
            let content = entry.get("content").unwrap_or(&Value::Null);
            if let Some(tweet_result) = content.pointer("/itemContent/tweet_results/result") {
                push_tweet(tweet_result);
            }
            if let Some(items) = content.get("items").and_then(Value::as_array) {
                for item in items {
                    if let Some(tweet_result) = item.pointer("/item/itemContent/tweet_results/result")
                    {
                        push_tweet(tweet_result);
                    }
                }
            }
        }
    }

    let focal_idx = collected
        .iter()
        .position(|r| r.external_id == target_tweet_id)
        .or_else(|| if collected.is_empty() { None } else { Some(0) })
        .ok_or_else(|| {
            IngestionError::Parse(format!(
                "tweet {target_tweet_id} was not found in TweetDetail response"
            ))
        })?;

    let mut focal = collected[focal_idx].clone();
    let focal_handle = focal.author_handle.to_ascii_lowercase();

    let mut thread_tweets = Vec::new();
    for (idx, item) in collected.iter().enumerate() {
        if idx > focal_idx && item.author_handle.to_ascii_lowercase() == focal_handle {
            let position = thread_tweets.len();
            thread_tweets.push(build_thread_tweet_json(item, &focal.id, position));
        }
    }

    if !thread_tweets.is_empty() {
        focal.thread_tweets = Value::Array(thread_tweets);
        focal.content_type = "thread".to_string();
    }

    Ok(focal)
}

/// Parses X's public `cdn.syndication.twimg.com/tweet-result` JSON payload.
pub fn parse_syndication_tweet_response(body: &Value) -> Result<BookmarkRecord, IngestionError> {
    let external_id = body
        .get("id_str")
        .and_then(Value::as_str)
        .ok_or_else(|| IngestionError::Parse("missing id_str in syndication payload".to_string()))?
        .to_string();

    let user = body.get("user").unwrap_or(&Value::Null);
    let author_name = user
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or("Unknown")
        .to_string();
    let author_handle = user
        .get("screen_name")
        .and_then(Value::as_str)
        .unwrap_or("unknown")
        .trim_start_matches('@')
        .to_string();
    let author_avatar_url = user
        .get("profile_image_url_https")
        .and_then(Value::as_str)
        .map(str::to_string);

    let text = body
        .get("text")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();

    let mut media = Vec::new();
    if let Some(details) = body.get("mediaDetails").and_then(Value::as_array) {
        for item in details {
            let raw_type = item.get("type").and_then(Value::as_str).unwrap_or("photo");
            let id = item
                .get("id_str")
                .or_else(|| item.get("media_key"))
                .and_then(Value::as_str)
                .unwrap_or("media")
                .to_string();
            let thumb = item
                .get("media_url_https")
                .and_then(Value::as_str)
                .unwrap_or("");
            let kind = match raw_type {
                "video" => "video",
                "animated_gif" => "gif",
                _ => "image",
            };
            let best_mp4 = item
                .pointer("/video_info/variants")
                .and_then(Value::as_array)
                .and_then(|vars| {
                    vars.iter()
                        .filter(|v| v.get("content_type").and_then(Value::as_str) == Some("video/mp4"))
                        .max_by_key(|v| v.get("bitrate").and_then(Value::as_i64).unwrap_or(0))
                        .and_then(|v| v.get("url").and_then(Value::as_str))
                });
            let url = best_mp4.unwrap_or(thumb);
            if url.is_empty() {
                continue;
            }
            let mut obj = json!({
                "id": id,
                "type": kind,
                "url": url,
            });
            if !thumb.is_empty() && best_mp4.is_some() {
                obj["previewUrl"] = json!(thumb);
            }
            media.push(obj);
        }
    } else if let Some(photos) = body.get("photos").and_then(Value::as_array) {
        for (idx, photo) in photos.iter().enumerate() {
            if let Some(url) = photo.get("url").and_then(Value::as_str) {
                media.push(json!({
                    "id": format!("photo-{idx}"),
                    "type": "image",
                    "url": url,
                    "width": photo.get("width").and_then(Value::as_i64),
                    "height": photo.get("height").and_then(Value::as_i64),
                }));
            }
        }
    }

    let mut links = Vec::new();
    if let Some(urls) = body.pointer("/entities/urls").and_then(Value::as_array) {
        for item in urls {
            let Some(expanded) = item.get("expanded_url").and_then(Value::as_str) else {
                continue;
            };
            let Some(domain) = normalize_domain_from_url(expanded) else {
                continue;
            };
            let short = item.get("url").and_then(Value::as_str).unwrap_or(expanded);
            let mut obj = json!({
                "url": short,
                "expandedUrl": expanded,
                "domain": domain,
            });
            if let Some(display) = item.get("display_url").and_then(Value::as_str) {
                obj["displayUrl"] = json!(display);
            }
            links.push(obj);
        }
    }

    let quote = body.get("quoted_tweet").and_then(|qt| {
        let qt_id = qt.get("id_str").and_then(Value::as_str)?;
        let qt_user = qt.get("user").unwrap_or(&Value::Null);
        let qt_handle = qt_user
            .get("screen_name")
            .and_then(Value::as_str)
            .unwrap_or("unknown");
        let qt_name = qt_user
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("Unknown");
        let qt_text = qt.get("text").and_then(Value::as_str).unwrap_or("");
        Some(json!({
            "externalId": qt_id,
            "url": format!("https://x.com/{qt_handle}/status/{qt_id}"),
            "authorName": qt_name,
            "authorHandle": qt_handle,
            "text": qt_text,
            "media": [],
        }))
    });

    let tweet_created_at = body
        .get("created_at")
        .and_then(Value::as_str)
        .and_then(parse_twitter_timestamp);

    let now = now_iso_utc();
    let content_type = infer_content_type(&text, &media, &links, quote.is_some()).to_string();

    Ok(BookmarkRecord {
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
        source: "paste_url".to_string(),
        bookmarked_at: now.clone(),
        tweet_created_at,
        like_count: body.get("favorite_count").and_then(Value::as_i64),
        repost_count: None,
        reply_count: body.get("conversation_count").and_then(Value::as_i64),
        view_count: None,
        created_at: now.clone(),
        updated_at: now,
        deleted_at: None,
    })
}

fn strip_html_tags(raw: &str) -> String {
    let re = Regex::new(r"<[^>]+>").ok();
    let without_tags = match re {
        Some(pattern) => pattern.replace_all(raw, " ").to_string(),
        None => raw.to_string(),
    };
    without_tags
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Parses X's public oEmbed JSON response when rich GraphQL / syndication endpoints are unavailable.
pub fn parse_oembed_fallback_response(
    body: &Value,
    parsed: &ParsedStatusUrl,
) -> Result<BookmarkRecord, IngestionError> {
    let author_name = body
        .get("author_name")
        .and_then(Value::as_str)
        .unwrap_or("Unknown")
        .to_string();

    let handle_from_url = body
        .get("author_url")
        .and_then(Value::as_str)
        .and_then(|u| Url::parse(u).ok())
        .and_then(|u| {
            u.path_segments()
                .and_then(|mut segs| segs.find(|s| !s.is_empty()).map(str::to_string))
        });

    let author_handle = handle_from_url
        .or_else(|| parsed.author_handle.clone())
        .unwrap_or_else(|| "unknown".to_string());

    let html = body
        .get("html")
        .and_then(Value::as_str)
        .ok_or_else(|| IngestionError::Parse("missing html field in oEmbed payload".to_string()))?;

    let text = strip_html_tags(html);
    let now = now_iso_utc();

    Ok(BookmarkRecord {
        id: new_uuid_v7(),
        external_id: parsed.tweet_id.clone(),
        url: format!("https://x.com/{author_handle}/status/{}", parsed.tweet_id),
        author_name,
        author_handle,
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
        source: "paste_url".to_string(),
        bookmarked_at: now.clone(),
        tweet_created_at: None,
        like_count: None,
        repost_count: None,
        reply_count: None,
        view_count: None,
        created_at: now.clone(),
        updated_at: now,
        deleted_at: None,
    })
}

async fn execute_tweet_detail_request(
    client: &reqwest::Client,
    cookies: &XSessionCookies,
    query_id: &str,
    tweet_id: &str,
) -> Result<reqwest::Response, IngestionError> {
    let variables = json!({
        "focalTweetId": tweet_id,
        "with_rux_injections": false,
        "rankingMode": "Relevance",
        "includePromotedContent": false,
        "withCommunity": true,
        "withQuickPromoteEligibilityTweetFields": true,
        "withBirdwatchNotes": true,
        "withVoice": true,
    });
    let endpoint = format!("https://x.com/i/api/graphql/{query_id}/TweetDetail");
    let url = Url::parse_with_params(
        &endpoint,
        &[
            ("variables", variables.to_string()),
            ("features", BOOKMARKS_FEATURES_JSON.to_string()),
        ],
    )
    .map_err(|e| IngestionError::Network(e.to_string()))?;

    let cookie_header = format!("auth_token={}; ct0={}", cookies.auth_token, cookies.ct0);

    client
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

async fn fetch_via_tweet_detail(
    client: &reqwest::Client,
    cookies: &XSessionCookies,
    tweet_id: &str,
) -> Result<BookmarkRecord, IngestionError> {
    let mut response =
        execute_tweet_detail_request(client, cookies, DEFAULT_TWEET_DETAIL_QUERY_ID, tweet_id)
            .await?;

    if response.status() == StatusCode::NOT_FOUND {
        let refreshed_id = discover_operation_query_id(client, cookies, "TweetDetail").await?;
        response = execute_tweet_detail_request(client, cookies, &refreshed_id, tweet_id).await?;
    }

    if response.status() == StatusCode::UNAUTHORIZED || response.status() == StatusCode::FORBIDDEN {
        return Err(IngestionError::AuthExpired);
    }

    if !response.status().is_success() {
        return Err(IngestionError::Network(format!(
            "X TweetDetail returned HTTP {}",
            response.status()
        )));
    }

    let body: Value = response
        .json()
        .await
        .map_err(|e| IngestionError::Parse(e.to_string()))?;

    parse_tweet_detail_graphql_response(&body, tweet_id)
}

async fn fetch_via_syndication(
    client: &reqwest::Client,
    tweet_id: &str,
) -> Result<BookmarkRecord, IngestionError> {
    let token = compute_syndication_token(tweet_id);
    let url = Url::parse_with_params(
        "https://cdn.syndication.twimg.com/tweet-result",
        &[("id", tweet_id), ("token", token.as_str()), ("lang", "en")],
    )
    .map_err(|e| IngestionError::Network(e.to_string()))?;

    let resp = client
        .get(url)
        .header(USER_AGENT, WEB_USER_AGENT)
        .send()
        .await
        .map_err(|e| IngestionError::Network(e.to_string()))?;

    if !resp.status().is_success() {
        return Err(IngestionError::Network(format!(
            "X syndication returned HTTP {}",
            resp.status()
        )));
    }

    let body: Value = resp
        .json()
        .await
        .map_err(|e| IngestionError::Parse(e.to_string()))?;

    parse_syndication_tweet_response(&body)
}

async fn fetch_via_oembed(
    client: &reqwest::Client,
    parsed: &ParsedStatusUrl,
) -> Result<BookmarkRecord, IngestionError> {
    let url = Url::parse_with_params(
        "https://publish.twitter.com/oembed",
        &[("url", parsed.canonical_url.as_str()), ("omit_script", "true")],
    )
    .map_err(|e| IngestionError::Network(e.to_string()))?;

    let resp = client
        .get(url)
        .header(USER_AGENT, WEB_USER_AGENT)
        .send()
        .await
        .map_err(|e| IngestionError::Network(e.to_string()))?;

    if !resp.status().is_success() {
        return Err(IngestionError::Network(format!(
            "X oEmbed returned HTTP {}",
            resp.status()
        )));
    }

    let body: Value = resp
        .json()
        .await
        .map_err(|e| IngestionError::Parse(e.to_string()))?;

    parse_oembed_fallback_response(&body, parsed)
}

/// Resolves any pasted X status URL (or tweet ID) on demand:
/// 1) Authenticated GraphQL `TweetDetail` (full thread + metrics) if cookies are in Keychain,
/// 2) Public `cdn.syndication.twimg.com/tweet-result`,
/// 3) Public `publish.twitter.com/oembed` text fallback.
pub async fn resolve_pasted_url(
    url_or_id: &str,
    secrets: &dyn SecretStore,
) -> Result<BookmarkRecord, IngestionError> {
    let parsed = parse_x_status_url(url_or_id)?;
    let client = reqwest::Client::builder()
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());

    let mut errors = Vec::new();

    if let Ok(cookies) = load_x_session_cookies(secrets) {
        match fetch_via_tweet_detail(&client, &cookies, &parsed.tweet_id).await {
            Ok(record) => return Ok(record),
            Err(err) => errors.push(format!("TweetDetail: {err}")),
        }
    }

    match fetch_via_syndication(&client, &parsed.tweet_id).await {
        Ok(record) => return Ok(record),
        Err(err) => errors.push(format!("Syndication: {err}")),
    }

    match fetch_via_oembed(&client, &parsed).await {
        Ok(record) => Ok(record),
        Err(err) => {
            errors.push(format!("oEmbed: {err}"));
            Err(IngestionError::Network(format!(
                "could not resolve pasted X bookmark ({})",
                errors.join("; ")
            )))
        }
    }
}

/// Resolves a pasted X status URL or tweet ID and saves it directly into SQLite.
pub async fn fetch_and_store_pasted_url(
    url_or_id: &str,
    secrets: &dyn SecretStore,
    db: &Database,
) -> Result<BookmarkRecord, IngestionError> {
    let record = resolve_pasted_url(url_or_id, secrets).await?;
    db.upsert_bookmark(&record)?;
    Ok(record)
}
