import { useCallback, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, ArrowRight, Layers } from 'lucide-react';

import { getTesselBridge, type TesselBridge } from '../../bridge/index.js';
import { useIdentity } from '../../theme/index.js';
import { StepConnectSource } from './steps/StepConnectSource.js';
import { StepOptionalAi } from './steps/StepOptionalAi.js';
import { StepOrganizationMode } from './steps/StepOrganizationMode.js';
import { StepSetupProgress } from './steps/StepSetupProgress.js';
import { StepVisualIdentity } from './steps/StepVisualIdentity.js';
import {
  createInitialOnboardingDraft,
  type OnboardingCompletionResult,
  type OnboardingDraft,
  type OnboardingStep,
} from './types.js';

export interface OnboardingWizardProps {
  bridge?: TesselBridge;
  onComplete: (result: OnboardingCompletionResult) => void;
  skipOllamaProbe?: boolean;
  setupStepDelayMs?: number;
}

const STEP_LABELS = ['Source', 'Workflow', 'Identity', 'AI (Optional)'] as const;

export function OnboardingWizard({
  bridge,
  onComplete,
  skipOllamaProbe = false,
  setupStepDelayMs = 240,
}: OnboardingWizardProps) {
  const activeBridge = useMemo(() => bridge ?? getTesselBridge(), [bridge]);
  const { activeIdentity } = useIdentity();

  const [step, setStep] = useState<OnboardingStep>(0);
  const [draft, setDraft] = useState<OnboardingDraft>(() =>
    createInitialOnboardingDraft(activeIdentity.id),
  );

  const handleUpdateDraft = useCallback((patch: Partial<OnboardingDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleBack = () => {
    setStep((prev) => (prev > 0 ? ((prev - 1) as OnboardingStep) : prev));
  };

  const handleContinue = () => {
    setStep((prev) => (prev < 4 ? ((prev + 1) as OnboardingStep) : prev));
  };

  return (
    <div className="tessel-canvas min-h-screen flex flex-col">
      <header className="tessel-sidebar tessel-drag-region border-b px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 tessel-no-drag">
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
            <h1 className="tessel-heading text-sm leading-tight">Welcome to Tessel</h1>
            <p className="tessel-mono text-[11px]" style={{ color: 'var(--tessel-text-muted)' }}>
              Local-first X Bookmarks Setup
            </p>
          </div>
        </div>

        {step < 4 ? (
          <nav aria-label="Onboarding Steps" className="tessel-no-drag flex items-center gap-2">
            {STEP_LABELS.map((label, idx) => {
              const isCurrent = idx === step;
              const isDone = idx < step;
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    if (idx <= step) setStep(idx as OnboardingStep);
                  }}
                  disabled={idx > step}
                  className="tessel-pill px-2.5 py-1 text-[11px] font-medium transition-colors"
                  style={{
                    backgroundColor: isCurrent
                      ? 'var(--tessel-accent)'
                      : isDone
                        ? 'var(--tessel-accent-soft)'
                        : 'transparent',
                    color: isCurrent
                      ? '#ffffff'
                      : isDone
                        ? 'var(--tessel-accent)'
                        : 'var(--tessel-text-muted)',
                    cursor: idx <= step ? 'pointer' : 'default',
                  }}
                >
                  {idx + 1}. {label}
                </button>
              );
            })}
          </nav>
        ) : null}
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-8">
        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
          >
            {step === 0 ? (
              <StepConnectSource
                bridge={activeBridge}
                draft={draft}
                onUpdate={handleUpdateDraft}
              />
            ) : null}
            {step === 1 ? (
              <StepOrganizationMode draft={draft} onUpdate={handleUpdateDraft} />
            ) : null}
            {step === 2 ? (
              <StepVisualIdentity draft={draft} onUpdate={handleUpdateDraft} />
            ) : null}
            {step === 3 ? (
              <StepOptionalAi
                draft={draft}
                onUpdate={handleUpdateDraft}
                skipOllamaProbe={skipOllamaProbe}
              />
            ) : null}
            {step === 4 ? (
              <StepSetupProgress
                bridge={activeBridge}
                draft={draft}
                stepDelayMs={setupStepDelayMs}
                onComplete={onComplete}
                onBack={() => setStep(3)}
              />
            ) : null}
          </motion.div>
        </AnimatePresence>
      </main>

      {step < 4 ? (
        <footer className="tessel-sidebar border-t px-6 py-4">
          <div className="mx-auto flex max-w-4xl items-center justify-between gap-4">
            <button
              type="button"
              onClick={handleBack}
              disabled={step === 0}
              className="tessel-pressable tessel-control inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium cursor-pointer disabled:opacity-40 disabled:cursor-default"
              style={{
                backgroundColor: 'var(--tessel-bg-card)',
                color: 'var(--tessel-text-primary)',
              }}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </button>

            <button
              type="button"
              onClick={handleContinue}
              className="tessel-pressable tessel-control inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              style={{ backgroundColor: 'var(--tessel-accent)' }}
            >
              {step === 3 ? 'Finish & Set Up Tessel' : 'Continue'}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </footer>
      ) : null}
    </div>
  );
}
