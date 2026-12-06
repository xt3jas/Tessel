import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  EDITORIAL_GALLERY_IDENTITY,
  LINEAR_PRECISION_IDENTITY,
  createDemoDataset,
  type Bookmark,
  type Highlight,
} from '@tessel/core';

import { createBrowserFallbackBridge } from '../../../bridge/index.js';
import { IdentityProvider } from '../../../theme/index.js';
import { ReaderDrawer } from '../index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  descriptor?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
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

describe('ReaderDrawer, Article Reader Mode, Highlights & MediaLightbox', () => {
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

  it('renders stitched threads, unfurls external links on demand, manages highlights/notes, and opens lightbox', async () => {
    const bridge = createBrowserFallbackBridge({ persist: false });
    const demo = createDemoDataset();
    const baseThread = demo.bookmarks.find((b) => b.threadTweets.length > 0)!;
    const bookmark: Bookmark = {
      ...baseThread,
      links: [
        {
          url: 'https://t.co/anim',
          expandedUrl: 'https://emilkowal.ski/ui/great-animations',
          domain: 'emilkowal.ski',
          title: 'Great Animations Essay',
        },
      ],
      media: [
        {
          id: 'media-1',
          type: 'image',
          url: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200',
          altText: 'Spring motion study',
        },
      ],
    };
    await bridge.upsertBookmark(bookmark);

    const savedHighlights: Highlight[] = [];
    const deletedIds: string[] = [];

    await act(async () => {
      root.render(
        <IdentityProvider bridge={bridge}>
          <ReaderDrawer
            bookmark={bookmark}
            bridge={bridge}
            highlights={savedHighlights}
            topicName="Design & UI"
            onClose={() => {}}
            onTogglePin={() => {}}
            onSetReadState={() => {}}
            onUpsertHighlight={(hl) => {
              savedHighlights.push(hl);
              void bridge.upsertHighlight(hl);
            }}
            onDeleteHighlight={(id) => {
              deletedIds.push(id);
              void bridge.softDeleteHighlight(id);
            }}
          />
        </IdentityProvider>,
      );
    });

    // Slide-over default for apple-craft + stitched thread rendered
    expect(
      container
        .querySelector('[role="dialog"][aria-label^="Bookmark by"]')
        ?.getAttribute('data-reader-presentation'),
    ).toBe('slide-over');
    expect(container.querySelector('[aria-label="Stitched Thread"]')?.textContent).toContain(
      'Springs naturally preserve velocity',
    );

    // Click "Reader Mode" -> unfurls & caches article
    const readerModeBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Reader Mode'),
    )!;
    await act(async () => {
      readerModeBtn.click();
    });
    const unfurledView = await waitForSelector(container, '[data-testid="unfurled-article-view"]');
    expect(unfurledView.textContent).toContain('Great Animations Essay');
    expect(await bridge.getCachedArticle(bookmark.id)).not.toBeNull();

    // Create a highlight + margin note
    const excerptInput = container.querySelector('#highlight-excerpt-input') as HTMLTextAreaElement;
    const noteInput = container.querySelector('#highlight-note-input') as HTMLInputElement;
    await act(async () => {
      setInputValue(excerptInput, 'Springs preserve velocity');
      setInputValue(noteInput, 'Use in Tessel IdentityProvider');
    });
    const saveHlBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Save Highlight'),
    )!;
    await act(async () => {
      saveHlBtn.click();
    });
    expect(savedHighlights.length).toBe(1);
    expect(savedHighlights[0]?.selectedText).toBe('Springs preserve velocity');
    expect(savedHighlights[0]?.note).toBe('Use in Tessel IdentityProvider');
    expect(savedHighlights[0]?.sourceScope).toBe('article');

    // Open Media Lightbox and close via Escape
    const mediaTrigger = container.querySelector(
      'button[aria-label="Open media 1 in lightbox"]',
    ) as HTMLButtonElement;
    await act(async () => {
      mediaTrigger.click();
    });
    expect(container.querySelector('[role="dialog"][aria-label="Media Lightbox"]')).not.toBeNull();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(container.querySelector('[role="dialog"][aria-label="Media Lightbox"]')).toBeNull();
    // Underlying ReaderDrawer remains mounted
    expect(container.querySelector('[role="dialog"][aria-label^="Bookmark by"]')).not.toBeNull();

    expect(deletedIds).toEqual([]);
  });

  it('adapts presentation across centered-modal and split-pane identities and deletes highlights', async () => {
    const bridge = createBrowserFallbackBridge({ persist: false });
    const demo = createDemoDataset();
    const bookmark = demo.bookmarks[0]!;
    const existingHighlight = demo.highlights[0]!;
    const deletedIds: string[] = [];

    await act(async () => {
      root.render(
        <IdentityProvider bridge={bridge} initialIdentityId={EDITORIAL_GALLERY_IDENTITY.id}>
          <ReaderDrawer
            bookmark={bookmark}
            bridge={bridge}
            highlights={[existingHighlight]}
            onClose={() => {}}
            onTogglePin={() => {}}
            onSetReadState={() => {}}
            onUpsertHighlight={() => {}}
            onDeleteHighlight={(id) => deletedIds.push(id)}
          />
        </IdentityProvider>,
      );
    });

    expect(
      container
        .querySelector('[role="dialog"][aria-label^="Bookmark by"]')
        ?.getAttribute('data-reader-presentation'),
    ).toBe('centered-modal');

    const delBtn = container.querySelector('button[aria-label="Delete highlight"]') as HTMLButtonElement;
    await act(async () => {
      delBtn.click();
    });
    expect(deletedIds).toEqual([existingHighlight.id]);

    // Verify Precision maps to split-pane presentation
    await act(async () => {
      root.render(
        <IdentityProvider
          key={LINEAR_PRECISION_IDENTITY.id}
          bridge={bridge}
          initialIdentityId={LINEAR_PRECISION_IDENTITY.id}
        >
          <ReaderDrawer
            bookmark={bookmark}
            bridge={bridge}
            highlights={[]}
            onClose={() => {}}
            onTogglePin={() => {}}
            onSetReadState={() => {}}
            onUpsertHighlight={() => {}}
            onDeleteHighlight={() => {}}
          />
        </IdentityProvider>,
      );
    });
    expect(
      container
        .querySelector('[role="dialog"][aria-label^="Bookmark by"]')
        ?.getAttribute('data-reader-presentation'),
    ).toBe('split-pane');
  });
});
