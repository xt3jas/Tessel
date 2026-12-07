import { useEffect, useState } from 'react';
import {
  AIProviderConfigSchema,
  AppSettingsSchema,
  type AIProviderConfig,
  type AppSettings,
  type Bookmark,
  type SmartRule,
  type Tag,
} from '@tessel/core';
import {
  Bot,
  FileCode2,
  KeyRound,
  Lock,
  RefreshCw,
  Settings,
  X,
  Zap,
} from 'lucide-react';

import type {
  KeychainAiProvider,
  LibrarySnapshot,
  SchedulerStatus,
  SecretsStatus,
  TesselBridge,
} from '../../bridge/index.js';
import { APP_SETTINGS_KEY } from '../onboarding/presets.js';
import { E2eeSyncPreviewTab } from './E2eeSyncPreviewTab.js';
import { SmartRulesTab } from './SmartRulesTab.js';

export type SettingsTabId = 'sync' | 'rules' | 'ai' | 'obsidian' | 'e2ee';

export interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  bridge: TesselBridge;
  snapshot: LibrarySnapshot | null;
  settings: AppSettings | null;
  activeIdentityId: string;
  initialTab?: SettingsTabId;
  onUpdateSettings: (nextSettings: AppSettings) => void;
  onRuleSaved: (rule: SmartRule) => void;
  onLibraryUpdated: (updatedBookmarks: Bookmark[], newTags: Tag[]) => void;
  onSyncNow: () => void;
  onOpenObsidianModal: () => void;
  onReopenOnboarding: () => void;
}

const KEYCHAIN_PROVIDERS: readonly { id: KeychainAiProvider; label: string }[] = [
  { id: 'openai', label: 'OpenAI' },
  { id: 'anthropic', label: 'Anthropic' },
  { id: 'gemini', label: 'Google Gemini' },
  { id: 'openrouter', label: 'OpenRouter' },
  { id: 'ollama', label: 'Ollama (Optional Bearer Token)' },
];

export function SettingsModal({
  isOpen,
  onClose,
  bridge,
  snapshot,
  settings,
  activeIdentityId,
  initialTab = 'sync',
  onUpdateSettings,
  onRuleSaved,
  onLibraryUpdated,
  onSyncNow,
  onOpenObsidianModal,
  onReopenOnboarding,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTabId>(initialTab);
  const [scheduler, setScheduler] = useState<SchedulerStatus | null>(null);
  const [secrets, setSecrets] = useState<SecretsStatus | null>(null);

  const [schedEnabled, setSchedEnabled] = useState(true);
  const [schedInterval, setSchedInterval] = useState(30);
  const [schedAdapter, setSchedAdapter] = useState('auto');

  const [aiDraft, setAiDraft] = useState<AIProviderConfig>(() =>
    settings?.ai ?? AIProviderConfigSchema.parse({}),
  );
  const [keychainProvider, setKeychainProvider] = useState<KeychainAiProvider>('openai');
  const [apiKeyInput, setApiKeyInput] = useState('');

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setAiDraft(settings?.ai ?? AIProviderConfigSchema.parse({}));
  }, [settings?.ai]);

  useEffect(() => {
    if (!isOpen) return;
    setTab(initialTab);
    setStatusMessage(null);
    setErrorMessage(null);

    let active = true;
    void Promise.all([bridge.getSyncSchedulerStatus(), bridge.getSecretsStatus()])
      .then(([schedStatus, secStatus]) => {
        if (!active) return;
        setScheduler(schedStatus);
        setSchedEnabled(schedStatus.enabled);
        setSchedInterval(schedStatus.intervalMinutes);
        setSchedAdapter(schedStatus.adapter);
        setSecrets(secStatus);
      })
      .catch((err) => {
        if (!active) return;
        setErrorMessage(err instanceof Error ? err.message : 'Unable to load desktop settings');
      });

    return () => {
      active = false;
    };
  }, [bridge, initialTab, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSaveScheduler = async () => {
    setErrorMessage(null);
    try {
      const updated = await bridge.configureSyncScheduler({
        enabled: schedEnabled,
        intervalMinutes: schedInterval,
        adapter: schedAdapter,
      });
      setScheduler(updated);
      setStatusMessage(
        updated.enabled
          ? `Background sync saved (${updated.intervalMinutes}m · ${updated.adapter})`
          : 'Background auto-sync paused',
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to configure sync scheduler');
    }
  };

  const handleDisconnectXSession = async () => {
    setErrorMessage(null);
    try {
      const nextSecrets = await bridge.clearXSession();
      setSecrets(nextSecrets);
      setStatusMessage('Cleared X session cookies from OS Keychain');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to clear X session');
    }
  };

  const handleSaveAiConfig = async () => {
    setErrorMessage(null);
    try {
      const parsedAi = AIProviderConfigSchema.parse({
        ...aiDraft,
        enabled: aiDraft.provider !== 'none',
        model: aiDraft.model?.trim() ? aiDraft.model.trim() : undefined,
        baseUrl: aiDraft.baseUrl?.trim() ? aiDraft.baseUrl.trim() : undefined,
      });
      const nextSettings = AppSettingsSchema.parse({
        ...(settings ?? {
          activeIdentityId,
          onboardingCompleted: true,
        }),
        ai: parsedAi,
      });
      await bridge.setSetting(APP_SETTINGS_KEY, nextSettings);
      onUpdateSettings(nextSettings);
      setStatusMessage(`Saved AI provider preferences (${parsedAi.provider})`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Invalid AI configuration');
    }
  };

  const handleSaveApiKey = async () => {
    setErrorMessage(null);
    const trimmed = apiKeyInput.trim();
    if (!trimmed) {
      setErrorMessage('Enter an API key before saving to Keychain.');
      return;
    }
    try {
      const nextSecrets = await bridge.setAiApiKey(keychainProvider, trimmed);
      setSecrets(nextSecrets);
      setApiKeyInput('');
      setStatusMessage(`Stored ${keychainProvider} API key securely in OS Keychain`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to store API key');
    }
  };

  const handleDeleteApiKey = async (provider: KeychainAiProvider) => {
    setErrorMessage(null);
    try {
      const nextSecrets = await bridge.deleteAiApiKey(provider);
      setSecrets(nextSecrets);
      setStatusMessage(`Removed ${provider} API key from OS Keychain`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to remove API key');
    }
  };

  const obsidianCfg = settings?.obsidian;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(10, 12, 16, 0.56)', backdropFilter: 'blur(6px)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="tessel-elevated w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
        style={{
          backgroundColor: 'var(--tessel-bg-elevated)',
          borderRadius: 'var(--tessel-radius-card)',
        }}
      >
        {/* Header */}
        <div
          className="px-5 py-4 border-b flex items-center justify-between gap-3"
          style={{ borderColor: 'var(--tessel-border-color)' }}
        >
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4" style={{ color: 'var(--tessel-accent)' }} />
            <h2 className="tessel-heading text-base">Tessel Settings</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings"
            className="tessel-pressable tessel-control p-1.5 cursor-pointer"
            style={{
              backgroundColor: 'var(--tessel-bg-card)',
              color: 'var(--tessel-text-secondary)',
            }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Settings Sections"
          className="px-5 py-2.5 border-b flex flex-wrap gap-1.5"
          style={{
            borderColor: 'var(--tessel-border-color)',
            backgroundColor: 'var(--tessel-bg-card)',
          }}
        >
          {(
            [
              { id: 'sync', label: 'Sync & Sources', icon: RefreshCw },
              { id: 'rules', label: 'Smart Rules', icon: Zap },
              { id: 'ai', label: 'Local AI & Keychain', icon: Bot },
              { id: 'obsidian', label: 'Obsidian & Exports', icon: FileCode2 },
              { id: 'e2ee', label: 'E2EE Sync (Phase 2)', icon: Lock },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const selected = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => {
                  setTab(item.id);
                  setStatusMessage(null);
                  setErrorMessage(null);
                }}
                className="tessel-pressable tessel-control px-3 py-1.5 text-xs inline-flex items-center gap-1.5 cursor-pointer"
                style={{
                  backgroundColor: selected
                    ? 'var(--tessel-accent-soft)'
                    : 'var(--tessel-bg-canvas)',
                  color: selected ? 'var(--tessel-accent)' : 'var(--tessel-text-secondary)',
                }}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Tab Panel Body */}
        <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-4">
          {tab === 'sync' ? (
            <div className="flex flex-col gap-4">
              <div
                className="tessel-control p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                style={{ backgroundColor: 'var(--tessel-bg-card)' }}
              >
                <span>
                  X Session: <strong>{secrets?.hasXSession ? 'Connected' : 'Not Connected'}</strong> ·
                  Official X API v2:{' '}
                  <strong>{secrets?.hasXApiToken ? 'Connected' : 'Not Connected'}</strong>
                </span>
                <div className="flex items-center gap-2">
                  {secrets?.hasXSession ? (
                    <button
                      type="button"
                      onClick={() => void handleDisconnectXSession()}
                      className="tessel-control px-2.5 py-1 text-[11px] cursor-pointer"
                      style={{
                        backgroundColor: 'var(--tessel-bg-canvas)',
                        color: 'var(--tessel-text-secondary)',
                      }}
                    >
                      Clear X Session
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onReopenOnboarding();
                    }}
                    className="tessel-control px-2.5 py-1 text-[11px] cursor-pointer"
                    style={{
                      backgroundColor: 'var(--tessel-bg-canvas)',
                      color: 'var(--tessel-accent)',
                    }}
                  >
                    Open Setup Wizard
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label
                  className="tessel-control px-3 py-2 flex items-center justify-between gap-2 text-xs cursor-pointer"
                  style={{ backgroundColor: 'var(--tessel-bg-card)' }}
                >
                  <span>Enable background bookmark sync</span>
                  <input
                    type="checkbox"
                    aria-label="Enable background sync"
                    checked={schedEnabled}
                    onChange={(e) => setSchedEnabled(e.target.checked)}
                  />
                </label>

                <div className="flex flex-col gap-1">
                  <label htmlFor="settings-sync-interval" className="text-[11px]" style={{ color: 'var(--tessel-text-secondary)' }}>
                    Sync Interval
                  </label>
                  <select
                    id="settings-sync-interval"
                    aria-label="Sync Interval"
                    value={schedInterval}
                    onChange={(e) => setSchedInterval(Number(e.target.value))}
                    className="tessel-control px-2.5 py-1.5 text-xs outline-none"
                    style={{ backgroundColor: 'var(--tessel-bg-card)', color: 'var(--tessel-text-primary)' }}
                  >
                    <option value={15}>Every 15 minutes</option>
                    <option value={30}>Every 30 minutes</option>
                    <option value={60}>Every 60 minutes</option>
                    <option value={120}>Every 2 hours</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1 sm:col-span-2">
                  <label htmlFor="settings-sync-adapter" className="text-[11px]" style={{ color: 'var(--tessel-text-secondary)' }}>
                    Preferred Source Adapter
                  </label>
                  <select
                    id="settings-sync-adapter"
                    aria-label="Preferred Source Adapter"
                    value={schedAdapter}
                    onChange={(e) => setSchedAdapter(e.target.value)}
                    className="tessel-control px-2.5 py-1.5 text-xs outline-none"
                    style={{ backgroundColor: 'var(--tessel-bg-card)', color: 'var(--tessel-text-primary)' }}
                  >
                    <option value="auto">Auto (X Web Session, fallback X API v2)</option>
                    <option value="x_session">X Logged-In Web Session Only</option>
                    <option value="x_api_v2">Official X API v2 OAuth Only</option>
                    <option value="none">Manual / JSON Import Only</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="tessel-mono text-[11px]" style={{ color: 'var(--tessel-text-muted)' }}>
                  {scheduler?.lastSyncedAt
                    ? `Last synced: ${scheduler.lastSyncedAt}`
                    : 'Not yet background synced'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onSyncNow}
                    className="tessel-pressable tessel-control px-3 py-1.5 text-xs inline-flex items-center gap-1.5 cursor-pointer"
                    style={{ backgroundColor: 'var(--tessel-bg-card)', color: 'var(--tessel-text-primary)' }}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Sync Now
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveScheduler()}
                    className="tessel-pressable tessel-control px-3.5 py-1.5 text-xs font-medium cursor-pointer"
                    style={{ backgroundColor: 'var(--tessel-accent)', color: '#ffffff' }}
                  >
                    Save Sync Settings
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {tab === 'rules' ? (
            <SmartRulesTab
              snapshot={snapshot}
              bridge={bridge}
              onRuleSaved={onRuleSaved}
              onLibraryUpdated={onLibraryUpdated}
            />
          ) : null}

          {tab === 'ai' ? (
            <div className="flex flex-col gap-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label htmlFor="settings-ai-provider" className="text-[11px]" style={{ color: 'var(--tessel-text-secondary)' }}>
                    Active AI Provider
                  </label>
                  <select
                    id="settings-ai-provider"
                    aria-label="Active AI Provider"
                    value={aiDraft.provider}
                    onChange={(e) =>
                      setAiDraft((prev) => ({
                        ...prev,
                        provider: e.target.value as AIProviderConfig['provider'],
                        enabled: e.target.value !== 'none',
                      }))
                    }
                    className="tessel-control px-2.5 py-1.5 text-xs outline-none"
                    style={{ backgroundColor: 'var(--tessel-bg-card)', color: 'var(--tessel-text-primary)' }}
                  >
                    <option value="none">None (Zero-AI Deterministic Mode)</option>
                    <option value="ollama">Local Ollama (Private)</option>
                    <option value="openai">OpenAI (BYOK)</option>
                    <option value="anthropic">Anthropic Claude (BYOK)</option>
                    <option value="gemini">Google Gemini (BYOK)</option>
                    <option value="openrouter">OpenRouter (BYOK)</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="settings-ai-model" className="text-[11px]" style={{ color: 'var(--tessel-text-secondary)' }}>
                    Model Name
                  </label>
                  <input
                    id="settings-ai-model"
                    type="text"
                    aria-label="AI Model Name"
                    placeholder="e.g. llama3.2, gpt-4o-mini, claude-3-5-sonnet"
                    value={aiDraft.model ?? ''}
                    onChange={(e) => setAiDraft((prev) => ({ ...prev, model: e.target.value }))}
                    className="tessel-control px-2.5 py-1.5 text-xs outline-none"
                    style={{ backgroundColor: 'var(--tessel-bg-card)', color: 'var(--tessel-text-primary)' }}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-3 text-xs">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={aiDraft.autoClassifyOnSync}
                      onChange={(e) =>
                        setAiDraft((prev) => ({ ...prev, autoClassifyOnSync: e.target.checked }))
                      }
                    />
                    <span>Auto-classify new bookmarks</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={aiDraft.autoEmbedOnSync}
                      onChange={(e) =>
                        setAiDraft((prev) => ({ ...prev, autoEmbedOnSync: e.target.checked }))
                      }
                    />
                    <span>Auto-embed for semantic search</span>
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSaveAiConfig()}
                  className="tessel-pressable tessel-control px-3.5 py-1.5 text-xs font-medium cursor-pointer"
                  style={{ backgroundColor: 'var(--tessel-accent)', color: '#ffffff' }}
                >
                  Save AI Preferences
                </button>
              </div>

              {/* Write-only Keychain Credential Store */}
              <div
                className="border-t pt-4 flex flex-col gap-3"
                style={{ borderColor: 'var(--tessel-border-color)' }}
              >
                <div className="flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5" style={{ color: 'var(--tessel-accent)' }} />
                  <span className="text-xs font-medium">OS Keychain API Keys (Write-Only)</span>
                </div>
                <p className="text-[11px]" style={{ color: 'var(--tessel-text-muted)' }}>
                  API keys are stored strictly in your OS Keychain and never serialized into SQLite or UI state.
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Keychain Provider"
                    value={keychainProvider}
                    onChange={(e) => setKeychainProvider(e.target.value as KeychainAiProvider)}
                    className="tessel-control px-2.5 py-1.5 text-xs outline-none"
                    style={{ backgroundColor: 'var(--tessel-bg-card)', color: 'var(--tessel-text-primary)' }}
                  >
                    {KEYCHAIN_PROVIDERS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="password"
                    aria-label="API Key Input"
                    placeholder="Paste API key to store…"
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    className="tessel-control flex-1 min-w-44 px-2.5 py-1.5 text-xs outline-none"
                    style={{ backgroundColor: 'var(--tessel-bg-card)', color: 'var(--tessel-text-primary)' }}
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveApiKey()}
                    className="tessel-pressable tessel-control px-3 py-1.5 text-xs font-medium cursor-pointer"
                    style={{ backgroundColor: 'var(--tessel-accent)', color: '#ffffff' }}
                  >
                    Save Key
                  </button>
                </div>

                <div className="flex flex-wrap gap-2" data-testid="keychain-configured-badges">
                  {(secrets?.configuredAiProviders ?? []).length === 0 ? (
                    <span className="tessel-mono text-[11px]" style={{ color: 'var(--tessel-text-muted)' }}>
                      No cloud AI API keys stored in Keychain.
                    </span>
                  ) : (
                    (secrets?.configuredAiProviders ?? []).map((provider) => (
                      <span
                        key={provider}
                        className="tessel-pill px-2.5 py-1 text-[11px] inline-flex items-center gap-2"
                        style={{
                          backgroundColor: 'var(--tessel-bg-card)',
                          color: 'var(--tessel-text-primary)',
                        }}
                      >
                        <span className="tessel-mono">{provider} · Keychain stored</span>
                        <button
                          type="button"
                          aria-label={`Remove ${provider} API key`}
                          onClick={() => void handleDeleteApiKey(provider as KeychainAiProvider)}
                          className="cursor-pointer text-[10px]"
                          style={{ color: '#ef4444' }}
                        >
                          Remove
                        </button>
                      </span>
                    ))
                  )}
                </div>
              </div>
            </div>
          ) : null}

          {tab === 'obsidian' ? (
            <div className="flex flex-col gap-3 text-xs">
              <div
                className="tessel-control p-3.5 flex flex-col gap-2"
                style={{ backgroundColor: 'var(--tessel-bg-card)' }}
              >
                <div>
                  <span style={{ color: 'var(--tessel-text-muted)' }}>Vault Path: </span>
                  <code className="tessel-mono">{obsidianCfg?.vaultPath ?? 'Not configured'}</code>
                </div>
                <div>
                  <span style={{ color: 'var(--tessel-text-muted)' }}>Subfolder Template: </span>
                  <code className="tessel-mono">{obsidianCfg?.subfolderMode ?? 'by_topic'}</code>
                </div>
                <div>
                  <span style={{ color: 'var(--tessel-text-muted)' }}>Auto-mirror on sync: </span>
                  <strong>{obsidianCfg?.autoMirrorOnSync ? 'Enabled' : 'Disabled'}</strong>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenObsidianModal();
                }}
                className="self-start tessel-pressable tessel-control px-3.5 py-2 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                style={{ backgroundColor: 'var(--tessel-accent)', color: '#ffffff' }}
              >
                <FileCode2 className="h-3.5 w-3.5" />
                Open Obsidian Vault &amp; Export Panel
              </button>
            </div>
          ) : null}

          {tab === 'e2ee' ? <E2eeSyncPreviewTab snapshot={snapshot} /> : null}
        </div>

        {(statusMessage || errorMessage) ? (
          <div
            className="px-5 py-2.5 border-t"
            style={{
              borderColor: 'var(--tessel-border-color)',
              backgroundColor: 'var(--tessel-bg-card)',
            }}
          >
            {statusMessage ? (
              <p role="status" className="tessel-mono text-[11px]" style={{ color: 'var(--tessel-accent)' }}>
                {statusMessage}
              </p>
            ) : null}
            {errorMessage ? (
              <p role="alert" className="text-xs" style={{ color: '#ef4444' }}>
                {errorMessage}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
