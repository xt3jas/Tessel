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
