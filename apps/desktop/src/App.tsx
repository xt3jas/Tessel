import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppSettingsSchema, type AppSettings } from '@tessel/core';
import { motion } from 'motion/react';
import { Layers, RotateCcw, Sparkles } from 'lucide-react';

import {
  getTesselBridge,
  type AppInfo,
  type LibrarySnapshot,
  type TesselBridge,
} from './bridge/index.js';
import {
  APP_SETTINGS_KEY,
  ONBOARDING_COMPLETED_KEY,
  OnboardingWizard,
  type OnboardingCompletionResult,
} from './features/onboarding/index.js';
import { IdentityProvider, useIdentity } from './theme/index.js';

interface WorkspaceStageProps {
  bridge: TesselBridge;
  settings: AppSettings | null;
  snapshot: LibrarySnapshot | null;
  onReopenOnboarding: () => void;
}

function WorkspaceHandoffStage({
  bridge,
  settings,
  snapshot,
  onReopenOnboarding,
}: WorkspaceStageProps) {
  const { activeIdentity, allIdentities, selectIdentity } = useIdentity();
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);

  const bookmarks = snapshot?.bookmarks ?? [];
  const topicLookup = useMemo(
    () => new Map((snapshot?.topics ?? []).map((t) => [t.id, t])),
    [snapshot?.topics],
  );

  useEffect(() => {
    let active = true;
    void bridge.getAppInfo().then((info) => {
      if (active) setAppInfo(info);
    });
    return () => {
      active = false;
    };
  }, [bridge]);

  return (
    <div className="tessel-canvas min-h-screen flex flex-col">
      <header className="tessel-sidebar tessel-drag-region border-b px-6 py-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 tessel-no-drag">
          <span
            className="inline-flex h-8 w-8 items-center justify-center tessel-control"
            style={{
              backgroundColor: 'var(--tessel-accent-soft)',
              color: 'var(--tessel-accent)',
            }}
          >
            <Layers className="h-4 w-4" />
          </span>
          <div>
            <h1 className="tessel-heading text-base leading-tight">Tessel</h1>
            <p className="tessel-mono text-xs" style={{ color: 'var(--tessel-text-muted)' }}>
              {bridge.isNativeTauri ? 'Tauri Native' : 'Browser Preview'}
              {appInfo ? ` · v${appInfo.version}` : ''}
              {settings ? ` · ${settings.workspacePreset}` : ''}
            </p>
          </div>
        </div>

        <nav
          aria-label="Visual Identity Switcher"
          className="tessel-no-drag flex flex-wrap items-center gap-2"
        >
          {allIdentities.map((identity) => {
            const isSelected = identity.id === activeIdentity.id;
            return (
              <button
                key={identity.id}
                type="button"
                onClick={() => void selectIdentity(identity.id)}
                className="tessel-pressable tessel-pill px-3.5 py-1.5 text-xs font-medium cursor-pointer"
                style={{
                  backgroundColor: isSelected ? 'var(--tessel-accent)' : 'var(--tessel-bg-card)',
                  color: isSelected ? '#ffffff' : 'var(--tessel-text-secondary)',
                  border: `1px solid ${isSelected ? 'var(--tessel-accent)' : 'var(--tessel-border-color)'}`,
                }}
              >
                {identity.name}
              </button>
            );
          })}
          <button
            type="button"
            onClick={onReopenOnboarding}
            className="tessel-pressable tessel-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium cursor-pointer"
            style={{
              backgroundColor: 'var(--tessel-bg-card)',
              color: 'var(--tessel-text-secondary)',
              border: '1px solid var(--tessel-border-color)',
            }}
          >
            <RotateCcw className="h-3 w-3" />
            Setup Wizard
          </button>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">
        <motion.section
          key={activeIdentity.id}
          initial={{ opacity: 0.72, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-6 flex flex-wrap items-center justify-between gap-3"
        >
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4" style={{ color: 'var(--tessel-accent)' }} />
              <h2 className="tessel-heading text-xl">
                Your Library ({bookmarks.length} bookmarks)
              </h2>
            </div>
            <p className="mt-1 text-sm" style={{ color: 'var(--tessel-text-secondary)' }}>
              {activeIdentity.name} · {activeIdentity.description}
            </p>
          </div>
          <div
            className="tessel-mono text-xs flex flex-wrap gap-2"
            style={{ color: 'var(--tessel-text-muted)' }}
          >
            <span
              className="tessel-pill px-2.5 py-1"
              style={{
                backgroundColor: 'var(--tessel-accent-soft)',
                color: 'var(--tessel-accent)',
              }}
            >
              {activeIdentity.layout.chromeStyle}
            </span>
            <span
              className="tessel-pill px-2.5 py-1"
              style={{ border: '1px solid var(--tessel-border-color)' }}
            >
              {settings?.sync.adapter ?? 'demo'}
            </span>
          </div>
        </motion.section>

        {bookmarks.length === 0 ? (
          <div className="tessel-card text-center py-10 space-y-3">
            <p className="tessel-heading text-base">No bookmarks indexed yet</p>
            <p className="text-xs" style={{ color: 'var(--tessel-text-secondary)' }}>
              Re-open Setup Wizard to connect X, import JSON, or load the 24-bookmark Demo Library.
            </p>
          </div>
        ) : (
          <section
            className="grid grid-cols-1 md:grid-cols-2"
            style={{ gap: 'var(--tessel-grid-gap)' }}
          >
            {bookmarks.slice(0, 8).map((bookmark) => {
              const topic = bookmark.topicId ? topicLookup.get(bookmark.topicId) : undefined;
              return (
                <motion.article
                  key={bookmark.id}
                  layout
                  className="tessel-card tessel-card-interactive flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span
                        className="font-semibold"
                        style={{ color: 'var(--tessel-text-primary)' }}
                      >
                        {bookmark.authorName}{' '}
                        <span
                          className="tessel-mono font-normal"
                          style={{ color: 'var(--tessel-text-muted)' }}
                        >
                          @{bookmark.authorHandle}
                        </span>
                      </span>
                      {topic && activeIdentity.layout.showTopicColors ? (
                        <span
                          className="tessel-pill px-2 py-0.5 text-[11px] font-medium"
                          style={{
                            backgroundColor: `${topic.color}1a`,
                            color: topic.color,
                          }}
                        >
                          {topic.name}
                        </span>
                      ) : null}
                    </div>
                    <p
                      className="mt-2.5 text-sm leading-relaxed"
                      style={{ color: 'var(--tessel-text-secondary)' }}
                    >
                      {bookmark.text}
                    </p>
                  </div>

                  <div
                    className="tessel-mono flex items-center justify-between text-[11px]"
                    style={{ color: 'var(--tessel-text-muted)' }}
                  >
                    <span>{bookmark.contentType}</span>
                    <span>{bookmark.likeCount ?? 0} likes</span>
                  </div>
                </motion.article>
              );
            })}
          </section>
        )}
      </main>
    </div>
  );
}

export interface AppProps {
  bridge?: TesselBridge;
  skipOllamaProbe?: boolean;
  setupStepDelayMs?: number;
}

function AppContent({ bridge, skipOllamaProbe, setupStepDelayMs }: AppProps) {
  const activeBridge = useMemo(() => bridge ?? getTesselBridge(), [bridge]);
  const [hydrated, setHydrated] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(true);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [snapshot, setSnapshot] = useState<LibrarySnapshot | null>(null);

  const loadWorkspaceState = useCallback(async () => {
    const [completedFlag, rawSettings, libSnapshot] = await Promise.all([
      activeBridge.getSetting<boolean>(ONBOARDING_COMPLETED_KEY),
      activeBridge.getSetting<unknown>(APP_SETTINGS_KEY),
      activeBridge.getLibrarySnapshot(),
    ]);

    const parsedSettings = AppSettingsSchema.safeParse(rawSettings);
    if (parsedSettings.success) {
      setSettings(parsedSettings.data);
    }
    setSnapshot(libSnapshot);
    setShowOnboarding(completedFlag !== true);
    setHydrated(true);
  }, [activeBridge]);

  useEffect(() => {
    void loadWorkspaceState();
  }, [loadWorkspaceState]);

  const handleOnboardingComplete = useCallback(
    async (result: OnboardingCompletionResult) => {
      setSettings(result.settings);
      const latestSnapshot = await activeBridge.getLibrarySnapshot();
      setSnapshot(latestSnapshot);
      setShowOnboarding(false);
    },
    [activeBridge],
  );

  if (!hydrated) {
    return (
      <div className="tessel-canvas min-h-screen flex items-center justify-center">
        <p className="tessel-mono text-xs" style={{ color: 'var(--tessel-text-muted)' }}>
          Loading Tessel…
        </p>
      </div>
    );
  }

  if (showOnboarding) {
    return (
      <OnboardingWizard
        bridge={activeBridge}
        onComplete={(res) => void handleOnboardingComplete(res)}
        skipOllamaProbe={skipOllamaProbe}
        setupStepDelayMs={setupStepDelayMs}
      />
    );
  }

  return (
    <WorkspaceHandoffStage
      bridge={activeBridge}
      settings={settings}
      snapshot={snapshot}
      onReopenOnboarding={() => setShowOnboarding(true)}
    />
  );
}

export function App({ bridge, skipOllamaProbe, setupStepDelayMs }: AppProps = {}) {
  return (
    <IdentityProvider bridge={bridge}>
      <AppContent
        bridge={bridge}
        skipOllamaProbe={skipOllamaProbe}
        setupStepDelayMs={setupStepDelayMs}
      />
    </IdentityProvider>
  );
}

export default App;
