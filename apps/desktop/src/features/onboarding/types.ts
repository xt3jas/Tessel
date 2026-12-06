import type { AIProviderId, AppSettings, WorkspacePreset } from '@tessel/core';

export type OnboardingStep = 0 | 1 | 2 | 3 | 4;

export type OnboardingSourceMode = 'x_session' | 'x_api_v2' | 'json_import' | 'demo';

export interface OnboardingDraft {
  sourceMode: OnboardingSourceMode;
  xSessionConnected: boolean;
  xApiAccessToken: string;
  rawImportJson: string;
  importFilePath: string;
  workspacePreset: WorkspacePreset;
  selectedIdentityId: string;
  aiProvider: AIProviderId;
  aiApiKey: string;
  aiModel: string;
  autoClassifyOnSync: boolean;
  autoEmbedOnSync: boolean;
}

export type SetupStageId = 'library' | 'ingest' | 'preferences' | 'complete';

export interface OnboardingCompletionResult {
  settings: AppSettings;
  bookmarksCount: number;
  sourceMode: OnboardingSourceMode;
}

export function createInitialOnboardingDraft(initialIdentityId: string): OnboardingDraft {
  return {
    sourceMode: 'demo',
    xSessionConnected: false,
    xApiAccessToken: '',
    rawImportJson: '',
    importFilePath: '',
    workspacePreset: 'auto-topics',
    selectedIdentityId: initialIdentityId,
    aiProvider: 'none',
    aiApiKey: '',
    aiModel: '',
    autoClassifyOnSync: true,
    autoEmbedOnSync: false,
  };
}
