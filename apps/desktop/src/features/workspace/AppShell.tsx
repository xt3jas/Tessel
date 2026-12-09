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

import { isTauriRuntime, type LibrarySnapshot } from '../../bridge/index.js';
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

interface UnifiedSearchBarProps {
  queryText: string;
  onQueryTextChange: (text: string) => void;
  onOpenCommandPalette?: () => void;
  compact?: boolean;
}

function UnifiedSearchBar({
  queryText,
  onQueryTextChange,
  onOpenCommandPalette,
  compact = false,
}: UnifiedSearchBarProps) {
  return (
    <div
      className={`relative flex items-center tessel-control tessel-no-drag ${
        compact ? 'w-44 lg:w-60' : 'w-48 sm:w-64 md:w-72 lg:w-80'
      }`}
      style={{ backgroundColor: 'var(--tessel-bg-card)' }}
    >
      <Search
        className="h-3.5 w-3.5 absolute left-2.5 pointer-events-none"
        style={{ color: 'var(--tessel-text-muted)' }}
      />
      <input
        type="search"
        aria-label="Filter bookmarks"
        placeholder="Search bookmarks…"
        value={queryText}
        onChange={(e) => onQueryTextChange(e.target.value)}
        className={`w-full bg-transparent pl-8 ${onOpenCommandPalette ? 'pr-11' : 'pr-2.5'} py-1 text-xs outline-none`}
        style={{ color: 'var(--tessel-text-primary)' }}
      />
      {onOpenCommandPalette ? (
        <button
          type="button"
          onClick={onOpenCommandPalette}
          aria-label="Open Command Palette"
          title="Command Palette (⌘K)"
          className="tessel-ghost-btn tessel-mono absolute right-1 px-1.5 py-0.5 text-[10px] cursor-pointer"
        >
          ⌘K
        </button>
      ) : null}
    </div>
  );
}

interface NavbarRightActionsProps extends UtilityControlsProps {
  feedView: FeedViewMode;
  onFeedViewChange: (view: FeedViewMode) => void;
  isSyncing: boolean;
  onSyncNow: () => void;
  isGraphView?: boolean;
  onToggleGraphView?: () => void;
  showUtilities?: boolean;
}

function NavbarRightActions({
  feedView,
  onFeedViewChange,
  allIdentities,
  activeIdentityId,
  onSelectIdentity,
  isSyncing,
  onSyncNow,
  isGraphView,
  onToggleGraphView,
  onOpenThemeStudio,
  onOpenObsidianModal,
  onOpenSettingsModal,
  onReopenOnboarding,
  showUtilities = false,
}: NavbarRightActionsProps) {
  return (
    <div className="flex items-center gap-1 tessel-no-drag">
      <div
        role="group"
        aria-label="Feed View Mode"
        className="inline-flex items-center gap-0.5 p-0.5 tessel-control"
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
              title={mode.label}
              aria-pressed={selected}
              onClick={() => onFeedViewChange(mode.id)}
              className="tessel-pressable p-1.5 rounded inline-flex items-center justify-center cursor-pointer"
              style={{
                backgroundColor: selected ? 'var(--tessel-accent-soft)' : 'transparent',
                color: selected ? 'var(--tessel-accent)' : 'var(--tessel-text-muted)',
              }}
            >
              <Icon className="h-3.5 w-3.5" />
            </button>
          );
        })}
      </div>

      <span
        aria-hidden="true"
        className="h-4 w-px mx-0.5 shrink-0"
        style={{ backgroundColor: 'var(--tessel-border-color)' }}
      />

      {onToggleGraphView ? (
        <button
          type="button"
          onClick={onToggleGraphView}
          aria-pressed={Boolean(isGraphView)}
          aria-label="Knowledge Graph"
          title="Knowledge Graph"
          className="tessel-ghost-btn p-1.5 inline-flex items-center justify-center cursor-pointer"
          style={{
            backgroundColor: isGraphView ? 'var(--tessel-accent-soft)' : undefined,
            color: isGraphView ? 'var(--tessel-accent)' : undefined,
          }}
        >
          <Network className="h-3.5 w-3.5" />
        </button>
      ) : null}

      <button
        type="button"
        onClick={onSyncNow}
        disabled={isSyncing}
        aria-label="Sync Now"
        title={isSyncing ? 'Syncing…' : 'Sync Now'}
        className="tessel-ghost-btn p-1.5 inline-flex items-center justify-center cursor-pointer disabled:opacity-60"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
      </button>

      {showUtilities ? (
        <>
          <span
            aria-hidden="true"
            className="h-4 w-px mx-0.5 shrink-0"
            style={{ backgroundColor: 'var(--tessel-border-color)' }}
          />
          <label className="sr-only" htmlFor="workspace-identity-select">
            Visual Identity
          </label>
          <div className="inline-flex items-center gap-1 px-1.5 py-1 tessel-ghost-btn">
            <Palette className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--tessel-accent)' }} />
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
  const headerLeadingPad = isTauriRuntime() ? 'pl-[78px]' : 'pl-4';

  const utilityProps: UtilityControlsProps = {
    allIdentities,
    activeIdentityId: activeIdentity.id,
    onSelectIdentity: (id) => void selectIdentity(id),
    onOpenThemeStudio,
    onOpenObsidianModal,
    onOpenSettingsModal,
    onReopenOnboarding,
  };

  const renderRightActions = (showUtilities: boolean) => (
    <NavbarRightActions
      feedView={feedView}
      onFeedViewChange={onFeedViewChange}
      isSyncing={isSyncing}
      onSyncNow={onSyncNow}
      isGraphView={isGraphView}
      onToggleGraphView={onToggleGraphView}
      showUtilities={showUtilities}
      {...utilityProps}
    />
  );

  // Mode 3: Editorial Gallery -> Full-width sticky bar with discrete nav toggles & zero fixed sidebar
  if (chromeStyle === 'floating-minimal-pill') {
    return (
      <div
        data-chrome-mode="floating-minimal-pill"
        className="tessel-canvas min-h-screen flex flex-col"
      >
        <a href="#tessel-main-content" className="tessel-skip-link">
          Skip to content
        </a>
        <header
          className={`sticky top-0 z-20 w-full tessel-navbar tessel-drag-region border-b h-12 ${headerLeadingPad} pr-4 flex items-center justify-between gap-3`}
        >
          <div className="flex items-center gap-3 min-w-0 tessel-no-drag">
            <div className="flex items-center gap-1.5 shrink-0">
              <Layers className="h-3.5 w-3.5" style={{ color: 'var(--tessel-accent)' }} />
              <span className="tessel-heading text-xs">Tessel</span>
            </div>

            <nav aria-label="Primary Views" className="flex items-center gap-0.5">
              {(
                [
                  { label: 'All', nav: { kind: 'all' as const } },
                  { label: 'Inbox', nav: { kind: 'inbox' as const } },
                  { label: 'Later', nav: { kind: 'later' as const } },
                  { label: 'Pinned', nav: { kind: 'pinned' as const } },
                ] as const
              ).map((item) => {
                const selected = isSameNavFilter(activeNav, item.nav);
                return (
                  <button
                    key={item.nav.kind}
                    type="button"
                    onClick={() => onSelectNav(item.nav)}
                    className="tessel-ghost-btn px-2 py-1 text-xs cursor-pointer"
                    style={{
                      backgroundColor: selected ? 'var(--tessel-accent-soft)' : undefined,
                      color: selected ? 'var(--tessel-accent)' : undefined,
                      fontWeight: selected ? 600 : 500,
                    }}
                  >
                    {item.label}
                  </button>
                );
              })}
              <button
                type="button"
                aria-expanded={floatingFiltersOpen}
                onClick={() => setFloatingFiltersOpen((o) => !o)}
                className="tessel-ghost-btn px-2 py-1 text-xs inline-flex items-center gap-1 cursor-pointer"
                style={{
                  backgroundColor: floatingFiltersOpen ? 'var(--tessel-accent-soft)' : undefined,
                  color: floatingFiltersOpen ? 'var(--tessel-accent)' : undefined,
                }}
              >
                <Hash className="h-3 w-3" />
                Topics
              </button>
            </nav>
          </div>

          <UnifiedSearchBar
            queryText={queryText}
            onQueryTextChange={onQueryTextChange}
            onOpenCommandPalette={onOpenCommandPalette}
            compact
          />

          {renderRightActions(true)}
        </header>

        {floatingFiltersOpen ? (
          <div className="mx-auto max-w-4xl w-full px-6 pt-3">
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

  // Mode 4: Arc Spaces -> Full-width unified top bar over tinted Space rail + elevated canvas sheet
  if (chromeStyle === 'arc-color-spaces') {
    return (
      <div
        data-chrome-mode="arc-color-spaces"
        className="tessel-canvas min-h-screen md:h-screen md:overflow-hidden flex flex-col"
        style={{ backgroundColor: 'var(--tessel-bg-sidebar)' }}
      >
        <a href="#tessel-main-content" className="tessel-skip-link">
          Skip to content
        </a>
        <header
          className={`w-full shrink-0 tessel-drag-region h-12 ${headerLeadingPad} pr-4 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 border-b`}
          style={{ borderColor: 'var(--tessel-border-color)' }}
        >
          <div className="flex items-center gap-2 min-w-0 tessel-no-drag">
            <span
              className="inline-flex h-6 w-6 items-center justify-center tessel-control text-white shrink-0"
              style={{ backgroundColor: 'var(--tessel-accent)' }}
            >
              <Layers className="h-3.5 w-3.5" />
            </span>
            <span className="tessel-heading text-xs shrink-0">Tessel</span>
            <span aria-hidden="true" className="text-xs shrink-0" style={{ color: 'var(--tessel-text-muted)' }}>
              /
            </span>
            <h1 className="tessel-heading text-xs sm:text-sm leading-tight truncate">{sectionTitle}</h1>
            <span className="tessel-mono tessel-num text-[11px] shrink-0" style={{ color: 'var(--tessel-text-muted)' }}>
              {filteredCount}
            </span>
            {syncStatusMessage ? (
              <span className="hidden xl:inline tessel-mono text-[11px] truncate" style={{ color: 'var(--tessel-text-muted)' }}>
                · {syncStatusMessage}
              </span>
            ) : null}
          </div>

          <div className="justify-self-center">
            <UnifiedSearchBar
              queryText={queryText}
              onQueryTextChange={onQueryTextChange}
              onOpenCommandPalette={onOpenCommandPalette}
            />
          </div>

          <div className="justify-self-end">{renderRightActions(false)}</div>
        </header>

        <div className="flex-1 min-h-0 flex flex-col md:flex-row p-2.5 gap-2.5 overflow-hidden">
          <aside className="md:w-56 shrink-0 min-h-0 flex flex-col p-1.5 gap-3 overflow-hidden">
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
            <main id="tessel-main-content" className="flex-1 p-5 overflow-y-auto tessel-scroll-contain">
              {children}
            </main>
          </div>
        </div>
      </div>
    );
  }

  // Modes 1 & 2: macOS Vibrant Rail (`macos-vibrant-rail`) & Linear Precision (`linear-precision-rail`)
  const isPrecision = chromeStyle === 'linear-precision-rail';

  return (
    <div
      data-chrome-mode={chromeStyle}
      className="tessel-canvas min-h-screen md:h-screen md:overflow-hidden flex flex-col"
    >
      <a href="#tessel-main-content" className="tessel-skip-link">
        Skip to content
      </a>
      <header
        className={`w-full shrink-0 tessel-navbar tessel-drag-region border-b ${
          isPrecision ? 'h-11' : 'h-12'
        } ${headerLeadingPad} pr-4 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3`}
      >
        <div className="flex items-center gap-2 min-w-0 tessel-no-drag">
          <span
            className="inline-flex h-6 w-6 items-center justify-center tessel-control shrink-0"
            style={{
              backgroundColor: 'var(--tessel-accent-soft)',
              color: 'var(--tessel-accent)',
            }}
          >
            <Layers className="h-3.5 w-3.5" />
          </span>
          <span className="tessel-heading text-xs shrink-0">Tessel</span>
          <span aria-hidden="true" className="text-xs shrink-0" style={{ color: 'var(--tessel-text-muted)' }}>
            /
          </span>
          <h1 className="tessel-heading text-xs sm:text-sm leading-tight truncate">{sectionTitle}</h1>
          <span className="tessel-mono tessel-num text-[11px] shrink-0" style={{ color: 'var(--tessel-text-muted)' }}>
            {filteredCount}
          </span>
          {syncStatusMessage ? (
            <span className="hidden xl:inline tessel-mono text-[11px] truncate" style={{ color: 'var(--tessel-text-muted)' }}>
              · {syncStatusMessage}
            </span>
          ) : null}
        </div>

        <div className="justify-self-center">
          <UnifiedSearchBar
            queryText={queryText}
            onQueryTextChange={onQueryTextChange}
            onOpenCommandPalette={onOpenCommandPalette}
          />
        </div>

        <div className="justify-self-end">{renderRightActions(false)}</div>
      </header>

      <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
        <aside
          className={`${
            isPrecision ? 'md:w-52' : 'md:w-60'
          } shrink-0 min-h-0 tessel-sidebar border-b md:border-b-0 md:border-r p-3 flex flex-col gap-3 overflow-hidden`}
        >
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

        <main id="tessel-main-content" className="flex-1 min-w-0 min-h-0 px-6 py-5 overflow-y-auto tessel-scroll-contain">
          {children}
        </main>
      </div>
    </div>
  );
}
