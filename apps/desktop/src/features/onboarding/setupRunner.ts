import {
  AppSettingsSchema,
  PROVIDER_DEFAULTS,
  SYSTEM_TOPICS,
  createDemoDataset,
  type AIProviderId,
  type AppSettings,
} from '@tessel/core';

import type { TesselBridge } from '../../bridge/index.js';
import { APP_SETTINGS_KEY, ONBOARDING_COMPLETED_KEY } from './presets.js';
import type { OnboardingCompletionResult, OnboardingDraft, SetupStageId } from './types.js';

export interface PersistOnboardingParams {
  bridge: TesselBridge;
  draft: OnboardingDraft;
  selectIdentity: (id: string) => Promise<void>;
  onStage?: (stage: SetupStageId, detail: string) => void;
  stepDelayMs?: number;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildValidatedAiConfig(draft: OnboardingDraft): AppSettings['ai'] {
  const provider: AIProviderId = draft.aiProvider;
  const enabled = provider !== 'none';
  if (!enabled) {
    return {
      provider: 'none',
      enabled: false,
      autoClassifyOnSync: true,
      autoEmbedOnSync: false,
    };
  }

  const defaults = PROVIDER_DEFAULTS[provider];
  const trimmedModel = draft.aiModel.trim();
  const model = trimmedModel.length > 0 ? trimmedModel : defaults.chatModel;

  return {
    provider,
    enabled: true,
    model,
    ...(defaults.embeddingModel ? { embeddingModel: defaults.embeddingModel } : {}),
    autoClassifyOnSync: draft.autoClassifyOnSync,
    autoEmbedOnSync: defaults.supportsEmbeddings ? draft.autoEmbedOnSync : false,
  };
}

/**
 * Executes onboarding setup idempotently:
 * 1) Seeds system topics,
 * 2) Runs chosen ingestion source (Demo, JSON/Archive import, X session, or X API v2),
 * 3) Saves API keys strictly in OS Keychain + validated non-secret AppSettings in SQLite,
 * 4) Commits selected Visual Identity and returns library summary.
 */
export async function persistOnboardingSetup({
  bridge,
  draft,
  selectIdentity,
  onStage,
  stepDelayMs = 240,
}: PersistOnboardingParams): Promise<OnboardingCompletionResult> {
  const delay = () => sleep(stepDelayMs);

  // Stage 1: System topics
  onStage?.('library', 'Preparing your local SQLite workspace and core topics…');
  for (const topic of SYSTEM_TOPICS) {
    await bridge.upsertTopic(topic);
  }
  await delay();

  // Stage 2: Source ingestion
  let ingestedDetail = 'Connecting bookmark source…';
  if (draft.sourceMode === 'demo') {
    ingestedDetail = 'Loading curated 24-bookmark Demo Library…';
  } else if (draft.sourceMode === 'json_import') {
    ingestedDetail = 'Importing your JSON / X Archive bookmarks locally…';
  } else if (draft.sourceMode === 'x_session') {
    ingestedDetail = draft.xSessionConnected
      ? 'Running initial X bookmarks sync & 30-min background schedule…'
      : 'Enabling 30-minute background sync for your X account…';
  } else {
    ingestedDetail = 'Configuring Official X API v2 bookmark sync…';
  }
  onStage?.('ingest', ingestedDetail);

  if (draft.sourceMode === 'demo') {
    const demo = createDemoDataset();
    for (const topic of demo.topics) {
      await bridge.upsertTopic(topic);
    }
    for (const tag of demo.tags) {
      await bridge.upsertTag(tag);
    }
    for (const col of demo.collections) {
      await bridge.upsertCollection(col);
    }
    await bridge.upsertBookmarksBatch(demo.bookmarks);
    for (const hl of demo.highlights) {
      await bridge.upsertHighlight(hl);
    }
    for (const rule of demo.smartRules) {
      await bridge.upsertSmartRule(rule);
    }
  } else if (draft.sourceMode === 'json_import') {
    if (draft.importFilePath.trim().length > 0) {
      await bridge.importBookmarksFile(draft.importFilePath.trim());
    } else if (draft.rawImportJson.trim().length > 0) {
      await bridge.importBookmarksJson(draft.rawImportJson);
    }
  } else if (draft.sourceMode === 'x_session') {
    await bridge.configureSyncScheduler({
      enabled: true,
      intervalMinutes: 30,
      adapter: 'x_session',
    });
    if (draft.xSessionConnected) {
      try {
        await bridge.syncXBookmarksNow(3);
      } catch {
        // Initial network errors are non-fatal; scheduler or Sync Now handles retries cleanly.
      }
    }
  } else if (draft.sourceMode === 'x_api_v2') {
    if (draft.xApiAccessToken.trim().length > 0) {
      await bridge.saveXApiTokens(draft.xApiAccessToken.trim());
    }
    await bridge.configureSyncScheduler({
      enabled: true,
      intervalMinutes: 30,
      adapter: 'x_api_v2',
    });
    if (draft.xApiAccessToken.trim().length > 0) {
      try {
        await bridge.syncXApiV2BookmarksNow(3);
      } catch {
        // Non-fatal if user validates or syncs later in workspace.
      }
    }
  }
  await delay();

  // Stage 3: Keychain secrets + non-secret AppSettings + Visual Identity
  onStage?.('preferences', 'Saving Keychain credentials and applying your visual identity…');

  if (
    draft.aiProvider !== 'none' &&
    draft.aiProvider !== 'ollama' &&
    draft.aiApiKey.trim().length > 0
  ) {
    await bridge.setAiApiKey(draft.aiProvider, draft.aiApiKey.trim());
  }

  const now = new Date().toISOString();
  const settings = AppSettingsSchema.parse({
    workspacePreset: draft.workspacePreset,
    activeIdentityId: draft.selectedIdentityId,
    onboardingCompleted: true,
    sync: {
      adapter: draft.sourceMode,
      autoSyncEnabled: draft.sourceMode === 'x_session' || draft.sourceMode === 'x_api_v2',
      intervalMinutes: 30,
      lastSyncedAt: draft.sourceMode === 'demo' ? now : null,
      cloudE2eeEnabled: false,
    },
    ai: buildValidatedAiConfig(draft),
  });

  await bridge.setSetting(APP_SETTINGS_KEY, settings, now);
  await bridge.setSetting(ONBOARDING_COMPLETED_KEY, true, now);
  await selectIdentity(draft.selectedIdentityId);
  await delay();

  // Stage 4: Complete
  const snapshot = await bridge.getLibrarySnapshot();
  onStage?.('complete', `Ready! ${snapshot.bookmarks.length} bookmarks indexed locally.`);

  return {
    settings,
    bookmarksCount: snapshot.bookmarks.length,
    sourceMode: draft.sourceMode,
  };
}
