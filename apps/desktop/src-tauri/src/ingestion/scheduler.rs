use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, RwLock};
use std::time::Duration;

use chrono::{SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use tauri::Emitter;
use tokio::sync::{Mutex, Notify};

use crate::db::models::now_iso_utc;
use crate::db::Database;
use crate::secrets::{SecretKey, SecretStore};

use super::source::{sync_source_into_db, BookmarkSource, IngestionError, SyncOptions, SyncSummary};
use super::x_api_v2::XApiV2Source;
use super::x_session::XSessionSource;

pub const SYNC_EVENT_STARTED: &str = "tessel://sync-started";
pub const SYNC_EVENT_COMPLETED: &str = "tessel://sync-completed";
pub const SYNC_EVENT_ERROR: &str = "tessel://sync-error";

pub const SCHEDULER_SETTING_KEY: &str = "sync_scheduler_config";
pub const DEFAULT_SYNC_INTERVAL_MINUTES: u64 = 30;
pub const MIN_SYNC_INTERVAL_MINUTES: u64 = 5;
pub const MAX_SYNC_INTERVAL_MINUTES: u64 = 1440;

const ALLOWED_ADAPTERS: [&str; 4] = ["auto", "x_session", "x_api_v2", "none"];

/// Persisted user configuration for automatic background bookmark synchronization.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SchedulerConfig {
    pub enabled: bool,
    pub interval_minutes: u64,
    pub adapter: String,
}

impl Default for SchedulerConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            interval_minutes: DEFAULT_SYNC_INTERVAL_MINUTES,
            adapter: "auto".to_string(),
        }
    }
}

/// Live status snapshot returned to the frontend and menu bar tray.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SchedulerStatus {
    pub enabled: bool,
    pub interval_minutes: u64,
    pub adapter: String,
    pub is_syncing: bool,
    pub last_synced_at: Option<String>,
    pub last_error: Option<String>,
    pub last_summary: Option<SyncSummary>,
    pub next_sync_at: Option<String>,
}

impl Default for SchedulerStatus {
    fn default() -> Self {
        Self {
            enabled: true,
            interval_minutes: DEFAULT_SYNC_INTERVAL_MINUTES,
            adapter: "auto".to_string(),
            is_syncing: false,
            last_synced_at: None,
            last_error: None,
            last_summary: None,
            next_sync_at: Some(compute_next_sync_at(DEFAULT_SYNC_INTERVAL_MINUTES)),
        }
    }
}

fn compute_next_sync_at(interval_minutes: u64) -> String {
    let clamped = interval_minutes.clamp(MIN_SYNC_INTERVAL_MINUTES, MAX_SYNC_INTERVAL_MINUTES);
    let next = Utc::now() + chrono::Duration::minutes(clamped as i64);
    next.to_rfc3339_opts(SecondsFormat::Millis, true)
}

fn normalize_config(input: SchedulerConfig) -> Result<SchedulerConfig, IngestionError> {
    let normalized_adapter = input.adapter.trim().to_ascii_lowercase();
    if !ALLOWED_ADAPTERS.contains(&normalized_adapter.as_str()) {
        return Err(IngestionError::Unsupported(format!(
            "unsupported sync adapter `{}` (expected auto, x_session, x_api_v2, or none)",
            input.adapter
        )));
    }

    Ok(SchedulerConfig {
        enabled: input.enabled,
        interval_minutes: input
            .interval_minutes
            .clamp(MIN_SYNC_INTERVAL_MINUTES, MAX_SYNC_INTERVAL_MINUTES),
        adapter: normalized_adapter,
    })
}

/// Coordinates automatic 30-minute background syncs and single-flight manual/tray syncs.
pub struct SyncScheduler {
    status: RwLock<SchedulerStatus>,
    sync_lock: Mutex<()>,
    wake_notify: Notify,
    immediate_requested: AtomicBool,
    shutdown: AtomicBool,
}

impl Default for SyncScheduler {
    fn default() -> Self {
        Self::new()
    }
}

impl SyncScheduler {
    pub fn new() -> Self {
        Self {
            status: RwLock::new(SchedulerStatus::default()),
            sync_lock: Mutex::new(()),
            wake_notify: Notify::new(),
            immediate_requested: AtomicBool::new(false),
            shutdown: AtomicBool::new(false),
        }
    }

    /// Loads persisted scheduler configuration from SQLite `app_settings` if present.
    pub fn from_db(db: &Database) -> Self {
        let scheduler = Self::new();
        if let Ok(Some(raw)) = db.get_setting(SCHEDULER_SETTING_KEY) {
            if let Ok(cfg) = serde_json::from_value::<SchedulerConfig>(raw) {
                if let Ok(normalized) = normalize_config(cfg) {
                    if let Ok(mut guard) = scheduler.status.write() {
                        guard.enabled = normalized.enabled;
                        guard.interval_minutes = normalized.interval_minutes;
                        guard.adapter = normalized.adapter;
                        guard.next_sync_at = if guard.enabled {
                            Some(compute_next_sync_at(guard.interval_minutes))
                        } else {
                            None
                        };
                    }
                }
            }
        }
        scheduler
    }

    pub fn status(&self) -> SchedulerStatus {
        self.status
            .read()
            .map(|g| g.clone())
            .unwrap_or_else(|_| SchedulerStatus::default())
    }

    /// Updates and persists scheduler configuration, recomputes `next_sync_at`, and wakes the loop.
    pub fn configure(
        &self,
        db: &Database,
        config: SchedulerConfig,
    ) -> Result<SchedulerStatus, IngestionError> {
        let normalized = normalize_config(config)?;
        let value = serde_json::to_value(&normalized)
            .map_err(|e| IngestionError::Parse(e.to_string()))?;
        db.set_setting(SCHEDULER_SETTING_KEY, &value, &now_iso_utc())?;

        let updated = {
            let mut guard = self
                .status
                .write()
                .map_err(|_| IngestionError::Unsupported("scheduler lock poisoned".to_string()))?;
            guard.enabled = normalized.enabled;
            guard.interval_minutes = normalized.interval_minutes;
            guard.adapter = normalized.adapter;
            guard.next_sync_at = if guard.enabled {
                Some(compute_next_sync_at(guard.interval_minutes))
            } else {
                None
            };
            guard.clone()
        };

        self.wake_notify.notify_one();
        Ok(updated)
    }

    /// Resolves which `BookmarkSource` adapter should execute given Keychain credentials.
    pub fn select_active_adapter(&self, secrets: &dyn SecretStore) -> Option<&'static str> {
        let configured = self
            .status
            .read()
            .map(|s| s.adapter.clone())
            .unwrap_or_else(|_| "auto".to_string());

        let has_x_session = secrets
            .has(&SecretKey::XSessionAuthToken)
            .unwrap_or(false)
            && secrets.has(&SecretKey::XSessionCt0).unwrap_or(false);
        let has_x_api = secrets.has(&SecretKey::XApiAccessToken).unwrap_or(false);

        match configured.as_str() {
            "x_session" => {
                if has_x_session {
                    Some("x_session")
                } else {
                    None
                }
            }
            "x_api_v2" => {
                if has_x_api {
                    Some("x_api_v2")
                } else {
                    None
                }
            }
            "none" => None,
            _ => {
                if has_x_session {
                    Some("x_session")
                } else if has_x_api {
                    Some("x_api_v2")
                } else {
                    None
                }
            }
        }
    }

    /// Requests an immediate background sync pass (used by menu bar tray and IPC commands).
    pub fn request_immediate_sync(&self) {
        self.immediate_requested.store(true, Ordering::SeqCst);
        self.wake_notify.notify_one();
    }

    /// Signals any running background scheduler loop to stop cleanly.
    pub fn shutdown(&self) {
        self.shutdown.store(true, Ordering::SeqCst);
        self.wake_notify.notify_one();
    }

    /// Runs a single-flight incremental sync using the supplied `BookmarkSource`.
    pub async fn run_sync_with_source(
        &self,
        source: &dyn BookmarkSource,
        db: &Database,
        max_pages: usize,
    ) -> Result<SyncSummary, IngestionError> {
        let _sync_guard = self.sync_lock.try_lock().map_err(|_| {
            IngestionError::Unsupported("a bookmark sync is already in progress".to_string())
        })?;

        let known_external_ids = db.list_known_external_ids()?;
        let interval_minutes = {
            let mut guard = self
                .status
                .write()
                .map_err(|_| IngestionError::Unsupported("scheduler lock poisoned".to_string()))?;
            guard.is_syncing = true;
            guard.last_error = None;
            guard.interval_minutes
        };

        let options = SyncOptions {
            max_pages: max_pages.clamp(1, 50),
            page_size: 20,
            known_external_ids,
        };

        let result = sync_source_into_db(source, db, options).await;

        if let Ok(mut guard) = self.status.write() {
            guard.is_syncing = false;
            guard.next_sync_at = if guard.enabled {
                Some(compute_next_sync_at(interval_minutes))
            } else {
                None
            };
            match &result {
                Ok(summary) => {
                    guard.last_synced_at = Some(summary.synced_at.clone());
                    guard.last_summary = Some(summary.clone());
                    guard.last_error = None;
                }
                Err(err) => {
                    guard.last_error = Some(err.to_string());
                }
            }
        }

        result
    }

    /// Executes sync for the currently configured/available adapter and broadcasts Tauri events + tray tooltip updates.
    pub async fn run_configured_sync(
        &self,
        secrets: Arc<dyn SecretStore>,
        db: Arc<Database>,
        app: Option<&tauri::AppHandle>,
        max_pages: usize,
    ) -> Result<SyncSummary, IngestionError> {
        let adapter = self.select_active_adapter(secrets.as_ref()).ok_or_else(|| {
            IngestionError::MissingCredentials(
                "no active X session or X API v2 credentials configured".to_string(),
            )
        })?;

        if let Some(handle) = app {
            let _ = handle.emit(SYNC_EVENT_STARTED, adapter);
            if let Some(tray) = handle.tray_by_id("tessel-tray") {
                let _ = tray.set_tooltip(Some("Tessel — Syncing bookmarks…"));
            }
        }

        let res = match adapter {
            "x_session" => {
                let source = XSessionSource::new(Arc::clone(&secrets));
                self.run_sync_with_source(&source, db.as_ref(), max_pages).await
            }
            "x_api_v2" => {
                let source = XApiV2Source::new(Arc::clone(&secrets));
                self.run_sync_with_source(&source, db.as_ref(), max_pages).await
            }
            other => Err(IngestionError::Unsupported(format!(
                "unsupported adapter `{other}`"
            ))),
        };

        if let Some(handle) = app {
            match &res {
                Ok(summary) => {
                    let _ = handle.emit(SYNC_EVENT_COMPLETED, summary);
                    if let Some(tray) = handle.tray_by_id("tessel-tray") {
                        let tip = if summary.inserted_or_updated > 0 {
                            format!(
                                "Tessel — Synced {} new bookmarks ({})",
                                summary.inserted_or_updated,
                                now_iso_utc()
                            )
                        } else {
                            "Tessel — Local X Bookmarks (up to date)".to_string()
                        };
                        let _ = tray.set_tooltip(Some(&tip));
                    }
                }
                Err(err) => {
                    let _ = handle.emit(SYNC_EVENT_ERROR, err.to_string());
                    if let Some(tray) = handle.tray_by_id("tessel-tray") {
                        let _ = tray.set_tooltip(Some("Tessel — Sync attention needed"));
                    }
                }
            }
        }

        res
    }

    /// Spawns the 30-minute background Tokio sync daemon for Tauri's app runtime.
    pub fn spawn_background_loop(
        scheduler: Arc<Self>,
        secrets: Arc<dyn SecretStore>,
        db: Arc<Database>,
        app: tauri::AppHandle,
    ) {
        tauri::async_runtime::spawn(async move {
            loop {
                if scheduler.shutdown.load(Ordering::SeqCst) {
                    break;
                }

                let interval_mins = scheduler
                    .status()
                    .interval_minutes
                    .clamp(MIN_SYNC_INTERVAL_MINUTES, MAX_SYNC_INTERVAL_MINUTES);

                tokio::select! {
                    _ = tokio::time::sleep(Duration::from_secs(interval_mins * 60)) => {}
                    _ = scheduler.wake_notify.notified() => {}
                }

                if scheduler.shutdown.load(Ordering::SeqCst) {
                    break;
                }

                let immediate = scheduler.immediate_requested.swap(false, Ordering::SeqCst);
                let current_status = scheduler.status();
                if !immediate && !current_status.enabled {
                    continue;
                }

                if scheduler.select_active_adapter(secrets.as_ref()).is_none() {
                    continue;
                }

                let _ = scheduler
                    .run_configured_sync(
                        Arc::clone(&secrets),
                        Arc::clone(&db),
                        Some(&app),
                        10,
                    )
                    .await;
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ingestion::source::SyncPage;
    use crate::secrets::MemorySecretStore;
    use async_trait::async_trait;

    struct StubSource {
        should_fail: bool,
    }

    #[async_trait]
    impl BookmarkSource for StubSource {
        fn source_id(&self) -> &'static str {
            "stub_source"
        }

        async fn fetch_page(
            &self,
            _cursor: Option<&str>,
            _page_size: usize,
        ) -> Result<SyncPage, IngestionError> {
            if self.should_fail {
                Err(IngestionError::AuthExpired)
            } else {
                Ok(SyncPage {
                    bookmarks: Vec::new(),
                    next_cursor: None,
                })
            }
        }
    }

    #[test]
    fn configure_clamps_interval_persists_to_db_and_selects_adapter_precedence() {
        let db = Database::open_in_memory().unwrap();
        let scheduler = SyncScheduler::new();

        let status = scheduler
            .configure(
                &db,
                SchedulerConfig {
                    enabled: true,
                    interval_minutes: 1,
                    adapter: "AUTO".to_string(),
                },
            )
            .unwrap();
        assert_eq!(status.interval_minutes, MIN_SYNC_INTERVAL_MINUTES);
        assert_eq!(status.adapter, "auto");
        assert!(status.next_sync_at.is_some());

        let reloaded = SyncScheduler::from_db(&db);
        assert_eq!(reloaded.status().interval_minutes, MIN_SYNC_INTERVAL_MINUTES);

        let secrets = MemorySecretStore::new();
        assert_eq!(reloaded.select_active_adapter(&secrets), None);

        secrets
            .set(&SecretKey::XApiAccessToken, "v2-token")
            .unwrap();
        assert_eq!(reloaded.select_active_adapter(&secrets), Some("x_api_v2"));

        secrets
            .set(&SecretKey::XSessionAuthToken, "auth-cookie")
            .unwrap();
        secrets.set(&SecretKey::XSessionCt0, "ct0-cookie").unwrap();
        assert_eq!(reloaded.select_active_adapter(&secrets), Some("x_session"));
    }

    #[tokio::test]
    async fn run_sync_with_source_updates_status_tracks_errors_and_guards_concurrency() {
        let db = Database::open_in_memory().unwrap();
        let scheduler = SyncScheduler::new();

        let ok_source = StubSource { should_fail: false };
        let summary = scheduler
            .run_sync_with_source(&ok_source, &db, 2)
            .await
            .unwrap();
        assert_eq!(summary.source, "stub_source");

        let status = scheduler.status();
        assert!(!status.is_syncing);
        assert!(status.last_synced_at.is_some());
        assert_eq!(status.last_error, None);
        assert_eq!(status.last_summary, Some(summary));

        let err_source = StubSource { should_fail: true };
        let err = scheduler
            .run_sync_with_source(&err_source, &db, 2)
            .await
            .unwrap_err();
        assert!(matches!(err, IngestionError::AuthExpired));
        let err_status = scheduler.status();
        assert!(!err_status.is_syncing);
        assert!(err_status.last_error.is_some());

        let lock_guard = scheduler.sync_lock.try_lock().unwrap();
        let busy_err = scheduler
            .run_sync_with_source(&ok_source, &db, 1)
            .await
            .unwrap_err();
        assert!(busy_err.to_string().contains("already in progress"));
        drop(lock_guard);
    }
}
