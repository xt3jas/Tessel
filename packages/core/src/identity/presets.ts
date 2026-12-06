import { IdentityPackSchema, type IdentityPack } from './schema.js';

/** Identity 1: Craft & Native — Apple / Things 3 / Craft refined translucency and calm clarity. */
export const APPLE_CRAFT_IDENTITY: IdentityPack = IdentityPackSchema.parse({
  id: 'apple-craft',
  name: 'Craft & Native',
  description:
    'Warm macOS vibrancy, crisp SF typography, translucent sidebar rail, and fluid Apple spring physics.',
  author: 'Tessel',
  version: '1.0.0',
  baseAppearance: 'light',
  surfaces: {
    canvasBg: '#F6F6F8',
    sidebarBg: 'rgba(244, 245, 248, 0.76)',
    cardBg: '#FFFFFF',
    elevatedBg: 'rgba(255, 255, 255, 0.92)',
    borderColor: 'rgba(15, 23, 42, 0.08)',
    borderWidth: '1px',
    glassBlurPx: 20,
    shadowStyle: 'subtle',
    accent: '#0A84FF',
    accentSoft: 'rgba(10, 132, 255, 0.12)',
    textPrimary: '#111827',
    textSecondary: '#4B5563',
    textMuted: '#8E95A2',
  },
  typography: {
    headingFont: 'sf-pro',
    bodyFont: 'sf-pro',
    monoFont: 'sf-mono',
    baseSizePx: 14,
    headingWeight: 600,
    letterSpacing: 'normal',
  },
  geometry: {
    radiusCardPx: 14,
    radiusControlPx: 9,
    radiusPillPx: 999,
    density: 'comfortable',
    cardPaddingPx: 18,
    gridGapPx: 16,
  },
  layout: {
    chromeStyle: 'macos-vibrant-rail',
    defaultFeedView: 'cards',
    cardAnatomy: 'balanced',
    readerPresentation: 'slide-over',
    showTopicColors: true,
  },
  motion: {
    preset: 'apple-spring',
    springStiffness: 380,
    springDamping: 32,
    durationScale: 1,
    cardHoverEffect: 'subtle-tint',
  },
});

/** Identity 2: Precision — Linear / Raycast razor-sharp dark utility with keyboard-first density. */
export const LINEAR_PRECISION_IDENTITY: IdentityPack = IdentityPackSchema.parse({
  id: 'linear-precision',
  name: 'Precision',
  description:
    'Dark-first charcoal surfaces, 1px hairlines, monospace metadata, compact rows, and snappy Cmd+K utility.',
  author: 'Tessel',
  version: '1.0.0',
  baseAppearance: 'dark',
  surfaces: {
    canvasBg: '#0D0E11',
    sidebarBg: '#101216',
    cardBg: '#13151A',
    elevatedBg: '#181B22',
    borderColor: 'rgba(255, 255, 255, 0.09)',
    borderWidth: '1px',
    glassBlurPx: 0,
    shadowStyle: 'none',
    accent: '#6366F1',
    accentSoft: 'rgba(99, 102, 241, 0.16)',
    textPrimary: '#F3F4F6',
    textSecondary: '#9CA3AF',
    textMuted: '#6B7280',
  },
  typography: {
    headingFont: 'inter',
    bodyFont: 'inter',
    monoFont: 'jetbrains-mono',
    baseSizePx: 13,
    headingWeight: 500,
    letterSpacing: 'tight',
  },
  geometry: {
    radiusCardPx: 6,
    radiusControlPx: 5,
    radiusPillPx: 6,
    density: 'compact',
    cardPaddingPx: 12,
    gridGapPx: 8,
  },
  layout: {
    chromeStyle: 'linear-precision-rail',
    defaultFeedView: 'compact-list',
    cardAnatomy: 'dense-row',
    readerPresentation: 'split-pane',
    showTopicColors: false,
  },
  motion: {
    preset: 'linear-snappy',
    springStiffness: 520,
    springDamping: 42,
    durationScale: 0.75,
    cardHoverEffect: 'border-glow',
  },
});

/** Identity 3: Gallery — MyMind / Cosmos warm paper editorial canvas with masonry visual rhythm. */
export const EDITORIAL_GALLERY_IDENTITY: IdentityPack = IdentityPackSchema.parse({
  id: 'editorial-gallery',
  name: 'Gallery',
  description:
    'Warm archival paper canvas, editorial serif titles, floating minimal pill bar, and calm masonry flow.',
  author: 'Tessel',
  version: '1.0.0',
  baseAppearance: 'light',
  surfaces: {
    canvasBg: '#FAF8F5',
    sidebarBg: 'rgba(250, 248, 245, 0.88)',
    cardBg: '#FFFFFF',
    elevatedBg: '#FFFFFF',
    borderColor: 'rgba(45, 35, 20, 0.07)',
    borderWidth: '0px',
    glassBlurPx: 12,
    shadowStyle: 'paper',
    accent: '#B45309',
    accentSoft: 'rgba(180, 83, 9, 0.1)',
    textPrimary: '#1F1B16',
    textSecondary: '#575049',
    textMuted: '#8F877D',
  },
  typography: {
    headingFont: 'newsreader',
    bodyFont: 'inter',
    monoFont: 'jetbrains-mono',
    baseSizePx: 15,
    headingWeight: 500,
    letterSpacing: 'editorial',
  },
  geometry: {
    radiusCardPx: 18,
    radiusControlPx: 12,
    radiusPillPx: 999,
    density: 'airy',
    cardPaddingPx: 22,
    gridGapPx: 22,
  },
  layout: {
    chromeStyle: 'floating-minimal-pill',
    defaultFeedView: 'masonry',
    cardAnatomy: 'media-hero',
    readerPresentation: 'centered-modal',
    showTopicColors: true,
  },
  motion: {
    preset: 'editorial-glide',
    springStiffness: 220,
    springDamping: 28,
    durationScale: 1.25,
    cardHoverEffect: 'lift',
  },
});

/** Identity 4: Spaces — Arc / Notion expressive color-tinted frame and playful topic spaces. */
export const ARC_SPACES_IDENTITY: IdentityPack = IdentityPackSchema.parse({
  id: 'arc-spaces',
  name: 'Spaces',
  description:
    'Tinted studio frame, color-coded Arc-style topic spaces, generous curves, and tactile spring energy.',
  author: 'Tessel',
  version: '1.0.0',
  baseAppearance: 'light',
  surfaces: {
    canvasBg: '#F3F0FF',
    sidebarBg: '#EBE5FF',
    cardBg: '#FFFFFF',
    elevatedBg: '#FFFFFF',
    borderColor: 'rgba(91, 33, 182, 0.12)',
    borderWidth: '1px',
    glassBlurPx: 8,
    shadowStyle: 'tactile',
    accent: '#7C3AED',
    accentSoft: 'rgba(124, 58, 237, 0.14)',
    textPrimary: '#1E1B4B',
    textSecondary: '#4C467A',
    textMuted: '#7E78A6',
  },
  typography: {
    headingFont: 'inter',
    bodyFont: 'inter',
    monoFont: 'jetbrains-mono',
    baseSizePx: 14,
    headingWeight: 700,
    letterSpacing: 'normal',
  },
  geometry: {
    radiusCardPx: 16,
    radiusControlPx: 10,
    radiusPillPx: 999,
    density: 'comfortable',
    cardPaddingPx: 18,
    gridGapPx: 16,
  },
  layout: {
    chromeStyle: 'arc-color-spaces',
    defaultFeedView: 'cards',
    cardAnatomy: 'balanced',
    readerPresentation: 'slide-over',
    showTopicColors: true,
  },
  motion: {
    preset: 'arc-bouncy',
    springStiffness: 320,
    springDamping: 24,
    durationScale: 1.05,
    cardHoverEffect: 'subtle-tint',
  },
});

export const DEFAULT_IDENTITY_ID = 'apple-craft' as const;

export const BUILT_IN_IDENTITIES = [
  APPLE_CRAFT_IDENTITY,
  LINEAR_PRECISION_IDENTITY,
  EDITORIAL_GALLERY_IDENTITY,
  ARC_SPACES_IDENTITY,
] as const;

export type BuiltInIdentityId =
  | 'apple-craft'
  | 'linear-precision'
  | 'editorial-gallery'
  | 'arc-spaces';

export const BUILT_IN_IDENTITY_MAP: Readonly<Record<string, IdentityPack>> = Object.fromEntries(
  BUILT_IN_IDENTITIES.map((pack) => [pack.id, pack]),
);

/** Resolves a built-in IdentityPack by slug ID, or returns `undefined` if unknown. */
export function getBuiltInIdentity(id: string): IdentityPack | undefined {
  return BUILT_IN_IDENTITY_MAP[id];
}
