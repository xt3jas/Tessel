import { Check } from 'lucide-react';
import type { WorkspacePreset } from '@tessel/core';

import { ORGANIZATION_PRESETS } from '../presets.js';
import type { OnboardingDraft } from '../types.js';

interface StepOrganizationModeProps {
  draft: OnboardingDraft;
  onUpdate: (patch: Partial<OnboardingDraft>) => void;
}

function PresetMiniDiagram({ presetId }: { presetId: WorkspacePreset }) {
  if (presetId === 'auto-topics') {
    return (
      <div className="flex h-12 gap-1.5 rounded-md p-1.5" style={{ backgroundColor: 'var(--tessel-bg-canvas)' }}>
        <div className="w-6 rounded-sm" style={{ backgroundColor: 'var(--tessel-accent-soft)' }} />
        <div className="flex-1 grid grid-cols-2 gap-1">
          <div className="rounded-sm border" style={{ borderColor: 'var(--tessel-border-color)', backgroundColor: 'var(--tessel-bg-card)' }} />
          <div className="rounded-sm border" style={{ borderColor: 'var(--tessel-border-color)', backgroundColor: 'var(--tessel-bg-card)' }} />
        </div>
      </div>
    );
  }
  if (presetId === 'visual-brain') {
    return (
      <div className="grid grid-cols-3 gap-1 h-12 rounded-md p-1.5" style={{ backgroundColor: 'var(--tessel-bg-canvas)' }}>
        <div className="rounded-sm" style={{ backgroundColor: 'var(--tessel-accent-soft)' }} />
        <div className="rounded-sm border" style={{ borderColor: 'var(--tessel-border-color)', backgroundColor: 'var(--tessel-bg-card)' }} />
        <div className="rounded-sm" style={{ backgroundColor: 'var(--tessel-accent-soft)' }} />
      </div>
    );
  }
  if (presetId === 'reading-queue') {
    return (
      <div className="flex flex-col justify-between h-12 rounded-md p-1.5" style={{ backgroundColor: 'var(--tessel-bg-canvas)' }}>
        <div className="h-2.5 w-full rounded-sm" style={{ backgroundColor: 'var(--tessel-accent-soft)' }} />
        <div className="h-2.5 w-5/6 rounded-sm border" style={{ borderColor: 'var(--tessel-border-color)', backgroundColor: 'var(--tessel-bg-card)' }} />
        <div className="h-2 w-2/3 rounded-sm border" style={{ borderColor: 'var(--tessel-border-color)', backgroundColor: 'var(--tessel-bg-card)' }} />
      </div>
    );
  }
  // folders-rules
  return (
    <div className="flex h-12 gap-1.5 rounded-md p-1.5" style={{ backgroundColor: 'var(--tessel-bg-canvas)' }}>
      <div className="w-8 flex flex-col gap-1">
        <div className="h-2 rounded-sm" style={{ backgroundColor: 'var(--tessel-accent)' }} />
        <div className="ml-1.5 h-2 rounded-sm" style={{ backgroundColor: 'var(--tessel-accent-soft)' }} />
      </div>
      <div className="flex-1 rounded-sm border" style={{ borderColor: 'var(--tessel-border-color)', backgroundColor: 'var(--tessel-bg-card)' }} />
    </div>
  );
}

export function StepOrganizationMode({ draft, onUpdate }: StepOrganizationModeProps) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="tessel-heading text-2xl">How should your library organize itself?</h2>
        <p className="mt-1.5 text-sm leading-relaxed" style={{ color: 'var(--tessel-text-secondary)' }}>
          All 4 workflows share one unified local database — switching philosophies later never loses bookmarks, tags, or highlights.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2" style={{ gap: 'var(--tessel-grid-gap)' }}>
        {ORGANIZATION_PRESETS.map((preset) => {
          const isSelected = draft.workspacePreset === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onUpdate({ workspacePreset: preset.id })}
              className="tessel-card tessel-pressable text-left cursor-pointer flex flex-col gap-3"
              style={{
                borderColor: isSelected ? 'var(--tessel-accent)' : 'var(--tessel-border-color)',
                boxShadow: isSelected
                  ? '0 0 0 1px var(--tessel-accent), var(--tessel-shadow-card)'
                  : 'var(--tessel-shadow-card)',
              }}
            >
              <PresetMiniDiagram presetId={preset.id} />

              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="tessel-heading text-sm" style={{ color: 'var(--tessel-text-primary)' }}>
                    {preset.title}
                  </h3>
                  <p className="tessel-mono text-[11px] mt-0.5" style={{ color: 'var(--tessel-accent)' }}>
                    {preset.tagline}
                  </p>
                </div>
                {isSelected ? (
                  <span
                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white"
                    style={{ backgroundColor: 'var(--tessel-accent)' }}
                  >
                    <Check className="h-3 w-3" />
                  </span>
                ) : null}
              </div>

              <p className="text-xs leading-relaxed" style={{ color: 'var(--tessel-text-secondary)' }}>
                {preset.description}
              </p>

              <ul className="space-y-1 pt-1 border-t" style={{ borderColor: 'var(--tessel-border-color)' }}>
                {preset.highlights.map((bullet) => (
                  <li
                    key={bullet}
                    className="text-[11px] leading-snug"
                    style={{ color: 'var(--tessel-text-muted)' }}
                  >
                    • {bullet}
                  </li>
                ))}
              </ul>
            </button>
          );
        })}
      </div>
    </div>
  );
}
