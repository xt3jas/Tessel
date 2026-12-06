use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::time::Duration;

use regex::{Regex, RegexBuilder};
use reqwest::header::USER_AGENT;
use thiserror::Error;
use url::Url;

use crate::db::models::now_iso_utc;
use crate::db::{ArticleCacheRecord, Database, DbError};

const MAX_ARTICLE_BYTES: usize = 3 * 1024 * 1024;
const READER_USER_AGENT: &str =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

#[derive(Debug, Error)]
pub enum ReaderError {
    #[error("invalid or disallowed article URL: {0}")]
    InvalidUrl(String),
    #[error("network error while fetching article: {0}")]
    Network(String),
    #[error("failed to extract readable article: {0}")]
    Parse(String),
    #[error("database error: {0}")]
    Database(#[from] DbError),
}

impl From<ReaderError> for String {
    fn from(err: ReaderError) -> Self {
        err.to_string()
    }
}

fn is_disallowed_ipv4(ip: Ipv4Addr) -> bool {
    let octets = ip.octets();
    ip.is_loopback()
        || ip.is_private()
        || ip.is_link_local()
        || ip.is_unspecified()
        || ip.is_broadcast()
        || ip.is_multicast()
        || (octets[0] == 100 && (octets[1] & 0b1100_0000) == 64)
}

fn is_disallowed_ipv6(ip: Ipv6Addr) -> bool {
    if ip.is_loopback() || ip.is_unspecified() || ip.is_multicast() {
        return true;
    }
    let segments = ip.segments();
    // Unique local (fc00::/7) and link-local unicast (fe80::/10)
    (segments[0] & 0xfe00) == 0xfc00 || (segments[0] & 0xffc0) == 0xfe80
}

/// Validates an external article URL, rejecting non-HTTP(S) schemes and local/private hosts.
pub fn validate_article_url(raw_url: &str) -> Result<Url, ReaderError> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty() {
        return Err(ReaderError::InvalidUrl("URL cannot be empty".to_string()));
    }

    let parsed = Url::parse(trimmed)
        .map_err(|e| ReaderError::InvalidUrl(format!("invalid URL `{trimmed}`: {e}")))?;

    match parsed.scheme() {
        "http" | "https" => {}
        scheme => {
            return Err(ReaderError::InvalidUrl(format!(
                "unsupported scheme `{scheme}`"
            )));
        }
    }

    let host = parsed
        .host_str()
        .ok_or_else(|| ReaderError::InvalidUrl("URL is missing a host".to_string()))?
        .to_ascii_lowercase();

    if host == "localhost" || host.ends_with(".localhost") || host.ends_with(".local") {
        return Err(ReaderError::InvalidUrl(format!(
            "local host `{host}` is not allowed"
        )));
    }

    let host_unbracketed = host.trim_start_matches('[').trim_end_matches(']');
    if let Ok(ip) = host_unbracketed.parse::<IpAddr>() {
        let disallowed = match ip {
            IpAddr::V4(v4) => is_disallowed_ipv4(v4),
            IpAddr::V6(v6) => is_disallowed_ipv6(v6),
        };
        if disallowed {
            return Err(ReaderError::InvalidUrl(format!(
                "private or loopback IP `{host}` is not allowed"
            )));
        }
    }

    Ok(parsed)
}

fn ci_regex(pattern: &str) -> Option<Regex> {
    RegexBuilder::new(pattern)
        .case_insensitive(true)
        .dot_matches_new_line(true)
        .build()
        .ok()
}

fn decode_html_entities(input: &str) -> String {
    let mut out = input
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&#x27;", "'")
        .replace("&apos;", "'")
        .replace("&nbsp;", " ")
        .replace("&mdash;", "—")
        .replace("&ndash;", "–")
        .replace("&rsquo;", "’")
        .replace("&lsquo;", "‘")
        .replace("&rdquo;", "”")
        .replace("&ldquo;", "“");

    if let Some(re) = Regex::new(r"&#(\d+);").ok() {
        out = re
            .replace_all(&out, |caps: &regex::Captures<'_>| {
                caps.get(1)
                    .and_then(|m| m.as_str().parse::<u32>().ok())
                    .and_then(char::from_u32)
                    .map(|c| c.to_string())
                    .unwrap_or_else(|| caps[0].to_string())
            })
            .into_owned();
    }
    out
}

fn strip_tags_and_normalize(raw: &str) -> String {
    let without_tags = match ci_regex(r"<[^>]+>") {
        Some(re) => re.replace_all(raw, " ").into_owned(),
        None => raw.to_string(),
    };
    decode_html_entities(&without_tags)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn extract_meta_content(html: &str, keys: &[&str]) -> Option<String> {
    let tag_re = ci_regex(r"<meta\b[^>]*>")?;
    let attr_name_re = ci_regex(r#"(?:property|name)\s*=\s*["']([^"']+)["']"#)?;
    let attr_content_re = ci_regex(r#"content\s*=\s*["']([^"']*)["']"#)?;

    for mat in tag_re.find_iter(html) {
        let tag = mat.as_str();
        let Some(name_cap) = attr_name_re.captures(tag).and_then(|c| c.get(1)) else {
            continue;
        };
        let prop_name = name_cap.as_str().trim().to_ascii_lowercase();
        if keys.iter().any(|k| *k == prop_name) {
            if let Some(content) = attr_content_re.captures(tag).and_then(|c| c.get(1)) {
                let decoded = decode_html_entities(content.as_str()).trim().to_string();
                if !decoded.is_empty() {
                    return Some(decoded);
                }
            }
        }
    }
    None
}

fn extract_first_tag_text(html: &str, tag_name: &str) -> Option<String> {
    let pattern = format!(r"<{tag_name}\b[^>]*>(.*?)</{tag_name}>");
    let re = ci_regex(&pattern)?;
    let inner = re.captures(html)?.get(1)?.as_str();
    let cleaned = strip_tags_and_normalize(inner);
    if cleaned.is_empty() {
        None
    } else {
        Some(cleaned)
    }
}

fn strip_noise_elements(html: &str) -> String {
    let mut cleaned = html.to_string();
    for tag in [
        "script", "style", "noscript", "svg", "nav", "header", "footer", "aside", "form", "iframe",
    ] {
        let pattern = format!(r"<{tag}\b[^>]*>.*?</{tag}>");
        if let Some(re) = ci_regex(&pattern) {
            cleaned = re.replace_all(&cleaned, "\n").into_owned();
        }
    }
    cleaned
}

fn select_main_container(html: &str) -> String {
    for tag in ["article", "main"] {
        let pattern = format!(r"<{tag}\b[^>]*>(.*?)</{tag}>");
        if let Some(re) = ci_regex(&pattern) {
            if let Some(caps) = re.captures(html) {
                if let Some(inner) = caps.get(1) {
                    if strip_tags_and_normalize(inner.as_str()).len() >= 60 {
                        return inner.as_str().to_string();
                    }
                }
            }
        }
    }

    if let Some(re) = ci_regex(r"<body\b[^>]*>(.*?)</body>") {
        if let Some(inner) = re.captures(html).and_then(|c| c.get(1)) {
            return inner.as_str().to_string();
        }
    }

    html.to_string()
}

fn html_to_readable_markdown(html_fragment: &str) -> String {
    let mut working = html_fragment.to_string();

    for (tag, prefix) in [
        ("h1", "\n\n# "),
        ("h2", "\n\n## "),
        ("h3", "\n\n### "),
        ("h4", "\n\n#### "),
    ] {
        let pattern = format!(r"<{tag}\b[^>]*>(.*?)</{tag}>");
        if let Some(re) = ci_regex(&pattern) {
            working = re
                .replace_all(&working, |caps: &regex::Captures<'_>| {
                    let inner = strip_tags_and_normalize(&caps[1]);
                    if inner.is_empty() {
                        String::new()
                    } else {
                        format!("{prefix}{inner}\n\n")
                    }
                })
                .into_owned();
        }
    }

    if let Some(re) = ci_regex(r"<pre\b[^>]*>(.*?)</pre>") {
        working = re
            .replace_all(&working, |caps: &regex::Captures<'_>| {
                let raw_code = match ci_regex(r"<[^>]+>") {
                    Some(tag_re) => tag_re.replace_all(&caps[1], "").into_owned(),
                    None => caps[1].to_string(),
                };
                let decoded = decode_html_entities(&raw_code).trim().to_string();
                if decoded.is_empty() {
                    String::new()
                } else {
                    format!("\n\n```\n{decoded}\n```\n\n")
                }
            })
            .into_owned();
    }

    if let Some(re) = ci_regex(r"<blockquote\b[^>]*>(.*?)</blockquote>") {
        working = re
            .replace_all(&working, |caps: &regex::Captures<'_>| {
                let inner = strip_tags_and_normalize(&caps[1]);
                if inner.is_empty() {
                    String::new()
                } else {
                    format!("\n\n> {inner}\n\n")
                }
            })
            .into_owned();
    }

    if let Some(re) = ci_regex(r"<li\b[^>]*>(.*?)</li>") {
        working = re
            .replace_all(&working, |caps: &regex::Captures<'_>| {
                let inner = strip_tags_and_normalize(&caps[1]);
                if inner.is_empty() {
                    String::new()
                } else {
                    format!("\n- {inner}")
                }
            })
            .into_owned();
    }

    if let Some(re) = ci_regex(r"<br\s*/?>") {
        working = re.replace_all(&working, "\n").into_owned();
    }

    if let Some(re) = ci_regex(r"</(?:p|div|section|ul|ol|figure|figcaption|tr)>") {
        working = re.replace_all(&working, "\n\n").into_owned();
    }

    if let Some(re) = ci_regex(r"<[^>]+>") {
        working = re.replace_all(&working, "").into_owned();
    }

    let decoded = decode_html_entities(&working);
    let mut paragraphs = Vec::new();
    let mut current = Vec::new();

    for line in decoded.lines() {
        let trimmed = line.split_whitespace().collect::<Vec<_>>().join(" ");
        if trimmed.is_empty() {
            if !current.is_empty() {
                paragraphs.push(current.join("\n"));
                current.clear();
            }
        } else {
            current.push(trimmed);
        }
    }
    if !current.is_empty() {
        paragraphs.push(current.join("\n"));
    }

    paragraphs.join("\n\n").trim().to_string()
}

/// Extracts structured readability metadata + clean Markdown from raw HTML.
pub fn extract_readable_article(
    html: &str,
    url: &str,
    bookmark_id: &str,
) -> Result<ArticleCacheRecord, ReaderError> {
    let parsed_url = validate_article_url(url)?;
    let fallback_host = parsed_url
        .host_str()
        .map(|h| h.trim_start_matches("www.").to_string())
        .unwrap_or_else(|| "article".to_string());

    let title = extract_meta_content(html, &["og:title", "twitter:title"])
        .or_else(|| extract_first_tag_text(html, "h1"))
        .or_else(|| extract_first_tag_text(html, "title"))
        .unwrap_or_else(|| fallback_host.clone());

    let byline = extract_meta_content(html, &["author", "article:author", "twitter:creator"]);
    let site_name =
        extract_meta_content(html, &["og:site_name"]).or_else(|| Some(fallback_host));

    let hero_image_url = extract_meta_content(html, &["og:image", "twitter:image"])
        .and_then(|candidate| validate_article_url(&candidate).ok().map(|u| u.to_string()));

    let stripped = strip_noise_elements(html);
    let main_fragment = select_main_container(&stripped);
    let markdown_content = html_to_readable_markdown(&main_fragment);

    if markdown_content.is_empty() {
        return Err(ReaderError::Parse(
            "page contained no extractable readable article text".to_string(),
        ));
    }

    let word_count = markdown_content.split_whitespace().count();
    let reading_time_min = ((word_count as f64) / 220.0).ceil().max(1.0) as i64;

    Ok(ArticleCacheRecord {
        bookmark_id: bookmark_id.to_string(),
        url: parsed_url.to_string(),
        title,
        byline,
        site_name,
        hero_image_url,
        markdown_content,
        reading_time_min,
        fetched_at: now_iso_utc(),
    })
}

/// Fetches and extracts an external article on demand, storing it in SQLite `article_cache`.
pub async fn unfurl_article_for_bookmark(
    db: &Database,
    bookmark_id: &str,
    url: &str,
    force_refresh: bool,
) -> Result<ArticleCacheRecord, ReaderError> {
    let validated = validate_article_url(url)?;

    if !force_refresh {
        if let Some(cached) = db.get_article_cache(bookmark_id)? {
            if cached.url == validated.as_str() {
                return Ok(cached);
            }
        }
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::limited(5))
        .build()
        .map_err(|e| ReaderError::Network(e.to_string()))?;

    let response = client
        .get(validated.clone())
        .header(USER_AGENT, READER_USER_AGENT)
        .send()
        .await
        .map_err(|e| ReaderError::Network(e.to_string()))?;

    if !response.status().is_success() {
        return Err(ReaderError::Network(format!(
            "article host returned HTTP {}",
            response.status()
        )));
    }

    let bytes = response
        .bytes()
        .await
        .map_err(|e| ReaderError::Network(e.to_string()))?;
    if bytes.len() > MAX_ARTICLE_BYTES {
        return Err(ReaderError::Parse(format!(
            "article exceeds {} MB safety limit",
            MAX_ARTICLE_BYTES / (1024 * 1024)
        )));
    }

    let html = String::from_utf8_lossy(&bytes);
    let record = extract_readable_article(&html, validated.as_str(), bookmark_id)?;
    db.upsert_article_cache(&record)?;
    Ok(record)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::models::new_uuid_v7;
    use crate::db::BookmarkRecord;
    use serde_json::json;

    #[test]
    fn validate_article_url_allows_public_https_and_blocks_private_or_local_hosts() {
        assert!(validate_article_url("https://www.inkandswitch.com/local-first/").is_ok());
        assert!(validate_article_url("http://example.org/post?id=1").is_ok());

        for bad in [
            "",
            "file:///etc/passwd",
            "javascript:alert(1)",
            "http://localhost:8080/secret",
            "http://127.0.0.1/admin",
            "http://169.254.169.254/latest/meta-data/",
            "http://10.0.0.5/internal",
            "http://192.168.1.1/router",
            "http://[::1]:3000/",
        ] {
            assert!(
                validate_article_url(bad).is_err(),
                "expected `{bad}` to be rejected"
            );
        }
    }

    #[test]
    fn extract_readable_article_strips_noise_prefers_article_and_formats_markdown() {
        let html = r#"<!doctype html>
        <html>
          <head>
            <title>Site Wrapper Title</title>
            <meta property="og:title" content="Local-First Software Deep Dive" />
            <meta name="author" content="Martin Kleppmann" />
            <meta property="og:site_name" content="Ink &amp; Switch" />
            <meta property="og:image" content="https://www.inkandswitch.com/hero.png" />
          </head>
          <body>
            <nav>Home | Pricing | Login</nav>
            <script>window.__tracking = "strip-me";</script>
            <article>
              <h1>Local-First Software</h1>
              <p>Software should store user data locally in SQLite first &amp; sync later.</p>
              <blockquote>File over app ensures knowledge outlives vendors.</blockquote>
              <ul>
                <li>Zero network latency</li>
                <li>Offline resilience</li>
              </ul>
            </article>
            <footer>Copyright Noise Footer</footer>
          </body>
        </html>"#;

        let article = extract_readable_article(
            html,
            "https://www.inkandswitch.com/local-first/",
            "bm-001",
        )
        .unwrap();

        assert_eq!(article.bookmark_id, "bm-001");
        assert_eq!(article.title, "Local-First Software Deep Dive");
        assert_eq!(article.byline.as_deref(), Some("Martin Kleppmann"));
        assert_eq!(article.site_name.as_deref(), Some("Ink & Switch"));
        assert_eq!(
            article.hero_image_url.as_deref(),
            Some("https://www.inkandswitch.com/hero.png")
        );
        assert!(article.reading_time_min >= 1);

        assert!(article.markdown_content.contains("# Local-First Software"));
        assert!(article
            .markdown_content
            .contains("store user data locally in SQLite first & sync later."));
        assert!(article
            .markdown_content
            .contains("> File over app ensures knowledge outlives vendors."));
        assert!(article.markdown_content.contains("- Zero network latency"));
        assert!(!article.markdown_content.contains("strip-me"));
        assert!(!article.markdown_content.contains("Pricing"));
        assert!(!article.markdown_content.contains("Copyright Noise Footer"));
    }

    #[test]
    fn article_cache_persists_and_updates_in_sqlite() {
        let db = Database::open_in_memory().unwrap();
        let bm_id = new_uuid_v7();
        let now = now_iso_utc();
        db.upsert_bookmark(&BookmarkRecord {
            id: bm_id.clone(),
            external_id: "1890001".to_string(),
            url: "https://x.com/inkandswitch/status/1890001".to_string(),
            author_name: "Ink & Switch".to_string(),
            author_handle: "inkandswitch".to_string(),
            author_avatar_url: None,
            text: "Local-first architecture essay".to_string(),
            summary: None,
            content_type: "article".to_string(),
            media: json!([]),
            links: json!([]),
            quote: None,
            thread_tweets: json!([]),
            topic_id: None,
            tag_ids: vec![],
            collection_ids: vec![],
            read_state: "inbox".to_string(),
            is_pinned: false,
            source: "demo".to_string(),
            bookmarked_at: now.clone(),
            tweet_created_at: Some(now.clone()),
            like_count: Some(10),
            repost_count: Some(2),
            reply_count: Some(0),
            view_count: Some(100),
            created_at: now.clone(),
            updated_at: now.clone(),
            deleted_at: None,
        })
        .unwrap();

        assert_eq!(db.get_article_cache(&bm_id).unwrap(), None);

        let initial = ArticleCacheRecord {
            bookmark_id: bm_id.clone(),
            url: "https://www.inkandswitch.com/local-first/".to_string(),
            title: "Local-First Software".to_string(),
            byline: Some("Ink & Switch".to_string()),
            site_name: Some("inkandswitch.com".to_string()),
            hero_image_url: None,
            markdown_content: "Initial body".to_string(),
            reading_time_min: 4,
            fetched_at: now.clone(),
        };
        db.upsert_article_cache(&initial).unwrap();
        let loaded = db.get_article_cache(&bm_id).unwrap().unwrap();
        assert_eq!(loaded.title, "Local-First Software");
        assert_eq!(loaded.reading_time_min, 4);

        let refreshed = ArticleCacheRecord {
            markdown_content: "Updated markdown body".to_string(),
            reading_time_min: 6,
            ..initial
        };
        db.upsert_article_cache(&refreshed).unwrap();
        let loaded_updated = db.get_article_cache(&bm_id).unwrap().unwrap();
        assert_eq!(loaded_updated.markdown_content, "Updated markdown body");
        assert_eq!(loaded_updated.reading_time_min, 6);
    }
}
