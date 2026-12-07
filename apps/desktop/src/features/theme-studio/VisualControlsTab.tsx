import { useEffect, useState } from 'react';
import { CssColorSchema, type IdentityPack } from '@tessel/core';

export interface VisualControlsTabProps {
  pack: IdentityPack;
  onChange: (nextPack: IdentityPack) => void;
}

function toPickerHex(cssColor: string): string {
  const trimmed = cssColor.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  if (/^#[0-9a-fA-F]{8}$/.test(trimmed)) return trimmed.slice(0, 7);
  const rgbMatch = trimmed.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i);
  if (rgbMatch) {
    const toHex = (raw: string | undefined) =>
      Math.max(0, Math.min(255, Number(raw ?? 0)))
        .toString(16)
        .padStart(2, '0');
    return `#${toHex(rgbMatch[1])}${toHex(rgbMatch[2])}${toHex(rgbMatch[3])}`;
  }
  return '#3b82f6';
}

function ColorField({
  id,
  label,
  value,
  onCommit,
}: {
  id: string;
  label: string;
  value: string;
  onCommit: (nextColor: string) => void;
}) {
  const [text, setText] = useState(value);
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    setText(value);
    setInvalid(false);
  }, [value]);

  return (
    <div className="flex flex-col gap-1">
      <label
        htmlFor={id}
        className="text-[11px] font-medium"
        style={{ color: 'var(--tessel-text-secondary)' }}
      >
        {label}
      </label>
      <div
        className="tessel-control flex items-center gap-1.5 px-2 py-1"
        style={{
          backgroundColor: 'var(--tessel-bg-card)',
          borderColor: invalid ? '#ef4444' : 'var(--tessel-border-color)',
        }}
      >
        <input
          type="color"
          aria-label={`${label} color picker`}
          value={toPickerHex(value)}
          onChange={(e) => {
            setText(e.target.value);
            setInvalid(false);
            onCommit(e.target.value);
          }}
          className="h-5 w-5 shrink-0 cursor-pointer border-0 bg-transparent p-0"
        />
        <input
          id={id}
          type="text"
          value={text}
          onChange={(e) => {
            const next = e.target.value;
            setText(next);
            const parsed = CssColorSchema.safeParse(next.trim());
            if (parsed.success) {
              setInvalid(false);
              onCommit(parsed.data);
            } else {
              setInvalid(true);
            }
          }}
          className="w-full min-w-0 bg-transparent tessel-mono text-[11px] outline-none"
          style={{ color: 'var(--tessel-text-primary)' }}
        />
      </div>
    </div>
  );
}

function RangeControl({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between text-[11px]">
        <label htmlFor={id} style={{ color: 'var(--tessel-text-secondary)' }}>
          {label}
        </label>
        <span className="tessel-mono" style={{ color: 'var(--tessel-text-muted)' }}>
          {value}
          {unit}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full cursor-pointer"
        style={{ accentColor: 'var(--tessel-accent)' }}
      />
    </div>
  );
}

function SelectControl<T extends string>({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (next: T) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label
        htmlFor={id}
        className="text-[11px] font-medium"
        style={{ color: 'var(--tessel-text-secondary)' }}
      >
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="tessel-control px-2.5 py-1.5 text-xs outline-none cursor-pointer"
        style={{
          backgroundColor: 'var(--tessel-bg-card)',
          color: 'var(--tessel-text-primary)',
        }}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function VisualControlsTab({ pack, onChange }: VisualControlsTabProps) {
  const updateSurface = <K extends keyof IdentityPack['surfaces']>(
    key: K,
    val: IdentityPack['surfaces'][K],
  ) => {
    onChange({ ...pack, surfaces: { ...pack.surfaces, [key]: val } });
  };

  const updateTypography = <K extends keyof IdentityPack['typography']>(
    key: K,
    val: IdentityPack['typography'][K],
  ) => {
    onChange({ ...pack, typography: { ...pack.typography, [key]: val } });
  };

  const updateGeometry = <K extends keyof IdentityPack['geometry']>(
    key: K,
    val: IdentityPack['geometry'][K],
  ) => {
    onChange({ ...pack, geometry: { ...pack.geometry, [key]: val } });
  };

  const updateLayout = <K extends keyof IdentityPack['layout']>(
    key: K,
    val: IdentityPack['layout'][K],
  ) => {
    onChange({ ...pack, layout: { ...pack.layout, [key]: val } });
  };

  const updateMotion = <K extends keyof IdentityPack['motion']>(
    key: K,
    val: IdentityPack['motion'][K],
  ) => {
    onChange({ ...pack, motion: { ...pack.motion, [key]: val } });
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Pack Identity Metadata */}
      <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="flex flex-col gap-1">
          <label
            htmlFor="theme-pack-name-input"
            className="text-[11px] font-medium"
            style={{ color: 'var(--tessel-text-secondary)' }}
          >
            Pack Name
          </label>
          <input
            id="theme-pack-name-input"
            type="text"
            maxLength={60}
            value={pack.name}
            onChange={(e) => onChange({ ...pack, name: e.target.value })}
            className="tessel-control px-2.5 py-1.5 text-xs outline-none"
            style={{
              backgroundColor: 'var(--tessel-bg-card)',
              color: 'var(--tessel-text-primary)',
            }}
          />
        </div>
        <SelectControl
          id="theme-base-appearance-select"
          label="Base Appearance"
          value={pack.baseAppearance}
          options={[
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
            { value: 'system', label: 'Follow System' },
          ]}
          onChange={(val) => onChange({ ...pack, baseAppearance: val })}
        />
      </section>

      {/* Dimension 1: Surfaces */}
      <section className="flex flex-col gap-3">
        <h3 className="tessel-heading text-xs uppercase tracking-wider" style={{ color: 'var(--tessel-text-muted)' }}>
          1. Surfaces &amp; Color
        </h3>
        <div className="grid grid-cols-2 gap-2.5">
          <ColorField
            id="surface-accent"
            label="Accent"
            value={pack.surfaces.accent}
            onCommit={(val) => updateSurface('accent', val)}
          />
          <ColorField
            id="surface-accent-soft"
            label="Accent Soft"
            value={pack.surfaces.accentSoft}
            onCommit={(val) => updateSurface('accentSoft', val)}
          />
          <ColorField
            id="surface-canvas-bg"
            label="Canvas BG"
            value={pack.surfaces.canvasBg}
            onCommit={(val) => updateSurface('canvasBg', val)}
          />
          <ColorField
            id="surface-sidebar-bg"
            label="Sidebar BG"
            value={pack.surfaces.sidebarBg}
            onCommit={(val) => updateSurface('sidebarBg', val)}
          />
          <ColorField
            id="surface-card-bg"
            label="Card BG"
            value={pack.surfaces.cardBg}
            onCommit={(val) => updateSurface('cardBg', val)}
          />
          <ColorField
            id="surface-border-color"
            label="Border Color"
            value={pack.surfaces.borderColor}
            onCommit={(val) => updateSurface('borderColor', val)}
          />
          <ColorField
            id="surface-text-primary"
            label="Primary Text"
            value={pack.surfaces.textPrimary}
            onCommit={(val) => updateSurface('textPrimary', val)}
          />
          <ColorField
            id="surface-text-muted"
            label="Muted Text"
            value={pack.surfaces.textMuted}
            onCommit={(val) => updateSurface('textMuted', val)}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <SelectControl
            id="surface-shadow-style"
            label="Shadow Style"
            value={pack.surfaces.shadowStyle}
            options={[
              { value: 'none', label: 'None' },
              { value: 'subtle', label: 'Subtle' },
              { value: 'tactile', label: 'Tactile' },
              { value: 'paper', label: 'Paper' },
            ]}
            onChange={(val) => updateSurface('shadowStyle', val)}
          />
          <SelectControl
            id="surface-border-width"
            label="Border Width"
            value={pack.surfaces.borderWidth}
            options={[
              { value: '0px', label: '0px (Borderless)' },
              { value: '1px', label: '1px Crisp' },
              { value: '1.5px', label: '1.5px Tactile' },
            ]}
            onChange={(val) => updateSurface('borderWidth', val)}
          />
        </div>
        <RangeControl
          id="surface-glass-blur"
          label="Translucent Glass Blur"
          value={pack.surfaces.glassBlurPx}
          min={0}
          max={48}
          unit="px"
          onChange={(val) => updateSurface('glassBlurPx', val)}
        />
      </section>

      {/* Dimension 2: Typography */}
      <section className="flex flex-col gap-3">
        <h3 className="tessel-heading text-xs uppercase tracking-wider" style={{ color: 'var(--tessel-text-muted)' }}>
          2. Typography
        </h3>
        <div className="grid grid-cols-2 gap-3">
          <SelectControl
            id="typo-heading-font"
            label="Heading Font"
            value={pack.typography.headingFont}
            options={[
              { value: 'sf-pro', label: 'SF Pro' },
              { value: 'inter', label: 'Inter' },
              { value: 'newsreader', label: 'Newsreader Serif' },
              { value: 'instrument-serif', label: 'Instrument Serif' },
              { value: 'jetbrains-mono', label: 'JetBrains Mono' },
            ]}
            onChange={(val) => updateTypography('headingFont', val)}
          />
          <SelectControl
            id="typo-body-font"
            label="Body Font"
            value={pack.typography.bodyFont}
            options={[
              { value: 'sf-pro', label: 'SF Pro' },
              { value: 'inter', label: 'Inter' },
              { value: 'newsreader', label: 'Newsreader Serif' },
              { value: 'system-ui', label: 'System UI' },
            ]}
            onChange={(val) => updateTypography('bodyFont', val)}
          />
          <SelectControl
            id="typo-letter-spacing"
            label="Tracking"
            value={pack.typography.letterSpacing}
            options={[
              { value: 'tight', label: 'Tight Precision' },
              { value: 'normal', label: 'Balanced' },
              { value: 'editorial', label: 'Editorial' },
            ]}
            onChange={(val) => updateTypography('letterSpacing', val)}
          />
          <SelectControl
            id="typo-heading-weight"
            label="Heading Weight"
            value={String(pack.typography.headingWeight) as '400' | '500' | '600' | '700'}
            options={[
              { value: '400', label: '400 Regular' },
              { value: '500', label: '500 Medium' },
              { value: '600', label: '600 Semibold' },
              { value: '700', label: '700 Bold' },
            ]}
            onChange={(val) => updateTypography('headingWeight', Number(val) as 400 | 500 | 600 | 700)}
          />
        </div>
        <RangeControl
          id="typo-base-size"
          label="Base Font Size"
          value={pack.typography.baseSizePx}
          min={12}
          max={18}
          unit="px"
          onChange={(val) => updateTypography('baseSizePx', val)}
        />
      </section>

      {/* Dimension 3: Geometry */}
      <section className="flex flex-col gap-3">
        <h3 className="tessel-heading text-xs uppercase tracking-wider" style={{ color: 'var(--tessel-text-muted)' }}>
          3. Geometry &amp; Spacing
        </h3>
        <div className="grid grid-cols-2 gap-3">
          <SelectControl
            id="geo-density"
            label="Density"
            value={pack.geometry.density}
            options={[
              { value: 'compact', label: 'Compact' },
              { value: 'comfortable', label: 'Comfortable' },
              { value: 'airy', label: 'Airy' },
            ]}
            onChange={(val) => updateGeometry('density', val)}
          />
          <RangeControl
            id="geo-card-radius"
            label="Card Radius"
            value={pack.geometry.radiusCardPx}
            min={0}
            max={28}
            unit="px"
            onChange={(val) => updateGeometry('radiusCardPx', val)}
          />
          <RangeControl
            id="geo-control-radius"
            label="Control Radius"
            value={pack.geometry.radiusControlPx}
            min={0}
            max={20}
            unit="px"
            onChange={(val) => updateGeometry('radiusControlPx', val)}
          />
          <RangeControl
            id="geo-card-padding"
            label="Card Padding"
            value={pack.geometry.cardPaddingPx}
            min={8}
            max={32}
            unit="px"
            onChange={(val) => updateGeometry('cardPaddingPx', val)}
          />
          <RangeControl
            id="geo-grid-gap"
            label="Grid Gap"
            value={pack.geometry.gridGapPx}
            min={6}
            max={32}
            unit="px"
            onChange={(val) => updateGeometry('gridGapPx', val)}
          />
          <RangeControl
            id="geo-pill-radius"
            label="Pill Radius"
            value={pack.geometry.radiusPillPx}
            min={0}
            max={999}
            unit="px"
            onChange={(val) => updateGeometry('radiusPillPx', val)}
          />
        </div>
      </section>

      {/* Dimension 4: Layout Chrome & Anatomy */}
      <section className="flex flex-col gap-3">
        <h3 className="tessel-heading text-xs uppercase tracking-wider" style={{ color: 'var(--tessel-text-muted)' }}>
          4. Architecture &amp; Layout
        </h3>
        <div className="grid grid-cols-2 gap-3">
          <SelectControl
            id="layout-chrome-style"
            label="Chrome Style"
            value={pack.layout.chromeStyle}
            options={[
              { value: 'macos-vibrant-rail', label: 'macOS Vibrant Rail' },
              { value: 'linear-precision-rail', label: 'Linear Precision Rail' },
              { value: 'floating-minimal-pill', label: 'Floating Minimal Pill' },
              { value: 'arc-color-spaces', label: 'Arc Color Spaces' },
            ]}
            onChange={(val) => updateLayout('chromeStyle', val)}
          />
          <SelectControl
            id="layout-default-feed-view"
            label="Default Feed View"
            value={pack.layout.defaultFeedView}
            options={[
              { value: 'cards', label: 'Cards' },
              { value: 'masonry', label: 'Masonry' },
              { value: 'compact-list', label: 'Compact List' },
              { value: 'tri-pane', label: 'Tri-Pane' },
            ]}
            onChange={(val) => updateLayout('defaultFeedView', val)}
          />
          <SelectControl
            id="layout-card-anatomy"
            label="Card Anatomy"
            value={pack.layout.cardAnatomy}
            options={[
              { value: 'balanced', label: 'Balanced' },
              { value: 'media-hero', label: 'Media Hero' },
              { value: 'dense-row', label: 'Dense Row' },
              { value: 'editorial-quote', label: 'Editorial Quote' },
            ]}
            onChange={(val) => updateLayout('cardAnatomy', val)}
          />
          <SelectControl
            id="layout-reader-presentation"
            label="Reader Drawer"
            value={pack.layout.readerPresentation}
            options={[
              { value: 'slide-over', label: 'Slide-Over' },
              { value: 'split-pane', label: 'Split Pane' },
              { value: 'centered-modal', label: 'Centered Modal' },
            ]}
            onChange={(val) => updateLayout('readerPresentation', val)}
          />
        </div>
        <label className="inline-flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--tessel-text-primary)' }}>
          <input
            type="checkbox"
            checked={pack.layout.showTopicColors}
            onChange={(e) => updateLayout('showTopicColors', e.target.checked)}
          />
          <span>Show topic color indicators across workspace</span>
        </label>
      </section>

      {/* Dimension 5: Motion Physics */}
      <section className="flex flex-col gap-3">
        <h3 className="tessel-heading text-xs uppercase tracking-wider" style={{ color: 'var(--tessel-text-muted)' }}>
          5. Motion &amp; Tactile Feedback
        </h3>
        <div className="grid grid-cols-2 gap-3">
          <SelectControl
            id="motion-preset"
            label="Motion Preset"
            value={pack.motion.preset}
            options={[
              { value: 'apple-spring', label: 'Apple Spring' },
              { value: 'linear-snappy', label: 'Linear Snappy' },
              { value: 'editorial-glide', label: 'Editorial Glide' },
              { value: 'arc-bouncy', label: 'Arc Bouncy' },
              { value: 'reduced', label: 'Reduced Motion' },
            ]}
            onChange={(val) => updateMotion('preset', val)}
          />
          <SelectControl
            id="motion-hover-effect"
            label="Card Hover Effect"
            value={pack.motion.cardHoverEffect}
            options={[
              { value: 'lift', label: 'Subtle Lift' },
              { value: 'border-glow', label: 'Border Glow' },
              { value: 'subtle-tint', label: 'Subtle Tint' },
              { value: 'none', label: 'None' },
            ]}
            onChange={(val) => updateMotion('cardHoverEffect', val)}
          />
          <RangeControl
            id="motion-stiffness"
            label="Spring Stiffness"
            value={pack.motion.springStiffness}
            min={80}
            max={800}
            step={10}
            onChange={(val) => updateMotion('springStiffness', val)}
          />
          <RangeControl
            id="motion-damping"
            label="Spring Damping"
            value={pack.motion.springDamping}
            min={10}
            max={60}
            onChange={(val) => updateMotion('springDamping', val)}
          />
        </div>
        <RangeControl
          id="motion-duration-scale"
          label="Duration Scale"
          value={pack.motion.durationScale}
          min={0}
          max={2}
          step={0.05}
          unit="×"
          onChange={(val) => updateMotion('durationScale', val)}
        />
      </section>
    </div>
  );
}
