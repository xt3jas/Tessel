import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, Loader2, Sparkles } from 'lucide-react';

import type { TesselBridge } from '../../../bridge/index.js';
import { useIdentity } from '../../../theme/index.js';
import { persistOnboardingSetup } from '../setupRunner.js';
import type { OnboardingCompletionResult, OnboardingDraft, SetupStageId } from '../types.js';

interface StepSetupProgressProps {
  bridge: TesselBridge;
  draft: OnboardingDraft;
  stepDelayMs?: number;
  onComplete: (result: OnboardingCompletionResult) => void;
  onBack: () => void;
}

const STAGE_ORDER: readonly { id: SetupStageId; label: string }[] = [
  { id: 'library', label: 'Initializing local SQLite & FTS5 index' },
  { id: 'ingest', label: 'Connecting bookmark source & Smart Rules' },
  { id: 'preferences', label: 'Securing Keychain & applying Visual Identity' },
  { id: 'complete', label: 'Finalizing workspace' },
];

export function StepSetupProgress({
  bridge,
  draft,
  stepDelayMs = 240,
  onComplete,
  onBack,
}: StepSetupProgressProps) {
  const { selectIdentity } = useIdentity();
  const [currentStage, setCurrentStage] = useState<SetupStageId>('library');
  const [statusMessage, setStatusMessage] = useState('Setting up Tessel for you…');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const startedRef = useRef(false);

  const runSetup = useCallback(async () => {
    setErrorMessage(null);
    setCurrentStage('library');
    setStatusMessage('Preparing your local SQLite workspace…');

    try {
      const result = await persistOnboardingSetup({
        bridge,
        draft,
        selectIdentity,
        stepDelayMs,
        onStage: (stage, detail) => {
          setCurrentStage(stage);
          setStatusMessage(detail);
        },
      });
      onComplete(result);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Setup encountered an unexpected error.');
    }
  }, [bridge, draft, onComplete, selectIdentity, stepDelayMs]);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void runSetup();
  }, [runSetup]);

  const activeIdx = STAGE_ORDER.findIndex((s) => s.id === currentStage);

  return (
    <div className="mx-auto max-w-md py-10 text-center space-y-6">
      <motion.div
        initial={{ opacity: 0.7, scale: 0.94 }}
        animate={{ opacity: 1, scale: 1 }}
        className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-2xl"
        style={{
          backgroundColor: 'var(--tessel-accent-soft)',
          color: 'var(--tessel-accent)',
        }}
      >
        <Sparkles className="h-7 w-7" />
      </motion.div>

      <div>
        <h2 className="tessel-heading text-2xl">Setting up Tessel for you…</h2>
        <p className="mt-1.5 text-sm" style={{ color: 'var(--tessel-text-secondary)' }}>
          {statusMessage}
        </p>
      </div>

      <div className="tessel-card text-left space-y-3">
        {STAGE_ORDER.map((stage, idx) => {
          const isDone = currentStage === 'complete' || idx < activeIdx;
          const isActive = idx === activeIdx && currentStage !== 'complete' && !errorMessage;
          return (
            <div key={stage.id} className="flex items-center gap-3 text-xs">
              {isDone ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
              ) : isActive ? (
                <Loader2
                  className="h-4 w-4 shrink-0 animate-spin"
                  style={{ color: 'var(--tessel-accent)' }}
                />
              ) : (
                <span
                  className="h-4 w-4 shrink-0 rounded-full border"
                  style={{ borderColor: 'var(--tessel-border-color)' }}
                />
              )}
              <span
                style={{
                  color: isDone || isActive ? 'var(--tessel-text-primary)' : 'var(--tessel-text-muted)',
                  fontWeight: isActive ? 500 : 400,
                }}
              >
                {stage.label}
              </span>
            </div>
          );
        })}
      </div>

      {errorMessage ? (
        <div
          className="tessel-card text-left space-y-3"
          style={{ borderColor: '#ef4444' }}
        >
          <p className="text-xs text-red-500">{errorMessage}</p>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onBack}
              className="tessel-pressable tessel-control px-3 py-1.5 text-xs cursor-pointer"
              style={{
                backgroundColor: 'var(--tessel-bg-card)',
                color: 'var(--tessel-text-primary)',
              }}
            >
              Back
            </button>
            <button
              type="button"
              onClick={() => void runSetup()}
              className="tessel-pressable tessel-control px-3.5 py-1.5 text-xs font-medium text-white cursor-pointer"
              style={{ backgroundColor: 'var(--tessel-accent)' }}
            >
              Retry Setup
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
