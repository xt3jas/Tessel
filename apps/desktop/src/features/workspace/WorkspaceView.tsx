import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AppSettingsSchema,
  type AppSettings,
  type Bookmark,
  type ReadState,
  type WorkspacePreset,
} from '@tessel/core';
import { ExternalLink, X } from 'lucide-react';

import type { LibrarySnapshot, SyncSummary, TesselBridge } from '../../bridge/index.js';
import { useIdentity } from '../../theme/index.js';
import { APP_SETTINGS_KEY } from '../onboarding/presets.js';
import { AppShell } from './AppShell.js';
import { BookmarkFeed } from './BookmarkFeed.js';
import { CommandPalette } from './CommandPalette.js';
import { computeLibraryCounts, filterBookmarks } from './filtering.js';
import type { FeedViewMode, WorkspaceNavFilter } from './types.js';
import { useFeedKeyboardNav } from './useFeedKeyboardNav.js';

export interface WorkspaceViewProps {
  bridge: TesselBridge;
  settings: AppSettings | null;
  initialSnapshot: LibrarySnapshot | null;
  onUpdateSettings?: (settings: AppSettings) => void;
  onReopenOnboarding: () => void;
  onOpenCommandPalette?: () => void;
}

export function WorkspaceView({
  bridge,
  settings,
  initialSnapshot,
  onUpdateSettings,
  onReopenOnboarding,
  onOpenCommandPalette,
}: WorkspaceViewProps) {
  const { activeIdentity } = useIdentity();

  const [snapshot, setSnapshot] = useState<LibrarySnapshot | null>(initialSnapshot);
  const [activeNav, setActiveNav] = useState<WorkspaceNavFilter>(() =>
    settings?.workspacePreset === 'reading-queue' ? { kind: 'inbox' } : { kind: 'all' },
  );
  const [queryText, setQueryText] = useState('');
  const [feedView, setFeedView] = useState<FeedViewMode>(activeIdentity.layout.defaultFeedView);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatusMessage, setSyncStatusMessage] = useState<string | null>(null);
  const [openedBookmark, setOpenedBookmark] = useState<Bookmark | null>(null);
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);

  // Sync local snapshot if parent passes a refreshed snapshot
  useEffect(() => {
    setSnapshot(initialSnapshot);
  }, [initialSnapshot]);

  // Adapt feed layout smoothly whenever the active visual identity changes
  useEffect(() => {
    setFeedView(activeIdentity.layout.defaultFeedView);
  }, [activeIdentity.id, activeIdentity.layout.defaultFeedView]);

  const refreshSnapshot = useCallback(async () => {
    const latest = await bridge.getLibrarySnapshot();
    setSnapshot(latest);
  }, [bridge]);

  // Global Cmd+K / Ctrl+K shortcut listener for instant Command Palette
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setIsPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Subscribe to background sync & tray events
  useEffect(() => {
    let active = true;
    const unsubs: Array<() => void> = [];

    const register = async () => {
      unsubs.push(
        await bridge.listen('tessel://sync-started', () => {
          if (!active) return;
          setIsSyncing(true);
          setSyncStatusMessage('Syncing bookmarks…');
        }),
      );
      unsubs.push(
        await bridge.listen<SyncSummary>('tessel://sync-completed', (summary) => {
          if (!active) return;
          setIsSyncing(false);
          setSyncStatusMessage(
            summary.insertedOrUpdated > 0
              ? `Synced +${summary.insertedOrUpdated}`
              : 'Up to date',
          );
          void refreshSnapshot();
        }),
      );
      unsubs.push(
        await bridge.listen<string>('tessel://sync-error', (errMsg) => {
          if (!active) return;
          setIsSyncing(false);
          setSyncStatusMessage(errMsg || 'Sync failed');
        }),
      );
    };

    void register();
    return () => {
      active = false;
      for (const unsub of unsubs) {
        unsub();
      }
    };
  }, [bridge, refreshSnapshot]);

  const handleSyncNow = useCallback(() => {
    setIsSyncing(true);
    setSyncStatusMessage('Syncing…');
    void bridge
      .triggerBackgroundSyncNow()
      .then((summary) => {
        setSyncStatusMessage(
          summary.insertedOrUpdated > 0 ? `Synced +${summary.insertedOrUpdated}` : 'Up to date',
        );
        return refreshSnapshot();
      })
      .catch((err) => {
        setSyncStatusMessage(err instanceof Error ? err.message : 'Sync skipped');
      })
      .finally(() => {
        setIsSyncing(false);
      });
  }, [bridge, refreshSnapshot]);

  const allBookmarks = snapshot?.bookmarks ?? [];
  const counts = useMemo(() => computeLibraryCounts(allBookmarks), [allBookmarks]);
  const filteredBookmarks = useMemo(
    () => filterBookmarks(allBookmarks, activeNav, queryText),
    [allBookmarks, activeNav, queryText],
  );
  const topicLookup = useMemo(
    () => new Map((snapshot?.topics ?? []).map((t) => [t.id, t])),
    [snapshot?.topics],
  );

  const mutateBookmark = useCallback(
    (bookmarkId: string, updater: (bm: Bookmark) => Bookmark) => {
      const target = snapshot?.bookmarks.find((bm) => bm.id === bookmarkId);
      if (!target) return;
      const updatedRecord = updater(target);

      setSnapshot((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          bookmarks: prev.bookmarks.map((bm) => (bm.id === bookmarkId ? updatedRecord : bm)),
        };
      });
      void bridge.upsertBookmark(updatedRecord);
      setOpenedBookmark((prev) => (prev && prev.id === bookmarkId ? updatedRecord : prev));
    },
    [bridge, snapshot],
  );

  const actions = useMemo(
    () => ({
      onTogglePin: (bookmarkId: string) => {
        mutateBookmark(bookmarkId, (bm) => ({
          ...bm,
          isPinned: !bm.isPinned,
          updatedAt: new Date().toISOString(),
        }));
      },
      onSetReadState: (bookmarkId: string, readState: ReadState) => {
        mutateBookmark(bookmarkId, (bm) => ({
          ...bm,
          readState,
          updatedAt: new Date().toISOString(),
        }));
      },
      onOpenBookmark: (bookmark: Bookmark) => {
        if (feedView !== 'tri-pane') {
          setOpenedBookmark(bookmark);
        }
      },
    }),
    [feedView, mutateBookmark],
  );

  const { focusedIndex, setFocusedIndex } = useFeedKeyboardNav({
    bookmarks: filteredBookmarks,
    actions,
    enabled: openedBookmark === null && !isPaletteOpen,
  });

  const handleResetFilters = useCallback(() => {
    setActiveNav({ kind: 'all' });
    setQueryText('');
  }, []);

  const handleOpenCommandPalette = useCallback(() => {
    setIsPaletteOpen(true);
    onOpenCommandPalette?.();
  }, [onOpenCommandPalette]);

  const handleBookmarkIngested = useCallback(
    (bookmark: Bookmark) => {
      setSnapshot((prev) => {
        if (!prev) {
          return {
            topics: [],
            tags: [],
            collections: [],
            bookmarks: [bookmark],
            highlights: [],
            smartRules: [],
            identityPacks: [],
          };
        }
        const remaining = prev.bookmarks.filter(
          (bm) => bm.id !== bookmark.id && bm.externalId !== bookmark.externalId,
        );
        return {
          ...prev,
          bookmarks: [bookmark, ...remaining],
        };
      });
      if (feedView !== 'tri-pane') {
        setOpenedBookmark(bookmark);
      } else {
        setFocusedIndex(0);
      }
    },
    [feedView, setFocusedIndex],
  );

  const handleSwitchOrgPreset = useCallback(
    async (preset: WorkspacePreset) => {
      const nextSettings = AppSettingsSchema.parse({
        ...(settings ?? {
          activeIdentityId: activeIdentity.id,
          onboardingCompleted: true,
        }),
        workspacePreset: preset,
      });
      await bridge.setSetting(APP_SETTINGS_KEY, nextSettings);
      onUpdateSettings?.(nextSettings);

      if (preset === 'reading-queue') {
        setActiveNav({ kind: 'inbox' });
        setFeedView('compact-list');
      } else if (preset === 'visual-brain') {
        setActiveNav({ kind: 'all' });
        setFeedView('masonry');
      } else {
        setActiveNav({ kind: 'all' });
        setFeedView('cards');
      }
    },
    [activeIdentity.id, bridge, onUpdateSettings, settings],
  );

  return (
    <>
      <AppShell
        snapshot={snapshot}
        counts={counts}
        activeNav={activeNav}
        onSelectNav={setActiveNav}
        queryText={queryText}
        onQueryTextChange={setQueryText}
        feedView={feedView}
        onFeedViewChange={setFeedView}
        filteredCount={filteredBookmarks.length}
        isSyncing={isSyncing}
        syncStatusMessage={syncStatusMessage}
        onSyncNow={handleSyncNow}
        onOpenCommandPalette={handleOpenCommandPalette}
        onReopenOnboarding={onReopenOnboarding}
      >
        <BookmarkFeed
          bookmarks={filteredBookmarks}
          topicLookup={topicLookup}
          viewMode={feedView}
          focusedIndex={focusedIndex}
          onFocusIndex={setFocusedIndex}
          actions={actions}
          onResetFilters={handleResetFilters}
        />
      </AppShell>

      {/* Quick inline preview modal until full ReaderDrawer ships in PR #15 */}
      <CommandPalette
        isOpen={isPaletteOpen}
        onClose={() => setIsPaletteOpen(false)}
        bridge={bridge}
        snapshot={snapshot}
        activeOrgPreset={settings?.workspacePreset ?? 'auto-topics'}
        onSelectBookmark={(bm) => setOpenedBookmark(bm)}
        onBookmarkIngested={handleBookmarkIngested}
        onSelectNav={setActiveNav}
        onSelectFeedView={setFeedView}
        onSwitchOrgPreset={handleSwitchOrgPreset}
        onSyncNow={handleSyncNow}
        onReopenOnboarding={onReopenOnboarding}
      />

      {openedBookmark ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Bookmark by @${openedBookmark.authorHandle}`}
          className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/40"
          onClick={() => setOpenedBookmark(null)}
        >
          <div
            className="tessel-elevated max-w-xl w-full p-6 space-y-4"
            style={{ borderRadius: 'var(--tessel-radius-card)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="tessel-heading text-base">{openedBookmark.authorName}</h2>
                <p className="tessel-mono text-xs" style={{ color: 'var(--tessel-text-muted)' }}>
                  @{openedBookmark.authorHandle} · {openedBookmark.contentType}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close preview"
                onClick={() => setOpenedBookmark(null)}
                className="tessel-pressable tessel-control p-1.5 cursor-pointer"
                style={{ backgroundColor: 'var(--tessel-bg-card)' }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-sm leading-relaxed whitespace-pre-line" style={{ color: 'var(--tessel-text-primary)' }}>
              {openedBookmark.text}
            </p>

            {openedBookmark.threadTweets.length > 0 ? (
              <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--tessel-border-color)' }}>
                <p className="tessel-mono text-[11px]" style={{ color: 'var(--tessel-text-muted)' }}>
                  Thread ({openedBookmark.threadTweets.length} more tweets)
                </p>
                {openedBookmark.threadTweets.map((reply) => (
                  <p key={reply.id} className="text-xs leading-relaxed" style={{ color: 'var(--tessel-text-secondary)' }}>
                    {reply.text}
                  </p>
                ))}
              </div>
            ) : null}

            <div className="flex items-center justify-end gap-2 border-t pt-3" style={{ borderColor: 'var(--tessel-border-color)' }}>
              <a
                href={openedBookmark.url}
                target="_blank"
                rel="noreferrer"
                className="tessel-control px-3 py-1.5 text-xs font-medium inline-flex items-center gap-1"
                style={{
                  backgroundColor: 'var(--tessel-accent)',
                  color: '#ffffff',
                }}
              >
                Open on X <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
