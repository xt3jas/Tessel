use std::time::Duration;

use tauri::{Emitter, Manager};

use crate::secrets::{compute_secrets_status, SecretKey};
use crate::AppState;

pub const X_LOGIN_URL: &str = "https://x.com/i/flow/login";
pub const X_COOKIE_URL: &str = "https://x.com/";
pub const LOGIN_WINDOW_LABEL: &str = "x-login";
pub const X_AUTH_CONNECTED_EVENT: &str = "tessel://x-auth-connected";

const POLL_INTERVAL: Duration = Duration::from_millis(750);
const MAX_POLL_TICKS: usize = 800; // ~10 minutes

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct XSessionCookies {
    pub auth_token: String,
    pub ct0: String,
}

/// Extracts non-empty `auth_token` and `ct0` session cookies from name/value pairs.
pub fn extract_x_cookies_from_pairs<'a, I>(pairs: I) -> Option<XSessionCookies>
where
    I: IntoIterator<Item = (&'a str, &'a str)>,
{
    let mut auth_token: Option<String> = None;
    let mut ct0: Option<String> = None;

    for (name, value) in pairs {
        let trimmed = value.trim();
        if trimmed.is_empty() {
            continue;
        }
        match name {
            "auth_token" => auth_token = Some(trimmed.to_string()),
            "ct0" => ct0 = Some(trimmed.to_string()),
            _ => {}
        }
    }

    match (auth_token, ct0) {
        (Some(auth_token), Some(ct0)) => Some(XSessionCookies { auth_token, ct0 }),
        _ => None,
    }
}

/// Opens a native Tauri WebView directly to X's login page and watches for
/// `auth_token` + `ct0` cookies, persisting them straight into the OS Keychain.
pub fn open_x_login_webview(app: &tauri::AppHandle) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window(LOGIN_WINDOW_LABEL) {
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(());
    }

    let login_url = tauri::Url::parse(X_LOGIN_URL).map_err(|e| e.to_string())?;
    let cookie_url = tauri::Url::parse(X_COOKIE_URL).map_err(|e| e.to_string())?;

    tauri::WebviewWindowBuilder::new(
        app,
        LOGIN_WINDOW_LABEL,
        tauri::WebviewUrl::External(login_url),
    )
    .title("Sign in to X — Tessel")
    .inner_size(480.0, 720.0)
    .center()
    .resizable(true)
    .build()
    .map_err(|e| e.to_string())?;

    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        for _ in 0..MAX_POLL_TICKS {
            tokio::time::sleep(POLL_INTERVAL).await;

            let Some(window) = app_handle.get_webview_window(LOGIN_WINDOW_LABEL) else {
                break;
            };

            let Ok(cookies) = window.cookies_for_url(cookie_url.clone()) else {
                continue;
            };

            let pairs = cookies.iter().map(|c| (c.name(), c.value()));
            if let Some(session) = extract_x_cookies_from_pairs(pairs) {
                let state = app_handle.state::<AppState>();
                if state
                    .secrets
                    .set(&SecretKey::XSessionAuthToken, &session.auth_token)
                    .is_ok()
                    && state
                        .secrets
                        .set(&SecretKey::XSessionCt0, &session.ct0)
                        .is_ok()
                {
                    if let Ok(status) = compute_secrets_status(state.secrets.as_ref()) {
                        let _ = app_handle.emit(X_AUTH_CONNECTED_EVENT, status);
                    }
                    let _ = window.close();
                    break;
                }
            }
        }
    });

    Ok(())
}

/// Closes the native X login WebView window if it is currently open.
pub fn close_x_login_webview(app: &tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(LOGIN_WINDOW_LABEL) {
        window.close().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extract_x_cookies_requires_both_non_empty_auth_token_and_ct0() {
        assert_eq!(extract_x_cookies_from_pairs([("auth_token", "abc")]), None);
        assert_eq!(extract_x_cookies_from_pairs([("ct0", "xyz")]), None);
        assert_eq!(
            extract_x_cookies_from_pairs([("auth_token", "  "), ("ct0", "xyz")]),
            None
        );

        let extracted = extract_x_cookies_from_pairs([
            ("guest_id", "v1%3A123"),
            ("auth_token", " token-123 "),
            ("ct0", " csrf-456 "),
        ])
        .expect("both cookies present");

        assert_eq!(extracted.auth_token, "token-123");
        assert_eq!(extracted.ct0, "csrf-456");
    }
}
