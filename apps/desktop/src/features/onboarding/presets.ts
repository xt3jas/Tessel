import type { WorkspacePreset } from '@tessel/core';

export const APP_SETTINGS_KEY = 'app_settings';
export const ONBOARDING_COMPLETED_KEY = 'onboarding_completed';

export interface OrganizationPresetOption {
  id: WorkspacePreset;
  title: string;
  tagline: string;
  description: string;
  defaultViewLabel: string;
  highlights: readonly string[];
}

export const ORGANIZATION_PRESETS: readonly OrganizationPresetOption[] = [
  {
    id: 'auto-topics',
    title: 'AI Auto-Topics + Collections',
    tagline: 'Zero upkeep',
    description: 'Automatic topic streams alongside pinned collections.',
    defaultViewLabel: 'Cards + Topics',
    highlights: [],
  },
  {
    id: 'visual-brain',
    title: 'Zero-Folder Visual Brain',
    tagline: 'Search & graph',
    description: 'Masonry canvas powered by instant FTS5 search and graph discovery.',
    defaultViewLabel: 'Masonry + Cmd+K',
    highlights: [],
  },
  {
    id: 'reading-queue',
    title: 'Reading Queue & Triage',
    tagline: 'Inbox Zero',
    description: 'Triage posts through Inbox, Read Later, and Archived with shortcuts.',
    defaultViewLabel: 'Inbox / Later / Archived',
    highlights: [],
  },
  {
    id: 'folders-rules',
    title: 'Structured Folders & Smart Rules',
    tagline: 'Rule routing',
    description: 'Nested collections with deterministic rules to auto-tag and route posts.',
    defaultViewLabel: 'Folders + Rules',
    highlights: [],
  },
];
