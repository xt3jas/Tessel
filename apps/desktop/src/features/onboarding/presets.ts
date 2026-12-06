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
    tagline: 'Zero upkeep by default',
    description:
      'Every new bookmark lands cleanly inside automatic topic streams alongside curated collections you pin.',
    defaultViewLabel: 'Cards + Topic Rail',
    highlights: [
      'Automatic domain & keyword topic grouping (or optional AI)',
      'Custom collections for active projects & deep dives',
      'Balanced visual density for daily browsing',
    ],
  },
  {
    id: 'visual-brain',
    title: 'Zero-Folder Visual Brain',
    tagline: 'Save fast, find via search & graph',
    description:
      'Skip folders completely. Browse an airy visual canvas powered by instant FTS5 keyword & semantic search.',
    defaultViewLabel: 'Masonry Canvas + Cmd+K',
    highlights: [
      'Distraction-free masonry showcase for media & threads',
      'Tag clouds and interactive Knowledge Graph discovery',
      'Zero manual sorting required after bookmarking',
    ],
  },
  {
    id: 'reading-queue',
    title: 'Reading Queue & Triage',
    tagline: 'Inbox Zero for saved posts',
    description:
      'Process saved tweets intentionally through Inbox, Read Later, and Archived states using rapid keyboard shortcuts.',
    defaultViewLabel: 'Inbox / Later / Archived + J/K/E',
    highlights: [
      'Dedicated Inbox triage workflow like Things 3 & Readwise',
      'Keyboard-first shortcuts (J/K navigate, E archive, L later)',
      'Clean margin highlights and external Reader View',
    ],
  },
  {
    id: 'folders-rules',
    title: 'Structured Folders & Smart Rules',
    tagline: 'Deterministic power-user taxonomy',
    description:
      'Build nested collections and deterministic Smart Rules that auto-tag, route, and pin incoming bookmarks automatically.',
    defaultViewLabel: 'Nested Tree + Rule Pipeline',
    highlights: [
      'Nested folder collections with hierarchical filtering',
      'Instant regex, domain, author, and media Smart Rules',
      '1-way atomic sync ready for local Obsidian vaults',
    ],
  },
];
