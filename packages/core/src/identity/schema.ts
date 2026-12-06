import { z } from 'zod';
import { SlugSchema } from '../schemas/common.js';

const CSS_COLOR_RE =
  /^(?:#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+|1\.0+))?\s*\)|hsla?\(\s*\d{1,3}(?:deg)?\s*,\s*\d{1,3}%\s*,\s*\d{1,3}%(?:\s*,\s*(?:0|1|0?\.\d+|1\.0+))?\s*\))$/;

/** Safe CSS color value: 6/8-digit hex or clean rgb/rgba/hsl/hsla expression. */
export const CssColorSchema = z
  .string()
  .regex(CSS_COLOR_RE, 'Expected valid #hex, rgb/rgba, or hsl/hsla color expression');

/** Dimension 1: Surface colors, borders, glass blur, and elevation shadows. */
export const IdentitySurfacesSchema = z
  .object({
    canvasBg: CssColorSchema,
    sidebarBg: CssColorSchema,
    cardBg: CssColorSchema,
    elevatedBg: CssColorSchema,
    borderColor: CssColorSchema,
    borderWidth: z.enum(['0px', '1px', '1.5px']),
    glassBlurPx: z.number().int().min(0).max(48),
    shadowStyle: z.enum(['none', 'subtle', 'tactile', 'paper']),
    accent: CssColorSchema,
    accentSoft: CssColorSchema,
    textPrimary: CssColorSchema,
    textSecondary: CssColorSchema,
    textMuted: CssColorSchema,
  })
  .strict();

/** Dimension 2: Font families, scale, weight, and letter-spacing personality. */
export const IdentityTypographySchema = z
  .object({
    headingFont: z.enum([
      'sf-pro',
      'inter',
      'newsreader',
      'instrument-serif',
      'jetbrains-mono',
    ]),
    bodyFont: z.enum(['sf-pro', 'inter', 'newsreader', 'system-ui']),
    monoFont: z.enum(['jetbrains-mono', 'sf-mono']),
    baseSizePx: z.number().int().min(12).max(18),
    headingWeight: z.union([
      z.literal(400),
      z.literal(500),
      z.literal(600),
      z.literal(700),
    ]),
    letterSpacing: z.enum(['tight', 'normal', 'editorial']),
  })
  .strict();

/** Dimension 3: Corner radii, spacing density, card padding, and grid rhythm. */
export const IdentityGeometrySchema = z
  .object({
    radiusCardPx: z.number().int().min(0).max(28),
    radiusControlPx: z.number().int().min(0).max(20),
    radiusPillPx: z.number().int().min(0).max(999),
    density: z.enum(['compact', 'comfortable', 'airy']),
    cardPaddingPx: z.number().int().min(8).max(32),
    gridGapPx: z.number().int().min(6).max(32),
  })
  .strict();

/** Dimension 4: Workspace chrome, feed layout, card anatomy, and reader presentation. */
export const IdentityLayoutSchema = z
  .object({
    chromeStyle: z.enum([
      'macos-vibrant-rail',
      'linear-precision-rail',
      'floating-minimal-pill',
      'arc-color-spaces',
    ]),
    defaultFeedView: z.enum(['cards', 'masonry', 'compact-list', 'tri-pane']),
    cardAnatomy: z.enum(['balanced', 'media-hero', 'dense-row', 'editorial-quote']),
    readerPresentation: z.enum(['slide-over', 'split-pane', 'centered-modal']),
    showTopicColors: z.boolean(),
  })
  .strict();

/** Dimension 5: Motion physics preset, spring tuning, and hover interaction style. */
export const IdentityMotionSchema = z
  .object({
    preset: z.enum([
      'apple-spring',
      'linear-snappy',
      'editorial-glide',
      'arc-bouncy',
      'reduced',
    ]),
    springStiffness: z.number().min(80).max(800),
    springDamping: z.number().min(10).max(60),
    durationScale: z.number().min(0).max(2),
    cardHoverEffect: z.enum(['lift', 'border-glow', 'subtle-tint', 'none']),
  })
  .strict();

/** Complete 5-dimensional declarative UI/UX identity manifest. */
export const IdentityPackSchema = z
  .object({
    id: SlugSchema,
    name: z.string().min(1).max(60),
    description: z.string().max(240).optional(),
    author: z.string().min(1).max(60).default('Tessel'),
    version: z
      .string()
      .regex(/^\d+\.\d+\.\d+$/, 'Expected semver version (e.g. 1.0.0)')
      .default('1.0.0'),
    baseAppearance: z.enum(['light', 'dark', 'system']),
    surfaces: IdentitySurfacesSchema,
    typography: IdentityTypographySchema,
    geometry: IdentityGeometrySchema,
    layout: IdentityLayoutSchema,
    motion: IdentityMotionSchema,
    customCss: z.string().max(16_384).optional(),
  })
  .strict();

/** Partial patch applied safely by Theme Studio sliders or the AI Theme Designer. */
export const IdentityPatchSchema = z
  .object({
    name: z.string().min(1).max(60).optional(),
    description: z.string().max(240).optional(),
    baseAppearance: z.enum(['light', 'dark', 'system']).optional(),
    surfaces: IdentitySurfacesSchema.partial().strict().optional(),
    typography: IdentityTypographySchema.partial().strict().optional(),
    geometry: IdentityGeometrySchema.partial().strict().optional(),
    layout: IdentityLayoutSchema.partial().strict().optional(),
    motion: IdentityMotionSchema.partial().strict().optional(),
    customCss: z.string().max(16_384).optional(),
  })
  .strict();

export type CssColor = z.infer<typeof CssColorSchema>;
export type IdentitySurfaces = z.infer<typeof IdentitySurfacesSchema>;
export type IdentityTypography = z.infer<typeof IdentityTypographySchema>;
export type IdentityGeometry = z.infer<typeof IdentityGeometrySchema>;
export type IdentityLayout = z.infer<typeof IdentityLayoutSchema>;
export type IdentityMotion = z.infer<typeof IdentityMotionSchema>;
export type IdentityPack = z.infer<typeof IdentityPackSchema>;
export type IdentityPatch = z.infer<typeof IdentityPatchSchema>;
