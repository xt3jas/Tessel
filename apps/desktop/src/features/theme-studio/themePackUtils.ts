import {
  BUILT_IN_IDENTITIES,
  IdentityPackSchema,
  validateCustomCss,
  type IdentityPack,
} from '@tessel/core';

const BUILT_IN_ID_SET: ReadonlySet<string> = new Set(BUILT_IN_IDENTITIES.map((pack) => pack.id));

/** Returns `true` if `id` is one of the 4 immutable built-in flagship identities. */
export function isBuiltInIdentityId(id: string): boolean {
  return BUILT_IN_ID_SET.has(id);
}

/** Normalizes any string into a valid `SlugSchema` identity ID (2..60 lowercase kebab chars). */
export function slugifyIdentityId(raw: string): string {
  const normalized = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');

  if (normalized.length < 2) {
    return 'custom-theme';
  }
  return normalized;
}

/**
 * Prepares a draft `IdentityPack` for persistence as a custom user theme without ever
 * overwriting the 4 built-in flagship identity IDs.
 */
export function prepareCustomPackForSave(draft: IdentityPack): IdentityPack {
  const trimmedName = draft.name.trim() || 'Custom Identity';
  let candidateId = slugifyIdentityId(draft.id);

  if (isBuiltInIdentityId(candidateId)) {
    const nameSlug = slugifyIdentityId(trimmedName);
    candidateId = isBuiltInIdentityId(nameSlug) ? `${nameSlug}-custom` : nameSlug;
    if (isBuiltInIdentityId(candidateId)) {
      candidateId = `${candidateId}-remix`;
    }
  }

  const candidate: IdentityPack = {
    ...draft,
    id: candidateId,
    name: trimmedName.slice(0, 60),
    author: draft.author.trim() || 'Custom',
  };

  const validated = IdentityPackSchema.parse(candidate);
  if (validated.customCss !== undefined) {
    const cssCheck = validateCustomCss(validated.customCss);
    if (!cssCheck.ok) {
      throw new Error(cssCheck.reason);
    }
  }
  return validated;
}

/** Summarizes the key visual differences between two `IdentityPack` manifests. */
export function summarizeIdentityChanges(before: IdentityPack, after: IdentityPack): string[] {
  const changes: string[] = [];

  if (before.baseAppearance !== after.baseAppearance) {
    changes.push(`Appearance → ${after.baseAppearance}`);
  }
  if (before.surfaces.accent.toLowerCase() !== after.surfaces.accent.toLowerCase()) {
    changes.push(`Accent → ${after.surfaces.accent}`);
  }
  if (before.surfaces.canvasBg.toLowerCase() !== after.surfaces.canvasBg.toLowerCase()) {
    changes.push(`Canvas → ${after.surfaces.canvasBg}`);
  }
  if (before.surfaces.glassBlurPx !== after.surfaces.glassBlurPx) {
    changes.push(`Glass blur → ${after.surfaces.glassBlurPx}px`);
  }
  if (before.surfaces.shadowStyle !== after.surfaces.shadowStyle) {
    changes.push(`Shadow → ${after.surfaces.shadowStyle}`);
  }
  if (before.typography.headingFont !== after.typography.headingFont) {
    changes.push(`Heading font → ${after.typography.headingFont}`);
  }
  if (before.typography.bodyFont !== after.typography.bodyFont) {
    changes.push(`Body font → ${after.typography.bodyFont}`);
  }
  if (before.typography.baseSizePx !== after.typography.baseSizePx) {
    changes.push(`Text size → ${after.typography.baseSizePx}px`);
  }
  if (before.geometry.density !== after.geometry.density) {
    changes.push(`Density → ${after.geometry.density}`);
  }
  if (before.geometry.radiusCardPx !== after.geometry.radiusCardPx) {
    changes.push(`Card radius → ${after.geometry.radiusCardPx}px`);
  }
  if (before.layout.chromeStyle !== after.layout.chromeStyle) {
    changes.push(`Chrome → ${after.layout.chromeStyle}`);
  }
  if (before.layout.defaultFeedView !== after.layout.defaultFeedView) {
    changes.push(`Feed view → ${after.layout.defaultFeedView}`);
  }
  if (before.layout.cardAnatomy !== after.layout.cardAnatomy) {
    changes.push(`Card anatomy → ${after.layout.cardAnatomy}`);
  }
  if (before.motion.preset !== after.motion.preset) {
    changes.push(`Motion → ${after.motion.preset}`);
  }
  if ((before.customCss ?? '') !== (after.customCss ?? '')) {
    changes.push('Updated scoped CSS');
  }

  return changes;
}
