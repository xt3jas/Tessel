import type { Bookmark } from '../schemas/bookmark.js';
import type { Collection, Highlight, Tag, Topic } from '../schemas/organization.js';

export interface JsonExportBundle {
  schemaVersion: 1;
  exportedAt: string;
  bookmarks: readonly Bookmark[];
  topics?: readonly Topic[];
  tags?: readonly Tag[];
  collections?: readonly Collection[];
  highlights?: readonly Highlight[];
}

export interface JsonExportOptions {
  exportedAt?: string;
  topics?: readonly Topic[];
  tags?: readonly Tag[];
  collections?: readonly Collection[];
  highlights?: readonly Highlight[];
}

export interface CsvExportLookups {
  topicById?: ReadonlyMap<string, string>;
  tagById?: ReadonlyMap<string, string>;
}

const CSV_COLUMNS = [
  'id',
  'external_id',
  'url',
  'author_name',
  'author_handle',
  'content_type',
  'read_state',
  'is_pinned',
  'topic',
  'tags',
  'bookmarked_at',
  'summary',
  'text',
] as const;

function escapeCsvField(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/** Exports bookmarks (and optional related entities) as a formatted JSON bundle. */
export function exportBookmarksToJson(
  bookmarks: readonly Bookmark[],
  options: JsonExportOptions = {},
): string {
  const bundle: JsonExportBundle = {
    schemaVersion: 1,
    exportedAt: options.exportedAt ?? new Date().toISOString(),
    bookmarks,
    ...(options.topics !== undefined ? { topics: options.topics } : {}),
    ...(options.tags !== undefined ? { tags: options.tags } : {}),
    ...(options.collections !== undefined ? { collections: options.collections } : {}),
    ...(options.highlights !== undefined ? { highlights: options.highlights } : {}),
  };

  return JSON.stringify(bundle, null, 2);
}

/** Exports bookmarks to RFC 4180 compliant CSV with resolved topic and tag names. */
export function exportBookmarksToCsv(
  bookmarks: readonly Bookmark[],
  lookups: CsvExportLookups = {},
): string {
  const lines: string[] = [CSV_COLUMNS.join(',')];

  for (const bm of bookmarks) {
    const topicName = bm.topicId ? (lookups.topicById?.get(bm.topicId) ?? bm.topicId) : '';
    const tagNames = bm.tagIds
      .map((id) => lookups.tagById?.get(id) ?? id)
      .join('; ');

    const row = [
      bm.id,
      bm.externalId,
      bm.url,
      bm.authorName,
      bm.authorHandle,
      bm.contentType,
      bm.readState,
      bm.isPinned ? 'true' : 'false',
      topicName,
      tagNames,
      bm.bookmarkedAt,
      bm.summary ?? '',
      bm.text,
    ].map(escapeCsvField);

    lines.push(row.join(','));
  }

  return `${lines.join('\r\n')}\r\n`;
}
