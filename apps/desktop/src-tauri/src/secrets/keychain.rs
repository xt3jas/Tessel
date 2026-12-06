use std::collections::HashMap;
use std::sync::RwLock;

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::AppState;

/// OS Keychain service identifier for all Tessel credentials.
pub const KEYCHAIN_SERVICE: &str = "app.tessel.desktop";

/// Strict allowlist of supported AI provider identifiers.
pub const ALLOWED_AI_PROVIDERS: [&str; 5] = [
    "openai",
    "gemini",
    "anthropic",
    "openrouter",
    "ollama",
];

#[derive(Debug, Error)]
pub enum SecretError {
    #[error("unsupported AI provider: {0}")]
    InvalidProvider(String),
    #[error("secret value cannot be empty")]
    EmptySecret,
    #[error("OS keychain error: {0}")]
    Backend(String),
}

impl From<SecretError> for String {
    fn from(err: SecretError) -> Self {
        err.to_string()
    }
}

/// Strongly-typed keys stored in the OS Keychain under `KEYCHAIN_SERVICE`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SecretKey {
    XSessionAuthToken,
    XSessionCt0,
    XApiAccessToken,
    XApiRefreshToken,
    AiApiKey(String),
    E2eeRecoveryKey,
}

impl SecretKey {
    /// Constructs a validated `AiApiKey` after checking against `ALLOWED_AI_PROVIDERS`.
    pub fn ai_api_key(provider: &str) -> Result<Self, SecretError> {
        let normalized = provider.trim().to_ascii_lowercase();
        if !ALLOWED_AI_PROVIDERS.contains(&normalized.as_str()) {
            return Err(SecretError::InvalidProvider(provider.to_string()));
        }
        Ok(Self::AiApiKey(normalized))
    }

    pub fn account_name(&self) -> String {
        match self {
            Self::XSessionAuthToken => "x:auth_token".to_string(),
            Self::XSessionCt0 => "x:ct0".to_string(),
            Self::XApiAccessToken => "x_api:access_token".to_string(),
            Self::XApiRefreshToken => "x_api:refresh_token".to_string(),
            Self::AiApiKey(provider) => format!("ai:{provider}"),
            Self::E2eeRecoveryKey => "e2ee:recovery_key".to_string(),
        }
    }
}

/// Persistence contract for OS Keychain secrets (mockable for unit tests and CI).
pub trait SecretStore: Send + Sync {
    fn set(&self, key: &SecretKey, value: &str) -> Result<(), SecretError>;
    fn get(&self, key: &SecretKey) -> Result<Option<String>, SecretError>;
    fn delete(&self, key: &SecretKey) -> Result<(), SecretError>;

    fn has(&self, key: &SecretKey) -> Result<bool, SecretError> {
        Ok(self.get(key)?.is_some())
    }
}

/// Production `SecretStore` backed by the native OS Keychain (`keyring` v3).
#[derive(Debug, Default)]
pub struct OsKeychainStore;

impl OsKeychainStore {
    pub fn new() -> Self {
        Self
    }

    fn entry_for(key: &SecretKey) -> Result<keyring::Entry, SecretError> {
        keyring::Entry::new(KEYCHAIN_SERVICE, &key.account_name())
            .map_err(|e| SecretError::Backend(e.to_string()))
    }
}

impl SecretStore for OsKeychainStore {
    fn set(&self, key: &SecretKey, value: &str) -> Result<(), SecretError> {
        let trimmed = value.trim();
        if trimmed.is_empty() {
            return Err(SecretError::EmptySecret);
        }
        let entry = Self::entry_for(key)?;
        entry
            .set_password(trimmed)
            .map_err(|e| SecretError::Backend(e.to_string()))
    }

    fn get(&self, key: &SecretKey) -> Result<Option<String>, SecretError> {
        let entry = Self::entry_for(key)?;
        match entry.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(err) => Err(SecretError::Backend(err.to_string())),
        }
    }

    fn delete(&self, key: &SecretKey) -> Result<(), SecretError> {
        let entry = Self::entry_for(key)?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(SecretError::Backend(err.to_string())),
        }
    }
}

/// Thread-safe in-memory `SecretStore` used in deterministic unit tests and headless CI.
#[derive(Debug, Default)]
pub struct MemorySecretStore {
    entries: RwLock<HashMap<String, String>>,
}

impl MemorySecretStore {
    pub fn new() -> Self {
        Self::default()
    }
}

impl SecretStore for MemorySecretStore {
    fn set(&self, key: &SecretKey, value: &str) -> Result<(), SecretError> {
        let trimmed = value.trim();
        if trimmed.is_empty() {
            return Err(SecretError::EmptySecret);
        }
        let mut guard = self
            .entries
            .write()
            .map_err(|e| SecretError::Backend(e.to_string()))?;
        guard.insert(key.account_name(), trimmed.to_string());
        Ok(())
    }

    fn get(&self, key: &SecretKey) -> Result<Option<String>, SecretError> {
        let guard = self
            .entries
            .read()
            .map_err(|e| SecretError::Backend(e.to_string()))?;
        Ok(guard.get(&key.account_name()).cloned())
    }

    fn delete(&self, key: &SecretKey) -> Result<(), SecretError> {
        let mut guard = self
            .entries
            .write()
            .map_err(|e| SecretError::Backend(e.to_string()))?;
        guard.remove(&key.account_name());
        Ok(())
    }
}

/// Safe non-secret availability summary exposed to the frontend over Tauri IPC.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SecretsStatus {
    pub has_x_session: bool,
    pub has_x_api_token: bool,
    pub configured_ai_providers: Vec<String>,
    pub has_e2ee_recovery_key: bool,
}

/// Computes boolean credential availability without reading or returning raw secrets.
pub fn compute_secrets_status(store: &dyn SecretStore) -> Result<SecretsStatus, SecretError> {
    let has_x_session =
        store.has(&SecretKey::XSessionAuthToken)? && store.has(&SecretKey::XSessionCt0)?;
    let has_x_api_token = store.has(&SecretKey::XApiAccessToken)?;
    let has_e2ee_recovery_key = store.has(&SecretKey::E2eeRecoveryKey)?;

    let mut configured_ai_providers = Vec::new();
    for provider in ALLOWED_AI_PROVIDERS {
        let key = SecretKey::ai_api_key(provider)?;
        if store.has(&key)? {
            configured_ai_providers.push(provider.to_string());
        }
    }
    configured_ai_providers.sort();

    Ok(SecretsStatus {
        has_x_session,
        has_x_api_token,
        configured_ai_providers,
        has_e2ee_recovery_key,
    })
}

#[tauri::command]
pub fn set_ai_api_key(
    state: tauri::State<'_, AppState>,
    provider: String,
    api_key: String,
) -> Result<SecretsStatus, String> {
    let key = SecretKey::ai_api_key(&provider)?;
    state.secrets.set(&key, &api_key)?;
    compute_secrets_status(state.secrets.as_ref()).map_err(String::from)
}

#[tauri::command]
pub fn delete_ai_api_key(
    state: tauri::State<'_, AppState>,
    provider: String,
) -> Result<SecretsStatus, String> {
    let key = SecretKey::ai_api_key(&provider)?;
    state.secrets.delete(&key)?;
    compute_secrets_status(state.secrets.as_ref()).map_err(String::from)
}

#[tauri::command]
pub fn get_secrets_status(state: tauri::State<'_, AppState>) -> Result<SecretsStatus, String> {
    compute_secrets_status(state.secrets.as_ref()).map_err(String::from)
}

#[tauri::command]
pub fn clear_x_session(state: tauri::State<'_, AppState>) -> Result<SecretsStatus, String> {
    state.secrets.delete(&SecretKey::XSessionAuthToken)?;
    state.secrets.delete(&SecretKey::XSessionCt0)?;
    compute_secrets_status(state.secrets.as_ref()).map_err(String::from)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ai_provider_key_validation_accepts_allowlist_and_rejects_unknown() {
        for provider in ["openai", "  Gemini ", "ANTHROPIC", "openrouter", "ollama"] {
            let key = SecretKey::ai_api_key(provider).expect("provider should be accepted");
            assert_eq!(
                key.account_name(),
                format!("ai:{}", provider.trim().to_ascii_lowercase())
            );
        }

        for invalid in ["", "   ", "evil/../key", "unknown", "xai"] {
            let err = SecretKey::ai_api_key(invalid).unwrap_err();
            assert!(matches!(err, SecretError::InvalidProvider(_)));
        }
    }

    #[test]
    fn memory_secret_store_crud_and_empty_rejection() {
        let store = MemorySecretStore::new();
        let key = SecretKey::ai_api_key("openai").unwrap();

        assert!(!store.has(&key).unwrap());
        assert_eq!(store.get(&key).unwrap(), None);

        // Idempotent delete on missing key
        store.delete(&key).unwrap();

        // Empty or whitespace secrets rejected
        assert!(matches!(store.set(&key, ""), Err(SecretError::EmptySecret)));
        assert!(matches!(store.set(&key, "   \n "), Err(SecretError::EmptySecret)));

        store.set(&key, "  sk-test-key  ").unwrap();
        assert!(store.has(&key).unwrap());
        assert_eq!(store.get(&key).unwrap().as_deref(), Some("sk-test-key"));

        store.delete(&key).unwrap();
        assert!(!store.has(&key).unwrap());
        assert_eq!(store.get(&key).unwrap(), None);
    }

    #[test]
    fn compute_secrets_status_requires_both_x_cookies_and_never_leaks_secrets() {
        let store = MemorySecretStore::new();

        // Only auth_token present is not a complete X session
        store.set(&SecretKey::XSessionAuthToken, "secret-auth-token").unwrap();
        let partial = compute_secrets_status(&store).unwrap();
        assert!(!partial.has_x_session);

        // Both auth_token and ct0 -> active X session
        store.set(&SecretKey::XSessionCt0, "secret-ct0-token").unwrap();
        store.set(&SecretKey::XApiAccessToken, "secret-x-oauth").unwrap();
        store.set(&SecretKey::E2eeRecoveryKey, "ABCD-1234-RECOVERY").unwrap();
        store
            .set(&SecretKey::ai_api_key("openai").unwrap(), "sk-openai-secret")
            .unwrap();
        store
            .set(&SecretKey::ai_api_key("gemini").unwrap(), "AIza-gemini-secret")
            .unwrap();

        let status = compute_secrets_status(&store).unwrap();
        assert!(status.has_x_session);
        assert!(status.has_x_api_token);
        assert!(status.has_e2ee_recovery_key);
        assert_eq!(
            status.configured_ai_providers,
            vec!["gemini".to_string(), "openai".to_string()]
        );

        let serialized = serde_json::to_string(&status).unwrap();
        assert!(!serialized.contains("secret-auth-token"));
        assert!(!serialized.contains("secret-ct0-token"));
        assert!(!serialized.contains("secret-x-oauth"));
        assert!(!serialized.contains("ABCD-1234-RECOVERY"));
        assert!(!serialized.contains("sk-openai-secret"));
        assert!(!serialized.contains("AIza-gemini-secret"));
    }
}
