import {
  applyIdentityPatch,
  generateThemePatch,
  IdentityPatchSchema,
  type AIProviderConfig,
  type AIRuntimeCredentials,
  type IdentityPack,
  type IdentityPatch,
} from '@tessel/core';

export const THEME_DESIGNER_SUGGESTIONS: readonly { label: string; prompt: string }[] = [
  {
    label: 'Warm Sepia Editorial',
    prompt: 'Warm sepia paper editorial gallery with Newsreader serif and airy spacing',
  },
  {
    label: 'Pitch-Black Linear',
    prompt: 'Pitch black OLED dark Linear precision rail, sharp corners, compact indigo accent',
  },
  {
    label: 'Frosted Ocean Glass',
    prompt: 'Frosted translucent macOS sidebar in calm ocean blue with subtle lift',
  },
  {
    label: 'Bouncy Arc Masonry',
    prompt: 'Vibrant purple Arc spaces masonry grid with playful spring motion and pill badges',
  },
];

export interface ThemeDesignerResult {
  reasoning: string;
  patch: IdentityPatch;
  previewPack: IdentityPack;
  source: 'ai-provider' | 'local-heuristic';
  modelLabel: string;
}

/**
 * Deterministic natural-language 5D theme synthesizer used when running offline,
 * without a configured BYOK model, or as an instant fallback if an LLM call fails.
 */
export function synthesizeLocalThemePatch(
  basePack: IdentityPack,
  rawPrompt: string,
): { reasoning: string; patch: IdentityPatch; previewPack: IdentityPack } {
  const prompt = rawPrompt.trim();
  if (!prompt) {
    throw new Error('Describe the look and feel you want before generating.');
  }

  const lower = prompt.toLowerCase();
  const hasAny = (...terms: string[]): boolean => terms.some((t) => lower.includes(t));

  const patch: IdentityPatch = {};
  const surfaces: NonNullable<IdentityPatch['surfaces']> = {};
  const typography: NonNullable<IdentityPatch['typography']> = {};
  const geometry: NonNullable<IdentityPatch['geometry']> = {};
  const layout: NonNullable<IdentityPatch['layout']> = {};
  const motion: NonNullable<IdentityPatch['motion']> = {};
  const notes: string[] = [];

  // 1. Base palette & appearance mood
  if (hasAny('sepia', 'paper', 'cream', 'parchment', 'warm')) {
    patch.baseAppearance = 'light';
    surfaces.canvasBg = '#f8f5ef';
    surfaces.sidebarBg = '#f2ede3';
    surfaces.cardBg = '#fffdf8';
    surfaces.elevatedBg = '#ffffff';
    surfaces.borderColor = '#e4dccd';
    surfaces.textPrimary = '#231f1a';
    surfaces.textSecondary = '#5c5346';
    surfaces.textMuted = '#8c8172';
    surfaces.shadowStyle = 'paper';
    surfaces.glassBlurPx = 0;
    surfaces.accent = '#b45309';
    surfaces.accentSoft = 'rgba(180, 83, 9, 0.12)';
    notes.push('warm paper palette');
  } else if (hasAny('oled', 'pitch black', 'pitch-black', 'noir', 'midnight', 'amoled')) {
    patch.baseAppearance = 'dark';
    surfaces.canvasBg = '#050608';
    surfaces.sidebarBg = '#0a0c10';
    surfaces.cardBg = '#0f1218';
    surfaces.elevatedBg = '#141821';
    surfaces.borderColor = '#1f2430';
    surfaces.textPrimary = '#f3f5f8';
    surfaces.textSecondary = '#a1a9b8';
    surfaces.textMuted = '#697284';
    surfaces.shadowStyle = 'none';
    notes.push('OLED dark surfaces');
  } else if (hasAny('nord', 'arctic', 'slate')) {
    patch.baseAppearance = 'dark';
    surfaces.canvasBg = '#1e2430';
    surfaces.sidebarBg = '#242b38';
    surfaces.cardBg = '#293140';
    surfaces.elevatedBg = '#2f3849';
    surfaces.borderColor = '#3b4559';
    surfaces.textPrimary = '#eceff4';
    surfaces.textSecondary = '#b8c2d1';
    surfaces.textMuted = '#7f8ca3';
    surfaces.accent = '#88c0d0';
    surfaces.accentSoft = 'rgba(136, 192, 208, 0.16)';
    notes.push('Nord slate palette');
  } else if (hasAny('dark', 'night', 'obsidian')) {
    patch.baseAppearance = 'dark';
    surfaces.canvasBg = '#0d1016';
    surfaces.sidebarBg = '#12161f';
    surfaces.cardBg = '#171c26';
    surfaces.elevatedBg = '#1c222e';
    surfaces.borderColor = '#272f3f';
    surfaces.textPrimary = '#f1f5f9';
    surfaces.textSecondary = '#94a3b8';
    surfaces.textMuted = '#64748b';
    notes.push('dark appearance');
  } else if (hasAny('light', 'bright', 'daylight', 'snow', 'clean')) {
    patch.baseAppearance = 'light';
    surfaces.canvasBg = '#f6f7f9';
    surfaces.sidebarBg = 'rgba(241, 243, 246, 0.86)';
    surfaces.cardBg = '#ffffff';
    surfaces.elevatedBg = '#ffffff';
    surfaces.borderColor = '#e2e6ed';
    surfaces.textPrimary = '#111827';
    surfaces.textSecondary = '#4b5563';
    surfaces.textMuted = '#6b7280';
    notes.push('crisp light surfaces');
  }

  // Accent hue overrides
  if (hasAny('purple', 'violet', 'indigo', 'cyber', 'neon')) {
    surfaces.accent = '#7c3aed';
    surfaces.accentSoft = 'rgba(124, 58, 237, 0.16)';
    notes.push('violet accent');
  } else if (hasAny('emerald', 'green', 'forest', 'mint')) {
    surfaces.accent = '#059669';
    surfaces.accentSoft = 'rgba(5, 150, 105, 0.15)';
    notes.push('emerald accent');
  } else if (hasAny('rose', 'pink', 'sakura', 'coral')) {
    surfaces.accent = '#e11d48';
    surfaces.accentSoft = 'rgba(225, 29, 72, 0.14)';
    notes.push('rose accent');
  } else if (hasAny('ocean', 'blue', 'azure', 'cobalt')) {
    surfaces.accent = '#2563eb';
    surfaces.accentSoft = 'rgba(37, 99, 235, 0.15)';
    notes.push('ocean blue accent');
  } else if (hasAny('amber', 'orange', 'gold', 'sunset')) {
    surfaces.accent = '#d97706';
    surfaces.accentSoft = 'rgba(217, 119, 6, 0.15)';
    notes.push('amber accent');
  }

  // Glass blur & border depth
  if (hasAny('glass', 'frosted', 'translucent', 'blur', 'vibrant')) {
    surfaces.glassBlurPx = 24;
    surfaces.shadowStyle = 'subtle';
    notes.push('frosted glass blur');
  } else if (hasAny('flat', 'crisp', 'border')) {
    surfaces.glassBlurPx = 0;
    surfaces.borderWidth = '1px';
  }

  // 2. Typography
  if (hasAny('editorial', 'serif', 'newsreader', 'magazine', 'book')) {
    typography.headingFont = 'newsreader';
    typography.bodyFont = 'newsreader';
    typography.letterSpacing = 'editorial';
    typography.headingWeight = 600;
    notes.push('Newsreader editorial serif');
  } else if (hasAny('instrument')) {
    typography.headingFont = 'instrument-serif';
    typography.bodyFont = 'inter';
    typography.letterSpacing = 'editorial';
    notes.push('Instrument Serif headings');
  } else if (hasAny('mono', 'terminal', 'code', 'hacker')) {
    typography.headingFont = 'jetbrains-mono';
    typography.monoFont = 'jetbrains-mono';
    typography.bodyFont = 'inter';
    typography.letterSpacing = 'tight';
    notes.push('JetBrains Mono headings');
  } else if (hasAny('linear', 'geometric', 'inter', 'precision')) {
    typography.headingFont = 'inter';
    typography.bodyFont = 'inter';
    typography.letterSpacing = 'tight';
    notes.push('Inter precision typography');
  } else if (hasAny('apple', 'macos', 'sf pro')) {
    typography.headingFont = 'sf-pro';
    typography.bodyFont = 'sf-pro';
    typography.letterSpacing = 'normal';
  }

  if (hasAny('large text', 'bigger text', 'larger font', 'comfortable reading')) {
    typography.baseSizePx = 16;
  } else if (hasAny('small text', 'dense text', 'compact text')) {
    typography.baseSizePx = 13;
  }

  // 3. Geometry & spacing
  if (hasAny('sharp', 'square', 'angular', 'brutalist')) {
    geometry.radiusCardPx = 4;
    geometry.radiusControlPx = 4;
    geometry.radiusPillPx = 6;
    notes.push('sharp corners');
  } else if (hasAny('pill', 'rounded', 'bubbly', 'soft')) {
    geometry.radiusCardPx = 20;
    geometry.radiusControlPx = 14;
    geometry.radiusPillPx = 999;
    notes.push('rounded pill geometry');
  }

  if (hasAny('compact', 'dense', 'tight', 'power')) {
    geometry.density = 'compact';
    geometry.cardPaddingPx = 12;
    geometry.gridGapPx = 10;
    notes.push('compact density');
  } else if (hasAny('airy', 'spacious', 'roomy', 'breathe', 'minimal')) {
    geometry.density = 'airy';
    geometry.cardPaddingPx = 22;
    geometry.gridGapPx = 20;
    notes.push('airy spacing');
  }

  // 4. Layout chrome & views
  if (hasAny('linear', 'precision')) {
    layout.chromeStyle = 'linear-precision-rail';
    layout.cardAnatomy = 'dense-row';
    notes.push('Linear precision rail');
  } else if (hasAny('macos', 'apple', 'vibrant')) {
    layout.chromeStyle = 'macos-vibrant-rail';
    layout.cardAnatomy = 'balanced';
    notes.push('macOS vibrant rail');
  } else if (hasAny('floating', 'gallery', 'pill nav', 'zen')) {
    layout.chromeStyle = 'floating-minimal-pill';
    layout.cardAnatomy = 'editorial-quote';
    notes.push('floating minimal pill bar');
  } else if (hasAny('arc', 'spaces', 'playful')) {
    layout.chromeStyle = 'arc-color-spaces';
    layout.cardAnatomy = 'media-hero';
    notes.push('Arc color spaces sidebar');
  }

  if (hasAny('masonry', 'grid', 'visual')) {
    layout.defaultFeedView = 'masonry';
  } else if (hasAny('tri-pane', 'tripane', 'split')) {
    layout.defaultFeedView = 'tri-pane';
    layout.readerPresentation = 'split-pane';
  } else if (hasAny('list', 'dense-row', 'queue')) {
    layout.defaultFeedView = 'compact-list';
  } else if (hasAny('cards')) {
    layout.defaultFeedView = 'cards';
  }

  // 5. Motion physics
  if (hasAny('reduced motion', 'no motion', 'no animation', 'static', 'instant')) {
    motion.preset = 'reduced';
    motion.durationScale = 0;
    motion.cardHoverEffect = 'none';
    notes.push('reduced motion');
  } else if (hasAny('bouncy', 'playful', 'springy')) {
    motion.preset = 'arc-bouncy';
    motion.springStiffness = 340;
    motion.springDamping = 19;
    motion.cardHoverEffect = 'lift';
    notes.push('bouncy spring motion');
  } else if (hasAny('snappy', 'fast', 'instantaneous')) {
    motion.preset = 'linear-snappy';
    motion.durationScale = 0.7;
    motion.cardHoverEffect = 'border-glow';
    notes.push('snappy transitions');
  } else if (hasAny('glide', 'calm', 'gentle', 'slow')) {
    motion.preset = 'editorial-glide';
    motion.durationScale = 1.15;
    motion.cardHoverEffect = 'subtle-tint';
    notes.push('calm editorial glide');
  }

  if (hasAny('glow', 'border glow')) {
    motion.cardHoverEffect = 'border-glow';
  }

  if (Object.keys(surfaces).length > 0) patch.surfaces = surfaces;
  if (Object.keys(typography).length > 0) patch.typography = typography;
  if (Object.keys(geometry).length > 0) patch.geometry = geometry;
  if (Object.keys(layout).length > 0) patch.layout = layout;
  if (Object.keys(motion).length > 0) patch.motion = motion;

  // Fallback subtle accent/radius tweak if an unusual prompt matched zero keywords cleanly
  if (
    !patch.baseAppearance &&
    !patch.surfaces &&
    !patch.typography &&
    !patch.geometry &&
    !patch.layout &&
    !patch.motion
  ) {
    patch.surfaces = {
      accent: basePack.baseAppearance === 'dark' ? '#60a5fa' : '#2563eb',
      accentSoft: 'rgba(37, 99, 235, 0.14)',
    };
    patch.geometry = {
      radiusCardPx: Math.min(24, basePack.geometry.radiusCardPx + 2),
    };
    notes.push('refined accent & card corner polish');
  }

  patch.description = `AI Theme: ${prompt.slice(0, 180)}`;

  const validatedPatch = IdentityPatchSchema.parse(patch);
  const previewPack = applyIdentityPatch(basePack, validatedPatch);
  const reasoning =
    notes.length > 0
      ? `Applied ${notes.join(', ')} based on your prompt.`
      : 'Applied custom 5D theme adjustments.';

  return { reasoning, patch: validatedPatch, previewPack };
}

/**
 * Runs the embedded AI Theme Designer against an active local/BYOK LLM when accessible
 * from the WebView (`ollama` or explicit credentials), falling back seamlessly to
 * deterministic local 5D synthesis when offline or when cloud keys stay inside OS Keychain.
 */
export async function runThemeDesignerPrompt(
  basePack: IdentityPack,
  prompt: string,
  aiConfig?: AIProviderConfig,
  options: { credentials?: AIRuntimeCredentials; fetchImpl?: typeof fetch } = {},
): Promise<ThemeDesignerResult> {
  const trimmed = prompt.trim();
  if (!trimmed) {
    throw new Error('Describe the look and feel you want before generating.');
  }

  const canCallRemoteProvider =
    aiConfig !== undefined &&
    aiConfig.provider !== 'none' &&
    (aiConfig.provider === 'ollama' || Boolean(options.credentials?.apiKey?.trim()));

  if (canCallRemoteProvider && aiConfig) {
    try {
      const result = await generateThemePatch(
        basePack,
        trimmed,
        aiConfig,
        options.credentials ?? {},
        { fetchImpl: options.fetchImpl },
      );
      return {
        ...result,
        source: 'ai-provider',
        modelLabel: `${aiConfig.provider}${aiConfig.model ? ` · ${aiConfig.model}` : ''}`,
      };
    } catch {
      // Fall back to deterministic local synthesizer if local Ollama isn't running.
    }
  }

  const localResult = synthesizeLocalThemePatch(basePack, trimmed);
  return {
    ...localResult,
    source: 'local-heuristic',
    modelLabel: 'Local 5D Synthesizer',
  };
}
