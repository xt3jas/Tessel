import type { Bookmark } from '@tessel/core';

import type { LibrarySnapshot } from '../../bridge/index.js';
import type { LibraryCounts, WorkspaceNavFilter } from './types.js';

/** Computes all sidebar/rail badge counts in a single pass over non-deleted bookmarks. */
export function computeLibraryCounts(bookmarks: readonly Bookmark[]): LibraryCounts {
  const byTopic: Record<string, number> = {};
  const byCollection: Record<string, number> = {};
  const byTag: Record<string, number> = {};

  let all = 0;
  let inbox = 0;
  let later = 0;
  let archived = 0;
  let pinned = 0;

  for (const bm of bookmarks) {
    if (bm.deletedAt) continue;
    all += 1;

    if (bm.readState === 'inbox') inbox += 1;
    else if (bm.readState === 'later') later += 1;
    else if (bm.readState === 'archived') archived += 1;

    if (bm.isPinned) pinned += 1;

    if (bm.topicId) {
      byTopic[bm.topicId] = (byTopic[bm.topicId] ?? 0) + 1;
    }
    for (const colId of bm.collectionIds) {
      byCollection[colId] = (byCollection[colId] ?? 0) + 1;
    }
    for (const tagId of bm.tagIds) {
      byTag[tagId] = (byTag[tagId] ?? 0) + 1;
    }
  }

  return {
    all,
    inbox,
    later,
    archived,
    pinned,
    byTopic,
    byCollection,
    byTag,
  };
}

function matchesNavFilter(bm: Bookmark, nav: WorkspaceNavFilter): boolean {
  switch (nav.kind) {
    case 'all':
      return true;
    case 'inbox':
      return bm.readState === 'inbox';
    case 'later':
      return bm.readState === 'later';
    case 'archived':
      return bm.readState === 'archived';
    case 'pinned':
      return bm.isPinned;
    case 'topic':
      return bm.topicId === nav.topicId;
    case 'collection':
      return bm.collectionIds.includes(nav.collectionId);
    case 'tag':
      return bm.tagIds.includes(nav.tagId);
    case 'content_type':
      return bm.contentType === nav.contentType;
  }
}

function matchesQueryText(bm: Bookmark, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  if (bm.text.toLowerCase().includes(normalizedQuery)) return true;
  if (bm.summary?.toLowerCase().includes(normalizedQuery)) return true;
  if (bm.authorName.toLowerCase().includes(normalizedQuery)) return true;
  if (bm.authorHandle.toLowerCase().includes(normalizedQuery)) return true;
  for (const link of bm.links) {
    if (link.domain.toLowerCase().includes(normalizedQuery)) return true;
    if (link.title?.toLowerCase().includes(normalizedQuery)) return true;
  }
  if (bm.quote?.text.toLowerCase().includes(normalizedQuery)) return true;
  return false;
}

/** Filters active bookmarks by navigation view + quick query, ordered pinned-first then newest. */
export function filterBookmarks(
  bookmarks: readonly Bookmark[],
  nav: WorkspaceNavFilter,
  queryText: string,
): Bookmark[] {
  const normalizedQuery = queryText.trim().toLowerCase();
  const matched: Bookmark[] = [];

  for (const bm of bookmarks) {
    if (bm.deletedAt) continue;
    if (!matchesNavFilter(bm, nav)) continue;
    if (!matchesQueryText(bm, normalizedQuery)) continue;
    matched.push(bm);
  }

  return matched.sort((a, b) => {
    if (a.isPinned !== b.isPinned) {
      return a.isPinned ? -1 : 1;
    }
    return b.bookmarkedAt.localeCompare(a.bookmarkedAt);
  });
}

/** Formats a clear workspace heading describing the current navigation filter. */
export function describeNavFilter(
  nav: WorkspaceNavFilter,
  snapshot: LibrarySnapshot | null,
): string {
  switch (nav.kind) {
    case 'all':
      return 'All Bookmarks';
    case 'inbox':
      return 'Inbox';
    case 'later':
      return 'Read Later';
    case 'archived':
      return 'Archived';
    case 'pinned':
      return 'Pinned';
    case 'topic': {
      const topic = snapshot?.topics.find((t) => t.id === nav.topicId);
      return topic ? topic.name : 'Topic';
    }
    case 'collection': {
      const col = snapshot?.collections.find((c) => c.id === nav.collectionId);
      return col ? col.name : 'Collection';
    }
    case 'tag': {
      const tag = snapshot?.tags.find((t) => t.id === nav.tagId);
      return tag ? `#${tag.name}` : 'Tag';
    }
    case 'content_type':
      return `Type: ${nav.contentType}`;
  }
}

export function isSameNavFilter(a: WorkspaceNavFilter, b: WorkspaceNavFilter): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'topic' && b.kind === 'topic') return a.topicId === b.topicId;
  if (a.kind === 'collection' && b.kind === 'collection') {
    return a.collectionId === b.collectionId;
  }
  if (a.kind === 'tag' && b.kind === 'tag') return a.tagId === b.tagId;
  if (a.kind === 'content_type' && b.kind === 'content_type') {
    return a.contentType === b.contentType;
  }
  return true;
}
