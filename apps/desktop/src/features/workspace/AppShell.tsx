import { useState, type ReactNode } from 'react';
import type { Collection, IdentityPack, Topic } from '@tessel/core';
import {
  Archive,
  Clock,
  Columns2,
  FileCode2,
  Folder,
  Hash,
  Inbox,
  Layers,
  LayoutGrid,
  LayoutList,
  Network,
  Palette,
  Pin,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';

import type { LibrarySnapshot } from '../../bridge/index.js';
import { useIdentity } from '../../theme/index.js';
import { describeNavFilter, isSameNavFilter } from './filtering.js';
import type { FeedViewMode, LibraryCounts, WorkspaceNavFilter } from './types.js';

export interface AppShellProps {
  snapshot: LibrarySnapshot | null;
  counts: LibraryCounts;
  activeNav: WorkspaceNavFilter;
  onSelectNav: (nav: WorkspaceNavFilter) => void;
  queryText: string;
  onQueryTextChange: (text: string) => void;
  feedView: FeedViewMode;
  onFeedViewChange: (view: FeedViewMode) => void;
  filteredCount: number;
  isSyncing: boolean;
  syncStatusMessage?: string | null;
  onSyncNow: () => void;
  isGraphView?: boolean;
  onToggleGraphView?: () => void;
  onOpenCommandPalette?: () => void;
  onOpenThemeStudio?: () => void;
  onOpenObsidianModal?: () => void;
  onOpenSettingsModal?: () => void;
  onReopenOnboarding: () => void;
  children: ReactNode;
}

const VIEW_MODES: readonly { id: FeedViewMode; label: string; icon: typeof LayoutGrid }[] = [
  { id: 'cards', label: 'Cards', icon: LayoutGrid },
  { id: 'masonry', label: 'Masonry', icon: Sparkles },
  { id: 'compact-list', label: 'List', icon: LayoutList },
  { id: 'tri-pane', label: 'Tri-Pane', icon: Columns2 },
];

interface PrimaryNavSectionProps {
  counts: LibraryCounts;
  activeNav: WorkspaceNavFilter;
  onSelectNav: (nav: WorkspaceNavFilter) => void;
  compact?: boolean;
}

function PrimaryNavSection({
  counts,
  activeNav,
  onSelectNav,
  compact = false,
}: PrimaryNavSectionProps) {
  const items: Array<{ label: string; nav: WorkspaceNavFilter; count: number; icon: typeof Inbox }> = [
    { label: 'All Bookmarks', nav: { kind: 'all' }, count: counts.all, icon: Layers },
    { label: 'Inbox', nav: { kind: 'inbox' }, count: counts.inbox, icon: Inbox },
    { label: 'Read Later', nav: { kind: 'later' }, count: counts.later, icon: Clock },
    { label: 'Pinned', nav: { kind: 'pinned' }, count: counts.pinned, icon: Pin },
    { label: 'Archived', nav: { kind: 'archived' }, count: counts.archived, icon: Archive },
  ];

  return (
    <div className="space-y-0.5">
      {items.map((item) => {
        const Icon = item.icon;
        const selected = isSameNavFilter(activeNav, item.nav);
        return (
          <button
            key={item.nav.kind}
            type="button"
            onClick={() => onSelectNav(item.nav)}
            aria-current={selected ? 'page' : undefined}
            className={`tessel-pressable w-full flex items-center justify-between gap-2 px-2.5 ${
              compact ? 'py-1.5 text-xs' : 'py-2 text-xs'
            } tessel-control border-0 cursor-pointer`}
            style={{
              backgroundColor: selected ? 'var(--tessel-accent-soft)' : 'transparent',
              color: selected ? 'var(--tessel-accent)' : 'var(--tessel-text-secondary)',
              fontWeight: selected ? 600 : 500,
            }}
          >
            <span className="inline-flex items-center gap-2 truncate">
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{item.label}</span>
            </span>
            <span className="tessel-mono tessel-num text-[11px] opacity-75">{item.count}</span>
          </button>
        );
      })}
    </div>
  );
}

interface TopicsAndCollectionsProps {
  topics: readonly Topic[];
  collections: readonly Collection[];
  counts: LibraryCounts;
  activeNav: WorkspaceNavFilter;
  onSelectNav: (nav: WorkspaceNavFilter) => void;
  arcStyle?: boolean;
}

function TopicsAndCollections({
  topics,
  collections,
  counts,
  activeNav,
  onSelectNav,
  arcStyle = false,
}: TopicsAndCollectionsProps) {
  return (
    <div className="space-y-4">
      {topics.length > 0 ? (
        <div className="space-y-1">
          <p
            className="tessel-mono px-2.5 text-[10px] uppercase tracking-wider"
            style={{ color: 'var(--tessel-text-muted)' }}
          >
            {arcStyle ? 'Spaces' : 'Topics'}
          </p>
          <div className={arcStyle ? 'grid grid-cols-1 gap-1.5 px-1' : 'space-y-0.5'}>
            {topics.map((topic) => {
              const nav: WorkspaceNavFilter = { kind: 'topic', topicId: topic.id };
              const selected = isSameNavFilter(activeNav, nav);
              const count = counts.byTopic[topic.id] ?? 0;
              return (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() => onSelectNav(nav)}
                  className={`tessel-pressable w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs cursor-pointer ${
                    arcStyle ? 'tessel-control' : 'tessel-control border-0'
                  }`}
                  style={{
                    backgroundColor: selected
                      ? `${topic.color}22`
                      : arcStyle
                        ? 'var(--tessel-bg-card)'
                        : 'transparent',
                    color: selected ? topic.color : 'var(--tessel-text-secondary)',
                    borderColor: selected ? topic.color : 'var(--tessel-border-color)',
                  }}
                >
                  <span className="inline-flex items-center gap-2 truncate">
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: topic.color }}
                    />
                    <span className="truncate">{topic.name}</span>
                  </span>
                  <span className="tessel-mono tessel-num text-[10px] opacity-75">{count}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {collections.length > 0 ? (
        <div className="space-y-1">
          <p
            className="tessel-mono px-2.5 text-[10px] uppercase tracking-wider"
            style={{ color: 'var(--tessel-text-muted)' }}
          >
            Collections
          </p>
          <div className="space-y-0.5">
            {collections.map((col) => {
              const nav: WorkspaceNavFilter = { kind: 'collection', collectionId: col.id };
              const selected = isSameNavFilter(activeNav, nav);
              const count = counts.byCollection[col.id] ?? 0;
              return (
                <button
                  key={col.id}
                  type="button"
                  onClick={() => onSelectNav(nav)}
                  className="tessel-pressable w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs tessel-control border-0 cursor-pointer"
                  style={{
                    paddingLeft: col.parentId ? '1.35rem' : undefined,
                    backgroundColor: selected ? 'var(--tessel-accent-soft)' : 'transparent',
                    color: selected ? 'var(--tessel-accent)' : 'var(--tessel-text-secondary)',
                  }}
                >
                  <span className="inline-flex items-center gap-2 truncate">
                    <Folder className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{col.name}</span>
                  </span>
                  <span className="tessel-mono tessel-num text-[10px] opacity-75">{count}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

interface UtilityControlsProps {
  allIdentities: IdentityPack[];
  activeIdentityId: string;
  onSelectIdentity: (id: string) => void;
  onOpenThemeStudio?: () => void;
  onOpenObsidianModal?: () => void;
  onOpenSettingsModal?: () => void;
  onReopenOnboarding: () => void;
}

function SidebarUtilityFooter({
  allIdentities,
  activeIdentityId,
  onSelectIdentity,
  onOpenThemeStudio,
  onOpenObsidianModal,
  onOpenSettingsModal,
  onReopenOnboarding,
}: UtilityControlsProps) {
  return (
    <div
      className="shrink-0 pt-2.5 border-t space-y-1.5 tessel-no-drag"
      style={{ borderColor: 'var(--tessel-border-color)' }}
    >
      <label className="sr-only" htmlFor="workspace-identity-select">
        Visual Identity
      </label>
      <div className="flex items-center gap-1.5 px-2 py-1 tessel-ghost-btn">
        <Palette className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--tessel-accent)' }} />
        <select
          id="workspace-identity-select"
          aria-label="Switch Visual Identity"
          value={activeIdentityId}
          onChange={(e) => onSelectIdentity(e.target.value)}
          className="w-full bg-transparent text-xs outline-none cursor-pointer truncate"
          style={{ color: 'var(--tessel-text-primary)' }}
        >
          {allIdentities.map((pack) => (
            <option key={pack.id} value={pack.id}>
              {pack.name}
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-0.5">
          {onOpenThemeStudio ? (
            <button
              type="button"
              onClick={onOpenThemeStudio}
              title="Theme Studio"
              aria-label="Open Theme Studio"
              className="tessel-ghost-btn p-1.5 cursor-pointer"
              style={{ color: 'var(--tessel-accent)' }}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>
          ) : null}

          {onOpenObsidianModal ? (
            <button
              type="button"
              onClick={onOpenObsidianModal}
              title="Obsidian Vault & Exports"
              aria-label="Obsidian Vault & Exports"
              className="tessel-ghost-btn p-1.5 cursor-pointer"
            >
              <FileCode2 className="h-3.5 w-3.5" />
            </button>
          ) : null}

          {onOpenSettingsModal ? (
            <button
              type="button"
              onClick={onOpenSettingsModal}
              title="Settings & Smart Rules"
              aria-label="Open Settings"
              className="tessel-ghost-btn p-1.5 cursor-pointer"
            >
              <Settings className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        <button
          type="button"
          onClick={onReopenOnboarding}
          title="Setup Wizard"
          aria-label="Setup Wizard"
          className="tessel-ghost-btn p-1.5 cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

interface FeedToolbarControlsProps extends UtilityControlsProps {
  queryText: string;
  onQueryTextChange: (text: string) => void;
  feedView: FeedViewMode;
  onFeedViewChange: (view: FeedViewMode) => void;
  isSyncing: boolean;
  onSyncNow: () => void;
  isGraphView?: boolean;
  onToggleGraphView?: () => void;
  onOpenCommandPalette?: () => void;
  showUtilities?: boolean;
}

function FeedToolbarControls({
  queryText,
  onQueryTextChange,
  feedView,
  onFeedViewChange,
  allIdentities,
  activeIdentityId,
  onSelectIdentity,
  isSyncing,
  onSyncNow,
  isGraphView,
  onToggleGraphView,
  onOpenCommandPalette,
  onOpenThemeStudio,
  onOpenObsidianModal,
  onOpenSettingsModal,
  onReopenOnboarding,
  showUtilities = false,
}: FeedToolbarControlsProps) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 tessel-no-drag">
      <div className="relative flex items-center">
        <Search
          className="h-3.5 w-3.5 absolute left-2.5 pointer-events-none"
          style={{ color: 'var(--tessel-text-muted)' }}
        />
        <input
          type="search"
          aria-label="Filter bookmarks"
          placeholder="Filter…"
          value={queryText}
          onChange={(e) => onQueryTextChange(e.target.value)}
          className="tessel-control pl-8 pr-2.5 py-1 text-xs w-36 sm:w-44 outline-none"
          style={{
            backgroundColor: 'var(--tessel-bg-card)',
            color: 'var(--tessel-text-primary)',
          }}
        />
      </div>

      {onOpenCommandPalette ? (
        <button
          type="button"
          onClick={onOpenCommandPalette}
          aria-label="Open Command Palette"
          className="tessel-ghost-btn tessel-mono px-2 py-1 text-[11px] cursor-pointer"
        >
          ⌘K
        </button>
      ) : null}

      <div
        role="group"
        aria-label="Feed View Mode"
        className="inline-flex items-center p-0.5 tessel-control"
        style={{ backgroundColor: 'var(--tessel-bg-card)' }}
      >
        {VIEW_MODES.map((mode) => {
          const Icon = mode.icon;
          const selected = feedView === mode.id;
          return (
            <button
              key={mode.id}
              type="button"
              aria-label={`${mode.label} view`}
              aria-pressed={selected}
              onClick={() => onFeedViewChange(mode.id)}
              className="tessel-pressable px-2 py-1 text-[11px] inline-flex items-center gap-1 rounded cursor-pointer"
              style={{
                backgroundColor: selected ? 'var(--tessel-accent)' : 'transparent',
                color: selected ? '#ffffff' : 'var(--tessel-text-secondary)',
              }}
            >
              <Icon className="h-3 w-3" />
              <span className="hidden lg:inline">{mode.label}</span>
            </button>
          );
        })}
      </div>

      {onToggleGraphView ? (
        <button
          type="button"
          onClick={onToggleGraphView}
          aria-pressed={Boolean(isGraphView)}
          aria-label="Knowledge Graph"
          title="Knowledge Graph"
          className="tessel-ghost-btn px-2 py-1 text-xs inline-flex items-center gap-1 cursor-pointer"
          style={{
            backgroundColor: isGraphView ? 'var(--tessel-accent-soft)' : undefined,
            color: isGraphView ? 'var(--tessel-accent)' : undefined,
          }}
        >
          <Network className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">Graph</span>
        </button>
      ) : null}

      <button
        type="button"
        onClick={onSyncNow}
        disabled={isSyncing}
        aria-label="Sync Now"
        title="Sync Now"
        className="tessel-ghost-btn px-2 py-1 text-xs inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
        <span className="hidden lg:inline">{isSyncing ? 'Syncing' : 'Sync'}</span>
      </button>

      {showUtilities ? (
        <>
          <label className="sr-only" htmlFor="workspace-identity-select">
            Visual Identity
          </label>
          <div className="inline-flex items-center gap-1 px-1.5 py-1 tessel-ghost-btn">
            <Palette className="h-3.5 w-3.5" style={{ color: 'var(--tessel-accent)' }} />
            <select
              id="workspace-identity-select"
              aria-label="Switch Visual Identity"
              value={activeIdentityId}
              onChange={(e) => onSelectIdentity(e.target.value)}
              className="bg-transparent text-xs outline-none cursor-pointer"
              style={{ color: 'var(--tessel-text-primary)' }}
            >
              {allIdentities.map((pack) => (
                <option key={pack.id} value={pack.id}>
                  {pack.name}
                </option>
              ))}
            </select>
          </div>

          {onOpenThemeStudio ? (
            <button
              type="button"
              onClick={onOpenThemeStudio}
              title="Theme Studio"
              aria-label="Open Theme Studio"
              className="tessel-ghost-btn p-1.5 cursor-pointer"
              style={{ color: 'var(--tessel-accent)' }}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>
          ) : null}

          {onOpenObsidianModal ? (
            <button
              type="button"
              onClick={onOpenObsidianModal}
              title="Obsidian Vault & Exports"
              aria-label="Obsidian Vault & Exports"
              className="tessel-ghost-btn p-1.5 cursor-pointer"
            >
              <FileCode2 className="h-3.5 w-3.5" />
            </button>
          ) : null}

          {onOpenSettingsModal ? (
            <button
              type="button"
              onClick={onOpenSettingsModal}
              title="Settings & Smart Rules"
              aria-label="Open Settings"
              className="tessel-ghost-btn p-1.5 cursor-pointer"
            >
              <Settings className="h-3.5 w-3.5" />
            </button>
          ) : null}

          <button
            type="button"
            onClick={onReopenOnboarding}
            title="Setup Wizard"
            aria-label="Setup Wizard"
            className="tessel-ghost-btn p-1.5 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </>
      ) : null}
    </div>
  );
}

/**
 * Adaptive workspace shell rendering 4 distinct chrome architectures
 * (`macos-vibrant-rail`, `linear-precision-rail`, `floating-minimal-pill`, `arc-color-spaces`)
 * driven strictly by the active `IdentityPack.layout.chromeStyle`.
 */
export function AppShell({
  snapshot,
  counts,
  activeNav,
  onSelectNav,
  queryText,
  onQueryTextChange,
  feedView,
  onFeedViewChange,
  filteredCount,
  isSyncing,
  syncStatusMessage,
  onSyncNow,
  isGraphView,
  onToggleGraphView,
  onOpenCommandPalette,
  onOpenThemeStudio,
  onOpenObsidianModal,
  onOpenSettingsModal,
  onReopenOnboarding,
  children,
}: AppShellProps) {
  const { activeIdentity, allIdentities, selectIdentity } = useIdentity();
  const [floatingFiltersOpen, setFloatingFiltersOpen] = useState(false);

  const chromeStyle = activeIdentity.layout.chromeStyle;
  const topics = snapshot?.topics ?? [];
  const collections = snapshot?.collections ?? [];
  const sectionTitle = describeNavFilter(activeNav, snapshot);

  const utilityProps: UtilityControlsProps = {
    allIdentities,
    activeIdentityId: activeIdentity.id,
    onSelectIdentity: (id) => void selectIdentity(id),
    onOpenThemeStudio,
    onOpenObsidianModal,
    onOpenSettingsModal,
    onReopenOnboarding,
  };

  const renderToolbar = (showUtilities: boolean) => (
    <FeedToolbarControls
      queryText={queryText}
      onQueryTextChange={onQueryTextChange}
      feedView={feedView}
      onFeedViewChange={onFeedViewChange}
      isSyncing={isSyncing}
      onSyncNow={onSyncNow}
      isGraphView={isGraphView}
      onToggleGraphView={onToggleGraphView}
      onOpenCommandPalette={onOpenCommandPalette}
      showUtilities={showUtilities}
      {...utilityProps}
    />
  );

  // Mode 3: Editorial Gallery -> Floating minimal pill navigation, zero fixed sidebar
  if (chromeStyle === 'floating-minimal-pill') {
    return (
      <div
        data-chrome-mode="floating-minimal-pill"
        className="tessel-canvas min-h-screen flex flex-col"
      >
        <a href="#tessel-main-content" className="tessel-skip-link">
          Skip to content
        </a>
        <header className="sticky top-0 z-20 px-4 pt-4 pb-2 flex justify-center pointer-events-none">
          <div className="pointer-events-auto tessel-elevated tessel-pill px-4 py-2 flex flex-wrap items-center justify-center gap-3 max-w-5xl w-full">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4" style={{ color: 'var(--tessel-accent)' }} />
              <span className="tessel-heading text-xs">Tessel</span>
            </div>

            <nav aria-label="Primary Views" className="flex items-center gap-1">
              {(
                [
                  { label: 'All', nav: { kind: 'all' as const }, count: counts.all },
                  { label: 'Inbox', nav: { kind: 'inbox' as const }, count: counts.inbox },
                  { label: 'Later', nav: { kind: 'later' as const }, count: counts.later },
                  { label: 'Pinned', nav: { kind: 'pinned' as const }, count: counts.pinned },
                ] as const
              ).map((item) => {
                const selected = isSameNavFilter(activeNav, item.nav);
                return (
                  <button
                    key={item.nav.kind}
                    type="button"
                    onClick={() => onSelectNav(item.nav)}
                    className="tessel-pressable tessel-pill px-2.5 py-1 text-xs cursor-pointer"
                    style={{
                      backgroundColor: selected ? 'var(--tessel-accent)' : 'transparent',
                      color: selected ? '#ffffff' : 'var(--tessel-text-secondary)',
                    }}
                  >
                    {item.label} ({item.count})
                  </button>
                );
              })}
              <button
                type="button"
                aria-expanded={floatingFiltersOpen}
                onClick={() => setFloatingFiltersOpen((o) => !o)}
                className="tessel-pressable tessel-pill px-2.5 py-1 text-xs inline-flex items-center gap-1 cursor-pointer"
                style={{
                  backgroundColor: floatingFiltersOpen ? 'var(--tessel-accent-soft)' : 'transparent',
                  color: 'var(--tessel-text-secondary)',
                }}
              >
                <Hash className="h-3 w-3" />
                Topics
              </button>
            </nav>

            {renderToolbar(true)}
          </div>
        </header>

        {floatingFiltersOpen ? (
          <div className="mx-auto max-w-4xl w-full px-6 pb-3">
            <div className="tessel-elevated p-4 flex flex-wrap gap-2" style={{ borderRadius: 'var(--tessel-radius-card)' }}>
              {topics.map((topic) => {
                const nav: WorkspaceNavFilter = { kind: 'topic', topicId: topic.id };
                const selected = isSameNavFilter(activeNav, nav);
                return (
                  <button
                    key={topic.id}
                    type="button"
                    onClick={() => {
                      onSelectNav(nav);
                      setFloatingFiltersOpen(false);
                    }}
                    className="tessel-pressable tessel-pill px-3 py-1 text-xs cursor-pointer"
                    style={{
                      backgroundColor: selected ? topic.color : `${topic.color}18`,
                      color: selected ? '#ffffff' : topic.color,
                    }}
                  >
                    {topic.name} ({counts.byTopic[topic.id] ?? 0})
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <main id="tessel-main-content" className="mx-auto w-full max-w-6xl flex-1 px-6 py-6 space-y-5 tessel-scroll-contain">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-2.5">
              <h1 className="tessel-heading text-2xl">{sectionTitle}</h1>
              <span className="tessel-mono tessel-num text-xs" style={{ color: 'var(--tessel-text-muted)' }}>
                {filteredCount}
              </span>
            </div>
            {syncStatusMessage ? (
              <span className="tessel-mono text-xs" style={{ color: 'var(--tessel-text-muted)' }}>
                {syncStatusMessage}
              </span>
            ) : null}
          </div>
          {children}
        </main>
      </div>
    );
  }

  // Mode 4: Arc Spaces -> Tinted studio outer frame wrapping Space rail + elevated canvas sheet
  if (chromeStyle === 'arc-color-spaces') {
    return (
      <div
        data-chrome-mode="arc-color-spaces"
        className="tessel-canvas min-h-screen md:h-screen md:overflow-hidden flex flex-col md:flex-row p-2.5 gap-2.5"
        style={{ backgroundColor: 'var(--tessel-bg-sidebar)' }}
      >
        <aside className="md:w-60 shrink-0 min-h-0 flex flex-col p-2 gap-3 overflow-hidden">
          <div className="tessel-drag-region flex items-center gap-2.5 px-2 pt-1 shrink-0">
            <span
              className="inline-flex h-7 w-7 items-center justify-center tessel-control text-white"
              style={{ backgroundColor: 'var(--tessel-accent)' }}
            >
              <Layers className="h-3.5 w-3.5" />
            </span>
            <div className="flex items-baseline gap-2">
              <p className="tessel-heading text-sm leading-tight">Tessel</p>
              <span className="tessel-mono tessel-num text-[10px]" style={{ color: 'var(--tessel-text-muted)' }}>
                {counts.all}
              </span>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto tessel-scroll-contain space-y-4 pr-0.5">
            <PrimaryNavSection counts={counts} activeNav={activeNav} onSelectNav={onSelectNav} />
            <TopicsAndCollections
              topics={topics}
              collections={collections}
              counts={counts}
              activeNav={activeNav}
              onSelectNav={onSelectNav}
              arcStyle
            />
          </div>

          <SidebarUtilityFooter {...utilityProps} />
        </aside>

        <div
          className="flex-1 min-w-0 min-h-0 flex flex-col border overflow-hidden"
          style={{
            backgroundColor: 'var(--tessel-bg-canvas)',
            borderColor: 'var(--tessel-border-color)',
            borderRadius: 'var(--tessel-radius-card)',
            boxShadow: 'var(--tessel-shadow-card)',
          }}
        >
          <header
            className="px-5 py-3 border-b flex flex-wrap items-center justify-between gap-3"
            style={{ borderColor: 'var(--tessel-border-color)' }}
          >
            <div className="flex items-baseline gap-2.5">
              <h1 className="tessel-heading text-lg leading-tight">{sectionTitle}</h1>
              <span className="tessel-mono tessel-num text-xs" style={{ color: 'var(--tessel-text-muted)' }}>
                {filteredCount}
              </span>
              {syncStatusMessage ? (
                <span className="tessel-mono text-[11px]" style={{ color: 'var(--tessel-text-muted)' }}>
                  · {syncStatusMessage}
                </span>
              ) : null}
            </div>
            {renderToolbar(false)}
          </header>

          <main id="tessel-main-content" className="flex-1 p-5 overflow-y-auto tessel-scroll-contain">{children}</main>
        </div>
      </div>
    );
  }

  // Modes 1 & 2: macOS Vibrant Rail (`macos-vibrant-rail`) & Linear Precision (`linear-precision-rail`)
  const isPrecision = chromeStyle === 'linear-precision-rail';

  return (
    <div
      data-chrome-mode={chromeStyle}
      className="tessel-canvas min-h-screen md:h-screen md:overflow-hidden flex flex-col md:flex-row"
    >
      <aside
        className={`${
          isPrecision ? 'md:w-56' : 'md:w-64'
        } shrink-0 min-h-0 tessel-sidebar border-b md:border-b-0 md:border-r p-3 flex flex-col gap-3 overflow-hidden`}
      >
        <div className="tessel-drag-region flex items-center justify-between px-2 pt-1 shrink-0">
          <div className="flex items-center gap-2 tessel-no-drag">
            <span
              className="inline-flex h-7 w-7 items-center justify-center tessel-control"
              style={{
                backgroundColor: 'var(--tessel-accent-soft)',
                color: 'var(--tessel-accent)',
              }}
            >
              <Layers className="h-3.5 w-3.5" />
            </span>
            <span className="tessel-heading text-sm">Tessel</span>
          </div>
          <span className="tessel-mono tessel-num text-[10px]" style={{ color: 'var(--tessel-text-muted)' }}>
            {counts.all}
          </span>
        </div>

        {isPrecision && onOpenCommandPalette ? (
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="tessel-pressable tessel-control w-full px-2.5 py-1.5 text-xs flex items-center justify-between cursor-pointer shrink-0"
            style={{
              backgroundColor: 'var(--tessel-bg-card)',
              color: 'var(--tessel-text-muted)',
            }}
          >
            <span className="inline-flex items-center gap-1.5">
              <Search className="h-3.5 w-3.5" />
              Command…
            </span>
            <span className="tessel-mono text-[10px]">⌘K</span>
          </button>
        ) : null}

        <div className="min-h-0 flex-1 overflow-y-auto tessel-scroll-contain space-y-4 pr-0.5">
          <PrimaryNavSection
            counts={counts}
            activeNav={activeNav}
            onSelectNav={onSelectNav}
            compact={isPrecision}
          />

          <TopicsAndCollections
            topics={topics}
            collections={collections}
            counts={counts}
            activeNav={activeNav}
            onSelectNav={onSelectNav}
          />
        </div>

        <SidebarUtilityFooter {...utilityProps} />
      </aside>

      <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        <header
          className={`tessel-drag-region border-b px-6 ${
            isPrecision ? 'py-2.5' : 'py-3.5'
          } flex flex-wrap items-center justify-between gap-3`}
          style={{ borderColor: 'var(--tessel-border-color)' }}
        >
          <div className="tessel-no-drag flex items-baseline gap-2.5">
            <h1 className={`tessel-heading ${isPrecision ? 'text-sm' : 'text-lg'} leading-tight`}>
              {sectionTitle}
            </h1>
            <span className="tessel-mono tessel-num text-xs" style={{ color: 'var(--tessel-text-muted)' }}>
              {filteredCount}
            </span>
            {syncStatusMessage ? (
              <span className="tessel-mono text-[11px]" style={{ color: 'var(--tessel-text-muted)' }}>
                · {syncStatusMessage}
              </span>
            ) : null}
          </div>
          {renderToolbar(false)}
        </header>

        <main id="tessel-main-content" className="flex-1 px-6 py-5 overflow-y-auto tessel-scroll-contain">{children}</main>
      </div>
    </div>
  );
}
