import { beforeEach, describe, expect, it } from 'vitest';
import { createDemoDataset } from '@tessel/core';

import {
  BROWSER_STORE_STORAGE_KEY,
  createBrowserFallbackBridge,
  isTauriRuntime,
} from '../index.js';

describe('TauriBridge browser fallback', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('detects non-Tauri browser environments safely', () => {
    expect(isTauriRuntime()).toBe(false);
  });

  it('keeps API keys and X session tokens strictly in memory and never in localStorage', async () => {
    const bridge = createBrowserFallbackBridge({ persist: true });

    const afterAi = await bridge.setAiApiKey('openai', 'sk-super-secret-token');
    expect(afterAi.configuredAiProviders).toEqual(['openai']);

    const afterSession = await bridge.saveXSessionCookies('secret-auth-cookie', 'secret-ct0-csrf');
    expect(afterSession.hasXSession).toBe(true);

    const afterApi = await bridge.saveXApiTokens('oauth-access-secret', 'oauth-refresh-secret');
    expect(afterApi.hasXApiToken).toBe(true);

    // Trigger persistence flush
    await bridge.setSetting('workspacePreset', 'auto-topics');

    const persistedRaw = window.localStorage.getItem(BROWSER_STORE_STORAGE_KEY) ?? '';
    expect(persistedRaw).not.toContain('sk-super-secret-token');
    expect(persistedRaw).not.toContain('secret-auth-cookie');
    expect(persistedRaw).not.toContain('secret-ct0-csrf');
    expect(persistedRaw).not.toContain('oauth-access-secret');
    expect(persistedRaw).not.toContain('oauth-refresh-secret');

    const clearedAi = await bridge.deleteAiApiKey('openai');
    expect(clearedAi.configuredAiProviders).toEqual([]);
  });

  it('supports CRUD, soft-delete tombstones, and FTS/cosine hybrid search', async () => {
    const bridge = createBrowserFallbackBridge({ persist: false });
    const demo = createDemoDataset();
    for (const topic of demo.topics) {
      await bridge.upsertTopic(topic);
    }
    const inserted = await bridge.upsertBookmarksBatch(demo.bookmarks);
    expect(inserted).toBe(demo.bookmarks.length);

    const snapshotBefore = await bridge.getLibrarySnapshot();
    expect(snapshotBefore.bookmarks.length).toBe(demo.bookmarks.length);

    const target = demo.bookmarks[0];
    expect(target).toBeDefined();
    if (!target) return;

    await bridge.upsertEmbedding(target.id, 'text-embedding-3-small', [1, 0, 0, 0]);
    const hits = await bridge.searchBookmarks(
      { text: target.text.split(' ')[0] ?? 'bookmark', mode: 'hybrid', limit: 10, offset: 0 },
      [1, 0, 0, 0],
    );
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]?.bookmarkId).toBe(target.id);

    const deleted = await bridge.softDeleteBookmark(target.id);
    expect(deleted).toBe(true);

    const snapshotAfter = await bridge.getLibrarySnapshot();
    expect(snapshotAfter.bookmarks.some((b) => b.id === target.id)).toBe(false);
  });

  it('imports X Archive JS wrappers, handles paste-URL, and delivers event bus updates', async () => {
    const bridge = createBrowserFallbackBridge({ persist: false });
    const receivedEvents: string[] = [];
    const unsubscribe = await bridge.listen<{ source: string }>(
      'tessel://sync-completed',
      (payload) => {
        receivedEvents.push(payload.source);
      },
    );

    const pasted = await bridge.pasteXUrlBookmark('https://x.com/xt3jas/status/18901234567890');
    expect(pasted.externalId).toBe('18901234567890');
    expect(pasted.authorHandle).toBe('xt3jas');
    expect(pasted.source).toBe('paste_url');

    const archiveReport = await bridge.importBookmarksJson(
      `window.YTD.bookmarks.part0 = [{ "bookmark": { "tweetId": "1990001112223" } }];`,
    );
    expect(archiveReport.formatDetected).toBe('x_archive_bookmarks');
    expect(archiveReport.imported).toBe(1);

    await bridge.triggerBackgroundSyncNow();
    expect(receivedEvents.length).toBe(1);
    unsubscribe();
  });
});
