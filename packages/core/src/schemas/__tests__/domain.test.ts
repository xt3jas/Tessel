import { describe, expect, it } from 'vitest';
import {
  AIProviderConfigSchema,
  AppSettingsSchema,
  ArticleCacheSchema,
  BookmarkSchema,
  CollectionSchema,
  HexColorSchema,
  HighlightSchema,
  IsoTimestampSchema,
  ObsidianConfigSchema,
  SearchQuerySchema,
  SlugSchema,
  SmartRuleSchema,
  SyncConfigSchema,
  TagSchema,
  TopicSchema,
  UuidSchema,
} from '../../index.js';

const UUID_1 = '01950f8a-1234-7abc-8def-0123456789ab';
const UUID_2 = '01950f8a-5678-7abc-8def-0123456789cd';
const UUID_3 = '01950f8a-9abc-7abc-8def-0123456789ef';
const NOW = '2026-12-06T03:00:00Z';

describe('common primitives', () => {
  it('validates UUIDs, ISO timestamps with offset, hex colors, and slugs', () => {
    expect(UuidSchema.parse(UUID_1)).toBe(UUID_1);
    expect(IsoTimestampSchema.parse(NOW)).toBe(NOW);
    expect(IsoTimestampSchema.parse('2026-12-06T08:30:00+05:30')).toBe(
      '2026-12-06T08:30:00+05:30',
    );
    expect(HexColorSchema.parse('#3B82F6')).toBe('#3B82F6');
    expect(HexColorSchema.parse('#3B82F680')).toBe('#3B82F680');
    expect(SlugSchema.parse('ai-engineering')).toBe('ai-engineering');
  });

  it('rejects malformed UUIDs, non-offset timestamps, bad hex colors, and bad slugs', () => {
    expect(() => UuidSchema.parse('not-a-uuid')).toThrow();
    expect(() => IsoTimestampSchema.parse('2026-12-06 03:00:00')).toThrow();
    expect(() => HexColorSchema.parse('#FFF')).toThrow();
    expect(() => HexColorSchema.parse('blue')).toThrow();
    expect(() => SlugSchema.parse('AI Engineering')).toThrow();
    expect(() => SlugSchema.parse('ai--engineering')).toThrow();
  });
});

describe('BookmarkSchema & ArticleCacheSchema', () => {
  it('hydrates defaults cleanly for a minimal bookmark', () => {
    const parsed = BookmarkSchema.parse({
      id: UUID_1,
      externalId: '1890000000000000001',
      url: 'https://x.com/tejas/status/1890000000000000001',
      authorName: 'Tejas',
      authorHandle: 'xt3jas',
      text: 'Building Tessel with Tauri 2 + Rust.',
      source: 'x_session',
      bookmarkedAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
    });

    expect(parsed.deletedAt).toBeNull();
    expect(parsed.readState).toBe('inbox');
    expect(parsed.isPinned).toBe(false);
    expect(parsed.contentType).toBe('tweet');
    expect(parsed.media).toEqual([]);
    expect(parsed.links).toEqual([]);
    expect(parsed.quote).toBeNull();
    expect(parsed.threadTweets).toEqual([]);
    expect(parsed.topicId).toBeNull();
    expect(parsed.tagIds).toEqual([]);
    expect(parsed.collectionIds).toEqual([]);
  });

  it('accepts full thread tweets, quote snapshot, media, links, and soft-delete tombstone', () => {
    const parsed = BookmarkSchema.parse({
      id: UUID_1,
      externalId: '1890000000000000002',
      url: 'https://x.com/tejas/status/1890000000000000002',
      authorName: 'Tejas',
      authorHandle: 'xt3jas',
      text: 'Thread on local-first software',
      contentType: 'thread',
      media: [
        {
          id: 'm1',
          type: 'image',
          url: 'https://pbs.twimg.com/media/example.jpg',
          width: 1200,
          height: 800,
        },
      ],
      links: [
        {
          url: 'https://t.co/abc',
          expandedUrl: 'https://github.com/xt3jas/Tessel',
          domain: 'github.com',
          title: 'Tessel',
        },
      ],
      quote: {
        externalId: '1890000000000000000',
        url: 'https://x.com/someone/status/1890000000000000000',
        authorName: 'Someone',
        authorHandle: 'someone',
        text: 'Quoted post',
      },
      threadTweets: [
        {
          id: UUID_2,
          bookmarkId: UUID_1,
          externalId: '1890000000000000003',
          position: 1,
          text: 'Second tweet in thread',
          createdAt: NOW,
        },
      ],
      source: 'paste_url',
      bookmarkedAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: NOW,
    });

    expect(parsed.deletedAt).toBe(NOW);
    expect(parsed.threadTweets).toHaveLength(1);
    expect(parsed.quote?.media).toEqual([]);
    expect(parsed.media).toHaveLength(1);
    expect(parsed.links).toHaveLength(1);
  });

  it('validates ArticleCacheSchema', () => {
    const cache = ArticleCacheSchema.parse({
      bookmarkId: UUID_1,
      url: 'https://example.com/essay',
      title: 'Local-First Software',
      byline: 'Ink & Switch',
      markdownContent: '# Local-First Software\n\nOwnership matters.',
      readingTimeMin: 8,
      fetchedAt: NOW,
    });

    expect(cache.readingTimeMin).toBe(8);
  });
});

describe('organization schemas', () => {
  it('validates Topic, Tag, nested Collection, and Highlight with defaults', () => {
    const topic = TopicSchema.parse({
      id: UUID_1,
      name: 'Dev Tools',
      slug: 'dev-tools',
      color: '#6366F1',
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect(topic.isSystem).toBe(false);

    const tag = TagSchema.parse({
      id: UUID_2,
      name: 'rust',
      slug: 'rust',
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect(tag.deletedAt).toBeNull();

    const childCollection = CollectionSchema.parse({
      id: UUID_3,
      name: 'Tauri Patterns',
      slug: 'tauri-patterns',
      parentId: UUID_2,
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect(childCollection.parentId).toBe(UUID_2);

    const highlight = HighlightSchema.parse({
      id: UUID_3,
      bookmarkId: UUID_1,
      selectedText: 'Local-first software keeps your data on your device.',
      note: 'Core architecture principle',
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect(highlight.color).toBe('yellow');
    expect(highlight.sourceScope).toBe('tweet');
  });
});

describe('SmartRuleSchema', () => {
  it('validates deterministic rules and rejects empty conditions or actions', () => {
    const rule = SmartRuleSchema.parse({
      id: UUID_1,
      name: 'Route GitHub links to Dev Tools',
      conditions: [{ field: 'domain', operator: 'equals', value: 'github.com' }],
      actions: [{ type: 'assign_topic', topicId: UUID_2 }],
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect(rule.enabled).toBe(true);
    expect(rule.matchMode).toBe('all');

    expect(() =>
      SmartRuleSchema.parse({
        id: UUID_1,
        name: 'Invalid empty rule',
        conditions: [],
        actions: [{ type: 'pin', isPinned: true }],
        createdAt: NOW,
        updatedAt: NOW,
      }),
    ).toThrow();

    expect(() =>
      SmartRuleSchema.parse({
        id: UUID_1,
        name: 'Invalid no-action rule',
        conditions: [{ field: 'has_media', operator: 'is_true' }],
        actions: [],
        createdAt: NOW,
        updatedAt: NOW,
      }),
    ).toThrow();
  });
});

describe('config & search schemas', () => {
  it('hydrates AppSettingsSchema and nested configs from empty objects', () => {
    expect(SyncConfigSchema.parse({}).intervalMinutes).toBe(30);
    expect(AIProviderConfigSchema.parse({}).provider).toBe('none');
    expect(ObsidianConfigSchema.parse({}).subfolderMode).toBe('by_topic');

    const settings = AppSettingsSchema.parse({});
    expect(settings.workspacePreset).toBe('auto-topics');
    expect(settings.activeIdentityId).toBe('apple-craft');
    expect(settings.onboardingCompleted).toBe(false);
    expect(settings.sync.adapter).toBe('demo');
    expect(settings.ai.enabled).toBe(false);
    expect(settings.obsidian.enabled).toBe(false);
  });

  it('rejects out-of-range sync intervals', () => {
    expect(() => SyncConfigSchema.parse({ intervalMinutes: 4 })).toThrow();
    expect(() => SyncConfigSchema.parse({ intervalMinutes: 1441 })).toThrow();
  });

  it('rejects apiKey inside AIProviderConfigSchema (security invariant)', () => {
    expect(() =>
      AIProviderConfigSchema.parse({
        provider: 'openai',
        enabled: true,
        apiKey: 'sk-secret-must-never-be-stored-in-config',
      }),
    ).toThrow();
  });

  it('hydrates SearchQuerySchema defaults', () => {
    const q = SearchQuerySchema.parse({});
    expect(q.text).toBe('');
    expect(q.mode).toBe('hybrid');
    expect(q.limit).toBe(50);
    expect(q.offset).toBe(0);
  });
});
