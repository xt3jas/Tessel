import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  APPLE_CRAFT_IDENTITY,
  BUILT_IN_IDENTITIES,
  DEFAULT_IDENTITY_ID,
  IdentityPackSchema,
  applyIdentityPatch,
  type IdentityPack,
} from '@tessel/core';
import { MotionConfig, type Transition } from 'motion/react';

import { getTesselBridge, type TesselBridge } from '../bridge/index.js';
import { applyIdentityToDocument, computeMotionTransition, resolveAppearance } from './motion.js';

export const ACTIVE_IDENTITY_SETTING_KEY = 'active_identity_id';

export interface IdentityContextValue {
  activeIdentity: IdentityPack;
  committedIdentity: IdentityPack;
  allIdentities: IdentityPack[];
  isPreviewing: boolean;
  resolvedAppearance: 'light' | 'dark';
  motionTransition: Transition;
  selectIdentity: (id: string) => Promise<void>;
  previewIdentityPack: (pack: IdentityPack | null) => void;
  previewPatch: (rawPatch: unknown) => IdentityPack;
  saveCustomIdentity: (pack: IdentityPack) => Promise<IdentityPack>;
}

const IdentityContext = createContext<IdentityContextValue | null>(null);

function resolveInitialPack(initialIdentityId?: string): IdentityPack {
  if (!initialIdentityId) return APPLE_CRAFT_IDENTITY;
  return (
    BUILT_IN_IDENTITIES.find((item) => item.id === initialIdentityId) ?? APPLE_CRAFT_IDENTITY
  );
}

export interface IdentityProviderProps {
  bridge?: TesselBridge;
  initialIdentityId?: string;
  children: ReactNode;
}

/**
 * Provides declarative 5D IdentityPack state, live preview/rollback, persistent custom packs,
 * synchronous CSS variable compilation, and global Motion spring configuration.
 */
export function IdentityProvider({
  bridge,
  initialIdentityId = DEFAULT_IDENTITY_ID,
  children,
}: IdentityProviderProps) {
  const activeBridge = useMemo(() => bridge ?? getTesselBridge(), [bridge]);

  const [customIdentities, setCustomIdentities] = useState<IdentityPack[]>([]);
  const [committedId, setCommittedId] = useState<string>(
    () => resolveInitialPack(initialIdentityId).id,
  );
  const [previewPack, setPreviewPack] = useState<IdentityPack | null>(null);

  const allIdentities = useMemo<IdentityPack[]>(() => {
    const merged = new Map<string, IdentityPack>();
    for (const pack of BUILT_IN_IDENTITIES) {
      merged.set(pack.id, pack);
    }
    for (const custom of customIdentities) {
      merged.set(custom.id, custom);
    }
    return Array.from(merged.values());
  }, [customIdentities]);

  const committedIdentity = useMemo<IdentityPack>(
    () => allIdentities.find((p) => p.id === committedId) ?? APPLE_CRAFT_IDENTITY,
    [allIdentities, committedId],
  );

  const activeIdentity = previewPack ?? committedIdentity;
  const [resolvedAppearance, setResolvedAppearance] = useState<'light' | 'dark'>(() =>
    resolveAppearance(activeIdentity.baseAppearance),
  );

  // Hydrate persisted active identity and user-saved custom packs from SQLite / fallback.
  useEffect(() => {
    let cancelled = false;

    async function hydrate() {
      try {
        const [savedPacks, savedId] = await Promise.all([
          activeBridge.listIdentityPacks(),
          activeBridge.getSetting<string>(ACTIVE_IDENTITY_SETTING_KEY),
        ]);
        if (cancelled) return;

        const validatedCustom: IdentityPack[] = [];
        for (const rawPack of savedPacks) {
          const parsed = IdentityPackSchema.safeParse(rawPack);
          if (parsed.success) {
            validatedCustom.push(parsed.data);
          }
        }
        if (validatedCustom.length > 0) {
          setCustomIdentities(validatedCustom);
        }
        if (typeof savedId === 'string' && savedId.trim().length > 0) {
          setCommittedId(savedId.trim());
        }
      } catch {
        // Keep built-in default smoothly if persistence isn't ready.
      }
    }

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [activeBridge]);

  useLayoutEffect(() => {
    const nextAppearance = applyIdentityToDocument(activeIdentity);
    setResolvedAppearance(nextAppearance);
  }, [activeIdentity]);

  // Listen for OS light/dark changes when activeIdentity uses `system` appearance.
  useEffect(() => {
    if (
      activeIdentity.baseAppearance !== 'system' ||
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return;
    }

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      const nextAppearance = applyIdentityToDocument(activeIdentity);
      setResolvedAppearance(nextAppearance);
    };
    mediaQuery.addEventListener('change', onChange);
    return () => mediaQuery.removeEventListener('change', onChange);
  }, [activeIdentity]);

  const selectIdentity = useCallback(
    async (id: string) => {
      const exists = allIdentities.some((p) => p.id === id);
      if (!exists) {
        throw new Error(`Unknown identity pack: ${id}`);
      }
      setCommittedId(id);
      setPreviewPack(null);
      await activeBridge.setSetting(ACTIVE_IDENTITY_SETTING_KEY, id);
    },
    [activeBridge, allIdentities],
  );

  const previewIdentityPack = useCallback((pack: IdentityPack | null) => {
    if (pack === null) {
      setPreviewPack(null);
      return;
    }
    const validated = IdentityPackSchema.parse(pack);
    setPreviewPack(validated);
  }, []);

  const previewPatch = useCallback(
    (rawPatch: unknown): IdentityPack => {
      const patched = applyIdentityPatch(activeIdentity, rawPatch);
      setPreviewPack(patched);
      return patched;
    },
    [activeIdentity],
  );

  const saveCustomIdentity = useCallback(
    async (pack: IdentityPack): Promise<IdentityPack> => {
      const validated = IdentityPackSchema.parse(pack);
      const now = new Date().toISOString();
      await activeBridge.saveIdentityPack(validated.id, validated, now);
      await activeBridge.setSetting(ACTIVE_IDENTITY_SETTING_KEY, validated.id, now);
      setCustomIdentities((prev) => {
        const idx = prev.findIndex((p) => p.id === validated.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = validated;
          return next;
        }
        return [...prev, validated];
      });
      setCommittedId(validated.id);
      setPreviewPack(null);
      return validated;
    },
    [activeBridge],
  );

  const motionTransition = useMemo(
    () => computeMotionTransition(activeIdentity.motion),
    [activeIdentity.motion],
  );

  const value = useMemo<IdentityContextValue>(
    () => ({
      activeIdentity,
      committedIdentity,
      allIdentities,
      isPreviewing: previewPack !== null,
      resolvedAppearance,
      motionTransition,
      selectIdentity,
      previewIdentityPack,
      previewPatch,
      saveCustomIdentity,
    }),
    [
      activeIdentity,
      committedIdentity,
      allIdentities,
      previewPack,
      resolvedAppearance,
      motionTransition,
      selectIdentity,
      previewIdentityPack,
      previewPatch,
      saveCustomIdentity,
    ],
  );

  return (
    <IdentityContext.Provider value={value}>
      <MotionConfig
        transition={motionTransition}
        reducedMotion={activeIdentity.motion.preset === 'reduced' ? 'always' : 'user'}
      >
        {children}
      </MotionConfig>
    </IdentityContext.Provider>
  );
}

/** Reads the active 5D UI/UX identity runtime context. */
export function useIdentity(): IdentityContextValue {
  const ctx = useContext(IdentityContext);
  if (!ctx) {
    throw new Error('useIdentity must be used within an <IdentityProvider>.');
  }
  return ctx;
}
