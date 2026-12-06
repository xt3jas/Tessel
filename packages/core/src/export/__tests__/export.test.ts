import { describe, expect, it } from 'vitest';
import {
  BookmarkSchema,
  HighlightSchema,
  USER_NOTES_MARKER,
  exportBookmarksToCsv,
  exportBookmarksToJson,
  renderBookmarkMarkdown,
  slugifyFilename,
} from '../../index.js';

const NOW = '2026-12-06T03:00:00Z';
const BM_ID = '01950f8a-0000-7abc-8def-000000000100';

describe('Obsidian Markdown serializer', () => {
  it('renders YAML frontmatter, sorted threads, quotes, links, media, and active highlights', () => {
    const bookmark = BookmarkSchema.parse({
      id: BM_ID,
      externalId: '1890000000000987654',
      url: 'https://x.com/xt3jas/status/1890000000000987654',
      authorName: 'Tejas: "Builder" #1',
      authorHandle: '@xt3jas',
      text: 'Building local-first apps with Rust & SQLite.',
      summary: 'Design note: "Tessel" #v1 architecture',
      contentType: 'thread',
      readState: 'later',
      isPinned: true,
      source: 'x_session',
      bookmarkedAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
      media: [
        {
          id: 'm1',
          type: 'image',
          url: 'https://pbs.twimg.com/media/arch.png',
          altText: 'Architecture diagram',
        },
      ],
      links: [
        {
          url: 'https://t.co/abc',
          expandedUrl: 'https://github.com/xt3jas/Tessel',
          domain: 'github.com',
          title: 'Tessel Repo',
        },
      ],
      quote: {
        externalId: '1890000000000000001',
        url: 'https://x.com/kepano/status/1890000000000000001',
        authorName: 'Kepano',
        authorHandle: 'kepano',
        text: 'File over app.',
        media: [],
      },
      threadTweets: [
        {
          id: '01950f8a-0000-7abc-8def-000000000102',
          bookmarkId: BM_ID,
          externalId: '1890000000000987656',
          position: 2,
          text: 'Second reply should appear second.',
          media: [],
          links: [],
          createdAt: NOW,
        },
        {
          id: '01950f8a-0000-7abc-8def-000000000101',
          bookmarkId: BM_ID,
          externalId: '1890000000000987655',
          position: 1,
          text: 'First reply should appear first.',
          media: [],
          links: [],
          createdAt: NOW,
        },
      ],
    });

    const activeHighlight = HighlightSchema.parse({
      id: '01950f8a-0000-7abc-8def-000000000201',
      bookmarkId: BM_ID,
      selectedText: 'Building local-first apps',
      note: 'Core principle to keep.',
      color: 'yellow',
      sourceScope: 'tweet',
      createdAt: NOW,
      updatedAt: NOW,
    });

    const deletedHighlight = HighlightSchema.parse({
      id: '01950f8a-0000-7abc-8def-000000000202',
      bookmarkId: BM_ID,
      selectedText: 'Should not appear in markdown',
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: NOW,
    });

    const md = renderBookmarkMarkdown(bookmark, {
      topicName: 'Dev Tools',
      tagNames: ['rust', 'local-first'],
      collectionNames: ['Build Next'],
      highlights: [activeHighlight, deletedHighlight],
    });

    expect(md).toContain('author: "Tejas: \\"Builder\\" #1"');
    expect(md).toContain('topic: Dev Tools');
    expect(md).toContain('collections: [Build Next]');
    expect(md).toContain('[[@xt3jas]] · [[Dev Tools]] · [Original Post]');
    expect(md).toContain('> **Quoted [[@kepano]]**');
    expect(md).toContain('![Architecture diagram](https://pbs.twimg.com/media/arch.png)');
    expect(md).toContain('- [Tessel Repo](https://github.com/xt3jas/Tessel) (github.com)');
    expect(md.indexOf('### Reply 1')).toBeLessThan(md.indexOf('### Reply 2'));
    expect(md).toContain('> Building local-first apps');
    expect(md).toContain('Core principle to keep.');
    expect(md).not.toContain('Should not appear in markdown');
    expect(md).toContain(USER_NOTES_MARKER);
  });

  it('preserves user notes below USER_NOTES_MARKER verbatim when re-rendering', () => {
    const bookmark = BookmarkSchema.parse({
      id: BM_ID,
      externalId: '1890000000000987654',
      url: 'https://x.com/xt3jas/status/1890000000000987654',
      authorName: 'Tejas',
      authorHandle: 'xt3jas',
      text: 'Updated tweet text synced from X.',
      source: 'x_session',
      bookmarkedAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
    });

    const existingFile = [
      '---',
      'id: old',
      '---',
      '# Old Title',
      '',
      'Old body',
      '',
      USER_NOTES_MARKER,
      '## My Personal Obsidian Notes',
      '- Follow up with [[Project Alpha]]',
      '- Remember custom thought!',
      '',
    ].join('\n');

    const rerendered = renderBookmarkMarkdown(bookmark, {
      topicName: 'Engineering',
      existingFileContent: existingFile,
    });

    expect(rerendered).toContain('Updated tweet text synced from X.');
    expect(rerendered).toContain('[[Engineering]]');
    expect(rerendered).not.toContain('# Old Title');
    expect(rerendered).toContain('## My Personal Obsidian Notes\n- Follow up with [[Project Alpha]]\n- Remember custom thought!\n');
  });

  it('slugifies filenames safely by stripping forbidden OS characters', () => {
    const filename = slugifyFilename({
      bookmarkedAt: NOW,
      authorHandle: '@xt3jas/dev',
      externalId: '1890000000000987654',
      summary: 'C:\\bad/chars:*?"<>| Test Note!',
      text: 'fallback',
    });

    expect(filename).toBe('2026-12-06-xt3jas-dev-c-bad-chars-test-note-987654.md');
    expect(filename).not.toMatch(/[\\/:*?"<>|]/);
  });
});

describe('JSON & CSV exporters', () => {
  it('exports valid versioned JSON bundle and RFC 4180 escaped CSV', () => {
    const topicId = '10000000-0000-4000-8000-000000000002';
    const tagId = '20000000-0000-4000-8000-000000000001';

    const bookmark = BookmarkSchema.parse({
      id: BM_ID,
      externalId: '1890000000000987654',
      url: 'https://x.com/xt3jas/status/1890000000000987654',
      authorName: 'Tejas, Jr.',
      authorHandle: 'xt3jas',
      text: 'Line 1 with "quotes", commas\nLine 2',
      summary: 'CSV "edge" cases, tested',
      topicId,
      tagIds: [tagId],
      source: 'demo',
      bookmarkedAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
    });

    const json = exportBookmarksToJson([bookmark], { exportedAt: NOW });
    const parsed = JSON.parse(json) as { schemaVersion: number; bookmarks: unknown[] };
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.bookmarks).toHaveLength(1);

    const csv = exportBookmarksToCsv([bookmark], {
      topicById: new Map([[topicId, 'Dev Tools']]),
      tagById: new Map([[tagId, 'rust']]),
    });

    expect(csv.startsWith('id,external_id,url,author_name,')).toBe(true);
    expect(csv).toContain('"Tejas, Jr."');
    expect(csv).toContain('Dev Tools');
    expect(csv).toContain('rust');
    expect(csv).toContain('"CSV ""edge"" cases, tested"');
    expect(csv).toContain('"Line 1 with ""quotes"", commas\nLine 2"');
  });
});
