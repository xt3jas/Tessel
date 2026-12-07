import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AppSettingsSchema,
  ObsidianConfigSchema,
  type AppSettings,
  type Bookmark,
  type Highlight,
  type IdentityPack,
  type ObsidianConfig,
  type ReadState,
  type SmartRule,
  type Tag,
  type WorkspacePreset,
} from '@tessel/core';

import type { LibrarySnapshot, SyncSummary, TesselBridge } from '../../bridge/index.js';
import { useIdentity } from '../../theme/index.js';
import { KnowledgeGraphView } from '../graph/index.js';
import { APP_SETTINGS_KEY } from '../onboarding/presets.js';
import { ReaderDrawer } from '../reader/index.js';
import {
  ObsidianSyncPanel,
  SettingsModal,
  buildObsidianMirrorItems,
} from '../settings/index.js';
import { ThemeStudioModal } from '../theme-studio/index.js';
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
  const [isObsidianOpen, setIsObsidianOpen] = useState(false);
  const [isThemeStudioOpen, setIsThemeStudioOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isGraphView, setIsGraphView] = useState(false);

  // Sync local snapshot if parent passes a refreshed snapshot
  useEffect(() => {
    setSnapshot(initialSnapshot);
  }, [initialSnapshot]);

  // Adapt feed layout smoothly whenever the active visual identity changes
  useEffect(() => {
    setFeedView(activeIdentity.layout.defaultFeedView);
  }, [activeIdentity.id, activeIdentity.layout.defaultFeedView]);

  const obsidianConfig = useMemo(
    () => settings?.obsidian ?? ObsidianConfigSchema.parse({}),
    [settings?.obsidian],
  );

  const runAutoMirror = useCallback(
    async (latestSnapshot: LibrarySnapshot) => {
      if (
        !obsidianConfig.enabled ||
        !obsidianConfig.autoMirrorOnSync ||
        !obsidianConfig.vaultPath
      ) {
        return;
      }
      const items = buildObsidianMirrorItems(latestSnapshot, obsidianConfig);
      await bridge.mirrorObsidianFiles(obsidianConfig.vaultPath, items);
    },
    [bridge, obsidianConfig],
  );

  const refreshSnapshot = useCallback(async (): Promise<LibrarySnapshot> => {
    const latest = await bridge.getLibrarySnapshot();
    setSnapshot(latest);
    return latest;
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
          void refreshSnapshot().then((latest) => runAutoMirror(latest)).catch(() => {});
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
  }, [bridge, refreshSnapshot, runAutoMirror]);

  const handleSyncNow = useCallback(() => {
    setIsSyncing(true);
    setSyncStatusMessage('Syncing…');
    void bridge
      .triggerBackgroundSyncNow()
      .then((summary) => {
        setSyncStatusMessage(
          summary.insertedOrUpdated > 0 ? `Synced +${summary.insertedOrUpdated}` : 'Up to date',
        );
        return refreshSnapshot().then((latest) => runAutoMirror(latest));
      })
      .catch((err) => {
        setSyncStatusMessage(err instanceof Error ? err.message : 'Sync skipped');
      })
      .finally(() => {
        setIsSyncing(false);
      });
  }, [bridge, refreshSnapshot, runAutoMirror]);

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
  const tagLookup = useMemo(
    () => new Map((snapshot?.tags ?? []).map((t) => [t.id, t])),
    [snapshot?.tags],
  );
  const collectionLookup = useMemo(
    () => new Map((snapshot?.collections ?? []).map((c) => [c.id, c])),
    [snapshot?.collections],
  );

  const handleUpsertHighlight = useCallback(
    (highlight: Highlight) => {
      setSnapshot((prev) => {
        if (!prev) return prev;
        const idx = prev.highlights.findIndex((h) => h.id === highlight.id);
        const nextHighlights =
          idx >= 0
            ? prev.highlights.map((h) => (h.id === highlight.id ? highlight : h))
            : [...prev.highlights, highlight];
        return { ...prev, highlights: nextHighlights };
      });
      void bridge.upsertHighlight(highlight);
    },
    [bridge],
  );

  const handleDeleteHighlight = useCallback(
    (highlightId: string) => {
      const deletedAt = new Date().toISOString();
      setSnapshot((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          highlights: prev.highlights.filter((h) => h.id !== highlightId),
        };
      });
      void bridge.softDeleteHighlight(highlightId, deletedAt);
    },
    [bridge],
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
    enabled:
      openedBookmark === null &&
      !isPaletteOpen &&
      !isObsidianOpen &&
      !isThemeStudioOpen &&
      !isSettingsOpen &&
      !isGraphView,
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

  const handleUpdateObsidianConfig = useCallback(
    async (nextObsidian: ObsidianConfig) => {
      const nextSettings = AppSettingsSchema.parse({
        ...(settings ?? {
          activeIdentityId: activeIdentity.id,
          onboardingCompleted: true,
        }),
        obsidian: {
          ...nextObsidian,
          vaultPath: nextObsidian.vaultPath?.trim() ? nextObsidian.vaultPath.trim() : null,
        },
      });
      await bridge.setSetting(APP_SETTINGS_KEY, nextSettings);
      onUpdateSettings?.(nextSettings);
    },
    [activeIdentity.id, bridge, onUpdateSettings, settings],
  );

  const handleIdentitySaved = useCallback(
    async (savedPack: IdentityPack) => {
      const nextSettings = AppSettingsSchema.parse({
        ...(settings ?? {
          activeIdentityId: savedPack.id,
          onboardingCompleted: true,
        }),
        activeIdentityId: savedPack.id,
      });
      await bridge.setSetting(APP_SETTINGS_KEY, nextSettings);
      onUpdateSettings?.(nextSettings);
    },
    [bridge, onUpdateSettings, settings],
  );

  const handleRuleSaved = useCallback((savedRule: SmartRule) => {
    setSnapshot((prev) => {
      if (!prev) return prev;
      const idx = prev.smartRules.findIndex((r) => r.id === savedRule.id);
      const nextRules =
        idx >= 0
          ? prev.smartRules.map((r) => (r.id === savedRule.id ? savedRule : r))
          : [...prev.smartRules, savedRule];
      return { ...prev, smartRules: nextRules };
    });
  }, []);

  const handleRulesLibraryUpdated = useCallback(
    (updatedBookmarks: Bookmark[], newTags: Tag[]) => {
      setSnapshot((prev) => {
        if (!prev) return prev;
        const bmMap = new Map(updatedBookmarks.map((b) => [b.id, b]));
        const existingTagIds = new Set(prev.tags.map((t) => t.id));
        const addedTags = newTags.filter((t) => !existingTagIds.has(t.id));
        return {
          ...prev,
          tags: [...prev.tags, ...addedTags],
          bookmarks: prev.bookmarks.map((b) => bmMap.get(b.id) ?? b),
        };
      });
    },
    [],
  );

  return (
    <>
      <AppShell
        snapshot={snapshot}
        counts={counts}
        activeNav={activeNav}
        onSelectNav={(nav) => {
          setActiveNav(nav);
          setIsGraphView(false);
        }}
        queryText={queryText}
        onQueryTextChange={setQueryText}
        feedView={feedView}
        onFeedViewChange={setFeedView}
        filteredCount={filteredBookmarks.length}
        isSyncing={isSyncing}
        syncStatusMessage={syncStatusMessage}
        onSyncNow={handleSyncNow}
        isGraphView={isGraphView}
        onToggleGraphView={() => setIsGraphView((g) => !g)}
        onOpenCommandPalette={handleOpenCommandPalette}
        onOpenThemeStudio={() => setIsThemeStudioOpen(true)}
        onOpenObsidianModal={() => setIsObsidianOpen(true)}
        onOpenSettingsModal={() => setIsSettingsOpen(true)}
        onReopenOnboarding={onReopenOnboarding}
      >
        {isGraphView ? (
          <KnowledgeGraphView
            snapshot={snapshot}
            onOpenBookmark={(bm) => setOpenedBookmark(bm)}
            onFilterByNav={(nav) => {
              setActiveNav(nav);
              setIsGraphView(false);
            }}
            onFilterByQuery={(q) => {
              setActiveNav({ kind: 'all' });
              setQueryText(q);
              setIsGraphView(false);
            }}
            onExitGraph={() => setIsGraphView(false)}
          />
        ) : (
          <BookmarkFeed
            bookmarks={filteredBookmarks}
            topicLookup={topicLookup}
            viewMode={feedView}
            focusedIndex={focusedIndex}
            onFocusIndex={setFocusedIndex}
            actions={actions}
            onResetFilters={handleResetFilters}
          />
        )}
      </AppShell>

      <CommandPalette
        isOpen={isPaletteOpen}
        onClose={() => setIsPaletteOpen(false)}
        bridge={bridge}
        snapshot={snapshot}
        activeOrgPreset={settings?.workspacePreset ?? 'auto-topics'}
        onSelectBookmark={(bm) => setOpenedBookmark(bm)}
        onBookmarkIngested={handleBookmarkIngested}
        onSelectNav={(nav) => {
          setActiveNav(nav);
          setIsGraphView(false);
        }}
        onSelectFeedView={setFeedView}
        onSwitchOrgPreset={handleSwitchOrgPreset}
        onSyncNow={handleSyncNow}
        onToggleGraphView={() => setIsGraphView((g) => !g)}
        onOpenThemeStudio={() => setIsThemeStudioOpen(true)}
        onOpenObsidianModal={() => setIsObsidianOpen(true)}
        onOpenSettingsModal={() => setIsSettingsOpen(true)}
        onReopenOnboarding={onReopenOnboarding}
      />

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        bridge={bridge}
        snapshot={snapshot}
        settings={settings}
        activeIdentityId={activeIdentity.id}
        onUpdateSettings={(nextSettings) => onUpdateSettings?.(nextSettings)}
        onRuleSaved={handleRuleSaved}
        onLibraryUpdated={handleRulesLibraryUpdated}
        onSyncNow={handleSyncNow}
        onOpenObsidianModal={() => setIsObsidianOpen(true)}
        onReopenOnboarding={onReopenOnboarding}
      />

      <ThemeStudioModal
        isOpen={isThemeStudioOpen}
        onClose={() => setIsThemeStudioOpen(false)}
        bridge={bridge}
        aiConfig={settings?.ai}
        onIdentitySaved={handleIdentitySaved}
      />

      <ObsidianSyncPanel
        isOpen={isObsidianOpen}
        onClose={() => setIsObsidianOpen(false)}
        bridge={bridge}
        snapshot={snapshot}
        config={obsidianConfig}
        onUpdateConfig={handleUpdateObsidianConfig}
      />

      {openedBookmark ? (
        <ReaderDrawer
          bookmark={openedBookmark}
          bridge={bridge}
          highlights={(snapshot?.highlights ?? []).filter(
            (h) => h.bookmarkId === openedBookmark.id && !h.deletedAt,
          )}
          topicName={
            openedBookmark.topicId
              ? topicLookup.get(openedBookmark.topicId)?.name ?? null
              : null
          }
          tagNames={openedBookmark.tagIds
            .map((id) => tagLookup.get(id)?.name)
            .filter((n): n is string => Boolean(n))}
          collectionNames={openedBookmark.collectionIds
            .map((id) => collectionLookup.get(id)?.name)
            .filter((n): n is string => Boolean(n))}
          onClose={() => setOpenedBookmark(null)}
          onTogglePin={actions.onTogglePin}
          onSetReadState={actions.onSetReadState}
          onUpsertHighlight={handleUpsertHighlight}
          onDeleteHighlight={handleDeleteHighlight}
        />
      ) : null}
    </>
  );
}
