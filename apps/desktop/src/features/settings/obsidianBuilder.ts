import {
  exportBookmarksToCsv,
  exportBookmarksToJson,
  renderBookmarkMarkdown,
  slugifyFilename,
  type Bookmark,
  type ObsidianConfig,
  type ObsidianSubfolderMode,
} from '@tessel/core';

import type { FileFilterOption, LibrarySnapshot, ObsidianMirrorItem } from '../../bridge/index.js';

function sanitizeFolderName(raw: string | null | undefined, fallback: string): string {
  if (!raw) return fallback;
  const cleaned = raw
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, ' ')
    .replace(/\.\.+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
  return cleaned || fallback;
}

/**
 * Computes the Obsidian vault-relative Markdown path for a bookmark according to the
 * configured `subfolderMode` (`flat`, `by_topic`, or `by_month`).
 */
export function computeRelativeVaultPath(
  bookmark: Bookmark,
  subfolderMode: ObsidianSubfolderMode,
  topicName: string | null,
): string {
  const filename = slugifyFilename(bookmark);

  switch (subfolderMode) {
    case 'flat':
      return filename;
    case 'by_topic': {
      const folder = sanitizeFolderName(topicName, 'Uncategorized');
      return `${folder}/${filename}`;
    }
    case 'by_month': {
      const monthCandidate = bookmark.bookmarkedAt.slice(0, 7);
      const folder = /^\d{4}-\d{2}$/.test(monthCandidate) ? monthCandidate : 'Unknown-Date';
      return `${folder}/${filename}`;
    }
  }
}

/** Renders all active (non-deleted) bookmarks in `snapshot` into vault-relative Markdown items. */
export function buildObsidianMirrorItems(
  snapshot: LibrarySnapshot,
  config: Pick<ObsidianConfig, 'subfolderMode' | 'includeThreadReplies'>,
): ObsidianMirrorItem[] {
  const topicNameById = new Map(snapshot.topics.map((t) => [t.id, t.name]));
  const tagNameById = new Map(snapshot.tags.map((t) => [t.id, t.name]));
  const collectionNameById = new Map(snapshot.collections.map((c) => [c.id, c.name]));

  const highlightsByBookmark = new Map<string, typeof snapshot.highlights>();
  for (const hl of snapshot.highlights) {
    if (hl.deletedAt !== null) continue;
    const list = highlightsByBookmark.get(hl.bookmarkId);
    if (list) {
      list.push(hl);
    } else {
      highlightsByBookmark.set(hl.bookmarkId, [hl]);
    }
  }

  const seenPaths = new Set<string>();
  const items: ObsidianMirrorItem[] = [];

  for (const bookmark of snapshot.bookmarks) {
    if (bookmark.deletedAt !== null) continue;

    const topicName = bookmark.topicId ? (topicNameById.get(bookmark.topicId) ?? null) : null;
    const tagNames = bookmark.tagIds
      .map((id) => tagNameById.get(id))
      .filter((name): name is string => Boolean(name));
    const collectionNames = bookmark.collectionIds
      .map((id) => collectionNameById.get(id))
      .filter((name): name is string => Boolean(name));

    let relativePath = computeRelativeVaultPath(bookmark, config.subfolderMode, topicName);
    if (seenPaths.has(relativePath)) {
      relativePath = relativePath.replace(/\.md$/i, `-${bookmark.id.slice(0, 6)}.md`);
    }
    seenPaths.add(relativePath);

    const content = renderBookmarkMarkdown(bookmark, {
      topicName,
      tagNames,
      collectionNames,
      highlights: highlightsByBookmark.get(bookmark.id) ?? [],
      includeThreadReplies: config.includeThreadReplies,
    });

    items.push({ relativePath, content });
  }

  return items;
}

/** Concatenates all active bookmarks into a single portable Markdown document. */
export function buildCombinedMarkdownExport(
  snapshot: LibrarySnapshot,
  includeThreadReplies = true,
): string {
  const items = buildObsidianMirrorItems(snapshot, {
    subfolderMode: 'flat',
    includeThreadReplies,
  });
  return items.map((item) => item.content).join('\n\n---\n\n');
}

export type PortableExportFormat = 'json' | 'csv' | 'markdown';

export interface PortableExportPayload {
  defaultFileName: string;
  content: string;
  filters: FileFilterOption[];
  title: string;
}

/** Builds the serialized payload and OS save dialog metadata for JSON, CSV, or Markdown export. */
export function buildPortableExportPayload(
  format: PortableExportFormat,
  snapshot: LibrarySnapshot,
  options: { includeThreadReplies?: boolean } = {},
): PortableExportPayload {
  const dateStamp = new Date().toISOString().slice(0, 10);
  const activeBookmarks = snapshot.bookmarks.filter((bm) => bm.deletedAt === null);

  switch (format) {
    case 'json':
      return {
        defaultFileName: `tessel-bookmarks-${dateStamp}.json`,
        content: exportBookmarksToJson(activeBookmarks, {
          topics: snapshot.topics,
          tags: snapshot.tags,
          collections: snapshot.collections,
          highlights: snapshot.highlights.filter((hl) => hl.deletedAt === null),
        }),
        filters: [{ name: 'JSON', extensions: ['json'] }],
        title: 'Export Bookmarks as JSON',
      };
    case 'csv': {
      const topicById = new Map(snapshot.topics.map((t) => [t.id, t.name]));
      const tagById = new Map(snapshot.tags.map((t) => [t.id, t.name]));
      return {
        defaultFileName: `tessel-bookmarks-${dateStamp}.csv`,
        content: exportBookmarksToCsv(activeBookmarks, { topicById, tagById }),
        filters: [{ name: 'CSV', extensions: ['csv'] }],
        title: 'Export Bookmarks as CSV',
      };
    }
    case 'markdown':
      return {
        defaultFileName: `tessel-bookmarks-${dateStamp}.md`,
        content: buildCombinedMarkdownExport(snapshot, options.includeThreadReplies ?? true),
        filters: [{ name: 'Markdown', extensions: ['md'] }],
        title: 'Export Bookmarks as Markdown',
      };
  }
}
