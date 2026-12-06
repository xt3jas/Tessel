import { BUILT_IN_IDENTITIES, type IdentityPack } from '@tessel/core';
import { motion } from 'motion/react';
import { Check, Palette } from 'lucide-react';

import { useIdentity } from '../../../theme/index.js';
import type { OnboardingDraft } from '../types.js';

interface StepVisualIdentityProps {
  draft: OnboardingDraft;
  onUpdate: (patch: Partial<OnboardingDraft>) => void;
}

export function StepVisualIdentity({ draft, onUpdate }: StepVisualIdentityProps) {
  const { activeIdentity, previewIdentityPack } = useIdentity();

  const handleChooseIdentity = (pack: IdentityPack) => {
    previewIdentityPack(pack);
    onUpdate({ selectedIdentityId: pack.id });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="tessel-heading text-2xl">Choose your visual identity</h2>
          <p className="mt-1.5 text-sm leading-relaxed" style={{ color: 'var(--tessel-text-secondary)' }}>
            Click any identity to morph Tessel live — changing surfaces, typography, geometry, chrome, and motion physics together.
          </p>
        </div>
        <span
          className="tessel-mono tessel-pill inline-flex items-center gap-1.5 px-3 py-1 text-[11px]"
          style={{
            backgroundColor: 'var(--tessel-accent-soft)',
            color: 'var(--tessel-accent)',
          }}
        >
          <Palette className="h-3.5 w-3.5" />
          Live Preview: {activeIdentity.name}
        </span>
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
                <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--tessel-text-secondary)' }}>
                  {pack.description}
                </p>
              </div>

              <div className="tessel-mono flex flex-wrap gap-1.5 text-[10px]" style={{ color: 'var(--tessel-text-muted)' }}>
                <span className="tessel-pill px-2 py-0.5" style={{ backgroundColor: 'var(--tessel-accent-soft)', color: 'var(--tessel-accent)' }}>
                  {pack.layout.defaultFeedView}
                </span>
                <span className="tessel-pill px-2 py-0.5" style={{ border: '1px solid var(--tessel-border-color)' }}>
                  {pack.typography.headingFont}
                </span>
                <span className="tessel-pill px-2 py-0.5" style={{ border: '1px solid var(--tessel-border-color)' }}>
                  {pack.motion.preset}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Live preview cards proving real-time CSS variable & typography morph */}
      <div className="space-y-2">
        <p className="tessel-mono text-[11px]" style={{ color: 'var(--tessel-text-muted)' }}>
          Live surface &amp; card anatomy preview
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2" style={{ gap: 'var(--tessel-grid-gap)' }}>
          <motion.div layout className="tessel-card tessel-card-interactive space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="tessel-heading">Rauno Freiberg</span>
              <span className="tessel-pill px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--tessel-accent-soft)', color: 'var(--tessel-accent)' }}>
                Design &amp; UI
              </span>
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--tessel-text-secondary)' }}>
              Tactile craft comes from pairing intentional typography with restrained surfaces and snappy micro-interactions.
            </p>
          </motion.div>
          <motion.div layout className="tessel-card tessel-card-interactive space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="tessel-heading">Ink &amp; Switch</span>
              <span className="tessel-mono text-[10px]" style={{ color: 'var(--tessel-text-muted)' }}>
                article · 4 min
              </span>
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--tessel-text-secondary)' }}>
              Local-first software keeps your data fast, readable offline, and yours forever — customize freely in Theme Studio later.
            </p>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
