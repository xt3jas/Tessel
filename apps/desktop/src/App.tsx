import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppSettingsSchema, type AppSettings } from '@tessel/core';

import { getTesselBridge, type LibrarySnapshot, type TesselBridge } from './bridge/index.js';
import {
  APP_SETTINGS_KEY,
  ONBOARDING_COMPLETED_KEY,
  OnboardingWizard,
  type OnboardingCompletionResult,
} from './features/onboarding/index.js';
import { WorkspaceView } from './features/workspace/index.js';
import { IdentityProvider } from './theme/index.js';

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
    <WorkspaceView
      bridge={activeBridge}
      settings={settings}
      initialSnapshot={snapshot}
      onUpdateSettings={setSettings}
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
