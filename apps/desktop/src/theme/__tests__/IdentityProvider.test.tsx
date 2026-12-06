import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  APPLE_CRAFT_IDENTITY,
  EDITORIAL_GALLERY_IDENTITY,
  LINEAR_PRECISION_IDENTITY,
} from '@tessel/core';

import { createBrowserFallbackBridge } from '../../bridge/index.js';
import {
  CUSTOM_IDENTITY_STYLE_ID,
  IdentityProvider,
  computeMotionTransition,
  useIdentity,
  type IdentityContextValue,
} from '../index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function IdentityProbe({ onReady }: { onReady: (ctx: IdentityContextValue) => void }) {
  const ctx = useIdentity();
  onReady(ctx);
  return <div data-testid="identity-probe">{ctx.activeIdentity.id}</div>;
}

describe('IdentityProvider runtime', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    document.getElementById(CUSTOM_IDENTITY_STYLE_ID)?.remove();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    document.getElementById(CUSTOM_IDENTITY_STYLE_ID)?.remove();
  });

  it('compiles and applies CSS vars and semantic attributes synchronously when switching identities', async () => {
    const bridge = createBrowserFallbackBridge({ persist: false });
    let latestCtx!: IdentityContextValue;

    await act(async () => {
      root.render(
        <IdentityProvider bridge={bridge}>
          <IdentityProbe
            onReady={(ctx) => {
              latestCtx = ctx;
            }}
          />
        </IdentityProvider>,
      );
    });

    expect(document.documentElement.getAttribute('data-tessel-identity')).toBe('apple-craft');
    expect(document.documentElement.getAttribute('data-tessel-appearance')).toBe('light');
    expect(document.documentElement.style.getPropertyValue('--tessel-bg-canvas')).toBe(
      APPLE_CRAFT_IDENTITY.surfaces.canvasBg,
    );

    await act(async () => {
      await latestCtx.selectIdentity('linear-precision');
    });

    expect(document.documentElement.getAttribute('data-tessel-identity')).toBe('linear-precision');
    expect(document.documentElement.getAttribute('data-tessel-appearance')).toBe('dark');
    expect(document.documentElement.getAttribute('data-tessel-chrome')).toBe(
      'linear-precision-rail',
    );
    expect(document.documentElement.getAttribute('data-tessel-density')).toBe('compact');
    expect(document.documentElement.style.getPropertyValue('--tessel-bg-canvas')).toBe(
      LINEAR_PRECISION_IDENTITY.surfaces.canvasBg,
    );
    expect(await bridge.getSetting<string>('active_identity_id')).toBe('linear-precision');
  });

  it('supports live preview override, patch application, and instant rollback', async () => {
    const bridge = createBrowserFallbackBridge({ persist: false });
    let latestCtx!: IdentityContextValue;

    await act(async () => {
      root.render(
        <IdentityProvider bridge={bridge}>
          <IdentityProbe
            onReady={(ctx) => {
              latestCtx = ctx;
            }}
          />
        </IdentityProvider>,
      );
    });

    await act(async () => {
      latestCtx.previewIdentityPack(EDITORIAL_GALLERY_IDENTITY);
    });
    expect(latestCtx.isPreviewing).toBe(true);
    expect(document.documentElement.getAttribute('data-tessel-identity')).toBe('editorial-gallery');

    await act(async () => {
      latestCtx.previewPatch({
        surfaces: { accent: '#D97706' },
      });
    });
    expect(document.documentElement.style.getPropertyValue('--tessel-accent')).toBe('#D97706');

    await act(async () => {
      latestCtx.previewIdentityPack(null);
    });
    expect(latestCtx.isPreviewing).toBe(false);
    expect(document.documentElement.getAttribute('data-tessel-identity')).toBe('apple-craft');
  });

  it('injects safe customCss and rejects/strips unsafe patterns', async () => {
    const bridge = createBrowserFallbackBridge({ persist: false });
    let latestCtx!: IdentityContextValue;

    await act(async () => {
      root.render(
        <IdentityProvider bridge={bridge}>
          <IdentityProbe
            onReady={(ctx) => {
              latestCtx = ctx;
            }}
          />
        </IdentityProvider>,
      );
    });

    await act(async () => {
      latestCtx.previewIdentityPack({
        ...APPLE_CRAFT_IDENTITY,
        id: 'custom-safe',
        customCss: '.tessel-card { border-style: dashed; }',
      });
    });

    const styleEl = document.getElementById(CUSTOM_IDENTITY_STYLE_ID);
    expect(styleEl?.textContent).toContain('border-style: dashed');

    expect(() =>
      latestCtx.previewPatch({
        customCss: '@import url("https://evil.example/leak.css");',
      }),
    ).toThrow();
  });

  it('computes Motion transitions matching each preset profile', () => {
    expect(computeMotionTransition(APPLE_CRAFT_IDENTITY.motion)).toMatchObject({
      type: 'spring',
      stiffness: APPLE_CRAFT_IDENTITY.motion.springStiffness,
    });
    expect(computeMotionTransition(LINEAR_PRECISION_IDENTITY.motion)).toMatchObject({
      ease: [0.23, 1, 0.32, 1],
    });
    expect(
      computeMotionTransition({
        ...APPLE_CRAFT_IDENTITY.motion,
        preset: 'reduced',
      }),
    ).toEqual({ duration: 0 });
  });
});
