import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ObsidianConfigSchema, createDemoDataset, type ObsidianConfig } from '@tessel/core';

import { createBrowserFallbackBridge } from '../../../bridge/index.js';
import { ObsidianSyncPanel, computeRelativeVaultPath } from '../index.js';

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

describe('ObsidianSyncPanel, Subfolder Templates & One-Click Exports', () => {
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

  it('computes flat, by_topic, and by_month vault-relative paths safely', () => {
    const demo = createDemoDataset();
    const bm = demo.bookmarks[0]!;

    const flat = computeRelativeVaultPath(bm, 'flat', 'AI / Research: Agents');
    expect(flat).toMatch(/\.md$/);
    expect(flat).not.toContain('/');

    const byTopic = computeRelativeVaultPath(bm, 'by_topic', 'AI / Research: Agents');
    expect(byTopic.startsWith('AI Research Agents/')).toBe(true);

    const fallbackTopic = computeRelativeVaultPath(bm, 'by_topic', null);
    expect(fallbackTopic.startsWith('Uncategorized/')).toBe(true);

    const byMonth = computeRelativeVaultPath(bm, 'by_month', 'Anything');
    expect(byMonth.startsWith(`${bm.bookmarkedAt.slice(0, 7)}/`)).toBe(true);
  });

  it('configures vault path, switches templates, mirrors 24 bookmarks, and exports JSON/CSV/Markdown', async () => {
    const baseBridge = createBrowserFallbackBridge({ persist: false });
    const savedExports: Array<{ fileName: string; content: string }> = [];
    const bridge = {
      ...baseBridge,
      saveTextFile: async (defaultFileName: string, content: string) => {
        savedExports.push({ fileName: defaultFileName, content });
        return defaultFileName;
      },
    };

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

    let activeConfig: ObsidianConfig = ObsidianConfigSchema.parse({});
    const renderPanel = async (nextConfig: ObsidianConfig) => {
      activeConfig = nextConfig;
      await act(async () => {
        root.render(
          <ObsidianSyncPanel
            isOpen={true}
            onClose={() => {}}
            bridge={bridge}
            snapshot={snapshot}
            config={activeConfig}
            onUpdateConfig={async (updated) => {
              await renderPanel(updated);
            }}
          />,
        );
      });
    };

    await renderPanel(activeConfig);

    // 1. Enter vault folder and persist config
    const vaultInput = container.querySelector('#obsidian-vault-path-input');
    expect(vaultInput).toBeInstanceOf(HTMLInputElement);
    await act(async () => {
      setInputValue(vaultInput as HTMLInputElement, '/Users/tester/Obsidian/Tessel');
    });
    await act(async () => {
      findButtonByText(container, 'Save Path').click();
    });
    expect(activeConfig.enabled).toBe(true);
    expect(activeConfig.vaultPath).toBe('/Users/tester/Obsidian/Tessel');

    // 2. Switch subfolder template to By Month
    await act(async () => {
      findButtonByText(container, 'By Month').click();
    });
    expect(activeConfig.subfolderMode).toBe('by_month');

    // 3. Mirror all 24 bookmarks twice -> first writes 24, second skips all 24 unchanged
    await act(async () => {
      findButtonByText(container, 'Mirror All Now').click();
    });
    const firstReport = container.querySelector('[data-testid="obsidian-mirror-report"]');
    expect(firstReport?.textContent).toContain('24 written');
    expect(firstReport?.textContent).toContain('0 unchanged');

    await act(async () => {
      findButtonByText(container, 'Mirror All Now').click();
    });
    const secondReport = container.querySelector('[data-testid="obsidian-mirror-report"]');
    expect(secondReport?.textContent).toContain('0 written');
    expect(secondReport?.textContent).toContain('24 unchanged');

    // 4. One-click JSON, CSV, and Markdown exports
    await act(async () => {
      findButtonByText(container, 'Export JSON').click();
    });
    await act(async () => {
      findButtonByText(container, 'Export CSV').click();
    });
    await act(async () => {
      findButtonByText(container, 'Export Markdown').click();
    });

    expect(savedExports).toHaveLength(3);

    const jsonExport = savedExports[0]!;
    expect(jsonExport.fileName).toMatch(/\.json$/);
    const parsedJson = JSON.parse(jsonExport.content) as {
      schemaVersion: number;
      bookmarks: unknown[];
    };
    expect(parsedJson.schemaVersion).toBe(1);
    expect(parsedJson.bookmarks).toHaveLength(demo.bookmarks.length);

    const csvExport = savedExports[1]!;
    expect(csvExport.fileName).toMatch(/\.csv$/);
    const csvLines = csvExport.content.trim().split('\n');
    expect(csvLines.length).toBeGreaterThanOrEqual(demo.bookmarks.length + 1);

    const mdExport = savedExports[2]!;
    expect(mdExport.fileName).toMatch(/\.md$/);
    expect(mdExport.content).toContain('<!-- tessel:user-notes -->');
    expect(mdExport.content).toContain('external_id:');
  });
});
