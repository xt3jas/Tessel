import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AIProviderConfigSchema,
  APPLE_CRAFT_IDENTITY,
  ARC_SPACES_IDENTITY,
  serializeIdentityPack,
  type IdentityPack,
} from '@tessel/core';

import { createBrowserFallbackBridge } from '../../../bridge/index.js';
import { IdentityProvider } from '../../../theme/index.js';
import {
  prepareCustomPackForSave,
  runThemeDesignerPrompt,
  synthesizeLocalThemePatch,
  ThemeStudioModal,
} from '../index.js';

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

function setSelectValue(el: HTMLSelectElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  descriptor?.set?.call(el, value);
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function findButtonByText(container: HTMLElement, text: string): HTMLButtonElement {
  const buttons = Array.from(container.querySelectorAll('button'));
  const match = buttons.find((b) => b.textContent?.includes(text));
  if (!(match instanceof HTMLButtonElement)) {
    throw new Error(`Button containing "${text}" not found`);
  }
  return match;
}

describe('ThemeStudioModal, AI Theme Designer & IdentityPack Import/Export', () => {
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

  it('synthesizes 5D patches locally and uses Ollama provider when available with safe fallback', async () => {
    const editorial = synthesizeLocalThemePatch(
      APPLE_CRAFT_IDENTITY,
      'Warm sepia paper editorial gallery with Newsreader serif and airy spacing',
    );
    expect(editorial.previewPack.baseAppearance).toBe('light');
    expect(editorial.previewPack.typography.headingFont).toBe('newsreader');
    expect(editorial.previewPack.geometry.density).toBe('airy');
    expect(editorial.previewPack.layout.chromeStyle).toBe('floating-minimal-pill');

    const linearDark = synthesizeLocalThemePatch(
      APPLE_CRAFT_IDENTITY,
      'Pitch black OLED dark Linear precision rail, sharp corners, reduced motion',
    );
    expect(linearDark.previewPack.baseAppearance).toBe('dark');
    expect(linearDark.previewPack.layout.chromeStyle).toBe('linear-precision-rail');
    expect(linearDark.previewPack.geometry.radiusCardPx).toBe(4);
    expect(linearDark.previewPack.motion.preset).toBe('reduced');

    const ollamaConfig = AIProviderConfigSchema.parse({
      enabled: true,
      provider: 'ollama',
      model: 'llama3.2',
    });

    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          message: {
            content: JSON.stringify({
              reasoning: 'Applied midnight cobalt obsidian styling.',
              patch: {
                baseAppearance: 'dark',
                surfaces: { accent: '#38bdf8' },
              },
            }),
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );

    const providerResult = await runThemeDesignerPrompt(
      APPLE_CRAFT_IDENTITY,
      'Midnight cobalt',
      ollamaConfig,
      { fetchImpl: mockFetch },
    );
    expect(providerResult.source).toBe('ai-provider');
    expect(providerResult.previewPack.surfaces.accent).toBe('#38bdf8');

    const failingFetch: typeof fetch = async () => {
      throw new Error('Ollama daemon offline');
    };
    const fallbackResult = await runThemeDesignerPrompt(
      APPLE_CRAFT_IDENTITY,
      'Emerald dark Linear',
      ollamaConfig,
      { fetchImpl: failingFetch },
    );
    expect(fallbackResult.source).toBe('local-heuristic');
    expect(fallbackResult.previewPack.baseAppearance).toBe('dark');
    expect(fallbackResult.previewPack.surfaces.accent).toBe('#059669');
  });

  it('previews live 5D edits, supports AI Designer + Undo, validates CSS, imports/exports packs, discards, and saves custom identity', async () => {
    const baseBridge = createBrowserFallbackBridge({ persist: false });
    const exportedFiles: Array<{ fileName: string; content: string }> = [];
    const savedPacks: IdentityPack[] = [];
    const importedSample: IdentityPack = {
      ...ARC_SPACES_IDENTITY,
      id: 'aurora-import',
      name: 'Aurora Import Pack',
      surfaces: {
        ...ARC_SPACES_IDENTITY.surfaces,
        accent: '#ec4899',
      },
    };

    const bridge = {
      ...baseBridge,
      saveTextFile: async (fileName: string, content: string) => {
        exportedFiles.push({ fileName, content });
        return fileName;
      },
      openTextFile: async () => ({
        fileName: 'aurora-import.tessel-theme.json',
        content: serializeIdentityPack(importedSample),
      }),
      saveIdentityPack: async (id: string, packJson: IdentityPack, updatedAt?: string) => {
        savedPacks.push(packJson);
        return baseBridge.saveIdentityPack(id, packJson, updatedAt);
      },
    };

    let open = true;
    const savedCallbacks: IdentityPack[] = [];

    const renderStudio = async (isOpen = open) => {
      open = isOpen;
      await act(async () => {
        root.render(
          <IdentityProvider bridge={bridge}>
            <ThemeStudioModal
              isOpen={isOpen}
              onClose={() => {
                void renderStudio(false);
              }}
              bridge={bridge}
              onIdentitySaved={(pack) => {
                savedCallbacks.push(pack);
              }}
            />
          </IdentityProvider>,
        );
      });
    };

    await renderStudio(true);
    expect(document.documentElement.getAttribute('data-tessel-identity')).toBe('apple-craft');

    // 1. Live 5D control change morphs document CSS vars immediately
    const chromeSelect = container.querySelector('#layout-chrome-style') as HTMLSelectElement;
    await act(async () => {
      setSelectValue(chromeSelect, 'linear-precision-rail');
    });
    expect(document.documentElement.getAttribute('data-tessel-chrome')).toBe(
      'linear-precision-rail',
    );

    // 2. Embedded AI Theme Designer prompt morphs live & Undo restores prior state
    const promptInput = container.querySelector(
      'input[aria-label="AI Theme Designer prompt"]',
    ) as HTMLInputElement;
    await act(async () => {
      setInputValue(promptInput, 'Warm sepia editorial gallery with Newsreader serif');
    });
    await act(async () => {
      findButtonByText(container, 'Generate').click();
    });
    expect(document.documentElement.getAttribute('data-tessel-chrome')).toBe(
      'floating-minimal-pill',
    );
    expect(container.querySelector('[data-testid="ai-designer-feedback"]')?.textContent).toContain(
      'Newsreader',
    );

    await act(async () => {
      findButtonByText(container, 'Undo').click();
    });
    expect(document.documentElement.getAttribute('data-tessel-chrome')).toBe(
      'linear-precision-rail',
    );

    // 3. Raw CSS editor blocks unsafe @import directives cleanly
    await act(async () => {
      findButtonByText(container, 'JSON & CSS').click();
    });
    const cssEditor = container.querySelector('#theme-custom-css-editor') as HTMLTextAreaElement;
    await act(async () => {
      setInputValue(cssEditor, "@import url('https://evil.example/hack.css');");
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('@import');

    // 4. Import & Export .tessel-theme.json packs
    await act(async () => {
      findButtonByText(container, 'Import Pack').click();
    });
    expect(document.documentElement.style.getPropertyValue('--tessel-accent')).toBe('#ec4899');

    await act(async () => {
      findButtonByText(container, 'Export Pack').click();
    });
    expect(exportedFiles).toHaveLength(1);
    expect(exportedFiles[0]?.fileName).toBe('aurora-import-pack.tessel-theme.json');
    expect(JSON.parse(exportedFiles[0]!.content).name).toBe('Aurora Import Pack');

    // 5. Discard rolls back all un-saved preview changes to committed Apple Craft
    await act(async () => {
      findButtonByText(container, 'Discard').click();
    });
    expect(document.documentElement.getAttribute('data-tessel-identity')).toBe('apple-craft');
    expect(document.documentElement.getAttribute('data-tessel-chrome')).toBe(
      'macos-vibrant-rail',
    );

    // 6. Re-open, edit name + chrome, and Save & Apply minting a custom ID without mutating built-in IDs
    expect(prepareCustomPackForSave(APPLE_CRAFT_IDENTITY).id).toBe('craft-native');
    expect(
      prepareCustomPackForSave({ ...APPLE_CRAFT_IDENTITY, name: 'apple-craft' }).id,
    ).toBe('apple-craft-custom');
    await renderStudio(true);
    const nameInput = container.querySelector('#theme-pack-name-input') as HTMLInputElement;
    await act(async () => {
      setInputValue(nameInput, 'Midnight Reading');
    });
    await act(async () => {
      findButtonByText(container, 'Save & Apply').click();
    });

    expect(savedPacks).toHaveLength(1);
    expect(savedPacks[0]?.id).toBe('midnight-reading');
    expect(savedCallbacks[0]?.id).toBe('midnight-reading');
    expect(document.documentElement.getAttribute('data-tessel-identity')).toBe('midnight-reading');
  });
});
