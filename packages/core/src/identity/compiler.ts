import {
  IdentityPackSchema,
  IdentityPatchSchema,
  type IdentityPack,
  type IdentitySurfaces,
  type IdentityTypography,
} from './schema.js';

const UNSAFE_CSS_PATTERNS: ReadonlyArray<{ pattern: RegExp; label: string }> = [
  { pattern: /@import\b/i, label: '@import rules' },
  { pattern: /url\s*\(/i, label: 'external url() references' },
  { pattern: /expression\s*\(/i, label: 'legacy CSS expression()' },
  { pattern: /javascript\s*:/i, label: 'javascript: URIs' },
  { pattern: /vbscript\s*:/i, label: 'vbscript: URIs' },
  { pattern: /-moz-binding\s*:/i, label: '-moz-binding directives' },
  { pattern: /behavior\s*:/i, label: 'behavior: directives' },
  { pattern: /<\/style/i, label: '</style breakout tags' },
];

/** Maps semantic font tokens in an IdentityPack to platform-safe font stacks. */
export const FONT_STACKS = {
  'sf-pro':
    '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", system-ui, sans-serif',
  inter: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  newsreader: '"Newsreader", "Iowan Old Style", Georgia, serif',
  'instrument-serif': '"Instrument Serif", "Newsreader", Georgia, serif',
  'system-ui': 'system-ui, -apple-system, BlinkMacSystemFont, sans-serif',
  'jetbrains-mono':
    '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
  'sf-mono': 'ui-monospace, "SF Mono", Menlo, Monaco, Consolas, monospace',
} as const;

const SHADOW_PRESETS: Record<
  IdentitySurfaces['shadowStyle'],
  { card: string; elevated: string }
> = {
  none: {
    card: 'none',
    elevated: '0 8px 24px rgba(0, 0, 0, 0.28)',
  },
  subtle: {
    card: '0 1px 2px rgba(15, 23, 42, 0.04), 0 4px 14px rgba(15, 23, 42, 0.04)',
    elevated: '0 12px 32px rgba(15, 23, 42, 0.12), 0 2px 6px rgba(15, 23, 42, 0.06)',
  },
  tactile: {
    card: '0 1px 3px rgba(15, 23, 42, 0.08), 0 8px 22px rgba(15, 23, 42, 0.06)',
    elevated: '0 18px 44px rgba(15, 23, 42, 0.16), 0 4px 10px rgba(15, 23, 42, 0.08)',
  },
  paper: {
    card: '0 2px 8px rgba(45, 35, 20, 0.05), 0 1px 2px rgba(45, 35, 20, 0.04)',
    elevated: '0 16px 40px rgba(45, 35, 20, 0.12), 0 2px 8px rgba(45, 35, 20, 0.05)',
  },
};

const LETTER_SPACING_PRESETS: Record<
  IdentityTypography['letterSpacing'],
  { heading: string; body: string }
> = {
  tight: { heading: '-0.025em', body: '-0.01em' },
  normal: { heading: '-0.012em', body: '0em' },
  editorial: { heading: '-0.018em', body: '0.005em' },
};

/** Validates user or AI-authored scoped CSS against exfiltration and tag-breakout patterns. */
export function validateCustomCss(
  css: string,
): { ok: true; css: string } | { ok: false; reason: string } {
  for (const { pattern, label } of UNSAFE_CSS_PATTERNS) {
    if (pattern.test(css)) {
      return {
        ok: false,
        reason: `Custom CSS cannot contain ${label}.`,
      };
    }
  }
  return { ok: true, css };
}

/** Compiles all 5 dimensions of an IdentityPack into deterministic CSS custom properties. */
export function compileIdentityPackToVars(pack: IdentityPack): Record<string, string> {
  const shadows = SHADOW_PRESETS[pack.surfaces.shadowStyle];
  const tracking = LETTER_SPACING_PRESETS[pack.typography.letterSpacing];
  const fastMs = Math.round(140 * pack.motion.durationScale);
  const normalMs = Math.round(240 * pack.motion.durationScale);

  return {
    // Surfaces
    '--tessel-bg-canvas': pack.surfaces.canvasBg,
    '--tessel-bg-sidebar': pack.surfaces.sidebarBg,
    '--tessel-bg-card': pack.surfaces.cardBg,
    '--tessel-bg-elevated': pack.surfaces.elevatedBg,
    '--tessel-border-color': pack.surfaces.borderColor,
    '--tessel-border-width': pack.surfaces.borderWidth,
    '--tessel-glass-blur': `${pack.surfaces.glassBlurPx}px`,
    '--tessel-shadow-card': shadows.card,
    '--tessel-shadow-elevated': shadows.elevated,
    '--tessel-accent': pack.surfaces.accent,
    '--tessel-accent-soft': pack.surfaces.accentSoft,
    '--tessel-text-primary': pack.surfaces.textPrimary,
    '--tessel-text-secondary': pack.surfaces.textSecondary,
    '--tessel-text-muted': pack.surfaces.textMuted,

    // Typography
    '--tessel-font-heading': FONT_STACKS[pack.typography.headingFont],
    '--tessel-font-body': FONT_STACKS[pack.typography.bodyFont],
    '--tessel-font-mono': FONT_STACKS[pack.typography.monoFont],
    '--tessel-font-size-base': `${pack.typography.baseSizePx}px`,
    '--tessel-font-weight-heading': String(pack.typography.headingWeight),
    '--tessel-tracking-heading': tracking.heading,
    '--tessel-tracking-body': tracking.body,

    // Geometry
    '--tessel-radius-card': `${pack.geometry.radiusCardPx}px`,
    '--tessel-radius-control': `${pack.geometry.radiusControlPx}px`,
    '--tessel-radius-pill': `${pack.geometry.radiusPillPx}px`,
    '--tessel-card-padding': `${pack.geometry.cardPaddingPx}px`,
    '--tessel-grid-gap': `${pack.geometry.gridGapPx}px`,

    // Motion
    '--tessel-motion-duration-scale': String(pack.motion.durationScale),
    '--tessel-motion-stiffness': String(pack.motion.springStiffness),
    '--tessel-motion-damping': String(pack.motion.springDamping),
    '--tessel-motion-fast': `${fastMs}ms`,
    '--tessel-motion-normal': `${normalMs}ms`,
  };
}

/** Immutably applies a validated partial patch to an IdentityPack. */
export function applyIdentityPatch(base: IdentityPack, rawPatch: unknown): IdentityPack {
  const patch = IdentityPatchSchema.parse(rawPatch);

  if (patch.customCss !== undefined) {
    const check = validateCustomCss(patch.customCss);
    if (!check.ok) {
      throw new Error(check.reason);
    }
  }

  const merged: IdentityPack = {
    ...base,
    ...(patch.name !== undefined ? { name: patch.name } : {}),
    ...(patch.description !== undefined ? { description: patch.description } : {}),
    ...(patch.baseAppearance !== undefined ? { baseAppearance: patch.baseAppearance } : {}),
    ...(patch.customCss !== undefined ? { customCss: patch.customCss } : {}),
    surfaces: { ...base.surfaces, ...patch.surfaces },
    typography: { ...base.typography, ...patch.typography },
    geometry: { ...base.geometry, ...patch.geometry },
    layout: { ...base.layout, ...patch.layout },
    motion: { ...base.motion, ...patch.motion },
  };

  return IdentityPackSchema.parse(merged);
}

/** Validates and formats an IdentityPack as a shareable `.tessel-theme.json` string. */
export function serializeIdentityPack(pack: IdentityPack): string {
  const validated = IdentityPackSchema.parse(pack);
  if (validated.customCss !== undefined) {
    const check = validateCustomCss(validated.customCss);
    if (!check.ok) {
      throw new Error(check.reason);
    }
  }
  return JSON.stringify(validated, null, 2);
}

/** Parses and security-validates an imported `.tessel-theme.json` pack string. */
export function parseIdentityPackJson(jsonText: string): IdentityPack {
  const parsedJson: unknown = JSON.parse(jsonText);
  const pack = IdentityPackSchema.parse(parsedJson);
  if (pack.customCss !== undefined) {
    const check = validateCustomCss(pack.customCss);
    if (!check.ok) {
      throw new Error(check.reason);
    }
  }
  return pack;
}
