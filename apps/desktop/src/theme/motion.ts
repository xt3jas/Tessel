import {
  compileIdentityPackToVars,
  validateCustomCss,
  type IdentityMotion,
  type IdentityPack,
} from '@tessel/core';
import type { Transition } from 'motion/react';

export const CUSTOM_IDENTITY_STYLE_ID = 'tessel-custom-identity-css';

/** Computes a Motion `<MotionConfig>` transition matching an IdentityPack's motion profile. */
export function computeMotionTransition(motion: IdentityMotion): Transition {
  if (motion.preset === 'reduced') {
    return { duration: 0 };
  }
  if (motion.preset === 'apple-spring' || motion.preset === 'arc-bouncy') {
    return {
      type: 'spring',
      stiffness: motion.springStiffness,
      damping: motion.springDamping,
    };
  }
  if (motion.preset === 'linear-snappy') {
    return {
      duration: Math.max(0.08, 0.14 * motion.durationScale),
      ease: [0.23, 1, 0.32, 1],
    };
  }
  // editorial-glide
  return {
    duration: Math.max(0.14, 0.28 * motion.durationScale),
    ease: [0.23, 1, 0.32, 1],
  };
}

/** Resolves `light` / `dark` / `system` to a concrete appearance mode. */
export function resolveAppearance(
  baseAppearance: IdentityPack['baseAppearance'],
): 'light' | 'dark' {
  if (baseAppearance === 'light' || baseAppearance === 'dark') {
    return baseAppearance;
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

/**
 * Synchronously compiles and applies all 5 dimensions of an `IdentityPack`
 * onto `:root` (CSS variables + semantic `data-tessel-*` attributes + sanitized scoped CSS).
 */
export function applyIdentityToDocument(
  pack: IdentityPack,
  rootEl?: HTMLElement,
  doc?: Document,
): 'light' | 'dark' {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : undefined);
  const targetRoot = rootEl ?? targetDoc?.documentElement;
  const appearance = resolveAppearance(pack.baseAppearance);

  if (!targetRoot) {
    return appearance;
  }

  const vars = compileIdentityPackToVars(pack);
  for (const [prop, val] of Object.entries(vars)) {
    targetRoot.style.setProperty(prop, val);
  }

  targetRoot.setAttribute('data-tessel-identity', pack.id);
  targetRoot.setAttribute('data-tessel-appearance', appearance);
  targetRoot.setAttribute('data-tessel-chrome', pack.layout.chromeStyle);
  targetRoot.setAttribute('data-tessel-density', pack.geometry.density);
  targetRoot.setAttribute('data-tessel-hover', pack.motion.cardHoverEffect);
  targetRoot.setAttribute('data-tessel-motion', pack.motion.preset);
  targetRoot.style.colorScheme = appearance;

  if (targetDoc) {
    const existingTag = targetDoc.getElementById(CUSTOM_IDENTITY_STYLE_ID);
    const trimmedCss = pack.customCss?.trim() ?? '';
    if (trimmedCss.length > 0) {
      const check = validateCustomCss(trimmedCss);
      if (check.ok) {
        const styleEl =
          existingTag instanceof HTMLStyleElement
            ? existingTag
            : targetDoc.createElement('style');
        styleEl.id = CUSTOM_IDENTITY_STYLE_ID;
        styleEl.textContent = check.css;
        if (!styleEl.parentElement && targetDoc.head) {
          targetDoc.head.appendChild(styleEl);
        }
      } else if (existingTag) {
        existingTag.remove();
      }
    } else if (existingTag) {
      existingTag.remove();
    }
  }

  return appearance;
}
