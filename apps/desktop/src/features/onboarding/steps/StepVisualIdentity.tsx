import { BUILT_IN_IDENTITIES, type IdentityPack } from '@tessel/core';
import { Check } from 'lucide-react';

import { useIdentity } from '../../../theme/index.js';
import type { OnboardingDraft } from '../types.js';

interface StepVisualIdentityProps {
  draft: OnboardingDraft;
  onUpdate: (patch: Partial<OnboardingDraft>) => void;
}

export function StepVisualIdentity({ draft, onUpdate }: StepVisualIdentityProps) {
  const { previewIdentityPack } = useIdentity();

  const handleChooseIdentity = (pack: IdentityPack) => {
    previewIdentityPack(pack);
    onUpdate({ selectedIdentityId: pack.id });
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="tessel-heading text-2xl">Visual identity</h2>
        <p className="mt-1 text-sm" style={{ color: 'var(--tessel-text-secondary)' }}>
          Click to preview live. Customize further anytime in Theme Studio.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2" style={{ gap: 'var(--tessel-grid-gap)' }}>
        {BUILT_IN_IDENTITIES.map((pack) => {
          const isSelected = draft.selectedIdentityId === pack.id;
          return (
            <button
              key={pack.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => handleChooseIdentity(pack)}
              className="tessel-card tessel-pressable text-left cursor-pointer flex flex-col gap-3"
              style={{
                borderColor: isSelected ? 'var(--tessel-accent)' : 'var(--tessel-border-color)',
                boxShadow: isSelected
                  ? '0 0 0 1px var(--tessel-accent), var(--tessel-shadow-card)'
                  : 'var(--tessel-shadow-card)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span
                    className="h-5 w-5 rounded-full border"
                    style={{
                      backgroundColor: pack.surfaces.canvasBg,
                      borderColor: pack.surfaces.borderColor,
                    }}
                  />
                  <span
                    className="h-5 w-5 rounded-full border"
                    style={{
                      backgroundColor: pack.surfaces.cardBg,
                      borderColor: pack.surfaces.borderColor,
                    }}
                  />
                  <span
                    className="h-5 w-5 rounded-full"
                    style={{ backgroundColor: pack.surfaces.accent }}
                  />
                </div>
                {isSelected ? (
                  <span
                    className="inline-flex h-5 w-5 items-center justify-center rounded-full text-white"
                    style={{ backgroundColor: 'var(--tessel-accent)' }}
                  >
                    <Check className="h-3 w-3" />
                  </span>
                ) : (
                  <span
                    className="tessel-mono text-[10px]"
                    style={{ color: 'var(--tessel-text-muted)' }}
                  >
                    {pack.baseAppearance}
                  </span>
                )}
              </div>

              <div>
                <h3 className="tessel-heading text-sm" style={{ color: 'var(--tessel-text-primary)' }}>
                  {pack.name}
                </h3>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--tessel-text-secondary)' }}>
                  {pack.description}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
