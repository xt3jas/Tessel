import {
  extractPreservedUserNotes,
  findUserNotesMarkerOffset,
  USER_NOTES_MARKER,
  type ArticleCache,
  type Bookmark,
  type Collection,
  type Highlight,
  type IdentityPack,
  type SearchQuery,
  type SearchResult,
  type SmartRule,
  type Tag,
  type Topic,
} from '@tessel/core';
import type {
  AppInfo,
  JsonImportReport,
  KeychainAiProvider,
  LibrarySnapshot,
  ObsidianMirrorItem,
  ObsidianMirrorReport,
  ObsidianVaultStatus,
  PkceChallenge,
  SchedulerConfig,
  SchedulerStatus,
  SecretsStatus,
  SyncSummary,
  TesselBridge,
  TextFileSelection,
} from './types.js';

export const BROWSER_STORE_STORAGE_KEY = 'tessel:browser-store:v1';

const ALLOWED_AI_PROVIDERS: ReadonlySet<string> = new Set([
  'openai',
  'gemini',
  'anthropic',
  'openrouter',
  'ollama',
]);

interface PersistedBrowserStore {
  topics: Topic[];
  tags: Tag[];
  collections: Collection[];
  bookmarks: Bookmark[];
  highlights: Highlight[];
  smartRules: SmartRule[];
  identityPacks: IdentityPack[];
  articleCache: Record<string, ArticleCache>;
  mirroredFiles: Record<string, Record<string, string>>;
  embeddings: Record<string, number[]>;
  settings: Record<string, unknown>;
  scheduler: SchedulerStatus;
}

function createEmptyStore(): PersistedBrowserStore {
  const nextSyncAt = new Date(Date.now() + 30 * 60_000).toISOString();
  return {
    topics: [],
    tags: [],
    collections: [],
    bookmarks: [],
    highlights: [],
    smartRules: [],
    identityPacks: [],
    articleCache: {},
    mirroredFiles: {},
    embeddings: {},
    settings: {},
    scheduler: {
      enabled: true,
      intervalMinutes: 30,
      adapter: 'auto',
      isSyncing: false,
      lastSyncedAt: null,
      lastError: null,
      lastSummary: null,
      nextSyncAt,
    },
  };
}

function getStorageSafe(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function loadPersistedStore(persist: boolean): PersistedBrowserStore {
  const base = createEmptyStore();
  if (!persist) return base;
  const storage = getStorageSafe();
  if (!storage) return base;
  try {
    const raw = storage.getItem(BROWSER_STORE_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<PersistedBrowserStore>;
    return {
      ...base,
      ...parsed,
      topics: Array.isArray(parsed.topics) ? parsed.topics : base.topics,
      tags: Array.isArray(parsed.tags) ? parsed.tags : base.tags,
      collections: Array.isArray(parsed.collections) ? parsed.collections : base.collections,
      bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : base.bookmarks,
      highlights: Array.isArray(parsed.highlights) ? parsed.highlights : base.highlights,
      smartRules: Array.isArray(parsed.smartRules) ? parsed.smartRules : base.smartRules,
      identityPacks: Array.isArray(parsed.identityPacks)
        ? parsed.identityPacks
        : base.identityPacks,
      embeddings: parsed.embeddings ?? base.embeddings,
      articleCache: parsed.articleCache ?? base.articleCache,
      mirroredFiles: parsed.mirroredFiles ?? base.mirroredFiles,
      settings: parsed.settings ?? base.settings,
      scheduler: parsed.scheduler ? { ...base.scheduler, ...parsed.scheduler } : base.scheduler,
    };
  } catch {
    return base;
  }
}

function savePersistedStore(store: PersistedBrowserStore, persist: boolean): void {
  if (!persist) return;
  const storage = getStorageSafe();
  if (!storage) return;
  try {
    storage.setItem(BROWSER_STORE_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors in preview fallback.
  }
}

function upsertById<T extends { id: string }>(items: T[], item: T): void {
  const idx = items.findIndex((existing) => existing.id === item.id);
  if (idx >= 0) {
    items[idx] = item;
  } else {
    items.push(item);
  }
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const hex = () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
  return `${hex()}${hex()}-${hex()}-4${hex().slice(1)}-a${hex().slice(1)}-${hex()}${hex()}${hex()}`;
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    magA += va * va;
    magB += vb * vb;
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom === 0 ? 0 : dot / denom;
}

function stripYtdWrapper(raw: string): string {
  const trimmed = raw.trim().replace(/^\uFEFF/, '');
  if (trimmed.startsWith('window.YTD.')) {
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx >= 0) {
      return trimmed.slice(eqIdx + 1).trim().replace(/;$/, '');
    }
  }
  return trimmed.replace(/;$/, '').trim();
}

function parseStatusInput(raw: string): { tweetId: string; authorHandle: string } {
  const trimmed = raw.trim();
  if (/^\d{10,25}$/.test(trimmed)) {
    return { tweetId: trimmed, authorHandle: 'x_user' };
  }
  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const url = new URL(normalized);
  const host = url.hostname.toLowerCase();
  const allowed = [
    'x.com',
    'www.x.com',
    'mobile.x.com',
    'twitter.com',
    'www.twitter.com',
    'mobile.twitter.com',
    'vxtwitter.com',
    'fxtwitter.com',
  ];
  if (!allowed.includes(host)) {
    throw new Error(`Unsupported X host: ${host}`);
  }
  const segments = url.pathname.split('/').filter(Boolean);
  const statusIdx = segments.findIndex((s) => s === 'status' || s === 'statuses');
  const tweetId = statusIdx >= 0 ? segments[statusIdx + 1] : undefined;
  if (!tweetId || !/^\d{10,25}$/.test(tweetId)) {
    throw new Error('URL does not contain a valid X status ID.');
  }
  const candidateHandle = statusIdx > 0 ? segments[statusIdx - 1] : undefined;
  const authorHandle =
    candidateHandle && candidateHandle !== 'i' ? candidateHandle.replace(/^@/, '') : 'x_user';
  return { tweetId, authorHandle };
}

/**
 * Creates a clean in-browser fallback TesselBridge so UI components, onboarding,
 * search, and identity themes run deterministically outside Tauri.
 * Secrets are kept strictly in-memory and never written to `localStorage`.
 */
export function createBrowserFallbackBridge(options?: { persist?: boolean }): TesselBridge {
  const persist = options?.persist ?? true;
  const store = loadPersistedStore(persist);

  // Strict security rule: secrets never touch localStorage in browser fallback mode.
  const secretVault = new Map<string, string>();
  const listeners = new Map<string, Set<(payload: unknown) => void>>();

  const emit = (eventName: string, payload: unknown): void => {
    const handlers = listeners.get(eventName);
    if (!handlers) return;
    for (const handler of handlers) {
      handler(payload);
    }
  };

  const computeSecretsStatus = (): SecretsStatus => {
    const configuredAiProviders: string[] = [];
    for (const provider of ALLOWED_AI_PROVIDERS) {
      if (secretVault.has(`ai:${provider}`)) {
        configuredAiProviders.push(provider);
      }
    }
    configuredAiProviders.sort();
    return {
      hasXSession: secretVault.has('x:auth_token') && secretVault.has('x:ct0'),
      hasXApiToken: secretVault.has('x_api:access_token'),
      configuredAiProviders,
      hasE2eeRecoveryKey: secretVault.has('e2ee:recovery_key'),
    };
  };

  const validateProvider = (provider: KeychainAiProvider): string => {
    const normalized = provider.trim().toLowerCase();
    if (!ALLOWED_AI_PROVIDERS.has(normalized)) {
      throw new Error(`Unsupported AI provider: ${provider}`);
    }
    return normalized;
  };

  const upsertBookmarkInternal = (bookmark: Bookmark): void => {
    const idx = store.bookmarks.findIndex(
      (b) => b.id === bookmark.id || b.externalId === bookmark.externalId,
    );
    if (idx >= 0) {
      store.bookmarks[idx] = bookmark;
    } else {
      store.bookmarks.push(bookmark);
    }
  };

  return {
    isNativeTauri: false,

    async getAppInfo(): Promise<AppInfo> {
      return {
        name: 'Tessel',
        version: '0.1.0',
        platform: 'web',
        arch: 'browser',
      };
    },

    async getSecretsStatus(): Promise<SecretsStatus> {
      return computeSecretsStatus();
    },

    async setAiApiKey(provider, apiKey): Promise<SecretsStatus> {
      const normalized = validateProvider(provider);
      const trimmed = apiKey.trim();
      if (!trimmed) throw new Error('Secret value cannot be empty.');
      secretVault.set(`ai:${normalized}`, trimmed);
      return computeSecretsStatus();
    },

    async deleteAiApiKey(provider): Promise<SecretsStatus> {
      const normalized = validateProvider(provider);
      secretVault.delete(`ai:${normalized}`);
      return computeSecretsStatus();
    },

    async clearXSession(): Promise<SecretsStatus> {
      secretVault.delete('x:auth_token');
      secretVault.delete('x:ct0');
      return computeSecretsStatus();
    },

    async saveXSessionCookies(authToken, ct0): Promise<SecretsStatus> {
      if (!authToken.trim() || !ct0.trim()) {
        throw new Error('Both auth_token and ct0 are required.');
      }
      secretVault.set('x:auth_token', authToken.trim());
      secretVault.set('x:ct0', ct0.trim());
      return computeSecretsStatus();
    },

    async saveXApiTokens(accessToken, refreshToken): Promise<SecretsStatus> {
      if (!accessToken.trim()) {
        throw new Error('Access token cannot be empty.');
      }
      secretVault.set('x_api:access_token', accessToken.trim());
      if (refreshToken && refreshToken.trim()) {
        secretVault.set('x_api:refresh_token', refreshToken.trim());
      }
      return computeSecretsStatus();
    },

    async clearXApiTokens(): Promise<SecretsStatus> {
      secretVault.delete('x_api:access_token');
      secretVault.delete('x_api:refresh_token');
      return computeSecretsStatus();
    },

    async getLibrarySnapshot(): Promise<LibrarySnapshot> {
      return {
        topics: store.topics.filter((t) => !t.deletedAt),
        tags: store.tags.filter((t) => !t.deletedAt),
        collections: store.collections.filter((c) => !c.deletedAt),
        bookmarks: store.bookmarks.filter((b) => !b.deletedAt),
        highlights: store.highlights.filter((h) => !h.deletedAt),
        smartRules: store.smartRules.filter((r) => !r.deletedAt),
        identityPacks: [...store.identityPacks],
      };
    },

    async upsertBookmarksBatch(bookmarks): Promise<number> {
      for (const bm of bookmarks) {
        upsertBookmarkInternal(bm);
      }
      savePersistedStore(store, persist);
      return bookmarks.length;
    },

    async upsertBookmark(bookmark): Promise<void> {
      upsertBookmarkInternal(bookmark);
      savePersistedStore(store, persist);
    },

    async softDeleteBookmark(id, deletedAt = new Date().toISOString()): Promise<boolean> {
      const idx = store.bookmarks.findIndex((b) => b.id === id && !b.deletedAt);
      if (idx < 0) return false;
      const existing = store.bookmarks[idx];
      if (!existing) return false;
      store.bookmarks[idx] = { ...existing, deletedAt, updatedAt: deletedAt };
      savePersistedStore(store, persist);
      return true;
    },

    async searchBookmarks(query: SearchQuery, queryVector?: number[] | null): Promise<SearchResult[]> {
      const active = store.bookmarks.filter((bm) => {
        if (bm.deletedAt) return false;
        if (query.topicIds?.length && (!bm.topicId || !query.topicIds.includes(bm.topicId))) {
          return false;
        }
        if (query.tagIds?.length && !query.tagIds.some((t) => bm.tagIds.includes(t))) {
          return false;
        }
        if (
          query.collectionIds?.length &&
          !query.collectionIds.some((c) => bm.collectionIds.includes(c))
        ) {
          return false;
        }
        if (query.contentTypes?.length && !query.contentTypes.includes(bm.contentType)) {
          return false;
        }
        if (query.readStates?.length && !query.readStates.includes(bm.readState)) {
          return false;
        }
        if (query.pinnedOnly && !bm.isPinned) {
          return false;
        }
        return true;
      });

      const tokens = query.text
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);

      const mode = query.mode ?? 'hybrid';
      const ftsRanked: Array<{ id: string; score: number }> = [];
      const semanticRanked: Array<{ id: string; score: number }> = [];

      if (mode === 'fts' || mode === 'hybrid') {
        for (const bm of active) {
          const haystack = `${bm.text} ${bm.summary ?? ''} ${bm.authorName} ${bm.authorHandle} ${bm.links.map((l) => l.domain).join(' ')}`.toLowerCase();
          if (tokens.length === 0) {
            ftsRanked.push({ id: bm.id, score: 1 });
          } else {
            let hits = 0;
            for (const tok of tokens) {
              if (haystack.includes(tok)) hits += 1;
            }
            if (hits > 0) {
              ftsRanked.push({ id: bm.id, score: hits / tokens.length });
            }
          }
        }
        ftsRanked.sort((a, b) => b.score - a.score);
      }

      if ((mode === 'semantic' || mode === 'hybrid') && queryVector && queryVector.length > 0) {
        for (const bm of active) {
          const vec = store.embeddings[bm.id];
          if (!vec) continue;
          const sim = cosineSimilarity(queryVector, vec);
          if (sim > 0) {
            semanticRanked.push({ id: bm.id, score: sim });
          }
        }
        semanticRanked.sort((a, b) => b.score - a.score);
      }

      if (tokens.length === 0 && (!queryVector || queryVector.length === 0)) {
        const limit = query.limit ?? 50;
        const offset = query.offset ?? 0;
        return active.slice(offset, offset + limit).map((bm) => ({
          bookmarkId: bm.id,
          score: 1,
          matchedBy: mode,
        }));
      }

      const k = 60;
      const scores = new Map<string, { score: number; matchedFts: boolean; matchedSem: boolean }>();

      ftsRanked.forEach((entry, rank) => {
        const prev = scores.get(entry.id) ?? { score: 0, matchedFts: false, matchedSem: false };
        prev.score += 1 / (k + rank + 1);
        prev.matchedFts = true;
        scores.set(entry.id, prev);
      });

      semanticRanked.forEach((entry, rank) => {
        const prev = scores.get(entry.id) ?? { score: 0, matchedFts: false, matchedSem: false };
        prev.score += 1 / (k + rank + 1);
        prev.matchedSem = true;
        scores.set(entry.id, prev);
      });

      const merged = Array.from(scores.entries())
        .map(([bookmarkId, info]): SearchResult => ({
          bookmarkId,
          score: info.score,
          matchedBy: info.matchedFts && info.matchedSem ? 'hybrid' : info.matchedSem ? 'semantic' : 'fts',
        }))
        .sort((a, b) => b.score - a.score);

      const offset = query.offset ?? 0;
      const limit = query.limit ?? 50;
      return merged.slice(offset, offset + limit);
    },

    async upsertTopic(topic): Promise<void> {
      upsertById(store.topics, topic);
      savePersistedStore(store, persist);
    },

    async upsertTag(tag): Promise<void> {
      upsertById(store.tags, tag);
      savePersistedStore(store, persist);
    },

    async upsertCollection(collection): Promise<void> {
      upsertById(store.collections, collection);
      savePersistedStore(store, persist);
    },

    async upsertHighlight(highlight): Promise<void> {
      upsertById(store.highlights, highlight);
      savePersistedStore(store, persist);
    },

    async softDeleteHighlight(id, deletedAt = new Date().toISOString()): Promise<boolean> {
      const idx = store.highlights.findIndex((h) => h.id === id && !h.deletedAt);
      if (idx < 0) return false;
      const existing = store.highlights[idx];
      if (!existing) return false;
      store.highlights[idx] = { ...existing, deletedAt, updatedAt: deletedAt };
      savePersistedStore(store, persist);
      return true;
    },

    async upsertSmartRule(rule): Promise<void> {
      upsertById(store.smartRules, rule);
      savePersistedStore(store, persist);
    },

    async upsertEmbedding(bookmarkId, _modelId, vector): Promise<void> {
      store.embeddings[bookmarkId] = [...vector];
      savePersistedStore(store, persist);
    },

    async getSetting<T = unknown>(key: string): Promise<T | null> {
      if (!(key in store.settings)) return null;
      return store.settings[key] as T;
    },

    async setSetting<T = unknown>(key: string, value: T): Promise<void> {
      store.settings[key] = value;
      savePersistedStore(store, persist);
    },

    async saveIdentityPack(_id, pack): Promise<void> {
      upsertById(store.identityPacks, pack);
      savePersistedStore(store, persist);
    },

    async listIdentityPacks(): Promise<IdentityPack[]> {
      return [...store.identityPacks];
    },

    async openXLoginWindow(): Promise<void> {
      // Browser preview has no native Tauri WebView; UI uses demo/paste/API options.
    },

    async closeXLoginWindow(): Promise<void> {},

    async syncXBookmarksNow(): Promise<SyncSummary> {
      const syncedAt = new Date().toISOString();
      const summary: SyncSummary = {
        source: 'x_session',
        fetched: 0,
        insertedOrUpdated: 0,
        pagesFetched: 1,
        reachedKnownBoundary: true,
        syncedAt,
      };
      store.scheduler.lastSyncedAt = syncedAt;
      store.scheduler.lastSummary = summary;
      savePersistedStore(store, persist);
      emit('tessel://sync-completed', summary);
      return summary;
    },

    async pasteXUrlBookmark(urlOrId: string): Promise<Bookmark> {
      const { tweetId, authorHandle } = parseStatusInput(urlOrId);
      const now = new Date().toISOString();
      const bookmark: Bookmark = {
        id: makeUuid(),
        externalId: tweetId,
        url: `https://x.com/${authorHandle}/status/${tweetId}`,
        authorName: authorHandle === 'x_user' ? 'X Post' : authorHandle,
        authorHandle,
        text: `Bookmarked X post https://x.com/${authorHandle}/status/${tweetId} (Browser preview mode — native Tauri runtime fetches full tweet payload).`,
        contentType: 'tweet',
        media: [],
        links: [],
        quote: null,
        threadTweets: [],
        topicId: null,
        tagIds: [],
        collectionIds: [],
        readState: 'inbox',
        isPinned: false,
        source: 'paste_url',
        bookmarkedAt: now,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      upsertBookmarkInternal(bookmark);
      savePersistedStore(store, persist);
      return bookmark;
    },

    async importBookmarksJson(rawJson: string): Promise<JsonImportReport> {
      const cleaned = stripYtdWrapper(rawJson);
      const parsed: unknown = JSON.parse(cleaned);
      const rawItems = Array.isArray(parsed)
        ? parsed
        : typeof parsed === 'object' &&
            parsed !== null &&
            'bookmarks' in parsed &&
            Array.isArray((parsed as { bookmarks: unknown[] }).bookmarks)
          ? (parsed as { bookmarks: unknown[] }).bookmarks
          : [];

      const now = new Date().toISOString();
      let imported = 0;
      let skipped = 0;
      let formatDetected = Array.isArray(parsed) ? 'generic_json' : 'tessel_export';

      for (const entry of rawItems) {
        if (typeof entry !== 'object' || entry === null) {
          skipped += 1;
          continue;
        }
        const obj = entry as Record<string, unknown>;
        if ('bookmark' in obj && typeof obj.bookmark === 'object' && obj.bookmark !== null) {
          formatDetected = 'x_archive_bookmarks';
          const inner = obj.bookmark as Record<string, unknown>;
          const tweetId = String(inner.tweetId ?? inner.id ?? '').trim();
          if (!tweetId) {
            skipped += 1;
            continue;
          }
          upsertBookmarkInternal({
            id: makeUuid(),
            externalId: tweetId,
            url: `https://x.com/i/status/${tweetId}`,
            authorName: 'Unknown',
            authorHandle: 'unknown',
            text: String(inner.text ?? `Bookmarked X post ${tweetId}`),
            contentType: 'tweet',
            media: [],
            links: [],
            quote: null,
            threadTweets: [],
            topicId: null,
            tagIds: [],
            collectionIds: [],
            readState: 'inbox',
            isPinned: false,
            source: 'json_import',
            bookmarkedAt: now,
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
          });
          imported += 1;
          continue;
        }

        const tweetObj =
          'tweet' in obj && typeof obj.tweet === 'object' && obj.tweet !== null
            ? (obj.tweet as Record<string, unknown>)
            : obj;
        if ('tweet' in obj) formatDetected = 'x_archive_tweets';

        const extId = String(
          tweetObj.externalId ?? tweetObj.id_str ?? tweetObj.tweet_id ?? tweetObj.id ?? '',
        ).trim();
        if (!extId) {
          skipped += 1;
          continue;
        }
        const handle = String(
          tweetObj.authorHandle ?? tweetObj.screen_name ?? tweetObj.author_handle ?? 'unknown',
        ).replace(/^@/, '');
        const text = String(tweetObj.text ?? tweetObj.full_text ?? '');
        upsertBookmarkInternal({
          id: typeof tweetObj.id === 'string' && tweetObj.id.includes('-') ? tweetObj.id : makeUuid(),
          externalId: extId,
          url: String(tweetObj.url ?? `https://x.com/${handle}/status/${extId}`),
          authorName: String(tweetObj.authorName ?? tweetObj.name ?? handle),
          authorHandle: handle,
          text,
          contentType: 'tweet',
          media: [],
          links: [],
          quote: null,
          threadTweets: [],
          topicId: null,
          tagIds: [],
          collectionIds: [],
          readState: 'inbox',
          isPinned: false,
          source: 'json_import',
          bookmarkedAt: now,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        });
        imported += 1;
      }

      savePersistedStore(store, persist);
      return {
        imported,
        skipped,
        formatDetected,
        syncedAt: now,
      };
    },

    async importBookmarksFile(): Promise<JsonImportReport> {
      throw new Error('Direct file-path import requires the native Tauri desktop runtime.');
    },

    async startXApiPkceAuth(clientId, redirectUri): Promise<PkceChallenge> {
      const state = makeUuid().replace(/-/g, '');
      const codeVerifier = `${makeUuid()}${makeUuid()}`.replace(/-/g, '');
      const params = new URLSearchParams({
        response_type: 'code',
        client_id: clientId,
        redirect_uri: redirectUri,
        state,
        code_challenge: state,
        code_challenge_method: 'S256',
      });
      return {
        codeVerifier,
        codeChallenge: state,
        state,
        authorizeUrl: `https://x.com/i/oauth2/authorize?${params.toString()}`,
      };
    },

    async completeXApiPkceAuth(): Promise<SecretsStatus> {
      throw new Error('OAuth code exchange requires the native Tauri desktop runtime.');
    },

    async syncXApiV2BookmarksNow(): Promise<SyncSummary> {
      const syncedAt = new Date().toISOString();
      return {
        source: 'x_api_v2',
        fetched: 0,
        insertedOrUpdated: 0,
        pagesFetched: 1,
        reachedKnownBoundary: true,
        syncedAt,
      };
    },

    async getSyncSchedulerStatus(): Promise<SchedulerStatus> {
      return { ...store.scheduler };
    },

    async configureSyncScheduler(config: SchedulerConfig): Promise<SchedulerStatus> {
      const clamped = Math.min(1440, Math.max(5, config.intervalMinutes));
      store.scheduler = {
        ...store.scheduler,
        enabled: config.enabled,
        intervalMinutes: clamped,
        adapter: config.adapter,
        nextSyncAt: config.enabled ? new Date(Date.now() + clamped * 60_000).toISOString() : null,
      };
      savePersistedStore(store, persist);
      return { ...store.scheduler };
    },

    async triggerBackgroundSyncNow(): Promise<SyncSummary> {
      const syncedAt = new Date().toISOString();
      const summary: SyncSummary = {
        source: store.scheduler.adapter,
        fetched: 0,
        insertedOrUpdated: 0,
        pagesFetched: 1,
        reachedKnownBoundary: true,
        syncedAt,
      };
      store.scheduler.lastSyncedAt = syncedAt;
      store.scheduler.lastSummary = summary;
      savePersistedStore(store, persist);
      emit('tessel://sync-completed', summary);
      return summary;
    },

    async getCachedArticle(bookmarkId: string): Promise<ArticleCache | null> {
      return store.articleCache[bookmarkId] ?? null;
    },

    async unfurlArticle(
      bookmarkId: string,
      url: string,
      forceRefresh = false,
    ): Promise<ArticleCache> {
      const existing = store.articleCache[bookmarkId];
      if (!forceRefresh && existing && existing.url === url) {
        return existing;
      }

      const parsedUrl = new URL(url);
      const bm = store.bookmarks.find((item) => item.id === bookmarkId);
      const matchedLink = bm?.links.find(
        (l) => l.expandedUrl === url || l.url === url,
      );
      const siteName = parsedUrl.hostname.replace(/^www\./, '');
      const title =
        matchedLink?.title ?? bm?.summary ?? `Article from ${siteName}`;
      const markdownContent = [
        `# ${title}`,
        '',
        bm?.text ?? `Saved external reference from ${url}.`,
        '',
        '## Key Takeaways',
        '',
        '- Extracted locally into Tessel Reader Mode without tracking scripts or popups.',
        `- Original URL: ${url}`,
      ].join('\n');

      const record: ArticleCache = {
        bookmarkId,
        url,
        title,
        byline: bm?.authorName,
        siteName,
        markdownContent,
        readingTimeMin: 3,
        fetchedAt: new Date().toISOString(),
      };
      store.articleCache[bookmarkId] = record;
      savePersistedStore(store, persist);
      return record;
    },

    async inspectObsidianVault(vaultPath: string): Promise<ObsidianVaultStatus> {
      const trimmed = vaultPath.trim();
      if (!trimmed) {
        return {
          vaultPath: '',
          exists: false,
          isDirectory: false,
          writable: false,
          hasObsidianConfig: false,
          markdownFileCount: 0,
        };
      }
      const files = store.mirroredFiles[trimmed] ?? {};
      return {
        vaultPath: trimmed,
        exists: true,
        isDirectory: true,
        writable: true,
        hasObsidianConfig: true,
        markdownFileCount: Object.keys(files).length,
      };
    },

    async mirrorObsidianFiles(
      vaultPath: string,
      items: ObsidianMirrorItem[],
    ): Promise<ObsidianMirrorReport> {
      const trimmedVault = vaultPath.trim();
      if (!trimmedVault) {
        throw new Error('Obsidian vault path must not be empty');
      }

      const existingVault = (store.mirroredFiles[trimmedVault] ??= {});
      const report: ObsidianMirrorReport = {
        vaultPath: trimmedVault,
        writtenCount: 0,
        skippedUnchangedCount: 0,
        failedCount: 0,
        errors: [],
      };

      for (const item of items) {
        const normalizedRel = item.relativePath.replace(/\\/g, '/');
        if (
          !normalizedRel ||
          normalizedRel.includes('\0') ||
          normalizedRel.startsWith('/') ||
          normalizedRel.split('/').some((seg) => !seg || seg === '.' || seg === '..') ||
          !normalizedRel.toLowerCase().endsWith('.md')
        ) {
          report.failedCount += 1;
          report.errors.push(`Invalid vault relative path: ${item.relativePath}`);
          continue;
        }

        const existingContent = existingVault[normalizedRel];
        const preservedNotes =
          existingContent !== undefined ? extractPreservedUserNotes(existingContent) : null;

        let finalContent = item.content;
        if (preservedNotes !== null) {
          const normalizedNotes = preservedNotes.endsWith('\n')
            ? preservedNotes
            : `${preservedNotes}\n`;
          const markerSpan = findUserNotesMarkerOffset(item.content);
          if (markerSpan) {
            finalContent = `${item.content.slice(0, markerSpan.markerStart)}${USER_NOTES_MARKER}\n${normalizedNotes}`;
          } else {
            finalContent = `${item.content.trimEnd()}\n\n${USER_NOTES_MARKER}\n${normalizedNotes}`;
          }
        }

        if (existingContent === finalContent) {
          report.skippedUnchangedCount += 1;
          continue;
        }

        existingVault[normalizedRel] = finalContent;
        report.writtenCount += 1;
      }

      savePersistedStore(store, persist);
      return report;
    },

    async saveTextFile(defaultFileName: string, content: string): Promise<string | null> {
      if (
        typeof document !== 'undefined' &&
        typeof Blob !== 'undefined' &&
        typeof URL.createObjectURL === 'function'
      ) {
        const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
        const objectUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = objectUrl;
        link.download = defaultFileName;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        link.remove();
        if (typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(objectUrl);
        }
      }
      return defaultFileName;
    },

    async openTextFile(): Promise<TextFileSelection | null> {
      return null;
    },

    async pickDirectory(): Promise<string | null> {
      return null;
    },

    async pickImportFile(): Promise<string | null> {
      return null;
    },

    async listen<T = unknown>(
      eventName: string,
      handler: (payload: T) => void,
    ): Promise<() => void> {
      let set = listeners.get(eventName);
      if (!set) {
        set = new Set();
        listeners.set(eventName, set);
      }
      const wrapped = (payload: unknown) => handler(payload as T);
      set.add(wrapped);
      return () => {
        set?.delete(wrapped);
      };
    },
  };
}
