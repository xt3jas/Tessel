import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AppSettingsSchema,
  createDemoDataset,
  type AppSettings,
  type Bookmark,
  type SmartRule,
  type Tag,
} from '@tessel/core';

import { createBrowserFallbackBridge } from '../../../bridge/index.js';
import { SettingsModal } from '../index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setInputValue(el: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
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

async function waitForStatusText(container: HTMLElement, substring: string): Promise<string> {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const alertEl = container.querySelector('[role="alert"]');
    if (alertEl?.textContent) {
      throw new Error(`Unexpected UI alert: ${alertEl.textContent}`);
    }
    const statusTexts = Array.from(container.querySelectorAll('[role="status"]')).map(
      (el) => el.textContent ?? '',
    );
    const match = statusTexts.find((text) => text.includes(substring));
    if (match) {
      return match;
    }
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 15));
    });
  }
  throw new Error(
    `Timed out waiting for status text containing "${substring}". Current container text: ${container.textContent?.slice(0, 300) ?? ''}`,
  );
}

async function waitForTestId(container: HTMLElement, testId: string): Promise<HTMLElement> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const alertEl = container.querySelector('[role="alert"]');
    if (alertEl?.textContent) {
      throw new Error(`Unexpected UI alert: ${alertEl.textContent}`);
    }
    const found = container.querySelector(`[data-testid="${testId}"]`);
    if (found instanceof HTMLElement) {
      return found;
    }
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  }
  throw new Error(`Timed out waiting for [data-testid="${testId}"]`);
}

describe('SettingsModal: Sync, Smart Rules, Keychain AI & Phase 2 E2EE Sync Preview', () => {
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

  it('configures scheduler, builds & executes Smart Rules, manages Keychain keys, and runs E2EE round-trip', async () => {
    const bridge = createBrowserFallbackBridge({ persist: false });
    const demo = createDemoDataset();
    let snapshot = {
      topics: demo.topics,
      tags: demo.tags,
      collections: demo.collections,
      bookmarks: demo.bookmarks,
      highlights: demo.highlights,
      smartRules: demo.smartRules,
      identityPacks: [],
    };
    let settings: AppSettings = AppSettingsSchema.parse({
      activeIdentityId: 'apple-craft',
      onboardingCompleted: true,
    });

    const syncRenderSettings = () => {
      root.render(
        <SettingsModal
          isOpen={true}
          onClose={() => {}}
          bridge={bridge}
          snapshot={snapshot}
          settings={settings}
          activeIdentityId={settings.activeIdentityId}
          onUpdateSettings={(next) => {
            settings = next;
          }}
          onRuleSaved={(rule: SmartRule) => {
            const exists = snapshot.smartRules.some((r) => r.id === rule.id);
            snapshot = {
              ...snapshot,
              smartRules: exists
                ? snapshot.smartRules.map((r) => (r.id === rule.id ? rule : r))
                : [...snapshot.smartRules, rule],
            };
            syncRenderSettings();
          }}
          onLibraryUpdated={(updatedBookmarks: Bookmark[], newTags: Tag[]) => {
            const map = new Map(updatedBookmarks.map((b) => [b.id, b]));
            snapshot = {
              ...snapshot,
              tags: [...snapshot.tags, ...newTags],
              bookmarks: snapshot.bookmarks.map((b) => map.get(b.id) ?? b),
            };
            syncRenderSettings();
          }}
          onSyncNow={() => {}}
          onOpenObsidianModal={() => {}}
          onReopenOnboarding={() => {}}
        />,
      );
    };

    const renderSettings = async () => {
      await act(async () => {
        syncRenderSettings();
      });
    };

    await renderSettings();

    // 1. Configure Sync Scheduler (Sync & Sources tab)
    const intervalSelect = container.querySelector('#settings-sync-interval') as HTMLSelectElement;
    await act(async () => {
      setSelectValue(intervalSelect, '60');
    });
    await act(async () => {
      findButtonByText(container, 'Save Sync Settings').click();
    });
    const schedulerStatus = await bridge.getSyncSchedulerStatus();
    expect(schedulerStatus.intervalMinutes).toBe(60);

    // 2. Smart Rules builder + live preview + Run Rules on Library
    await act(async () => {
      findButtonByText(container, 'Smart Rules').click();
    });
    expect(container.querySelector('[data-testid="smart-rule-preview-count"]')?.textContent).toContain(
      'Matches',
    );

    const ruleNameInput = container.querySelector('#smart-rule-name') as HTMLInputElement;
    await act(async () => {
      setInputValue(ruleNameInput, 'Pin All Threads Rule');
    });
    const fieldSelect = container.querySelector('select[aria-label="Condition 1 field"]') as HTMLSelectElement;
    const opSelect = container.querySelector('select[aria-label="Condition 1 operator"]') as HTMLSelectElement;
    const valInput = container.querySelector('input[aria-label="Condition 1 value"]') as HTMLInputElement;
    const actionSelect = container.querySelector('select[aria-label="Rule Action Type"]') as HTMLSelectElement;

    await act(async () => {
      setSelectValue(fieldSelect, 'content_type');
      setSelectValue(opSelect, 'equals');
      setInputValue(valInput, 'thread');
      setSelectValue(actionSelect, 'pin');
    });

    await act(async () => {
      findButtonByText(container, 'Save Smart Rule').click();
    });
    await waitForStatusText(container, 'Pin All Threads Rule');

    expect(snapshot.smartRules.some((r) => r.name === 'Pin All Threads Rule')).toBe(true);

    await act(async () => {
      findButtonByText(container, 'Run Rules on Library').click();
    });
    const runStatus = await waitForStatusText(container, 'Applied Smart Rules');
    expect(runStatus).toContain('Applied Smart Rules');

    // 3. Keychain API Key write-only isolation
    await act(async () => {
      findButtonByText(container, 'Local AI & Keychain').click();
    });
    const apiInput = container.querySelector('input[aria-label="API Key Input"]') as HTMLInputElement;
    const fakeSecret = 'sk-proj-settings-secret-999';
    await act(async () => {
      setInputValue(apiInput, fakeSecret);
    });
    await act(async () => {
      findButtonByText(container, 'Save Key').click();
    });
    expect(apiInput.value).toBe('');
    expect(container.textContent).not.toContain(fakeSecret);
    expect(
      container.querySelector('[data-testid="keychain-configured-badges"]')?.textContent,
    ).toContain('openai');

    // 4. Phase 2 E2EE Sync Recovery Key + AES-256-GCM Round-Trip
    await act(async () => {
      findButtonByText(container, 'E2EE Sync (Phase 2)').click();
    });
    await act(async () => {
      findButtonByText(container, 'Generate Recovery Key').click();
    });
    expect(container.querySelector('[data-testid="e2ee-recovery-key"]')?.textContent?.length).toBeGreaterThan(20);

    const passphraseInput = container.querySelector('#e2ee-passphrase-input') as HTMLInputElement;
    await act(async () => {
      setInputValue(passphraseInput, 'tessel-zero-knowledge-passphrase');
    });
    await act(async () => {
      findButtonByText(container, 'Run Local E2EE Round-Trip').click();
    });

    const e2eeResult = await waitForTestId(container, 'e2ee-roundtrip-result');
    expect(e2eeResult.textContent).toContain('AES-256-GCM');
    expect(e2eeResult.textContent).toContain(`Verified ${demo.bookmarks.length} decrypted bookmarks`);
    expect(e2eeResult.textContent).toContain('Ciphertext opaque: yes');
  });
});
