import { describe, expect, it } from 'vitest';
import {
  APPLE_CRAFT_IDENTITY,
  BUILT_IN_IDENTITIES,
  DEFAULT_IDENTITY_ID,
  EDITORIAL_GALLERY_IDENTITY,
  IdentityPackSchema,
  IdentityPatchSchema,
  LINEAR_PRECISION_IDENTITY,
  applyIdentityPatch,
  compileIdentityPackToVars,
  getBuiltInIdentity,
  parseIdentityPackJson,
  serializeIdentityPack,
  validateCustomCss,
} from '../../index.js';

describe('built-in IdentityPack presets', () => {
  it('validates all 4 flagship identities with unique IDs, chrome styles, and motion presets', () => {
    expect(BUILT_IN_IDENTITIES).toHaveLength(4);
    expect(DEFAULT_IDENTITY_ID).toBe('apple-craft');

    const ids = new Set(BUILT_IN_IDENTITIES.map((p) => p.id));
    const chromes = new Set(BUILT_IN_IDENTITIES.map((p) => p.layout.chromeStyle));
    const motions = new Set(BUILT_IN_IDENTITIES.map((p) => p.motion.preset));

    expect(ids.size).toBe(4);
    expect(chromes.size).toBe(4);
    expect(motions.size).toBe(4);

    for (const pack of BUILT_IN_IDENTITIES) {
      expect(() => IdentityPackSchema.parse(pack)).not.toThrow();
      expect(getBuiltInIdentity(pack.id)?.name).toBe(pack.name);
    }

    expect(getBuiltInIdentity('non-existent-identity')).toBeUndefined();
  });
});

describe('compileIdentityPackToVars', () => {
  it('compiles complete --tessel-* CSS custom properties for every preset', () => {
    for (const pack of BUILT_IN_IDENTITIES) {
      const vars = compileIdentityPackToVars(pack);
      const entries = Object.entries(vars);
      expect(entries.length).toBeGreaterThanOrEqual(28);

      for (const [key, value] of entries) {
        expect(key.startsWith('--tessel-')).toBe(true);
        expect(value).toBeTruthy();
        expect(value).not.toContain('undefined');
        expect(value).not.toContain('NaN');
      }
    }

    const appleVars = compileIdentityPackToVars(APPLE_CRAFT_IDENTITY);
    expect(appleVars['--tessel-glass-blur']).toBe('20px');

    const linearVars = compileIdentityPackToVars(LINEAR_PRECISION_IDENTITY);
    const editorialVars = compileIdentityPackToVars(EDITORIAL_GALLERY_IDENTITY);

    expect(linearVars['--tessel-glass-blur']).toBe('0px');
    expect(Number.parseInt(linearVars['--tessel-motion-fast'] ?? '0', 10)).toBeLessThan(
      Number.parseInt(editorialVars['--tessel-motion-fast'] ?? '0', 10),
    );
  });
});

describe('applyIdentityPatch & serialization', () => {
  it('applies partial nested patches immutably without mutating the base pack', () => {
    const beforeAccent = APPLE_CRAFT_IDENTITY.surfaces.accent;
    const beforeRadius = APPLE_CRAFT_IDENTITY.geometry.radiusCardPx;

    const patched = applyIdentityPatch(APPLE_CRAFT_IDENTITY, {
      name: 'Warm Stationery',
      surfaces: {
        canvasBg: '#F9F4EC',
        accent: '#C2410C',
      },
      typography: {
        headingFont: 'instrument-serif',
      },
      geometry: {
        radiusCardPx: 20,
      },
    });

    expect(patched.name).toBe('Warm Stationery');
    expect(patched.surfaces.canvasBg).toBe('#F9F4EC');
    expect(patched.surfaces.accent).toBe('#C2410C');
    expect(patched.surfaces.cardBg).toBe(APPLE_CRAFT_IDENTITY.surfaces.cardBg);
    expect(patched.typography.headingFont).toBe('instrument-serif');
    expect(patched.geometry.radiusCardPx).toBe(20);
    expect(patched.motion).toEqual(APPLE_CRAFT_IDENTITY.motion);

    // Base constant remains untouched
    expect(APPLE_CRAFT_IDENTITY.surfaces.accent).toBe(beforeAccent);
    expect(APPLE_CRAFT_IDENTITY.geometry.radiusCardPx).toBe(beforeRadius);
  });

  it('round-trips valid IdentityPack JSON via serializeIdentityPack / parseIdentityPackJson', () => {
    const withCss = applyIdentityPatch(EDITORIAL_GALLERY_IDENTITY, {
      customCss: '.tessel-card { letter-spacing: 0.01em; }',
    });

    const json = serializeIdentityPack(withCss);
    const reparsed = parseIdentityPackJson(json);
    expect(reparsed).toEqual(withCss);
  });
});

describe('security & schema strictness', () => {
  it('rejects unknown injected keys and CSS color token injection', () => {
    expect(() =>
      IdentityPatchSchema.parse({
        unexpectedField: true,
      }),
    ).toThrow();

    expect(() =>
      applyIdentityPatch(APPLE_CRAFT_IDENTITY, {
        surfaces: {
          accent: '#FFFFFF; background: red',
        },
      }),
    ).toThrow();

    expect(() =>
      IdentityPackSchema.parse({
        ...APPLE_CRAFT_IDENTITY,
        extraSecret: 'nope',
      }),
    ).toThrow();
  });

  it('rejects dangerous customCss directives and accepts benign CSS', () => {
    const unsafePayloads = [
      '@import url("https://evil.example/a.css");',
      '.card { background: url(https://evil.example/track.png); }',
      '.card { width: expression(alert(1)); }',
      '.card { background: javascript:alert(1); }',
      '.card { behavior: url(xss.htc); }',
      '.card { color: red; }</style><script>alert(1)</script>',
    ];

    for (const css of unsafePayloads) {
      expect(validateCustomCss(css).ok).toBe(false);
      expect(() =>
        applyIdentityPatch(APPLE_CRAFT_IDENTITY, { customCss: css }),
      ).toThrow();

      const maliciousJson = JSON.stringify({
        ...APPLE_CRAFT_IDENTITY,
        customCss: css,
      });
      expect(() => parseIdentityPackJson(maliciousJson)).toThrow();
    }

    const safeCss = '.tessel-card { transition: transform 180ms ease; }';
    expect(validateCustomCss(safeCss)).toEqual({ ok: true, css: safeCss });
  });
});
