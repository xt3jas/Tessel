import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  FileJson,
  KeyRound,
  Lock,
  LogIn,
  Sparkles,
  Upload,
} from 'lucide-react';

import type { TesselBridge } from '../../../bridge/index.js';
import type { OnboardingDraft, OnboardingSourceMode } from '../types.js';

interface StepConnectSourceProps {
  bridge: TesselBridge;
  draft: OnboardingDraft;
  onUpdate: (patch: Partial<OnboardingDraft>) => void;
}

interface SourceCardMeta {
  id: OnboardingSourceMode;
  title: string;
  badge: string;
  description: string;
  icon: typeof LogIn;
}

const SOURCE_OPTIONS: readonly SourceCardMeta[] = [
  {
    id: 'x_session',
    title: '1-Click X Sign-In',
    badge: 'Automatic Sync',
    description:
      'Sign in once inside a native X WebView (supports 2FA & passkeys). Syncs every 30 minutes locally.',
    icon: LogIn,
  },
  {
    id: 'demo',
    title: 'Explore Demo Library',
    badge: '24 Curated Posts',
    description:
      'Jump right in with 24 rich bookmarks, stitched threads, highlights, and Smart Rules — zero login needed.',
    icon: Sparkles,
  },
  {
    id: 'x_api_v2',
    title: 'Official X API v2',
    badge: 'Developer Token',
    description:
      'Connect your own OAuth 2.0 Bearer token using X’s official REST endpoint and PKCE workflow.',
    icon: KeyRound,
  },
  {
    id: 'json_import',
    title: 'JSON / X Archive Import',
    badge: '100% Offline',
    description:
      'Load your X data export (`window.YTD.bookmarks.part0`), Tessel JSON export, or paste exported JSON directly.',
    icon: FileJson,
  },
];

export function StepConnectSource({ bridge, draft, onUpdate }: StepConnectSourceProps) {
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginMessage, setLoginMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    void bridge
      .listen<{ connected?: boolean }>('tessel://x-login-complete', () => {
        if (!active) return;
        setLoginBusy(false);
        setLoginMessage('Signed in! Session cookies captured securely in OS Keychain.');
        onUpdate({ xSessionConnected: true });
      })
      .then((unsub) => {
        if (active) {
          unsubscribe = unsub;
        } else {
          unsub();
        }
      });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [bridge, onUpdate]);

  const handleOpenXLogin = async () => {
    setLoginBusy(true);
    setLoginMessage(null);
    try {
      await bridge.openXLoginWindow();
      const secrets = await bridge.getSecretsStatus();
      if (secrets.hasXSession) {
        onUpdate({ xSessionConnected: true });
        setLoginMessage('X session detected in OS Keychain.');
      }
    } catch (err) {
      setLoginMessage(err instanceof Error ? err.message : 'Unable to open X sign-in window.');
    } finally {
      setLoginBusy(false);
    }
  };

  const handlePickImportFile = async () => {
    const selected = await bridge.pickImportFile('Select X Archive or Bookmarks JSON', [
      { name: 'Bookmarks Data', extensions: ['json', 'js'] },
    ]);
    if (selected) {
      onUpdate({ importFilePath: selected });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="tessel-heading text-2xl">Bring your X bookmarks home</h2>
        <p className="mt-1.5 text-sm leading-relaxed" style={{ color: 'var(--tessel-text-secondary)' }}>
          Pick how Tessel ingests your bookmarks. Everything is indexed locally in SQLite and you can add or switch sources anytime.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2" style={{ gap: 'var(--tessel-grid-gap)' }}>
        {SOURCE_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const isSelected = draft.sourceMode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onUpdate({ sourceMode: opt.id })}
              className="tessel-card tessel-pressable text-left cursor-pointer flex flex-col justify-between gap-3"
              style={{
                borderColor: isSelected ? 'var(--tessel-accent)' : 'var(--tessel-border-color)',
                boxShadow: isSelected
                  ? '0 0 0 1px var(--tessel-accent), var(--tessel-shadow-card)'
                  : 'var(--tessel-shadow-card)',
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <span
                  className="inline-flex h-9 w-9 items-center justify-center tessel-control"
                  style={{
                    backgroundColor: isSelected
                      ? 'var(--tessel-accent)'
                      : 'var(--tessel-accent-soft)',
                    color: isSelected ? '#ffffff' : 'var(--tessel-accent)',
                  }}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span
                  className="tessel-mono tessel-pill px-2.5 py-0.5 text-[11px]"
                  style={{
                    backgroundColor: 'var(--tessel-accent-soft)',
                    color: 'var(--tessel-accent)',
                  }}
                >
                  {opt.badge}
                </span>
              </div>

              <div>
                <h3 className="tessel-heading text-sm" style={{ color: 'var(--tessel-text-primary)' }}>
                  {opt.title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--tessel-text-secondary)' }}>
                  {opt.description}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Contextual configuration panel for chosen source */}
      <div
        className="tessel-card space-y-3"
        style={{ backgroundColor: 'var(--tessel-bg-elevated)' }}
      >
        {draft.sourceMode === 'x_session' ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-medium">
                {draft.xSessionConnected ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    <span>X account connected</span>
                  </>
                ) : (
                  <>
                    <Lock className="h-4 w-4" style={{ color: 'var(--tessel-accent)' }} />
                    <span>Native OS Keychain session capture</span>
                  </>
                )}
              </div>
              <p className="text-xs" style={{ color: 'var(--tessel-text-secondary)' }}>
                {bridge.isNativeTauri
                  ? 'Cookies (`auth_token` & `ct0`) stay strictly in your OS Keychain and never leave your machine.'
                  : 'Running in browser preview: native WebView sign-in unlocks in the desktop Tauri shell. Try Demo Library for instant preview.'}
              </p>
              {loginMessage ? (
                <p className="text-xs font-medium" style={{ color: 'var(--tessel-accent)' }}>
                  {loginMessage}
                </p>
              ) : null}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {bridge.isNativeTauri ? (
                <button
                  type="button"
                  disabled={loginBusy}
                  onClick={() => void handleOpenXLogin()}
                  className="tessel-pressable tessel-control px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                  style={{ backgroundColor: 'var(--tessel-accent)' }}
                >
                  {draft.xSessionConnected
                    ? 'Reconnect X'
                    : loginBusy
                      ? 'Opening Sign-In…'
                      : 'Sign in with X'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onUpdate({ sourceMode: 'demo' })}
                  className="tessel-pressable tessel-control px-3.5 py-2 text-xs font-medium cursor-pointer"
                  style={{
                    backgroundColor: 'var(--tessel-bg-card)',
                    color: 'var(--tessel-text-primary)',
                  }}
                >
                  Use Demo Library instead
                </button>
              )}
            </div>
          </div>
        ) : null}

        {draft.sourceMode === 'demo' ? (
          <div className="flex items-start gap-3">
            <Sparkles className="h-4 w-4 mt-0.5 shrink-0" style={{ color: 'var(--tessel-accent)' }} />
            <p className="text-xs leading-relaxed" style={{ color: 'var(--tessel-text-secondary)' }}>
              Seeds 24 realistic X bookmarks across Dev Tools, Design &amp; UI, AI/ML, and Essays — complete with multi-tweet threads, quoted posts, text highlights, and Smart Rules so you can test search and visual identities right away.
            </p>
          </div>
        ) : null}

        {draft.sourceMode === 'x_api_v2' ? (
          <div className="space-y-2">
            <label
              htmlFor="onboarding-x-api-token"
              className="block text-xs font-medium"
              style={{ color: 'var(--tessel-text-primary)' }}
            >
              OAuth 2.0 User Access Token (stored in OS Keychain)
            </label>
            <input
              id="onboarding-x-api-token"
              type="password"
              autoComplete="off"
              placeholder="Paste X API v2 OAuth 2.0 Bearer access token…"
              value={draft.xApiAccessToken}
              onChange={(e) => onUpdate({ xApiAccessToken: e.target.value })}
              className="w-full tessel-control px-3 py-2 text-xs outline-none"
              style={{
                backgroundColor: 'var(--tessel-bg-card)',
                color: 'var(--tessel-text-primary)',
              }}
            />
          </div>
        ) : null}

        {draft.sourceMode === 'json_import' ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="onboarding-json-import"
                className="text-xs font-medium"
                style={{ color: 'var(--tessel-text-primary)' }}
              >
                Paste JSON, X GraphQL dump, or `window.YTD.bookmarks.part0`
              </label>
              {bridge.isNativeTauri ? (
                <button
                  type="button"
                  onClick={() => void handlePickImportFile()}
                  className="tessel-pressable tessel-control inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium cursor-pointer"
                  style={{
                    backgroundColor: 'var(--tessel-bg-card)',
                    color: 'var(--tessel-text-primary)',
                  }}
                >
                  <Upload className="h-3.5 w-3.5" />
                  {draft.importFilePath ? 'Change File' : 'Choose .json / .js File'}
                </button>
              ) : null}
            </div>
            {draft.importFilePath ? (
              <p className="tessel-mono text-[11px]" style={{ color: 'var(--tessel-accent)' }}>
                Selected file: {draft.importFilePath}
              </p>
            ) : null}
            <textarea
              id="onboarding-json-import"
              rows={3}
              placeholder='window.YTD.bookmarks.part0 = [ { "bookmark": { "tweetId": "..." } } ]'
              value={draft.rawImportJson}
              onChange={(e) => onUpdate({ rawImportJson: e.target.value })}
              className="w-full tessel-control tessel-mono px-3 py-2 text-xs outline-none resize-y"
              style={{
                backgroundColor: 'var(--tessel-bg-card)',
                color: 'var(--tessel-text-primary)',
              }}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
