import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDemoDataset } from '@tessel/core';

import { createBrowserFallbackBridge, type LibrarySnapshot } from '../../../bridge/index.js';
import { IdentityProvider } from '../../../theme/index.js';
import {
  WorkspaceView,
  computeLibraryCounts,
  filterBookmarks,
} from '../index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function buildSeededDemoBridge() {
  const bridge = createBrowserFallbackBridge({ persist: false });
  const demo = createDemoDataset();
  for (const topic of demo.topics) {
    await bridge.upsertTopic(topic);
  }
  for (const tag of demo.tags) {
    await bridge.upsertTag(tag);
  }
  for (const col of demo.collections) {
    await bridge.upsertCollection(col);
  }
  await bridge.upsertBookmarksBatch(demo.bookmarks);
  const snapshot: LibrarySnapshot = await bridge.getLibrarySnapshot();
  return { bridge, snapshot, demo };
}

function setSelectValue(select: HTMLSelectElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  descriptor?.set?.call(select, value);
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('WorkspaceView & Adaptive Chrome', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('computes single-pass library counts and filters bookmarks pinned-first', () => {
    const demo = createDemoDataset();
    const counts = computeLibraryCounts(demo.bookmarks);

    expect(counts.all).toBe(24);
    expect(counts.inbox + counts.later + counts.archived).toBe(24);
    expect(counts.pinned).toBeGreaterThan(0);

    const allSorted = filterBookmarks(demo.bookmarks, { kind: 'all' }, '');
    expect(allSorted.length).toBe(24);
    expect(allSorted[0]?.isPinned).toBe(true);

    const sqliteQuery = filterBookmarks(demo.bookmarks, { kind: 'all' }, 'FTS5');
    expect(sqliteQuery.some((b) => b.authorHandle === 'simonw')).toBe(true);

    const pinnedOnly = filterBookmarks(demo.bookmarks, { kind: 'pinned' }, '');
    expect(pinnedOnly.length).toBe(counts.pinned);
    expect(pinnedOnly.every((b) => b.isPinned)).toBe(true);
  });

  it('switches across all 4 adaptive chrome architectures and feed modes via Visual Identity', async () => {
    const { bridge, snapshot } = await buildSeededDemoBridge();

    await act(async () => {
      root.render(
        <IdentityProvider bridge={bridge}>
          <WorkspaceView
            bridge={bridge}
            settings={null}
            initialSnapshot={snapshot}
            onReopenOnboarding={() => {}}
          />
        </IdentityProvider>,
      );
    });

    expect(container.querySelector('[data-chrome-mode]')?.getAttribute('data-chrome-mode')).toBe(
      'macos-vibrant-rail',
    );
    expect(container.querySelector('[data-feed-view]')?.getAttribute('data-feed-view')).toBe(
      'cards',
    );

    const selectEl = container.querySelector('#workspace-identity-select') as HTMLSelectElement;
    expect(selectEl).not.toBeNull();

    // Precision -> linear-precision-rail + compact-list
    await act(async () => {
      setSelectValue(selectEl, 'linear-precision');
    });
    expect(container.querySelector('[data-chrome-mode]')?.getAttribute('data-chrome-mode')).toBe(
      'linear-precision-rail',
    );
    expect(container.querySelector('[data-feed-view]')?.getAttribute('data-feed-view')).toBe(
      'compact-list',
    );

    // Gallery -> floating-minimal-pill + masonry
    const selectGallery = container.querySelector('#workspace-identity-select') as HTMLSelectElement;
    await act(async () => {
      setSelectValue(selectGallery, 'editorial-gallery');
    });
    expect(container.querySelector('[data-chrome-mode]')?.getAttribute('data-chrome-mode')).toBe(
      'floating-minimal-pill',
    );
    expect(container.querySelector('[data-feed-view]')?.getAttribute('data-feed-view')).toBe(
      'masonry',
    );

    // Spaces -> arc-color-spaces + cards
    const selectArc = container.querySelector('#workspace-identity-select') as HTMLSelectElement;
    await act(async () => {
      setSelectValue(selectArc, 'arc-spaces');
    });
    expect(container.querySelector('[data-chrome-mode]')?.getAttribute('data-chrome-mode')).toBe(
      'arc-color-spaces',
    );
    expect(container.querySelector('[data-feed-view]')?.getAttribute('data-feed-view')).toBe(
      'cards',
    );
  });

  it('supports J/K/E/L/P/Enter keyboard triage, ignores inputs, and renders Tri-Pane preview', async () => {
    const { bridge, snapshot } = await buildSeededDemoBridge();

    await act(async () => {
      root.render(
        <IdentityProvider bridge={bridge} initialIdentityId="linear-precision">
          <WorkspaceView
            bridge={bridge}
            settings={null}
            initialSnapshot={snapshot}
            onReopenOnboarding={() => {}}
          />
        </IdentityProvider>,
      );
    });

    // Starts focused at index 0 in compact-list; press `j` to move to index 1
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j' }));
    });
    const rows = Array.from(container.querySelectorAll('[data-bookmark-id]'));
    expect(rows[1]?.getAttribute('data-focused')).toBe('true');

    const secondId = rows[1]?.getAttribute('data-bookmark-id');
    expect(secondId).toBeTruthy();
    if (!secondId) return;

    const beforeToggle = (await bridge.getLibrarySnapshot()).bookmarks.find((b) => b.id === secondId);
    const wasPinned = Boolean(beforeToggle?.isPinned);

    // Press `l` to toggle read later, then `p` to toggle pin
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l' }));
    });
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p' }));
    });

    const afterKeys = (await bridge.getLibrarySnapshot()).bookmarks.find((b) => b.id === secondId);
    expect(afterKeys?.isPinned).toBe(!wasPinned);

    // Keyboard shortcuts must do nothing while typing in search/filter input
    const filterInput = container.querySelector('input[type="search"]') as HTMLInputElement;
    expect(filterInput).not.toBeNull();
    filterInput.focus();
    await act(async () => {
      filterInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }));
    });
    const afterInputKey = (await bridge.getLibrarySnapshot()).bookmarks.find((b) => b.id === secondId);
    expect(afterInputKey?.readState).toBe(afterKeys?.readState);
    filterInput.blur();

    // Press `Enter` to open preview dialog, then close it
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    });
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();

    const closeBtn = container.querySelector('button[aria-label="Close preview"]') as HTMLButtonElement;
    await act(async () => {
      closeBtn.click();
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();

    // Switch to Tri-Pane view and verify live Reading Preview Pane renders
    const triPaneBtn = container.querySelector('button[aria-label="Tri-Pane view"]') as HTMLButtonElement;
    await act(async () => {
      triPaneBtn.click();
    });
    expect(container.querySelector('[data-feed-view="tri-pane"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Reading Preview Pane"]')).not.toBeNull();
  });
});
