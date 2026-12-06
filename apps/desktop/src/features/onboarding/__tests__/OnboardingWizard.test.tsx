import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createBrowserFallbackBridge } from '../../../bridge/index.js';
import { IdentityProvider } from '../../../theme/index.js';
import {
  APP_SETTINGS_KEY,
  ONBOARDING_COMPLETED_KEY,
  OnboardingWizard,
  createInitialOnboardingDraft,
  persistOnboardingSetup,
  type OnboardingCompletionResult,
} from '../index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function findButtonByText(root: HTMLElement, text: string): HTMLButtonElement {
  const buttons = Array.from(root.querySelectorAll('button'));
  const match = buttons.find((btn) => btn.textContent?.includes(text));
  if (!match) {
    throw new Error(`Button containing "${text}" not found. Buttons: ${buttons.map((b) => b.textContent).join(' | ')}`);
  }
  return match;
}

async function waitForButton(root: HTMLElement, text: string): Promise<HTMLButtonElement> {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    const match = Array.from(root.querySelectorAll('button')).find((b) =>
      b.textContent?.includes(text),
    );
    if (match) return match;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 25));
    });
  }
  return findButtonByText(root, text);
}

describe('OnboardingWizard', () => {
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

  it('walks through all 5 steps, live-morphs UI identity, seeds demo data, and isolates API keys', async () => {
    const bridge = createBrowserFallbackBridge({ persist: false });
    const results: OnboardingCompletionResult[] = [];

    await act(async () => {
      root.render(
        <IdentityProvider bridge={bridge}>
          <OnboardingWizard
            bridge={bridge}
            skipOllamaProbe
            setupStepDelayMs={0}
            onComplete={(res) => {
              results.push(res);
            }}
          />
        </IdentityProvider>,
      );
    });

    // Step 1: Select Explore Demo Library and Continue
    await act(async () => {
      findButtonByText(container, 'Explore Demo Library').click();
    });
    await act(async () => {
      findButtonByText(container, 'Continue').click();
    });

    // Step 2: Select Reading Queue & Triage and Continue
    const readingQueueBtn = await waitForButton(container, 'Reading Queue & Triage');
    await act(async () => {
      readingQueueBtn.click();
    });
    await act(async () => {
      findButtonByText(container, 'Continue').click();
    });

    // Step 3: Select Precision -> verifies live morph on documentElement immediately
    const precisionBtn = await waitForButton(container, 'Precision');
    await act(async () => {
      precisionBtn.click();
    });
    expect(document.documentElement.getAttribute('data-tessel-identity')).toBe('linear-precision');

    await act(async () => {
      findButtonByText(container, 'Continue').click();
    });

    // Step 4: Select OpenAI, enter secret key, and click Finish & Set Up Tessel
    const openAiBtn = await waitForButton(container, 'OpenAI');
    await act(async () => {
      openAiBtn.click();
    });

    const apiKeyInput = container.querySelector('#onboarding-ai-api-key') as HTMLInputElement | null;
    expect(apiKeyInput).not.toBeNull();
    if (!apiKeyInput) return;

    await act(async () => {
      setInputValue(apiKeyInput, 'sk-onboarding-secret');
    });

    await act(async () => {
      findButtonByText(container, 'Finish & Set Up Tessel').click();
    });

    // Wait for Step 5 setup completion callback
    const deadline = Date.now() + 2500;
    while (results.length === 0 && Date.now() < deadline) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 25));
      });
    }

    const completed = results[0];
    expect(completed).toBeDefined();
    if (!completed) return;
    expect(completed.bookmarksCount).toBe(24);
    expect(completed.settings.workspacePreset).toBe('reading-queue');
    expect(completed.settings.activeIdentityId).toBe('linear-precision');
    expect(completed.settings.ai.provider).toBe('openai');

    const snapshot = await bridge.getLibrarySnapshot();
    expect(snapshot.bookmarks.length).toBe(24);

    const secrets = await bridge.getSecretsStatus();
    expect(secrets.configuredAiProviders).toEqual(['openai']);

    const savedSettingsRaw = JSON.stringify(await bridge.getSetting(APP_SETTINGS_KEY));
    expect(savedSettingsRaw).not.toContain('sk-onboarding-secret');
    expect(await bridge.getSetting<boolean>(ONBOARDING_COMPLETED_KEY)).toBe(true);
  });

  it('supports JSON / X Archive import setup cleanly with zero AI keys', async () => {
    const bridge = createBrowserFallbackBridge({ persist: false });
    const selectedIds: string[] = [];

    const draft = createInitialOnboardingDraft('editorial-gallery');
    draft.sourceMode = 'json_import';
    draft.rawImportJson = `window.YTD.bookmarks.part0 = [
      { "bookmark": { "tweetId": "1990001112223" } },
      { "bookmark": { "tweetId": "1990001112224" } }
    ];`;
    draft.workspacePreset = 'visual-brain';
    draft.aiProvider = 'none';

    const result = await persistOnboardingSetup({
      bridge,
      draft,
      stepDelayMs: 0,
      selectIdentity: async (id) => {
        selectedIds.push(id);
      },
    });

    expect(result.bookmarksCount).toBe(2);
    expect(result.settings.ai.enabled).toBe(false);
    expect(result.settings.workspacePreset).toBe('visual-brain');
    expect(selectedIds).toEqual(['editorial-gallery']);

    const secrets = await bridge.getSecretsStatus();
    expect(secrets.configuredAiProviders).toEqual([]);
    expect(await bridge.getSetting<boolean>(ONBOARDING_COMPLETED_KEY)).toBe(true);
  });
});
