use std::collections::HashMap;
use std::sync::{Arc, RwLock};

use async_trait::async_trait;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine as _;
use reqwest::header::AUTHORIZATION;
use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use url::Url;
use uuid::Uuid;

use crate::db::models::{new_uuid_v7, now_iso_utc};
use crate::db::BookmarkRecord;
use crate::secrets::{SecretKey, SecretStore};

use super::source::{BookmarkSource, IngestionError, SyncPage};
use super::x_session::{infer_content_type, normalize_domain_from_url, parse_twitter_timestamp};

pub const X_OAUTH2_AUTHORIZE_URL: &str = "https://x.com/i/oauth2/authorize";
pub const X_OAUTH2_TOKEN_URL: &str = "https://api.x.com/2/oauth2/token";
pub const X_API_V2_BASE_URL: &str = "https://api.x.com/2";
pub const DEFAULT_X_API_SCOPES: [&str; 4] = [
    "bookmark.read",
    "tweet.read",
    "users.read",
    "offline.access",
];

/// Generated OAuth 2.0 PKCE challenge and authorization URL for Official X API v2.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PkceChallenge {
    pub code_verifier: String,
    pub code_challenge: String,
    pub state: String,
    pub authorize_url: String,
}

/// OAuth 2.0 token response returned by `https://api.x.com/2/oauth2/token`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct XApiTokenResponse {
    pub access_token: String,
    #[serde(default)]
    pub refresh_token: Option<String>,
    #[serde(default)]
    pub expires_in: Option<u64>,
    #[serde(default)]
    pub scope: Option<String>,
}

/// Generates a CSPRNG OAuth 2.0 PKCE (RFC 7636 `S256`) challenge and X authorize URL.
pub fn create_pkce_challenge(
    client_id: &str,
    redirect_uri: &str,
    scopes: Option<&[&str]>,
) -> Result<PkceChallenge, IngestionError> {
    let trimmed_client = client_id.trim();
    if trimmed_client.is_empty() {
        return Err(IngestionError::MissingCredentials(
            "X API v2 client_id cannot be empty".to_string(),
        ));
    }

    let trimmed_redirect = redirect_uri.trim();
    Url::parse(trimmed_redirect)
        .map_err(|e| IngestionError::Parse(format!("invalid OAuth redirect URI: {e}")))?;

    let mut verifier_bytes = [0_u8; 32];
    verifier_bytes[..16].copy_from_slice(Uuid::new_v4().as_bytes());
    verifier_bytes[16..].copy_from_slice(Uuid::new_v4().as_bytes());
    let code_verifier = URL_SAFE_NO_PAD.encode(verifier_bytes);

    let digest = Sha256::digest(code_verifier.as_bytes());
    let code_challenge = URL_SAFE_NO_PAD.encode(digest.as_slice());
    let state = URL_SAFE_NO_PAD.encode(Uuid::new_v4().as_bytes());

    let scope_str = scopes
        .filter(|s| !s.is_empty())
        .map(|s| s.join(" "))
        .unwrap_or_else(|| DEFAULT_X_API_SCOPES.join(" "));

    let authorize_url = Url::parse_with_params(
        X_OAUTH2_AUTHORIZE_URL,
        &[
            ("response_type", "code"),
            ("client_id", trimmed_client),
            ("redirect_uri", trimmed_redirect),
            ("scope", scope_str.as_str()),
            ("state", state.as_str()),
            ("code_challenge", code_challenge.as_str()),
            ("code_challenge_method", "S256"),
        ],
    )
    .map_err(|e| IngestionError::Parse(e.to_string()))?
    .to_string();

    Ok(PkceChallenge {
        code_verifier,
        code_challenge,
        state,
        authorize_url,
    })
}

fn parse_token_endpoint_response(body: &Value) -> Result<XApiTokenResponse, IngestionError> {
    let access_token = body
        .get("access_token")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            let err_desc = body
                .get("error_description")
                .or_else(|| body.get("error"))
                .and_then(Value::as_str)
                .unwrap_or("missing access_token in X OAuth2 response");
            IngestionError::Parse(err_desc.to_string())
        })?
        .to_string();

    Ok(XApiTokenResponse {
        access_token,
        refresh_token: body
            .get("refresh_token")
            .and_then(Value::as_str)
            .map(str::to_string),
        expires_in: body.get("expires_in").and_then(Value::as_u64),
        scope: body.get("scope").and_then(Value::as_str).map(str::to_string),
    })
}

/// Exchanges an OAuth 2.0 authorization code + PKCE `code_verifier` for X API v2 tokens.
pub async fn exchange_pkce_code(
    client: &reqwest::Client,
    client_id: &str,
    redirect_uri: &str,
    code: &str,
    code_verifier: &str,
) -> Result<XApiTokenResponse, IngestionError> {
    let resp = client
        .post(X_OAUTH2_TOKEN_URL)
        .form(&[
            ("grant_type", "authorization_code"),
            ("client_id", client_id.trim()),
            ("redirect_uri", redirect_uri.trim()),
            ("code", code.trim()),
            ("code_verifier", code_verifier.trim()),
        ])
        .send()
        .await
        .map_err(|e| IngestionError::Network(e.to_string()))?;

    let status = resp.status();
    let body: Value = resp
        .json()
        .await
        .map_err(|e| IngestionError::Parse(e.to_string()))?;

    if status == StatusCode::UNAUTHORIZED || status == StatusCode::FORBIDDEN {
        return Err(IngestionError::AuthExpired);
    }
    if !status.is_success() {
        let msg = body
            .get("error_description")
            .or_else(|| body.get("error"))
            .and_then(Value::as_str)
            .unwrap_or("X OAuth2 token exchange failed");
        return Err(IngestionError::Network(format!(
            "X OAuth2 token endpoint returned HTTP {status}: {msg}"
        )));
    }

    parse_token_endpoint_response(&body)
}

/// Refreshes an expired Official X API v2 OAuth 2.0 token using a PKCE `refresh_token`.
pub async fn refresh_x_api_token(
    client: &reqwest::Client,
    client_id: &str,
    refresh_token: &str,
) -> Result<XApiTokenResponse, IngestionError> {
    let resp = client
        .post(X_OAUTH2_TOKEN_URL)
        .form(&[
            ("grant_type", "refresh_token"),
            ("client_id", client_id.trim()),
            ("refresh_token", refresh_token.trim()),
        ])
        .send()
        .await
        .map_err(|e| IngestionError::Network(e.to_string()))?;

    let status = resp.status();
    let body: Value = resp
        .json()
        .await
        .map_err(|e| IngestionError::Parse(e.to_string()))?;

    if status == StatusCode::UNAUTHORIZED || status == StatusCode::FORBIDDEN {
        return Err(IngestionError::AuthExpired);
    }
    if !status.is_success() {
        return Err(IngestionError::Network(format!(
            "X OAuth2 refresh returned HTTP {status}"
        )));
    }

    parse_token_endpoint_response(&body)
}

fn build_user_lookup(body: &Value) -> HashMap<String, &Value> {
    let mut map = HashMap::new();
    if let Some(users) = body.pointer("/includes/users").and_then(Value::as_array) {
        for user in users {
            if let Some(id) = user.get("id").and_then(Value::as_str) {
                map.insert(id.to_string(), user);
            }
        }
    }
    map
}

fn build_media_lookup(body: &Value) -> HashMap<String, &Value> {
    let mut map = HashMap::new();
    if let Some(media) = body.pointer("/includes/media").and_then(Value::as_array) {
        for item in media {
            if let Some(key) = item.get("media_key").and_then(Value::as_str) {
                map.insert(key.to_string(), item);
            }
        }
    }
    map
}

fn build_tweet_lookup(body: &Value) -> HashMap<String, &Value> {
    let mut map = HashMap::new();
    if let Some(tweets) = body.pointer("/includes/tweets").and_then(Value::as_array) {
        for tw in tweets {
            if let Some(id) = tw.get("id").and_then(Value::as_str) {
                map.insert(id.to_string(), tw);
            }
        }
    }
    map
}

fn extract_v2_media(tweet: &Value, media_lookup: &HashMap<String, &Value>) -> Vec<Value> {
    let Some(keys) = tweet
        .pointer("/attachments/media_keys")
        .and_then(Value::as_array)
    else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for key_val in keys {
        let Some(key) = key_val.as_str() else {
            continue;
        };
        let Some(item) = media_lookup.get(key) else {
            continue;
        };
        let raw_type = item.get("type").and_then(Value::as_str).unwrap_or("photo");
        let kind = match raw_type {
            "video" => "video",
            "animated_gif" => "gif",
            _ => "image",
        };
        let preview = item.get("preview_image_url").and_then(Value::as_str);
        let best_mp4 = item
            .get("variants")
            .and_then(Value::as_array)
            .and_then(|vars| {
                vars.iter()
                    .filter(|v| v.get("content_type").and_then(Value::as_str) == Some("video/mp4"))
                    .max_by_key(|v| v.get("bit_rate").and_then(Value::as_i64).unwrap_or(0))
                    .and_then(|v| v.get("url").and_then(Value::as_str))
            });
        let primary_url = best_mp4
            .or_else(|| item.get("url").and_then(Value::as_str))
            .or(preview)
            .unwrap_or("");
        if primary_url.is_empty() {
            continue;
        }

        let mut obj = json!({
            "id": key,
            "type": kind,
            "url": primary_url,
        });
        if let Some(p) = preview {
            if p != primary_url {
                obj["previewUrl"] = json!(p);
            }
        }
        if let Some(w) = item.get("width").and_then(Value::as_i64) {
            obj["width"] = json!(w);
        }
        if let Some(h) = item.get("height").and_then(Value::as_i64) {
            obj["height"] = json!(h);
        }
        if let Some(alt) = item.get("alt_text").and_then(Value::as_str) {
            obj["altText"] = json!(alt);
        }
        if let Some(dur) = item.get("duration_ms").and_then(Value::as_i64) {
            obj["durationMs"] = json!(dur);
        }
        out.push(obj);
    }

    out
}

fn extract_v2_links(tweet: &Value) -> Vec<Value> {
    let mut url_nodes = Vec::new();
    if let Some(arr) = tweet.pointer("/entities/urls").and_then(Value::as_array) {
        url_nodes.extend(arr.iter());
    }
    if let Some(arr) = tweet
        .pointer("/note_tweet/entities/urls")
        .and_then(Value::as_array)
    {
        url_nodes.extend(arr.iter());
    }

    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for item in url_nodes {
        let Some(expanded) = item.get("expanded_url").and_then(Value::as_str) else {
            continue;
        };
        let Some(domain) = normalize_domain_from_url(expanded) else {
            continue;
        };
        if !seen.insert(expanded.to_string()) {
            continue;
        }
        let short = item.get("url").and_then(Value::as_str).unwrap_or(expanded);
        let mut obj = json!({
            "url": short,
            "expandedUrl": expanded,
            "domain": domain,
        });
        if let Some(display) = item.get("display_url").and_then(Value::as_str) {
            obj["displayUrl"] = json!(display);
        }
        if let Some(title) = item.get("title").and_then(Value::as_str) {
            obj["title"] = json!(title);
        }
        if let Some(desc) = item.get("description").and_then(Value::as_str) {
            obj["description"] = json!(desc);
        }
        out.push(obj);
    }

    out
}

/// Parses an Official X API v2 `GET /2/users/:id/bookmarks` payload into a `SyncPage`.
pub fn parse_x_api_v2_bookmarks_response(body: &Value) -> Result<SyncPage, IngestionError> {
    let users = build_user_lookup(body);
    let media_map = build_media_lookup(body);
    let tweets_map = build_tweet_lookup(body);

    let next_cursor = body
        .pointer("/meta/next_token")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .map(str::to_string);

    let Some(data) = body.get("data").and_then(Value::as_array) else {
        if let Some(errors) = body.get("errors").and_then(Value::as_array) {
            let detail = errors
                .first()
                .and_then(|e| e.get("detail").or_else(|| e.get("message")))
                .and_then(Value::as_str)
                .unwrap_or("X API v2 returned error without data");
            return Err(IngestionError::Parse(detail.to_string()));
        }
        return Ok(SyncPage {
            bookmarks: Vec::new(),
            next_cursor,
        });
    };

    let now = now_iso_utc();
    let mut bookmarks = Vec::with_capacity(data.len());

    for item in data {
        let Some(external_id) = item.get("id").and_then(Value::as_str) else {
            continue;
        };
        let author_id = item.get("author_id").and_then(Value::as_str).unwrap_or("");
        let user = users.get(author_id).copied();

        let author_name = user
            .and_then(|u| u.get("name"))
            .and_then(Value::as_str)
            .unwrap_or("Unknown")
            .to_string();
        let author_handle = user
            .and_then(|u| u.get("username"))
            .and_then(Value::as_str)
            .unwrap_or("unknown")
            .trim_start_matches('@')
            .to_string();
        let author_avatar_url = user
            .and_then(|u| u.get("profile_image_url"))
            .and_then(Value::as_str)
            .map(str::to_string);

        let text = item
            .pointer("/note_tweet/text")
            .and_then(Value::as_str)
            .or_else(|| item.get("text").and_then(Value::as_str))
            .unwrap_or("")
            .to_string();

        let media = extract_v2_media(item, &media_map);
        let links = extract_v2_links(item);

        let quote = item
            .get("referenced_tweets")
            .and_then(Value::as_array)
            .and_then(|refs| {
                refs.iter()
                    .find(|r| r.get("type").and_then(Value::as_str) == Some("quoted"))
                    .and_then(|r| r.get("id").and_then(Value::as_str))
            })
            .and_then(|quoted_id| {
                let qt = tweets_map.get(quoted_id).copied()?;
                let qt_author_id = qt.get("author_id").and_then(Value::as_str).unwrap_or("");
                let qt_user = users.get(qt_author_id).copied();
                let qt_handle = qt_user
                    .and_then(|u| u.get("username"))
                    .and_then(Value::as_str)
                    .unwrap_or("unknown");
                let qt_name = qt_user
                    .and_then(|u| u.get("name"))
                    .and_then(Value::as_str)
                    .unwrap_or("Unknown");
                let qt_text = qt
                    .pointer("/note_tweet/text")
                    .and_then(Value::as_str)
                    .or_else(|| qt.get("text").and_then(Value::as_str))
                    .unwrap_or("");
                let qt_created = qt
                    .get("created_at")
                    .and_then(Value::as_str)
                    .and_then(parse_twitter_timestamp);

                let mut obj = json!({
                    "externalId": quoted_id,
                    "url": format!("https://x.com/{qt_handle}/status/{quoted_id}"),
                    "authorName": qt_name,
                    "authorHandle": qt_handle,
                    "text": qt_text,
                    "media": [],
                });
                if let Some(ts) = qt_created {
                    obj["createdAt"] = json!(ts);
                }
                Some(obj)
            });

        let content_type = infer_content_type(&text, &media, &links, quote.is_some()).to_string();
        let tweet_created_at = item
            .get("created_at")
            .and_then(Value::as_str)
            .and_then(parse_twitter_timestamp);

        let metrics = item.get("public_metrics").unwrap_or(&Value::Null);

        bookmarks.push(BookmarkRecord {
            id: new_uuid_v7(),
            external_id: external_id.to_string(),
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
            source: "x_api_v2".to_string(),
            bookmarked_at: now.clone(),
            tweet_created_at,
            like_count: metrics.get("like_count").and_then(Value::as_i64),
            repost_count: metrics.get("retweet_count").and_then(Value::as_i64),
            reply_count: metrics.get("reply_count").and_then(Value::as_i64),
            view_count: metrics.get("impression_count").and_then(Value::as_i64),
            created_at: now.clone(),
            updated_at: now.clone(),
            deleted_at: None,
        });
    }

    Ok(SyncPage {
        bookmarks,
        next_cursor,
    })
}

/// Official X API v2 `BookmarkSource` reading an OAuth 2.0 Bearer access token from OS Keychain.
pub struct XApiV2Source {
    secrets: Arc<dyn SecretStore>,
    client: reqwest::Client,
    user_id: RwLock<Option<String>>,
}

impl XApiV2Source {
    pub fn new(secrets: Arc<dyn SecretStore>) -> Self {
        let client = reqwest::Client::builder()
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            secrets,
            client,
            user_id: RwLock::new(None),
        }
    }

    fn load_access_token(&self) -> Result<String, IngestionError> {
        self.secrets
            .get(&SecretKey::XApiAccessToken)
            .map_err(|e| IngestionError::MissingCredentials(e.to_string()))?
            .ok_or_else(|| {
                IngestionError::MissingCredentials(
                    "X API v2 OAuth2 access token not configured".to_string(),
                )
            })
    }

    async fn resolve_user_id(&self, access_token: &str) -> Result<String, IngestionError> {
        if let Ok(guard) = self.user_id.read() {
            if let Some(existing) = guard.as_ref() {
                return Ok(existing.clone());
            }
        }

        let resp = self
            .client
            .get(format!("{X_API_V2_BASE_URL}/users/me"))
            .header(AUTHORIZATION, format!("Bearer {access_token}"))
            .send()
            .await
            .map_err(|e| IngestionError::Network(e.to_string()))?;

        if resp.status() == StatusCode::UNAUTHORIZED || resp.status() == StatusCode::FORBIDDEN {
            return Err(IngestionError::AuthExpired);
        }
        if !resp.status().is_success() {
            return Err(IngestionError::Network(format!(
                "X API v2 /users/me returned HTTP {}",
                resp.status()
            )));
        }

        let body: Value = resp
            .json()
            .await
            .map_err(|e| IngestionError::Parse(e.to_string()))?;
        let id = body
            .pointer("/data/id")
            .and_then(Value::as_str)
            .ok_or_else(|| {
                IngestionError::Parse("missing data.id in X API v2 /users/me response".to_string())
            })?
            .to_string();

        if let Ok(mut guard) = self.user_id.write() {
            *guard = Some(id.clone());
        }
        Ok(id)
    }
}

#[async_trait]
impl BookmarkSource for XApiV2Source {
    fn source_id(&self) -> &'static str {
        "x_api_v2"
    }

    async fn fetch_page(
        &self,
        cursor: Option<&str>,
        page_size: usize,
    ) -> Result<SyncPage, IngestionError> {
        let access_token = self.load_access_token()?;
        let user_id = self.resolve_user_id(&access_token).await?;
        let max_results = page_size.clamp(5, 100).to_string();

        let mut params = vec![
            ("max_results", max_results.as_str()),
            (
                "expansions",
                "author_id,attachments.media_keys,referenced_tweets.id",
            ),
            (
                "tweet.fields",
                "created_at,public_metrics,entities,note_tweet,referenced_tweets",
            ),
            ("user.fields", "name,username,profile_image_url"),
            (
                "media.fields",
                "type,url,preview_image_url,width,height,alt_text,duration_ms,variants",
            ),
        ];
        if let Some(token) = cursor {
            params.push(("pagination_token", token));
        }

        let url = Url::parse_with_params(
            &format!("{X_API_V2_BASE_URL}/users/{user_id}/bookmarks"),
            &params,
        )
        .map_err(|e| IngestionError::Network(e.to_string()))?;

        let resp = self
            .client
            .get(url)
            .header(AUTHORIZATION, format!("Bearer {access_token}"))
            .send()
            .await
            .map_err(|e| IngestionError::Network(e.to_string()))?;

        match resp.status() {
            StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => {
                return Err(IngestionError::AuthExpired);
            }
            StatusCode::TOO_MANY_REQUESTS => {
                let retry_after_secs = resp
                    .headers()
                    .get("retry-after")
                    .and_then(|v| v.to_str().ok())
                    .and_then(|s| s.parse::<u64>().ok());
                return Err(IngestionError::RateLimited { retry_after_secs });
            }
            status if !status.is_success() => {
                return Err(IngestionError::Network(format!(
                    "X API v2 bookmarks returned HTTP {status}"
                )));
            }
            _ => {}
        }

        let body: Value = resp
            .json()
            .await
            .map_err(|e| IngestionError::Parse(e.to_string()))?;

        parse_x_api_v2_bookmarks_response(&body)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn create_pkce_challenge_computes_rfc7636_s256_and_validates_inputs() {
        let challenge =
            create_pkce_challenge("tessel-client-123", "tessel://oauth/callback", None).unwrap();

        assert_eq!(challenge.code_verifier.len(), 43);
        let expected_digest = Sha256::digest(challenge.code_verifier.as_bytes());
        assert_eq!(
            challenge.code_challenge,
            URL_SAFE_NO_PAD.encode(expected_digest.as_slice())
        );

        let auth_url = Url::parse(&challenge.authorize_url).unwrap();
        let pairs: HashMap<String, String> = auth_url
            .query_pairs()
            .map(|(k, v)| (k.into_owned(), v.into_owned()))
            .collect();
        assert_eq!(pairs.get("response_type").map(String::as_str), Some("code"));
        assert_eq!(
            pairs.get("client_id").map(String::as_str),
            Some("tessel-client-123")
        );
        assert_eq!(
            pairs.get("code_challenge_method").map(String::as_str),
            Some("S256")
        );
        assert_eq!(
            pairs.get("code_challenge"),
            Some(&challenge.code_challenge)
        );
        assert_eq!(pairs.get("state"), Some(&challenge.state));

        assert!(create_pkce_challenge("", "tessel://oauth/callback", None).is_err());
        assert!(create_pkce_challenge("cid", "not-a-valid-url", None).is_err());
    }

    #[test]
    fn parse_x_api_v2_bookmarks_response_maps_includes_media_quotes_and_pagination() {
        let payload: Value = serde_json::from_str(
            r#"{
                "data": [
                    {
                        "id": "1900001",
                        "author_id": "u1",
                        "created_at": "2026-12-04T18:10:00Z",
                        "text": "Short preview...",
                        "note_tweet": {
                            "text": "Complete note_tweet from Official X API v2 referencing https://t.co/rustbook",
                            "entities": {
                                "urls": [
                                    {
                                        "url": "https://t.co/rustbook",
                                        "expanded_url": "https://github.com/rust-lang/book",
                                        "display_url": "github.com/rust-lang/book"
                                    }
                                ]
                            }
                        },
                        "attachments": { "media_keys": ["3_100"] },
                        "referenced_tweets": [{ "type": "quoted", "id": "1899999" }],
                        "public_metrics": {
                            "like_count": 42,
                            "retweet_count": 9,
                            "reply_count": 3,
                            "impression_count": 1200
                        }
                    }
                ],
                "includes": {
                    "users": [
                        {
                            "id": "u1",
                            "name": "Alice",
                            "username": "alice_dev",
                            "profile_image_url": "https://pbs.twimg.com/profile_images/10/a.jpg"
                        },
                        {
                            "id": "u2",
                            "name": "Bob",
                            "username": "bob_rust"
                        }
                    ],
                    "media": [
                        {
                            "media_key": "3_100",
                            "type": "video",
                            "preview_image_url": "https://pbs.twimg.com/thumb/1.jpg",
                            "duration_ms": 9500,
                            "variants": [
                                { "bit_rate": 632000, "content_type": "video/mp4", "url": "https://video.twimg.com/low.mp4" },
                                { "bit_rate": 2176000, "content_type": "video/mp4", "url": "https://video.twimg.com/hd.mp4" }
                            ]
                        }
                    ],
                    "tweets": [
                        {
                            "id": "1899999",
                            "author_id": "u2",
                            "created_at": "2026-12-03T10:00:00Z",
                            "text": "Rust ownership eliminates data races."
                        }
                    ]
                },
                "meta": { "next_token": "next-v2-cursor" }
            }"#,
        )
        .unwrap();

        let page = parse_x_api_v2_bookmarks_response(&payload).unwrap();
        assert_eq!(page.next_cursor.as_deref(), Some("next-v2-cursor"));
        assert_eq!(page.bookmarks.len(), 1);

        let bm = &page.bookmarks[0];
        assert_eq!(bm.external_id, "1900001");
        assert_eq!(bm.source, "x_api_v2");
        assert_eq!(bm.author_handle, "alice_dev");
        assert!(bm.text.starts_with("Complete note_tweet"));
        assert_eq!(bm.content_type, "repo");
        assert_eq!(bm.media[0]["url"], "https://video.twimg.com/hd.mp4");
        assert_eq!(bm.media[0]["durationMs"], 9500);
        assert_eq!(bm.links[0]["domain"], "github.com");
        assert_eq!(bm.like_count, Some(42));
        assert_eq!(bm.view_count, Some(1200));
        assert_eq!(bm.quote.as_ref().unwrap()["authorHandle"], "bob_rust");
    }
}
