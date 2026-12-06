import { z } from 'zod';
import { applyIdentityPatch } from '../identity/compiler.js';
import {
  IdentityPatchSchema,
  type IdentityPack,
  type IdentityPatch,
} from '../identity/schema.js';
import type { Bookmark } from '../schemas/bookmark.js';
import type { AIProviderConfig } from '../schemas/config.js';
import type { Topic } from '../schemas/organization.js';
import {
  AIOrchestratorError,
  callProviderChat,
  callProviderEmbeddings,
  type AIRequestOptions,
  type AIRuntimeCredentials,
} from './providers.js';

export interface AIBookmarkClassification {
  bookmarkId: string;
  topicId: string | null;
  topicSlug: string | null;
  tags: string[];
  summary: string;
}

const AIBatchClassificationResponseSchema = z.object({
  items: z.array(
    z.object({
      bookmarkId: z.string().min(1),
      topicSlug: z.string().nullable().optional(),
      tags: z.array(z.string()).default([]),
      summary: z.string().default(''),
    }),
  ),
});

const AIThemePatchResponseSchema = z.object({
  reasoning: z.string().default(''),
  patch: z.record(z.unknown()),
});

/** Extracts and parses JSON from an LLM response, stripping optional markdown fences. */
export function extractJsonFromModelText(raw: string): unknown {
  let candidate = raw.trim();
  const fencedMatch = candidate.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fencedMatch?.[1]) {
    candidate = fencedMatch[1].trim();
  }

  try {
    return JSON.parse(candidate);
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
      } catch {
        // Fall through to structured error below
      }
    }
    throw new AIOrchestratorError(
      'INVALID_JSON_RESPONSE',
      'Model response did not contain valid JSON.',
    );
  }
}

function normalizeTagName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

/**
 * Classifies a batch of bookmarks into existing topics, normalized tags, and 1-line summaries
 * using the user's on-device BYOK AI provider.
 */
export async function classifyBookmarksBatch(
  bookmarks: readonly Pick<Bookmark, 'id' | 'authorHandle' | 'text' | 'links' | 'contentType'>[],
  topics: readonly Pick<Topic, 'id' | 'slug' | 'name' | 'description'>[],
  config: AIProviderConfig,
  credentials: AIRuntimeCredentials,
  options: AIRequestOptions = {},
): Promise<AIBookmarkClassification[]> {
  if (bookmarks.length === 0) {
    return [];
  }

  const topicBySlug = new Map(topics.map((t) => [t.slug, t]));
  const knownBookmarkIds = new Set(bookmarks.map((b) => b.id));

  const systemPrompt = [
    'You organize X (Twitter) bookmarks for a personal library.',
    'Return ONLY a JSON object of shape:',
    '{"items":[{"bookmarkId":"...","topicSlug":"<slug or null>","tags":["tag-1","tag-2"],"summary":"1 concise sentence <= 160 chars"}]}',
    'Rules:',
    '- Pick topicSlug ONLY from the provided topics list (or null if none fit).',
    '- Provide 2 to 5 short lowercase kebab-case tags per bookmark.',
    '- Do not invent bookmarkIds; copy each bookmarkId verbatim.',
  ].join('\n');

  const userPayload = {
    topics: topics.map((t) => ({
      slug: t.slug,
      name: t.name,
      description: t.description ?? '',
    })),
    bookmarks: bookmarks.map((b) => ({
      bookmarkId: b.id,
      authorHandle: b.authorHandle,
      contentType: b.contentType,
      domains: b.links.map((l) => l.domain),
      text: b.text.slice(0, 800),
    })),
  };

  const completion = await callProviderChat(
    config,
    credentials,
    {
      systemPrompt,
      userPrompt: JSON.stringify(userPayload),
      jsonMode: true,
      temperature: 0.1,
    },
    options,
  );

  const rawJson = extractJsonFromModelText(completion.text);
  const parsed = AIBatchClassificationResponseSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw new AIOrchestratorError(
      'VALIDATION_ERROR',
      `Batch classification output failed schema validation: ${parsed.error.message}`,
    );
  }

  const results: AIBookmarkClassification[] = [];
  for (const item of parsed.data.items) {
    if (!knownBookmarkIds.has(item.bookmarkId)) {
      continue;
    }

    const matchedTopic = item.topicSlug ? topicBySlug.get(item.topicSlug) : undefined;
    const dedupedTags: string[] = [];
    for (const rawTag of item.tags) {
      const normalized = normalizeTagName(rawTag);
      if (normalized && !dedupedTags.includes(normalized)) {
        dedupedTags.push(normalized);
        if (dedupedTags.length >= 5) break;
      }
    }

    results.push({
      bookmarkId: item.bookmarkId,
      topicId: matchedTopic ? matchedTopic.id : null,
      topicSlug: matchedTopic ? matchedTopic.slug : null,
      tags: dedupedTags,
      summary: item.summary.replace(/\s+/g, ' ').trim().slice(0, 200),
    });
  }

  return results;
}

/** Generates L2-normalized Float32 embeddings and verifies cardinality matches input texts. */
export async function embedTexts(
  texts: readonly string[],
  config: AIProviderConfig,
  credentials: AIRuntimeCredentials,
  options: AIRequestOptions = {},
): Promise<{ model: string; vectors: Float32Array[] }> {
  const result = await callProviderEmbeddings(config, credentials, texts, options);
  if (result.vectors.length !== texts.length) {
    throw new AIOrchestratorError(
      'INVALID_JSON_RESPONSE',
      `Expected ${texts.length} embeddings, received ${result.vectors.length}.`,
    );
  }
  return result;
}

const THEME_DESIGNER_SYSTEM_PROMPT = [
  'You are the Tessel AI Theme Designer. Translate a natural-language UI/UX request into a strict JSON patch.',
  'Respond ONLY with JSON matching: {"reasoning":"short explanation","patch":{...}}',
  'Allowed patch keys (omit unchanged fields, NO unknown keys allowed):',
  '- name: string (1-60 chars)',
  '- description: string (<=240 chars)',
  '- baseAppearance: "light" | "dark" | "system"',
  '- surfaces: { canvasBg, sidebarBg, cardBg, elevatedBg, borderColor, accent, accentSoft, textPrimary, textSecondary, textMuted (valid #RRGGBB, #RRGGBBAA, rgb(), rgba(), hsl(), hsla()), borderWidth: "0px"|"1px"|"1.5px", glassBlurPx: int 0..48, shadowStyle: "none"|"subtle"|"tactile"|"paper" }',
  '- typography: { headingFont: "sf-pro"|"inter"|"newsreader"|"instrument-serif"|"jetbrains-mono", bodyFont: "sf-pro"|"inter"|"newsreader"|"system-ui", monoFont: "jetbrains-mono"|"sf-mono", baseSizePx: int 12..18, headingWeight: 400|500|600|700, letterSpacing: "tight"|"normal"|"editorial" }',
  '- geometry: { radiusCardPx: int 0..28, radiusControlPx: int 0..20, radiusPillPx: int 0..999, density: "compact"|"comfortable"|"airy", cardPaddingPx: int 8..32, gridGapPx: int 6..32 }',
  '- layout: { chromeStyle: "macos-vibrant-rail"|"linear-precision-rail"|"floating-minimal-pill"|"arc-color-spaces", defaultFeedView: "cards"|"masonry"|"compact-list"|"tri-pane", cardAnatomy: "balanced"|"media-hero"|"dense-row"|"editorial-quote", readerPresentation: "slide-over"|"split-pane"|"centered-modal", showTopicColors: boolean }',
  '- motion: { preset: "apple-spring"|"linear-snappy"|"editorial-glide"|"arc-bouncy"|"reduced", springStiffness: 80..800, springDamping: 10..60, durationScale: 0..2, cardHoverEffect: "lift"|"border-glow"|"subtle-tint"|"none" }',
  '- customCss: optional scoped CSS string (NEVER include @import, url(), expression(), javascript:, or </style).',
].join('\n');

/**
 * Safely generates and validates an `IdentityPatch` + immutable `previewPack`
 * from a natural-language user prompt in Theme Studio.
 */
export async function generateThemePatch(
  basePack: IdentityPack,
  userPrompt: string,
  config: AIProviderConfig,
  credentials: AIRuntimeCredentials,
  options: AIRequestOptions = {},
): Promise<{ reasoning: string; patch: IdentityPatch; previewPack: IdentityPack }> {
  const trimmedPrompt = userPrompt.trim();
  if (!trimmedPrompt) {
    throw new AIOrchestratorError('VALIDATION_ERROR', 'Theme prompt must be non-empty.');
  }

  const completion = await callProviderChat(
    config,
    credentials,
    {
      systemPrompt: THEME_DESIGNER_SYSTEM_PROMPT,
      userPrompt: JSON.stringify({
        currentIdentity: basePack,
        request: trimmedPrompt,
      }),
      jsonMode: true,
      temperature: 0.3,
    },
    options,
  );

  const rawJson = extractJsonFromModelText(completion.text);
  const envelopeParsed = AIThemePatchResponseSchema.safeParse(rawJson);
  if (!envelopeParsed.success) {
    throw new AIOrchestratorError(
      'VALIDATION_ERROR',
      `Theme designer response must include a "patch" object: ${envelopeParsed.error.message}`,
    );
  }

  try {
    const patch = IdentityPatchSchema.parse(envelopeParsed.data.patch);
    const previewPack = applyIdentityPatch(basePack, patch);
    return {
      reasoning: envelopeParsed.data.reasoning.trim(),
      patch,
      previewPack,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid theme patch';
    throw new AIOrchestratorError(
      'VALIDATION_ERROR',
      `Generated theme patch failed security/schema validation: ${message}`,
    );
  }
}
