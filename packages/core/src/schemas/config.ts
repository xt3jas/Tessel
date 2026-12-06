import { z } from 'zod';
import { IsoTimestampSchema } from './common.js';

/** Onboarding organization philosophy chosen by the user (switchable anytime). */
export const WorkspacePresetSchema = z.enum([
  'auto-topics',
  'visual-brain',
  'reading-queue',
  'folders-rules',
]);

/** Supported optional BYOK or local AI providers (keys live strictly in OS Keychain). */
export const AIProviderIdSchema = z.enum([
  'none',
  'openai',
  'gemini',
  'anthropic',
  'openrouter',
  'ollama',
]);

/**
 * Non-secret AI configuration persisted locally.
 * Strict mode prevents secret fields like `apiKey` from ever entering persisted config.
 */
export const AIProviderConfigSchema = z
  .object({
    provider: AIProviderIdSchema.default('none'),
    enabled: z.boolean().default(false),
    model: z.string().min(1).optional(),
    embeddingModel: z.string().min(1).optional(),
    baseUrl: z.string().url().optional(),
    autoClassifyOnSync: z.boolean().default(true),
    autoEmbedOnSync: z.boolean().default(false),
  })
  .strict();

/** Active bookmark ingestion source adapter. */
export const SyncAdapterSchema = z.enum([
  'x_session',
  'x_api_v2',
  'json_import',
  'demo',
]);

/** Bookmark ingestion & Phase 2 opt-in E2EE cloud sync preferences. */
export const SyncConfigSchema = z.object({
  adapter: SyncAdapterSchema.default('demo'),
  autoSyncEnabled: z.boolean().default(true),
  intervalMinutes: z.number().int().min(5).max(1440).default(30),
  lastSyncedAt: IsoTimestampSchema.nullable().default(null),
  cloudE2eeEnabled: z.boolean().default(false),
  cloudRelayUrl: z.string().url().optional(),
});

/** Directory layout used when mirroring bookmarks to a local Obsidian vault. */
export const ObsidianSubfolderModeSchema = z.enum(['flat', 'by_topic', 'by_month']);

/** Live local Obsidian vault mirroring preferences. */
export const ObsidianConfigSchema = z.object({
  enabled: z.boolean().default(false),
  vaultPath: z.string().min(1).nullable().default(null),
  subfolderMode: ObsidianSubfolderModeSchema.default('by_topic'),
  includeThreadReplies: z.boolean().default(true),
  autoMirrorOnSync: z.boolean().default(true),
});

/** Top-level persisted application settings (excluding OS Keychain secrets). */
export const AppSettingsSchema = z.object({
  workspacePreset: WorkspacePresetSchema.default('auto-topics'),
  activeIdentityId: z.string().min(1).default('apple-craft'),
  onboardingCompleted: z.boolean().default(false),
  sync: SyncConfigSchema.default({}),
  ai: AIProviderConfigSchema.default({}),
  obsidian: ObsidianConfigSchema.default({}),
});

export type WorkspacePreset = z.infer<typeof WorkspacePresetSchema>;
export type AIProviderId = z.infer<typeof AIProviderIdSchema>;
export type AIProviderConfig = z.infer<typeof AIProviderConfigSchema>;
export type SyncAdapter = z.infer<typeof SyncAdapterSchema>;
export type SyncConfig = z.infer<typeof SyncConfigSchema>;
export type ObsidianSubfolderMode = z.infer<typeof ObsidianSubfolderModeSchema>;
export type ObsidianConfig = z.infer<typeof ObsidianConfigSchema>;
export type AppSettings = z.infer<typeof AppSettingsSchema>;
