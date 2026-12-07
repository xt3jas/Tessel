import type { Bookmark } from '../schemas/bookmark.js';
import type { Highlight } from '../schemas/organization.js';

/** Marker separating Tessel-managed content from preserved Obsidian user notes. */
export const USER_NOTES_MARKER = '<!-- tessel:user-notes -->';

export interface MarkdownRenderContext {
  topicName?: string | null;
  tagNames?: readonly string[];
  collectionNames?: readonly string[];
  highlights?: readonly Highlight[];
  includeThreadReplies?: boolean;
  existingFileContent?: string;
}

function escapeYamlString(value: string): string {
  const sanitized = value.replace(/\r?\n/g, ' ').trim();
  if (
    sanitized === '' ||
    /[:#[\]{}&*!|>'"%@`,?]/.test(sanitized) ||
    /^\s|\s$/.test(sanitized) ||
    /^(?:true|false|null|yes|no|on|off|\d+(?:\.\d+)?)$/i.test(sanitized)
  ) {
    return `"${sanitized.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return sanitized;
}

function formatYamlArray(items: readonly string[]): string {
  if (items.length === 0) return '[]';
  return `[${items.map((item) => escapeYamlString(item)).join(', ')}]`;
}

function toSafeSlug(input: string, maxLen: number): string {
  const ascii = input
    .toLowerCase()
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!ascii) return 'bookmark';
  return ascii.slice(0, maxLen).replace(/-+$/g, '') || 'bookmark';
}

function normalizeHandle(handle: string): string {
  return handle.trim().replace(/^@+/, '');
}

/** Generates a cross-platform filesystem-safe `.md` filename for Obsidian vault mirroring. */
export function slugifyFilename(
  bookmark: Pick<Bookmark, 'bookmarkedAt' | 'authorHandle' | 'externalId' | 'summary' | 'text'>,
): string {
  const datePart = bookmark.bookmarkedAt.slice(0, 10).replace(/[^0-9-]/g, '') || '0000-00-00';
  const handlePart = toSafeSlug(normalizeHandle(bookmark.authorHandle), 24);
  const titleSource = bookmark.summary?.trim() || bookmark.text;
  const slugPart = toSafeSlug(titleSource, 48);
  const cleanExtId = bookmark.externalId.replace(/[^a-zA-Z0-9]/g, '');
  const idSuffix = cleanExtId.slice(-6) || '000000';

  return `${datePart}-${handlePart}-${slugPart}-${idSuffix}.md`;
}

const USER_NOTES_MARKER_LINE_RE = /^[ \t]*<!-- tessel:user-notes -->[ \t]*(?:\r?\n|$)/gm;

/**
 * Locates the last standalone `<!-- tessel:user-notes -->` marker line so
 * inline mentions of the marker text inside tweet/highlight prose are ignored.
 */
export function findUserNotesMarkerOffset(
  content: string,
): { markerStart: number; contentStart: number } | null {
  USER_NOTES_MARKER_LINE_RE.lastIndex = 0;
  let lastMatch: RegExpExecArray | null = null;
  let match: RegExpExecArray | null = USER_NOTES_MARKER_LINE_RE.exec(content);
  while (match !== null) {
    lastMatch = match;
    if (match[0].length === 0) break;
    match = USER_NOTES_MARKER_LINE_RE.exec(content);
  }
  if (!lastMatch) return null;
  return {
    markerStart: lastMatch.index,
    contentStart: lastMatch.index + lastMatch[0].length,
  };
}

/**
 * Extracts everything appearing after the standalone `USER_NOTES_MARKER` line so
 * re-mirroring preserves manual Obsidian user notes verbatim.
 */
export function extractPreservedUserNotes(existingContent: string): string | null {
  const span = findUserNotesMarkerOffset(existingContent);
  if (!span) return null;

  const remainder = existingContent.slice(span.contentStart);
  return remainder.length > 0 ? remainder : null;
}

function deriveHeading(bookmark: Bookmark): string {
  const candidate = bookmark.summary?.trim() || bookmark.text.split(/\r?\n/)[0]?.trim() || '';
  const cleaned = candidate
    .replace(/https?:\/\/t\.co\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return `Bookmark by @${normalizeHandle(bookmark.authorHandle)}`;
  return cleaned.length > 100 ? `${cleaned.slice(0, 99).trimEnd()}…` : cleaned;
}

/** Renders a bookmark (with optional topic, tags, highlights, threads, and preserved notes) to Obsidian Markdown. */
export function renderBookmarkMarkdown(
  bookmark: Bookmark,
  context: MarkdownRenderContext = {},
): string {
  const handle = normalizeHandle(bookmark.authorHandle);
  const tagNames = context.tagNames ?? [];
  const collectionNames = context.collectionNames ?? [];
  const includeThread = context.includeThreadReplies !== false;
  const activeHighlights = (context.highlights ?? []).filter((h) => h.deletedAt === null);

  const frontmatterLines = [
    '---',
    `id: ${escapeYamlString(bookmark.id)}`,
    `external_id: ${escapeYamlString(bookmark.externalId)}`,
    `url: ${escapeYamlString(bookmark.url)}`,
    `author: ${escapeYamlString(bookmark.authorName)}`,
    `handle: ${escapeYamlString(`@${handle}`)}`,
    `content_type: ${escapeYamlString(bookmark.contentType)}`,
    `read_state: ${escapeYamlString(bookmark.readState)}`,
    `pinned: ${bookmark.isPinned ? 'true' : 'false'}`,
  ];

  if (context.topicName) {
    frontmatterLines.push(`topic: ${escapeYamlString(context.topicName)}`);
  }

  frontmatterLines.push(
    `tags: ${formatYamlArray(tagNames)}`,
    `collections: ${formatYamlArray(collectionNames)}`,
    `bookmarked_at: ${escapeYamlString(bookmark.bookmarkedAt)}`,
    `updated_at: ${escapeYamlString(bookmark.updatedAt)}`,
    `source: ${escapeYamlString(bookmark.source)}`,
    '---',
  );

  const sections: string[] = [frontmatterLines.join('\n')];

  const metaParts = [`[[@${handle}]]`];
  if (context.topicName) {
    metaParts.push(`[[${context.topicName}]]`);
  }
  metaParts.push(`[Original Post](${bookmark.url})`);

  sections.push(`# ${deriveHeading(bookmark)}\n\n${metaParts.join(' · ')}`);
  sections.push(bookmark.text.trim());

  if (bookmark.quote !== null) {
    const quoteHandle = normalizeHandle(bookmark.quote.authorHandle);
    const quoteLines = bookmark.quote.text
      .trim()
      .split(/\r?\n/)
      .map((line) => `> ${line}`)
      .join('\n');
    sections.push(
      `> **Quoted [[@${quoteHandle}]]** ([source](${bookmark.quote.url})):\n>\n${quoteLines}`,
    );
  }

  if (bookmark.links.length > 0) {
    const linkBullets = bookmark.links.map((link) => {
      const label = link.title?.trim() || link.expandedUrl;
      return `- [${label}](${link.expandedUrl}) (${link.domain})`;
    });
    sections.push(`## Links\n\n${linkBullets.join('\n')}`);
  }

  if (bookmark.media.length > 0) {
    const mediaLines = bookmark.media.map((item, idx) => {
      const alt = item.altText?.trim() || `${item.type} ${idx + 1}`;
      if (item.type === 'image' || item.type === 'gif') {
        return `![${alt}](${item.url})`;
      }
      return `- [${alt} (${item.type})](${item.url})`;
    });
    sections.push(`## Media\n\n${mediaLines.join('\n')}`);
  }

  if (includeThread && bookmark.threadTweets.length > 0) {
    const sortedReplies = [...bookmark.threadTweets].sort((a, b) => a.position - b.position);
    const replyBlocks = sortedReplies.map(
      (reply) => `### Reply ${reply.position}\n\n${reply.text.trim()}`,
    );
    sections.push(`## Thread\n\n${replyBlocks.join('\n\n')}`);
  }

  if (activeHighlights.length > 0) {
    const highlightBlocks = activeHighlights.map((hl) => {
      const quoted = hl.selectedText
        .trim()
        .split(/\r?\n/)
        .map((line) => `> ${line}`)
        .join('\n');
      const meta = `_${hl.color} · ${hl.sourceScope}_`;
      const noteLine = hl.note?.trim() ? `\n\n${hl.note.trim()}` : '';
      return `${quoted}\n>\n> — ${meta}${noteLine}`;
    });
    sections.push(`## Highlights\n\n${highlightBlocks.join('\n\n')}`);
  }

  const preservedNotes =
    context.existingFileContent !== undefined
      ? extractPreservedUserNotes(context.existingFileContent)
      : null;

  if (preservedNotes !== null) {
    const normalizedNotes = preservedNotes.endsWith('\n')
      ? preservedNotes
      : `${preservedNotes}\n`;
    sections.push(`${USER_NOTES_MARKER}\n${normalizedNotes}`);
    return sections.join('\n\n');
  }

  sections.push(`${USER_NOTES_MARKER}\n`);
  return sections.join('\n\n');
}
