import type {
  AIProviderId,
  ArticleCache,
  Bookmark,
  Collection,
  Highlight,
  IdentityPack,
  SearchQuery,
  SearchResult,
  SmartRule,
  Tag,
  Topic,
} from '@tessel/core';

export interface AppInfo {
  name: string;
  version: string;
  platform: string;
  arch: string;
}

export interface SecretsStatus {
  hasXSession: boolean;
  hasXApiToken: boolean;
  configuredAiProviders: string[];
  hasE2eeRecoveryKey: boolean;
}

export interface LibrarySnapshot {
  topics: Topic[];
  tags: Tag[];
  collections: Collection[];
  bookmarks: Bookmark[];
  highlights: Highlight[];
  smartRules: SmartRule[];
  identityPacks: IdentityPack[];
}

export interface SyncSummary {
  source: string;
  fetched: number;
  insertedOrUpdated: number;
  pagesFetched: number;
  reachedKnownBoundary: boolean;
  syncedAt: string;
}

export interface JsonImportReport {
  imported: number;
  skipped: number;
  formatDetected: string;
  syncedAt: string;
}

export interface PkceChallenge {
  codeVerifier: string;
  codeChallenge: string;
  state: string;
  authorizeUrl: string;
}

export interface SchedulerConfig {
  enabled: boolean;
  intervalMinutes: number;
  adapter: 'auto' | 'x_session' | 'x_api_v2' | 'none' | string;
}

export interface SchedulerStatus {
  enabled: boolean;
  intervalMinutes: number;
  adapter: string;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
  lastSummary: SyncSummary | null;
  nextSyncAt: string | null;
}

export interface FileFilterOption {
  name: string;
  extensions: string[];
}

export interface ObsidianMirrorItem {
  relativePath: string;
  content: string;
}

export interface ObsidianMirrorReport {
  vaultPath: string;
  writtenCount: number;
  skippedUnchangedCount: number;
  failedCount: number;
  errors: string[];
}

export interface ObsidianVaultStatus {
  vaultPath: string;
  exists: boolean;
  isDirectory: boolean;
  writable: boolean;
  hasObsidianConfig: boolean;
  markdownFileCount: number;
}

export interface TextFileSelection {
  fileName: string;
  content: string;
}

export type TesselEventName =
  | 'tessel://tray-sync-requested'
  | 'tessel://x-login-complete'
  | 'tessel://sync-started'
  | 'tessel://sync-completed'
  | 'tessel://sync-error';

export type KeychainAiProvider = Exclude<AIProviderId, 'none'>;

export interface TesselBridge {
  readonly isNativeTauri: boolean;

  // App metadata & secrets
  getAppInfo(): Promise<AppInfo>;
  getSecretsStatus(): Promise<SecretsStatus>;
  setAiApiKey(provider: KeychainAiProvider, apiKey: string): Promise<SecretsStatus>;
  deleteAiApiKey(provider: KeychainAiProvider): Promise<SecretsStatus>;
  clearXSession(): Promise<SecretsStatus>;
  saveXSessionCookies(authToken: string, ct0: string): Promise<SecretsStatus>;
  saveXApiTokens(accessToken: string, refreshToken?: string | null): Promise<SecretsStatus>;
  clearXApiTokens(): Promise<SecretsStatus>;

  // SQLite library & search
  getLibrarySnapshot(): Promise<LibrarySnapshot>;
  upsertBookmarksBatch(bookmarks: Bookmark[]): Promise<number>;
  upsertBookmark(bookmark: Bookmark): Promise<void>;
  softDeleteBookmark(id: string, deletedAt?: string): Promise<boolean>;
  searchBookmarks(query: SearchQuery, queryVector?: number[] | null): Promise<SearchResult[]>;
  upsertTopic(topic: Topic): Promise<void>;
  upsertTag(tag: Tag): Promise<void>;
  upsertCollection(collection: Collection): Promise<void>;
  upsertHighlight(highlight: Highlight): Promise<void>;
  softDeleteHighlight(id: string, deletedAt?: string): Promise<boolean>;
  upsertSmartRule(rule: SmartRule): Promise<void>;
  upsertEmbedding(
    bookmarkId: string,
    modelId: string,
    vector: number[],
    updatedAt?: string,
  ): Promise<void>;
  getSetting<T = unknown>(key: string): Promise<T | null>;
  setSetting<T = unknown>(key: string, value: T, updatedAt?: string): Promise<void>;
  saveIdentityPack(id: string, pack: IdentityPack, updatedAt?: string): Promise<void>;
  listIdentityPacks(): Promise<IdentityPack[]>;

  // Ingestion & scheduler
  openXLoginWindow(): Promise<void>;
  closeXLoginWindow(): Promise<void>;
  syncXBookmarksNow(maxPages?: number): Promise<SyncSummary>;
  pasteXUrlBookmark(urlOrId: string): Promise<Bookmark>;
  importBookmarksJson(rawJson: string): Promise<JsonImportReport>;
  importBookmarksFile(filePath: string): Promise<JsonImportReport>;
  startXApiPkceAuth(
    clientId: string,
    redirectUri: string,
    scopes?: string[] | null,
  ): Promise<PkceChallenge>;
  completeXApiPkceAuth(
    clientId: string,
    redirectUri: string,
    code: string,
    codeVerifier: string,
  ): Promise<SecretsStatus>;
  syncXApiV2BookmarksNow(maxPages?: number): Promise<SyncSummary>;
  getSyncSchedulerStatus(): Promise<SchedulerStatus>;
  configureSyncScheduler(config: SchedulerConfig): Promise<SchedulerStatus>;
  triggerBackgroundSyncNow(maxPages?: number): Promise<SyncSummary>;

  // Reader unfurling
  getCachedArticle(bookmarkId: string): Promise<ArticleCache | null>;
  unfurlArticle(
    bookmarkId: string,
    url: string,
    forceRefresh?: boolean,
  ): Promise<ArticleCache>;

  // Obsidian vault mirror & exports
  inspectObsidianVault(vaultPath: string): Promise<ObsidianVaultStatus>;
  mirrorObsidianFiles(
    vaultPath: string,
    items: ObsidianMirrorItem[],
  ): Promise<ObsidianMirrorReport>;
  saveTextFile(
    defaultFileName: string,
    content: string,
    filters?: FileFilterOption[],
    title?: string,
  ): Promise<string | null>;
  openTextFile(title?: string, filters?: FileFilterOption[]): Promise<TextFileSelection | null>;

  // Native dialogs & events
  pickDirectory(title?: string): Promise<string | null>;
  pickImportFile(title?: string, filters?: FileFilterOption[]): Promise<string | null>;
  listen<T = unknown>(
    eventName: TesselEventName | string,
    handler: (payload: T) => void,
  ): Promise<() => void>;
}
