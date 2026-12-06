import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDemoDataset, type AppSettings } from '@tessel/core';

import { createBrowserFallbackBridge, type LibrarySnapshot } from '../../../bridge/index.js';
import { IdentityProvider } from '../../../theme/index.js';
import { APP_SETTINGS_KEY } from '../../onboarding/presets.js';
import { WorkspaceView, detectPastedXUrl } from '../index.js';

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
  return { bridge, snapshot };
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

async function waitForSelector(root: HTMLElement, selector: string): Promise<HTMLElement> {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    const el = root.querySelector(selector);
    if (el instanceof HTMLElement) return el;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
  }
  throw new Error(`Timed out waiting for selector: ${selector}`);
}

describe('CommandPalette & Cmd+K Hybrid Search', () => {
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

  it('detects valid X/Twitter status URLs and bare tweet IDs while ignoring normal queries', () => {
    expect(detectPastedXUrl('https://x.com/xt3jas/status/18901234567890?s=20')).toBe(
      'https://x.com/xt3jas/status/18901234567890?s=20',
    );
    expect(detectPastedXUrl('twitter.com/karpathy/status/18909998887776/photo/1')).toBe(
      'twitter.com/karpathy/status/18909998887776/photo/1',
    );
    expect(detectPastedXUrl('vxtwitter.com/kepano/status/18905554443332')).toBe(
      'vxtwitter.com/kepano/status/18905554443332',
    );
    expect(detectPastedXUrl('1890123456789012345')).toBe('1890123456789012345');

    expect(detectPastedXUrl('FTS5 sqlite search')).toBeNull();
    expect(detectPastedXUrl('https://github.com/xt3jas/Tessel')).toBeNull();
    expect(detectPastedXUrl('   ')).toBeNull();
  });

  it('opens on Cmd+K, runs hybrid search, and opens the selected bookmark on Enter', async () => {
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

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }));
    });

    const input = await waitForSelector(
      container,
      '[role="dialog"][aria-label="Command Palette"] input',
    );
    await act(async () => {
      setInputValue(input as HTMLInputElement, 'FTS5');
    });

    const bookmarkResult = await waitForSelector(
      container,
      '[data-palette-item-id^="bm:"]',
    );
    expect(bookmarkResult.textContent).toContain('@simonw');

    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });

    // Command palette closed and bookmark reader dialog opened
    expect(
      container.querySelector('[role="dialog"][aria-label="Command Palette"]'),
    ).toBeNull();
    const previewDialog = container.querySelector('[role="dialog"][aria-label^="Bookmark by"]');
    expect(previewDialog?.textContent).toContain('simonw');
  });

  it('detects and resolves pasted X URLs on demand inside Cmd+K', async () => {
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

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
    });

    const input = (await waitForSelector(
      container,
      '[role="dialog"][aria-label="Command Palette"] input',
    )) as HTMLInputElement;

    await act(async () => {
      setInputValue(input, 'https://x.com/xt3jas/status/18909998887776');
    });

    const pasteItem = await waitForSelector(container, '[data-palette-item-id^="paste:"]');
    expect(pasteItem.textContent).toContain('Fetch & Bookmark X Post');

    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });

    const afterSnapshot = await bridge.getLibrarySnapshot();
    const ingested = afterSnapshot.bookmarks.find((b) => b.externalId === '18909998887776');
    expect(ingested).toBeDefined();
    expect(ingested?.source).toBe('paste_url');
    expect(ingested?.authorHandle).toBe('xt3jas');
  });

  it('switches Visual Identity and Organization Mode cleanly and closes on Escape', async () => {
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

    // Switch identity to Precision via Cmd+K
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }));
    });
    const input1 = (await waitForSelector(
      container,
      '[role="dialog"][aria-label="Command Palette"] input',
    )) as HTMLInputElement;
    await act(async () => {
      setInputValue(input1, 'Precision');
    });
    const precisionItem = await waitForSelector(
      container,
      '[data-palette-item-id="identity:linear-precision"]',
    );
    await act(async () => {
      precisionItem.click();
    });

    expect(document.documentElement.getAttribute('data-tessel-identity')).toBe('linear-precision');
    expect(container.querySelector('[data-chrome-mode]')?.getAttribute('data-chrome-mode')).toBe(
      'linear-precision-rail',
    );

    // Switch organization preset to Reading Queue via Cmd+K
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }));
    });
    const input2 = (await waitForSelector(
      container,
      '[role="dialog"][aria-label="Command Palette"] input',
    )) as HTMLInputElement;
    await act(async () => {
      setInputValue(input2, 'Reading Queue');
    });
    const readingQueueItem = await waitForSelector(
      container,
      '[data-palette-item-id="org:reading-queue"]',
    );
    await act(async () => {
      readingQueueItem.click();
    });

    const saved = await bridge.getSetting<AppSettings>(APP_SETTINGS_KEY);
    expect(saved?.workspacePreset).toBe('reading-queue');
    expect(container.querySelector('h1')?.textContent).toBe('Inbox');

    // Re-open and press Escape -> instant close
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }));
    });
    const input3 = (await waitForSelector(
      container,
      '[role="dialog"][aria-label="Command Palette"] input',
    )) as HTMLInputElement;
    await act(async () => {
      input3.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(
      container.querySelector('[role="dialog"][aria-label="Command Palette"]'),
    ).toBeNull();
  });
});
