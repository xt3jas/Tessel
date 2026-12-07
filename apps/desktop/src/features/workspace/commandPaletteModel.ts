import type {
  Bookmark,
  IdentityPack,
  SearchMode,
  SearchResult,
  WorkspacePreset,
} from '@tessel/core';

import type { LibrarySnapshot } from '../../bridge/index.js';
import { ORGANIZATION_PRESETS } from '../onboarding/presets.js';
import type { WorkspaceNavFilter } from './types.js';

const BARE_TWEET_ID_RE = /^\d{15,22}$/;
const ALLOWED_X_STATUS_HOSTS: ReadonlySet<string> = new Set([
  'x.com',
  'www.x.com',
  'mobile.x.com',
  'twitter.com',
  'www.twitter.com',
  'mobile.twitter.com',
  'vxtwitter.com',
  'fxtwitter.com',
  'fixupx.com',
]);

/**
 * Detects whether a pasted Command Palette query is a fetchable X/Twitter status URL
 * or bare numeric tweet ID. Returns the normalized trimmed string, or `null`.
 */
export function detectPastedXUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (BARE_TWEET_ID_RE.test(trimmed)) {
    return trimmed;
  }

  // Only treat strings that plausibly look like a URL/domain path as URLs
  if (!trimmed.includes('/') && !trimmed.includes('.')) {
    return null;
  }

  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_X_STATUS_HOSTS.has(host)) {
    return null;
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  const statusIdx = segments.findIndex((s) => s === 'status' || s === 'statuses');
  if (statusIdx < 0 || statusIdx + 1 >= segments.length) {
    return null;
  }

  const tweetId = segments[statusIdx + 1] ?? '';
  if (!/^\d{10,25}$/.test(tweetId)) {
    return null;
  }

  return trimmed;
}

export type PaletteItemGroup =
  | 'Quick Add'
  | 'Bookmarks'
  | 'Topics & Collections'
  | 'Visual Identities'
  | 'Organization Modes'
  | 'Actions';

export type PaletteActionId =
  | 'sync_now'
  | 'view_cards'
  | 'view_masonry'
  | 'view_list'
  | 'view_tri_pane'
  | 'toggle_graph'
  | 'open_theme_studio'
  | 'open_obsidian'
  | 'open_settings'
  | 'open_onboarding';

export type PaletteItem =
  | {
      id: string;
      group: 'Quick Add';
      kind: 'paste_url';
      urlOrId: string;
      title: string;
      subtitle: string;
    }
  | {
      id: string;
      group: 'Bookmarks';
      kind: 'bookmark';
      bookmark: Bookmark;
      matchedBy: SearchMode;
      title: string;
      subtitle: string;
    }
  | {
      id: string;
      group: 'Topics & Collections';
      kind: 'nav';
      nav: WorkspaceNavFilter;
      title: string;
      subtitle: string;
      badge?: string;
    }
  | {
      id: string;
      group: 'Visual Identities';
      kind: 'identity';
      identity: IdentityPack;
      title: string;
      subtitle: string;
      isActive: boolean;
    }
  | {
      id: string;
      group: 'Organization Modes';
      kind: 'org_preset';
      preset: WorkspacePreset;
      title: string;
      subtitle: string;
      isActive: boolean;
    }
  | {
      id: string;
      group: 'Actions';
      kind: 'action';
      actionId: PaletteActionId;
      title: string;
      subtitle: string;
    };

export interface BuildPaletteItemsParams {
  query: string;
  detectedUrl: string | null;
  searchResults: readonly SearchResult[];
  snapshot: LibrarySnapshot | null;
  identities: readonly IdentityPack[];
  activeIdentityId: string;
  activeOrgPreset: WorkspacePreset;
}

function matchesSearchText(normalizedQuery: string, title: string, subtitle: string): boolean {
  if (!normalizedQuery) return true;
  return (
    title.toLowerCase().includes(normalizedQuery) ||
    subtitle.toLowerCase().includes(normalizedQuery)
  );
}

/** Builds flat keyboard-navigable Command Palette items grouped cleanly by domain. */
export function buildPaletteItems({
  query,
  detectedUrl,
  searchResults,
  snapshot,
  identities,
  activeIdentityId,
  activeOrgPreset,
}: BuildPaletteItemsParams): PaletteItem[] {
  const items: PaletteItem[] = [];
  const normalizedQuery = query.trim().toLowerCase();

  if (detectedUrl) {
    items.push({
      id: `paste:${detectedUrl}`,
      group: 'Quick Add',
      kind: 'paste_url',
      urlOrId: detectedUrl,
      title: 'Fetch & Bookmark X Post',
      subtitle: `Resolve on demand and save locally: ${detectedUrl}`,
    });
  }

  // Bookmarks from FTS5 / semantic / hybrid search results
  const bookmarkMap = new Map((snapshot?.bookmarks ?? []).map((bm) => [bm.id, bm]));
  const maxBookmarks = normalizedQuery ? 10 : 4;
  for (const res of searchResults) {
    if (items.filter((i) => i.group === 'Bookmarks').length >= maxBookmarks) break;
    const bm = bookmarkMap.get(res.bookmarkId);
    if (!bm || bm.deletedAt) continue;
    items.push({
      id: `bm:${bm.id}`,
      group: 'Bookmarks',
      kind: 'bookmark',
      bookmark: bm,
      matchedBy: res.matchedBy,
      title: bm.summary ?? bm.text.slice(0, 96),
      subtitle: `${bm.authorName} (@${bm.authorHandle}) · ${bm.contentType}`,
    });
  }

  // Primary views + Topics + Collections
  const navCandidates: Array<Extract<PaletteItem, { kind: 'nav' }>> = [
    {
      id: 'nav:all',
      group: 'Topics & Collections',
      kind: 'nav',
      nav: { kind: 'all' },
      title: 'All Bookmarks',
      subtitle: 'Show full local bookmark library',
    },
    {
      id: 'nav:inbox',
      group: 'Topics & Collections',
      kind: 'nav',
      nav: { kind: 'inbox' },
      title: 'Inbox',
      subtitle: 'Unread bookmarks awaiting triage',
    },
    {
      id: 'nav:later',
      group: 'Topics & Collections',
      kind: 'nav',
      nav: { kind: 'later' },
      title: 'Read Later',
      subtitle: 'Queued posts and long-form articles',
    },
    {
      id: 'nav:pinned',
      group: 'Topics & Collections',
      kind: 'nav',
      nav: { kind: 'pinned' },
      title: 'Pinned Bookmarks',
      subtitle: 'Starred high-signal references',
    },
    ...(snapshot?.topics ?? []).map(
      (topic): Extract<PaletteItem, { kind: 'nav' }> => ({
        id: `topic:${topic.id}`,
        group: 'Topics & Collections',
        kind: 'nav',
        nav: { kind: 'topic', topicId: topic.id },
        title: `Topic: ${topic.name}`,
        subtitle: topic.description ?? `Filter bookmarks in ${topic.name}`,
        badge: 'Topic',
      }),
    ),
    ...(snapshot?.collections ?? []).map(
      (col): Extract<PaletteItem, { kind: 'nav' }> => ({
        id: `col:${col.id}`,
        group: 'Topics & Collections',
        kind: 'nav',
        nav: { kind: 'collection', collectionId: col.id },
        title: `Collection: ${col.name}`,
        subtitle: col.description ?? `Open ${col.name} collection`,
        badge: 'Collection',
      }),
    ),
  ];

  const matchingNavs = navCandidates.filter((item) =>
    matchesSearchText(normalizedQuery, item.title, item.subtitle),
  );
  items.push(...(normalizedQuery ? matchingNavs : matchingNavs.slice(0, 5)));

  // Visual Identities
  const matchingIdentities = identities
    .map(
      (identity): Extract<PaletteItem, { kind: 'identity' }> => ({
        id: `identity:${identity.id}`,
        group: 'Visual Identities',
        kind: 'identity',
        identity,
        title: `Switch Identity: ${identity.name}`,
        subtitle: identity.description ?? `${identity.layout.chromeStyle} (${identity.baseAppearance})`,
        isActive: identity.id === activeIdentityId,
      }),
    )
    .filter((item) => matchesSearchText(normalizedQuery, item.title, item.subtitle));
  items.push(...matchingIdentities);

  // Organization Modes
  const matchingOrgModes = ORGANIZATION_PRESETS.map(
    (preset): Extract<PaletteItem, { kind: 'org_preset' }> => ({
      id: `org:${preset.id}`,
      group: 'Organization Modes',
      kind: 'org_preset',
      preset: preset.id,
      title: `Workflow: ${preset.title}`,
      subtitle: preset.tagline,
      isActive: preset.id === activeOrgPreset,
    }),
  ).filter((item) => matchesSearchText(normalizedQuery, item.title, item.subtitle));
  items.push(...matchingOrgModes);

  // Quick Workspace Actions
  const actionCandidates: Array<Extract<PaletteItem, { kind: 'action' }>> = [
    {
      id: 'action:sync_now',
      group: 'Actions',
      kind: 'action',
      actionId: 'sync_now',
      title: 'Sync Bookmarks Now',
      subtitle: 'Run incremental bookmark sync with active source',
    },
    {
      id: 'action:view_cards',
      group: 'Actions',
      kind: 'action',
      actionId: 'view_cards',
      title: 'Switch View: Cards Grid',
      subtitle: 'Display bookmarks in responsive multi-column cards',
    },
    {
      id: 'action:view_masonry',
      group: 'Actions',
      kind: 'action',
      actionId: 'view_masonry',
      title: 'Switch View: Masonry Bento',
      subtitle: 'Display bookmarks in airy editorial masonry columns',
    },
    {
      id: 'action:view_list',
      group: 'Actions',
      kind: 'action',
      actionId: 'view_list',
      title: 'Switch View: Compact List',
      subtitle: 'Display dense keyboard-first triage list (J/K/E/L/P)',
    },
    {
      id: 'action:view_tri_pane',
      group: 'Actions',
      kind: 'action',
      actionId: 'view_tri_pane',
      title: 'Switch View: Tri-Pane Reader',
      subtitle: 'Display compact list beside live reading preview pane',
    },
    {
      id: 'action:toggle_graph',
      group: 'Actions',
      kind: 'action',
      actionId: 'toggle_graph',
      title: 'Toggle Knowledge Graph View',
      subtitle: 'Explore bookmarks, topics, tags, and authors visually',
    },
    {
      id: 'action:open_theme_studio',
      group: 'Actions',
      kind: 'action',
      actionId: 'open_theme_studio',
      title: 'Open Theme Studio & AI Designer',
      subtitle: 'Customize 5D UI identity, edit JSON/CSS, or prompt AI Theme Designer',
    },
    {
      id: 'action:open_obsidian',
      group: 'Actions',
      kind: 'action',
      actionId: 'open_obsidian',
      title: 'Obsidian Vault & Exports',
      subtitle: 'Configure live Markdown vault mirror or export JSON / CSV / Markdown',
    },
    {
      id: 'action:open_settings',
      group: 'Actions',
      kind: 'action',
      actionId: 'open_settings',
      title: 'Open Settings & Smart Rules',
      subtitle: 'Configure background sync, Smart Rules, OS Keychain AI, and E2EE preview',
    },
    {
      id: 'action:open_onboarding',
      group: 'Actions',
      kind: 'action',
      actionId: 'open_onboarding',
      title: 'Open Setup Wizard',
      subtitle: 'Reconfigure X source, organization preset, or local AI',
    },
  ];
  const matchingActions = actionCandidates.filter((item) =>
    matchesSearchText(normalizedQuery, item.title, item.subtitle),
  );
  items.push(...(normalizedQuery ? matchingActions : matchingActions.slice(0, 3)));

  return items;
}

const GROUP_ORDER: readonly PaletteItemGroup[] = [
  'Quick Add',
  'Bookmarks',
  'Topics & Collections',
  'Visual Identities',
  'Organization Modes',
  'Actions',
];

/** Groups flattened Command Palette items while preserving group display order. */
export function groupPaletteItems(
  items: readonly PaletteItem[],
): Array<{ group: PaletteItemGroup; items: PaletteItem[] }> {
  const buckets = new Map<PaletteItemGroup, PaletteItem[]>();
  for (const item of items) {
    const existing = buckets.get(item.group);
    if (existing) {
      existing.push(item);
    } else {
      buckets.set(item.group, [item]);
    }
  }

  const out: Array<{ group: PaletteItemGroup; items: PaletteItem[] }> = [];
  for (const group of GROUP_ORDER) {
    const groupItems = buckets.get(group);
    if (groupItems && groupItems.length > 0) {
      out.push({ group, items: groupItems });
    }
  }
  return out;
}
