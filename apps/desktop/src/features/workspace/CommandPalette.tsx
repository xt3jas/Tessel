import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Bookmark, SearchMode, SearchResult, WorkspacePreset } from '@tessel/core';
import {
  BookmarkPlus,
  Check,
  Compass,
  Folder,
  Layers,
  Loader2,
  Palette,
  Search,
  Sparkles,
  X,
} from 'lucide-react';

import type { LibrarySnapshot, TesselBridge } from '../../bridge/index.js';
import { useIdentity } from '../../theme/index.js';
import {
  buildPaletteItems,
  detectPastedXUrl,
  groupPaletteItems,
  type PaletteItem,
} from './commandPaletteModel.js';
import type { FeedViewMode, WorkspaceNavFilter } from './types.js';

export interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  bridge: TesselBridge;
  snapshot: LibrarySnapshot | null;
  activeOrgPreset: WorkspacePreset;
  onSelectBookmark: (bookmark: Bookmark) => void;
  onBookmarkIngested: (bookmark: Bookmark) => void;
  onSelectNav: (nav: WorkspaceNavFilter) => void;
  onSelectFeedView: (view: FeedViewMode) => void;
  onSwitchOrgPreset: (preset: WorkspacePreset) => Promise<void> | void;
  onSyncNow: () => void;
  onToggleGraphView?: () => void;
  onOpenThemeStudio?: () => void;
  onOpenObsidianModal?: () => void;
  onOpenSettingsModal?: () => void;
  onReopenOnboarding: () => void;
}

const SEARCH_MODES: readonly { id: SearchMode; label: string }[] = [
  { id: 'hybrid', label: 'Hybrid' },
  { id: 'fts', label: 'FTS5' },
  { id: 'semantic', label: 'Semantic' },
];

function ItemLeadingIcon({ item }: { item: PaletteItem }) {
  switch (item.kind) {
    case 'paste_url':
      return <BookmarkPlus className="h-4 w-4 shrink-0" style={{ color: 'var(--tessel-accent)' }} />;
    case 'bookmark':
      return <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--tessel-text-muted)' }} />;
    case 'nav':
      return item.badge === 'Collection' ? (
        <Folder className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--tessel-text-muted)' }} />
      ) : (
        <Compass className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--tessel-text-muted)' }} />
      );
    case 'identity':
      return <Palette className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--tessel-accent)' }} />;
    case 'org_preset':
      return <Layers className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--tessel-text-muted)' }} />;
    case 'action':
      return <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--tessel-accent)' }} />;
  }
}

export function CommandPalette({
  isOpen,
  onClose,
  bridge,
  snapshot,
  activeOrgPreset,
  onSelectBookmark,
  onBookmarkIngested,
  onSelectNav,
  onSelectFeedView,
  onSwitchOrgPreset,
  onSyncNow,
  onToggleGraphView,
  onOpenThemeStudio,
  onOpenObsidianModal,
  onOpenSettingsModal,
  onReopenOnboarding,
}: CommandPaletteProps) {
  const { activeIdentity, allIdentities, selectIdentity } = useIdentity();

  const [query, setQuery] = useState('');
  const [searchMode, setSearchMode] = useState<SearchMode>('hybrid');
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isIngesting, setIsIngesting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const requestSeqRef = useRef(0);

  // Instant reset + auto-focus on open (zero open animation delay for high-frequency Cmd+K)
  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setActiveIndex(0);
    setErrorMessage(null);
    setIsIngesting(false);
    inputRef.current?.focus();
  }, [isOpen]);

  const detectedUrl = useMemo(() => detectPastedXUrl(query), [query]);

  // Execute FTS5 / semantic / hybrid search whenever query or searchMode updates
  useEffect(() => {
    if (!isOpen) return;
    const seq = ++requestSeqRef.current;

    void bridge
      .searchBookmarks({
        text: query,
        mode: searchMode,
        limit: 12,
        offset: 0,
      })
      .then((results) => {
        if (requestSeqRef.current !== seq) return;
        setSearchResults(results);
      })
      .catch(() => {
        if (requestSeqRef.current !== seq) return;
        setSearchResults([]);
      });
  }, [bridge, isOpen, query, searchMode]);

  const items = useMemo(
    () =>
      buildPaletteItems({
        query,
        detectedUrl,
        searchResults,
        snapshot,
        identities: allIdentities,
        activeIdentityId: activeIdentity.id,
        activeOrgPreset,
      }),
    [
      activeIdentity.id,
      activeOrgPreset,
      allIdentities,
      detectedUrl,
      query,
      searchResults,
      snapshot,
    ],
  );

  const grouped = useMemo(() => groupPaletteItems(items), [items]);
  const indexLookup = useMemo(() => {
    const map = new Map<string, number>();
    items.forEach((item, idx) => map.set(item.id, idx));
    return map;
  }, [items]);

  useEffect(() => {
    setActiveIndex((prev) => {
      if (items.length === 0) return -1;
      if (prev < 0 || prev >= items.length) return 0;
      return prev;
    });
  }, [items.length]);

  const executeItem = useCallback(
    async (item: PaletteItem) => {
      if (isIngesting) return;
      setErrorMessage(null);

      switch (item.kind) {
        case 'paste_url': {
          setIsIngesting(true);
          try {
            const record = await bridge.pasteXUrlBookmark(item.urlOrId);
            onBookmarkIngested(record);
            onClose();
          } catch (err) {
            setErrorMessage(
              err instanceof Error ? err.message : 'Unable to fetch pasted X URL.',
            );
          } finally {
            setIsIngesting(false);
          }
          return;
        }
        case 'bookmark': {
          onSelectBookmark(item.bookmark);
          onClose();
          return;
        }
        case 'nav': {
          onSelectNav(item.nav);
          onClose();
          return;
        }
        case 'identity': {
          await selectIdentity(item.identity.id);
          onClose();
          return;
        }
        case 'org_preset': {
          await onSwitchOrgPreset(item.preset);
          onClose();
          return;
        }
        case 'action': {
          switch (item.actionId) {
            case 'sync_now':
              onSyncNow();
              break;
            case 'view_cards':
              onSelectFeedView('cards');
              break;
            case 'view_masonry':
              onSelectFeedView('masonry');
              break;
            case 'view_list':
              onSelectFeedView('compact-list');
              break;
            case 'view_tri_pane':
              onSelectFeedView('tri-pane');
              break;
            case 'toggle_graph':
              onToggleGraphView?.();
              break;
            case 'open_theme_studio':
              onOpenThemeStudio?.();
              break;
            case 'open_obsidian':
              onOpenObsidianModal?.();
              break;
            case 'open_settings':
              onOpenSettingsModal?.();
              break;
            case 'open_onboarding':
              onReopenOnboarding();
              break;
          }
          onClose();
        }
      }
    },
    [
      bridge,
      isIngesting,
      onBookmarkIngested,
      onClose,
      onOpenObsidianModal,
      onOpenSettingsModal,
      onOpenThemeStudio,
      onReopenOnboarding,
      onSelectBookmark,
      onSelectFeedView,
      onSelectNav,
      onSwitchOrgPreset,
      onSyncNow,
      onToggleGraphView,
      selectIdentity,
    ],
  );

  const handleInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (items.length === 0) return;
      setActiveIndex((prev) => (prev + 1) % items.length);
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (items.length === 0) return;
      setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      const target = items[activeIndex >= 0 ? activeIndex : 0];
      if (target) {
        void executeItem(target);
      }
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4 bg-black/40"
      onClick={onClose}
    >
      <div
        className="tessel-elevated w-full max-w-2xl overflow-hidden flex flex-col"
        style={{ borderRadius: 'var(--tessel-radius-card)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top search + search-mode segmented control */}
        <div
          className="flex items-center gap-2.5 px-4 py-3 border-b"
          style={{ borderColor: 'var(--tessel-border-color)' }}
        >
          {isIngesting ? (
            <Loader2
              className="h-4 w-4 shrink-0 animate-spin"
              style={{ color: 'var(--tessel-accent)' }}
            />
          ) : (
            <Search
              className="h-4 w-4 shrink-0"
              style={{ color: 'var(--tessel-text-muted)' }}
            />
          )}

          <input
            ref={inputRef}
            type="text"
            aria-label="Command palette search"
            placeholder="Search bookmarks, paste an X URL, or switch identity…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleInputKeyDown}
            className="flex-1 bg-transparent text-sm outline-none"
            style={{ color: 'var(--tessel-text-primary)' }}
          />

          <div
            role="group"
            aria-label="Search Retrieval Mode"
            className="hidden sm:inline-flex items-center p-0.5 tessel-control shrink-0"
            style={{ backgroundColor: 'var(--tessel-bg-canvas)' }}
          >
            {SEARCH_MODES.map((m) => {
              const selected = searchMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setSearchMode(m.id)}
                  className="tessel-mono px-2 py-0.5 text-[10px] rounded cursor-pointer"
                  style={{
                    backgroundColor: selected ? 'var(--tessel-accent)' : 'transparent',
                    color: selected ? '#ffffff' : 'var(--tessel-text-muted)',
                  }}
                >
                  {m.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            aria-label="Close Command Palette"
            onClick={onClose}
            className="tessel-pressable p-1 rounded cursor-pointer"
            style={{ color: 'var(--tessel-text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {errorMessage ? (
          <div
            className="px-4 py-2 text-xs text-red-500 border-b"
            style={{ borderColor: 'var(--tessel-border-color)' }}
          >
            {errorMessage}
          </div>
        ) : null}

        {/* Grouped results */}
        <div className="max-h-[58vh] overflow-y-auto py-2">
          {items.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs" style={{ color: 'var(--tessel-text-muted)' }}>
              No matching bookmarks, topics, or commands. Paste any `x.com/user/status/...` link to fetch it on demand.
            </div>
          ) : (
            grouped.map((section) => (
              <div key={section.group} className="mb-2 last:mb-0">
                <p
                  className="tessel-mono px-4 py-1 text-[10px] uppercase tracking-wider"
                  style={{ color: 'var(--tessel-text-muted)' }}
                >
                  {section.group}
                </p>

                {section.items.map((item) => {
                  const idx = indexLookup.get(item.id) ?? -1;
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-palette-item-id={item.id}
                      data-active={isActive ? 'true' : 'false'}
                      onMouseEnter={() => {
                        if (idx >= 0) setActiveIndex(idx);
                      }}
                      onClick={() => void executeItem(item)}
                      className="w-full px-4 py-2 text-left flex items-center justify-between gap-3 cursor-pointer"
                      style={{
                        backgroundColor: isActive ? 'var(--tessel-accent-soft)' : 'transparent',
                      }}
                    >
                      <div className="min-w-0 flex items-center gap-2.5 flex-1">
                        <ItemLeadingIcon item={item} />
                        <div className="min-w-0 flex-1">
                          <p
                            className="text-xs font-medium truncate"
                            style={{ color: 'var(--tessel-text-primary)' }}
                          >
                            {item.title}
                          </p>
                          <p
                            className="text-[11px] truncate"
                            style={{ color: 'var(--tessel-text-secondary)' }}
                          >
                            {item.subtitle}
                          </p>
                        </div>
                      </div>

                      <div className="shrink-0 flex items-center gap-1.5">
                        {item.kind === 'bookmark' ? (
                          <span
                            className="tessel-mono tessel-pill px-2 py-0.5 text-[10px]"
                            style={{
                              backgroundColor: 'var(--tessel-bg-canvas)',
                              color: 'var(--tessel-text-muted)',
                            }}
                          >
                            {item.matchedBy}
                          </span>
                        ) : null}
                        {item.kind === 'nav' && item.badge ? (
                          <span
                            className="tessel-mono tessel-pill px-2 py-0.5 text-[10px]"
                            style={{
                              backgroundColor: 'var(--tessel-bg-canvas)',
                              color: 'var(--tessel-text-muted)',
                            }}
                          >
                            {item.badge}
                          </span>
                        ) : null}
                        {(item.kind === 'identity' || item.kind === 'org_preset') &&
                        item.isActive ? (
                          <Check
                            className="h-3.5 w-3.5"
                            style={{ color: 'var(--tessel-accent)' }}
                          />
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        {/* Footer keyboard hints */}
        <div
          className="tessel-mono px-4 py-2 border-t flex items-center justify-between text-[10px]"
          style={{
            borderColor: 'var(--tessel-border-color)',
            color: 'var(--tessel-text-muted)',
          }}
        >
          <span>↑↓ Navigate · Enter Execute · Esc Close</span>
          <span>⌘K Toggle</span>
        </div>
      </div>
    </div>
  );
}
