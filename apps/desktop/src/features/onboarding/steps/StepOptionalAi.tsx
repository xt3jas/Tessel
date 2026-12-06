import { useEffect, useState } from 'react';
import {
  PROVIDER_DEFAULTS,
  detectLocalOllama,
  type AIProviderId,
} from '@tessel/core';
import { Cpu, KeyRound, ShieldCheck, WifiOff } from 'lucide-react';

import type { OnboardingDraft } from '../types.js';

interface StepOptionalAiProps {
  draft: OnboardingDraft;
  onUpdate: (patch: Partial<OnboardingDraft>) => void;
  skipOllamaProbe?: boolean;
}

interface ProviderOption {
  id: AIProviderId;
  label: string;
  subtitle: string;
}

const PROVIDER_OPTIONS: readonly ProviderOption[] = [
  { id: 'none', label: 'No AI (100% Offline)', subtitle: 'Deterministic rules & FTS5 search' },
  { id: 'ollama', label: 'Local Ollama', subtitle: 'Private on-device models' },
  { id: 'openai', label: 'OpenAI', subtitle: 'gpt-4o-mini + embeddings' },
  { id: 'gemini', label: 'Google Gemini', subtitle: 'gemini-2.5-flash + embeddings' },
  { id: 'anthropic', label: 'Anthropic Claude', subtitle: 'claude-3-5-haiku' },
  { id: 'openrouter', label: 'OpenRouter', subtitle: 'Multi-model gateway' },
];

export function StepOptionalAi({
  draft,
  onUpdate,
  skipOllamaProbe = false,
}: StepOptionalAiProps) {
  const [ollamaStatus, setOllamaStatus] = useState<{
    checked: boolean;
    available: boolean;
    models: string[];
  }>({ checked: skipOllamaProbe, available: false, models: [] });

  useEffect(() => {
    if (skipOllamaProbe) return;
    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);

    void detectLocalOllama(undefined, { signal: controller.signal })
      .then((res) => {
        if (cancelled) return;
        setOllamaStatus({ checked: true, available: res.available, models: res.models });
      })
      .catch(() => {
        if (!cancelled) {
          setOllamaStatus({ checked: true, available: false, models: [] });
        }
      })
      .finally(() => {
        clearTimeout(timer);
      });

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [skipOllamaProbe]);

  const handleSelectProvider = (provider: AIProviderId) => {
    if (provider === 'none') {
      onUpdate({ aiProvider: 'none', aiModel: '', aiApiKey: '' });
      return;
    }
    const defaults = PROVIDER_DEFAULTS[provider];
    const defaultModel =
      provider === 'ollama' && ollamaStatus.models[0]
        ? ollamaStatus.models[0]
        : defaults.chatModel;
    onUpdate({
      aiProvider: provider,
      aiModel: defaultModel,
      autoEmbedOnSync: defaults.supportsEmbeddings,
    });
  };

  const activeDefaults = draft.aiProvider !== 'none' ? PROVIDER_DEFAULTS[draft.aiProvider] : null;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="tessel-heading text-2xl">Optional AI superpowers (BYOK)</h2>
        <p className="mt-1.5 text-sm leading-relaxed" style={{ color: 'var(--tessel-text-secondary)' }}>
          Tessel works completely offline with zero AI keys. Optionally connect local Ollama or your own API key for semantic search, auto-summaries, and the AI Theme Designer.
        </p>
      </div>

      <div
        className="tessel-card flex items-center gap-3"
        style={{ backgroundColor: 'var(--tessel-bg-elevated)' }}
      >
        <ShieldCheck className="h-5 w-5 shrink-0" style={{ color: 'var(--tessel-accent)' }} />
        <p className="text-xs leading-relaxed" style={{ color: 'var(--tessel-text-secondary)' }}>
          Keys are saved strictly inside your operating system Keychain and sent directly from your device to your chosen provider — never to any Tessel server.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3" style={{ gap: 'var(--tessel-grid-gap)' }}>
        {PROVIDER_OPTIONS.map((opt) => {
          const isSelected = draft.aiProvider === opt.id;
          const isOllamaRunning = opt.id === 'ollama' && ollamaStatus.available;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => handleSelectProvider(opt.id)}
              className="tessel-card tessel-pressable text-left cursor-pointer flex flex-col gap-1.5"
              style={{
                borderColor: isSelected ? 'var(--tessel-accent)' : 'var(--tessel-border-color)',
                boxShadow: isSelected
                  ? '0 0 0 1px var(--tessel-accent), var(--tessel-shadow-card)'
                  : 'var(--tessel-shadow-card)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="tessel-heading text-xs" style={{ color: 'var(--tessel-text-primary)' }}>
                  {opt.label}
                </span>
                {opt.id === 'none' ? (
                  <WifiOff className="h-3.5 w-3.5" style={{ color: 'var(--tessel-text-muted)' }} />
                ) : opt.id === 'ollama' ? (
                  <Cpu
                    className={`h-3.5 w-3.5 ${isOllamaRunning ? 'text-emerald-500' : ''}`}
                    style={isOllamaRunning ? undefined : { color: 'var(--tessel-text-muted)' }}
                  />
                ) : (
                  <KeyRound className="h-3.5 w-3.5" style={{ color: 'var(--tessel-accent)' }} />
                )}
              </div>
              <p className="text-[11px]" style={{ color: 'var(--tessel-text-secondary)' }}>
                {isOllamaRunning
                  ? `Running locally (${ollamaStatus.models.length} models)`
                  : opt.subtitle}
              </p>
            </button>
          );
        })}
      </div>

      {activeDefaults && draft.aiProvider !== 'none' ? (
        <div
          className="tessel-card space-y-4"
          style={{ backgroundColor: 'var(--tessel-bg-elevated)' }}
        >
          {activeDefaults.requiresApiKey ? (
            <div className="space-y-1.5">
              <label
                htmlFor="onboarding-ai-api-key"
                className="block text-xs font-medium"
                style={{ color: 'var(--tessel-text-primary)' }}
              >
                {draft.aiProvider.toUpperCase()} API Key (saved directly to OS Keychain)
              </label>
              <input
                id="onboarding-ai-api-key"
                type="password"
                autoComplete="off"
                placeholder={`Paste your ${draft.aiProvider} API key (optional — can add later in Settings)…`}
                value={draft.aiApiKey}
                onChange={(e) => onUpdate({ aiApiKey: e.target.value })}
                className="w-full tessel-control px-3 py-2 text-xs outline-none"
                style={{
                  backgroundColor: 'var(--tessel-bg-card)',
                  color: 'var(--tessel-text-primary)',
                }}
              />
            </div>
          ) : (
            <div className="space-y-1">
              <p className="text-xs font-medium" style={{ color: 'var(--tessel-text-primary)' }}>
                Local Ollama endpoint: <span className="tessel-mono">{activeDefaults.baseUrl}</span>
              </p>
              <p className="text-[11px]" style={{ color: 'var(--tessel-text-secondary)' }}>
                {ollamaStatus.available
                  ? `Detected local models: ${ollamaStatus.models.join(', ') || activeDefaults.chatModel}`
                  : 'Ollama not detected right now — you can still enable it and start `ollama serve` later.'}
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div className="space-y-1.5">
              <label
                htmlFor="onboarding-ai-model"
                className="block text-xs font-medium"
                style={{ color: 'var(--tessel-text-primary)' }}
              >
                Model
              </label>
              <input
                id="onboarding-ai-model"
                type="text"
                value={draft.aiModel}
                placeholder={activeDefaults.chatModel}
                onChange={(e) => onUpdate({ aiModel: e.target.value })}
                className="w-full tessel-control tessel-mono px-3 py-1.5 text-xs outline-none"
                style={{
                  backgroundColor: 'var(--tessel-bg-card)',
                  color: 'var(--tessel-text-primary)',
                }}
              />
            </div>

            <div className="flex flex-col gap-2 pt-3 sm:pt-5">
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.autoClassifyOnSync}
                  onChange={(e) => onUpdate({ autoClassifyOnSync: e.target.checked })}
                />
                <span>Auto-classify new bookmarks on sync</span>
              </label>
              {activeDefaults.supportsEmbeddings ? (
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.autoEmbedOnSync}
                    onChange={(e) => onUpdate({ autoEmbedOnSync: e.target.checked })}
                  />
                  <span>Generate local embeddings for semantic search</span>
                </label>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
