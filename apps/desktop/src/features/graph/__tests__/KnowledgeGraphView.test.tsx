import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDemoDataset, type Bookmark } from '@tessel/core';

import {
  buildKnowledgeGraph,
  hitTestGraphNode,
  KnowledgeGraphView,
  stepForceLayout,
} from '../index.js';
import type { WorkspaceNavFilter } from '../../workspace/types.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setInputValue(el: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  descriptor?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function findButtonByText(container: HTMLElement, text: string): HTMLButtonElement {
  const buttons = Array.from(container.querySelectorAll('button'));
  const match = buttons.find((b) => b.textContent?.includes(text));
  if (!(match instanceof HTMLButtonElement)) {
    throw new Error(`Button containing "${text}" not found`);
  }
  return match;
}

describe('KnowledgeGraphView & Force-Directed Graph Engine', () => {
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

  it('builds graph nodes/edges from 24 demo bookmarks, runs finite force layout, and hit-tests', () => {
    const demo = createDemoDataset();
    const snapshot = {
      topics: demo.topics,
      tags: demo.tags,
      collections: demo.collections,
      bookmarks: demo.bookmarks,
      highlights: demo.highlights,
      smartRules: demo.smartRules,
      identityPacks: [],
    };

    const full = buildKnowledgeGraph(snapshot);
    const topicNodes = full.nodes.filter((n) => n.kind === 'topic');
    const tagNodes = full.nodes.filter((n) => n.kind === 'tag');
    const authorNodes = full.nodes.filter((n) => n.kind === 'author');
    const bookmarkNodes = full.nodes.filter((n) => n.kind === 'bookmark');

    expect(bookmarkNodes).toHaveLength(demo.bookmarks.length);
    expect(topicNodes.length).toBeGreaterThanOrEqual(4);
    expect(tagNodes.length).toBeGreaterThanOrEqual(5);
    expect(authorNodes.length).toBeGreaterThanOrEqual(5);
    expect(full.edges.length).toBeGreaterThan(24);

    stepForceLayout(full.nodes, full.edges, { width: 840, height: 560 }, 20);
    for (const node of full.nodes) {
      expect(Number.isFinite(node.x)).toBe(true);
      expect(Number.isFinite(node.y)).toBe(true);
      expect(node.x).toBeGreaterThanOrEqual(28);
      expect(node.x).toBeLessThanOrEqual(812);
    }

    const first = full.nodes[0]!;
    const hit = hitTestGraphNode(full.nodes, first.x, first.y, {
      panX: 0,
      panY: 0,
      zoom: 1,
    });
    expect(hit).not.toBeNull();
  });

  it('filters graph entities, opens bookmark nodes in Reader, and filters feed from topic nodes', async () => {
    const demo = createDemoDataset();
    const snapshot = {
      topics: demo.topics,
      tags: demo.tags,
      collections: demo.collections,
      bookmarks: demo.bookmarks,
      highlights: demo.highlights,
      smartRules: demo.smartRules,
      identityPacks: [],
    };

    const openedBookmarks: Bookmark[] = [];
    const navFilters: WorkspaceNavFilter[] = [];
    const queryFilters: string[] = [];
    let exited = false;

    await act(async () => {
      root.render(
        <KnowledgeGraphView
          snapshot={snapshot}
          onOpenBookmark={(bm) => openedBookmarks.push(bm)}
          onFilterByNav={(nav) => navFilters.push(nav)}
          onFilterByQuery={(q) => queryFilters.push(q)}
          onExitGraph={() => {
            exited = true;
          }}
        />,
      );
    });

    expect(container.querySelector('[data-testid="graph-stats"]')?.textContent).toContain('nodes');

    // Toggle off Bookmarks leaves fewer nodes
    const initialCount = container.querySelectorAll('[data-testid="graph-node-list"] button').length;
    await act(async () => {
      findButtonByText(container, 'Bookmarks').click();
    });
    const withoutBookmarks = container.querySelectorAll(
      '[data-testid="graph-node-list"] button',
    ).length;
    expect(withoutBookmarks).toBeLessThan(initialCount);

    // Toggle Bookmarks back on
    await act(async () => {
      findButtonByText(container, 'Bookmarks').click();
    });

    // Click first topic node -> Filter Feed
    const topicItem = Array.from(
      container.querySelectorAll('[data-testid="graph-node-list"] button'),
    ).find((b) => b.textContent?.includes('topic'));
    expect(topicItem).toBeInstanceOf(HTMLButtonElement);
    await act(async () => {
      (topicItem as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="graph-node-inspector"]')).not.toBeNull();
    await act(async () => {
      findButtonByText(container, 'Filter Feed').click();
    });
    expect(navFilters).toHaveLength(1);
    expect(navFilters[0]?.kind).toBe('topic');

    // Search for a bookmark handle and select a bookmark node -> Open in Reader
    const searchInput = container.querySelector('input[aria-label="Filter graph nodes"]');
    await act(async () => {
      setInputValue(searchInput as HTMLInputElement, 'karpathy');
    });
    const bmItem = Array.from(
      container.querySelectorAll('[data-testid="graph-node-list"] button'),
    ).find((b) => b.textContent?.includes('bookmark'));
    expect(bmItem).toBeInstanceOf(HTMLButtonElement);
    await act(async () => {
      (bmItem as HTMLButtonElement).click();
    });
    await act(async () => {
      findButtonByText(container, 'Open in Reader').click();
    });
    expect(openedBookmarks).toHaveLength(1);

    await act(async () => {
      findButtonByText(container, 'Back to Feed').click();
    });
    expect(exited).toBe(true);
    expect(queryFilters).toHaveLength(0);
  });
});
