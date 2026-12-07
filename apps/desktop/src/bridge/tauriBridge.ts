import { invoke } from '@tauri-apps/api/core';
import { listen as tauriListen } from '@tauri-apps/api/event';
import { open as openNativeDialog, save as saveNativeDialog } from '@tauri-apps/plugin-dialog';

import { createBrowserFallbackBridge } from './browserFallback.js';
import type {
  AppInfo,
  JsonImportReport,
  LibrarySnapshot,
  ObsidianMirrorReport,
  ObsidianVaultStatus,
  PkceChallenge,
  SchedulerStatus,
  SecretsStatus,
  SyncSummary,
  TesselBridge,
  TextFileSelection,
} from './types.js';
import type { ArticleCache, Bookmark, IdentityPack, SearchResult } from '@tessel/core';

/** Detects whether the app is running inside a live Tauri 2 native desktop WebView. */
export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/** Creates the live Tauri 2 IPC bridge calling Rust backend commands and native OS dialogs. */
export function createTauriNativeBridge(): TesselBridge {
  return {
    isNativeTauri: true,

    getAppInfo: () => invoke<AppInfo>('get_app_info'),
    getSecretsStatus: () => invoke<SecretsStatus>('get_secrets_status'),
    setAiApiKey: (provider, apiKey) =>
      invoke<SecretsStatus>('set_ai_api_key', { provider, apiKey }),
    deleteAiApiKey: (provider) => invoke<SecretsStatus>('delete_ai_api_key', { provider }),
    clearXSession: () => invoke<SecretsStatus>('clear_x_session'),
    saveXSessionCookies: (authToken, ct0) =>
      invoke<SecretsStatus>('save_x_session_cookies', { authToken, ct0 }),
    saveXApiTokens: (accessToken, refreshToken = null) =>
      invoke<SecretsStatus>('save_x_api_tokens', { accessToken, refreshToken }),
    clearXApiTokens: () => invoke<SecretsStatus>('clear_x_api_tokens'),

    getLibrarySnapshot: () => invoke<LibrarySnapshot>('db_get_library_snapshot'),
    upsertBookmarksBatch: (bookmarks) =>
      invoke<number>('db_upsert_bookmarks_batch', { bookmarks }),
    upsertBookmark: (bookmark) => invoke<void>('db_upsert_bookmark', { bookmark }),
    softDeleteBookmark: (id, deletedAt = new Date().toISOString()) =>
      invoke<boolean>('db_soft_delete_bookmark', { id, deletedAt }),
    searchBookmarks: (query, queryVector = null) =>
      invoke<SearchResult[]>('db_search_bookmarks', { query, queryVector }),
    upsertTopic: (topic) => invoke<void>('db_upsert_topic', { topic }),
    upsertTag: (tag) => invoke<void>('db_upsert_tag', { tag }),
    upsertCollection: (collection) => invoke<void>('db_upsert_collection', { collection }),
    upsertHighlight: (highlight) => invoke<void>('db_upsert_highlight', { highlight }),
    softDeleteHighlight: (id, deletedAt = new Date().toISOString()) =>
      invoke<boolean>('db_soft_delete_highlight', { id, deletedAt }),
    upsertSmartRule: (rule) => invoke<void>('db_upsert_smart_rule', { rule }),
    upsertEmbedding: (bookmarkId, modelId, vector, updatedAt = new Date().toISOString()) =>
      invoke<void>('db_upsert_embedding', { bookmarkId, modelId, vector, updatedAt }),
    getSetting: <T = unknown>(key: string) => invoke<T | null>('db_get_setting', { key }),
    setSetting: <T = unknown>(key: string, value: T, updatedAt = new Date().toISOString()) =>
      invoke<void>('db_set_setting', { key, value, updatedAt }),
    saveIdentityPack: (id, pack, updatedAt = new Date().toISOString()) =>
      invoke<void>('db_save_identity_pack', { id, pack, updatedAt }),
    listIdentityPacks: () => invoke<IdentityPack[]>('db_list_identity_packs'),

    openXLoginWindow: () => invoke<void>('open_x_login_window'),
    closeXLoginWindow: () => invoke<void>('close_x_login_window'),
    syncXBookmarksNow: (maxPages) => invoke<SyncSummary>('sync_x_bookmarks_now', { maxPages }),
    pasteXUrlBookmark: (urlOrId) => invoke<Bookmark>('paste_x_url_bookmark', { urlOrId }),
    importBookmarksJson: (rawJson) => invoke<JsonImportReport>('import_bookmarks_json', { rawJson }),
    importBookmarksFile: (filePath) =>
      invoke<JsonImportReport>('import_bookmarks_file', { filePath }),
    startXApiPkceAuth: (clientId, redirectUri, scopes = null) =>
      invoke<PkceChallenge>('start_x_api_pkce_auth', { clientId, redirectUri, scopes }),
    completeXApiPkceAuth: (clientId, redirectUri, code, codeVerifier) =>
      invoke<SecretsStatus>('complete_x_api_pkce_auth', {
        clientId,
        redirectUri,
        code,
        codeVerifier,
      }),
    syncXApiV2BookmarksNow: (maxPages) =>
      invoke<SyncSummary>('sync_x_api_v2_bookmarks_now', { maxPages }),
    getSyncSchedulerStatus: () => invoke<SchedulerStatus>('get_sync_scheduler_status'),
    configureSyncScheduler: (config) =>
      invoke<SchedulerStatus>('configure_sync_scheduler', { config }),
    triggerBackgroundSyncNow: (maxPages) =>
      invoke<SyncSummary>('trigger_background_sync_now', { maxPages }),

    getCachedArticle: (bookmarkId) =>
      invoke<ArticleCache | null>('reader_get_cached_article', { bookmarkId }),
    unfurlArticle: (bookmarkId, url, forceRefresh = false) =>
      invoke<ArticleCache>('reader_unfurl_article', { bookmarkId, url, forceRefresh }),

    inspectObsidianVault: (vaultPath) =>
      invoke<ObsidianVaultStatus>('obsidian_inspect_vault', { vaultPath }),
    mirrorObsidianFiles: (vaultPath, items) =>
      invoke<ObsidianMirrorReport>('obsidian_mirror_files', { vaultPath, items }),
    saveTextFile: async (defaultFileName, content, filters, title = 'Save Export') => {
      const targetPath = await saveNativeDialog({
        title,
        defaultPath: defaultFileName,
        filters,
      });
      if (!targetPath) return null;
      return invoke<string>('export_write_text_file', { targetPath, content });
    },
    openTextFile: async (title = 'Select File', filters): Promise<TextFileSelection | null> => {
      const targetPath = await openNativeDialog({
        title,
        directory: false,
        multiple: false,
        filters,
      });
      if (typeof targetPath !== 'string' || !targetPath) return null;
      const content = await invoke<string>('export_read_text_file', { targetPath });
      const parts = targetPath.split(/[/\\]/);
      const fileName = parts[parts.length - 1] ?? targetPath;
      return { fileName, content };
    },

    pickDirectory: async (title = 'Select Folder') => {
      const selected = await openNativeDialog({
        title,
        directory: true,
        multiple: false,
      });
      return typeof selected === 'string' ? selected : null;
    },

    pickImportFile: async (title = 'Select Bookmark Export', filters) => {
      const selected = await openNativeDialog({
        title,
        directory: false,
        multiple: false,
        filters,
      });
      return typeof selected === 'string' ? selected : null;
    },

    listen: async <T = unknown>(
      eventName: string,
      handler: (payload: T) => void,
    ): Promise<() => void> => {
      const unlisten = await tauriListen<T>(eventName, (event) => {
        handler(event.payload);
      });
      return unlisten;
    },
  };
}

let cachedBridge: TesselBridge | null = null;

/** Returns the singleton Tauri IPC bridge or stateful browser preview fallback. */
export function getTesselBridge(): TesselBridge {
  if (!cachedBridge) {
    cachedBridge = isTauriRuntime() ? createTauriNativeBridge() : createBrowserFallbackBridge();
  }
  return cachedBridge;
}
