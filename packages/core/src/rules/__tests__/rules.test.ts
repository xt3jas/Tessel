import { describe, expect, it } from 'vitest';
import {
  BookmarkSchema,
  SYSTEM_TOPICS,
  SYSTEM_TOPIC_IDS,
  SmartRuleSchema,
  applySmartRulesToBookmark,
  classifyBookmarkDeterministic,
  detectContentType,
  evaluateSmartRules,
  extractDeterministicSummary,
  extractHashtags,
  getSystemTopicBySlug,
  type Bookmark,
} from '../../index.js';

const NOW = '2026-12-06T03:00:00Z';
const BM_ID = '01950f8a-0000-7abc-8def-000000000001';
const COL_ID = '01950f8a-0000-7abc-8def-000000000099';

function makeBookmark(overrides: Partial<Bookmark> = {}): Bookmark {
  return BookmarkSchema.parse({
    id: BM_ID,
    externalId: '1890000000000000999',
    url: 'https://x.com/tejas/status/1890000000000000999',
    authorName: 'Tejas',
    authorHandle: '@xt3jas',
    text: 'Plain tweet text',
    source: 'x_session',
    bookmarkedAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  });
}

describe('SYSTEM_TOPICS', () => {
  it('provides 8 valid system topics resolvable by slug', () => {
    expect(SYSTEM_TOPICS).toHaveLength(8);
    expect(getSystemTopicBySlug('dev-tools')?.id).toBe(SYSTEM_TOPIC_IDS['dev-tools']);
    expect(getSystemTopicBySlug('missing-topic')).toBeUndefined();
  });
});

describe('detectContentType & precedence', () => {
  it('detects all 7 content types and respects thread > repo > video > article > quote > image > tweet', () => {
    const repoLink = {
      url: 'https://t.co/r',
      expandedUrl: 'https://github.com/xt3jas/Tessel',
      domain: 'github.com',
    };
    const videoLink = {
      url: 'https://t.co/v',
      expandedUrl: 'https://youtu.be/abc',
      domain: 'youtu.be',
    };
    const articleLink = {
      url: 'https://t.co/a',
      expandedUrl: 'https://newsletter.substack.com/p/local-first',
      domain: 'substack.com',
    };
    const imageMedia = [
      { id: 'img1', type: 'image' as const, url: 'https://pbs.twimg.com/media/1.jpg' },
    ];
    const videoMedia = [
      { id: 'vid1', type: 'video' as const, url: 'https://video.twimg.com/1.mp4' },
    ];
    const quote = {
      externalId: '100',
      url: 'https://x.com/a/status/100',
      authorName: 'A',
      authorHandle: 'a',
      text: 'Quoted',
      media: [],
    };
    const threadTweets = [
      {
        id: '01950f8a-0000-7abc-8def-000000000002',
        bookmarkId: BM_ID,
        externalId: '101',
        position: 1,
        text: 'Reply 1',
        media: [],
        links: [],
        createdAt: NOW,
      },
    ];

    expect(detectContentType(makeBookmark())).toBe('tweet');
    expect(detectContentType(makeBookmark({ media: imageMedia }))).toBe('image');
    expect(detectContentType(makeBookmark({ media: imageMedia, quote }))).toBe('quote');
    expect(detectContentType(makeBookmark({ links: [articleLink], quote }))).toBe('article');
    expect(detectContentType(makeBookmark({ text: 'x'.repeat(601), quote }))).toBe('article');
    expect(detectContentType(makeBookmark({ media: videoMedia, links: [articleLink] }))).toBe('video');
    expect(detectContentType(makeBookmark({ links: [videoLink] }))).toBe('video');
    expect(detectContentType(makeBookmark({ links: [repoLink, videoLink] }))).toBe('repo');
    expect(detectContentType(makeBookmark({ links: [repoLink], threadTweets }))).toBe('thread');
  });
});

describe('classifyBookmarkDeterministic', () => {
  it('assigns high-confidence topic from domain taxonomy and strips t.co links from summary', () => {
    const bm = makeBookmark({
      text: 'Shipping Tessel desktop app in Rust and Tauri 2! https://t.co/xyz123 #LocalFirst #rust_lang',
      links: [
        {
          url: 'https://t.co/xyz123',
          expandedUrl: 'https://github.com/xt3jas/Tessel',
          domain: 'github.com',
        },
      ],
    });

    const result = classifyBookmarkDeterministic(bm);
    expect(result.topicSlug).toBe('dev-tools');
    expect(result.topicId).toBe(SYSTEM_TOPIC_IDS['dev-tools']);
    expect(result.confidence).toBe('high');
    expect(result.contentType).toBe('repo');
    expect(result.summary).not.toContain('t.co');
    expect(result.suggestedTags).toContain('localfirst');
    expect(result.suggestedTags).toContain('rust-lang');
    expect(result.suggestedTags).toContain('open-source');
  });

  it('uses keyword heuristics when no domain matches and falls back cleanly on zero signals', () => {
    const aiBm = makeBookmark({
      text: 'Using Ollama embeddings and RAG agents locally with zero cloud calls.',
    });
    const aiResult = classifyBookmarkDeterministic(aiBm);
    expect(aiResult.topicSlug).toBe('ai-ml');
    expect(aiResult.confidence).toBe('medium');

    const neutralBm = makeBookmark({
      text: 'Enjoying a quiet Sunday afternoon walk in the rain.',
    });
    const neutralResult = classifyBookmarkDeterministic(neutralBm);
    expect(neutralResult.topicSlug).toBeNull();
    expect(neutralResult.topicId).toBeNull();
    expect(neutralResult.confidence).toBe('low');
  });

  it('extracts clean bounded summaries and up to 5 hashtags', () => {
    const longText =
      'First sentence is short and punchy. Second sentence adds extra details about nothing in particular https://t.co/abc.';
    expect(extractDeterministicSummary(longText, 100)).toBe(
      'First sentence is short and punchy.',
    );

    const manyTags = extractHashtags('#One #two #ONE #three_four #five #six #seven');
    expect(manyTags).toEqual(['one', 'two', 'three-four', 'five', 'six']);
  });
});

describe('Smart Rules evaluator & immutable applier', () => {
  it('respects all vs any match modes, priority ordering, and skips disabled/deleted rules', () => {
    const bm = makeBookmark({
      authorHandle: '@xt3jas',
      text: 'Inspecting SQLite FTS5 performance',
      media: [{ id: 'm1', type: 'image', url: 'https://pbs.twimg.com/media/x.jpg' }],
      links: [
        {
          url: 'https://t.co/1',
          expandedUrl: 'https://gist.github.com/xt3jas/123',
          domain: 'gist.github.com',
        },
      ],
    });

    const lowPriorityWinsNothing = SmartRuleSchema.parse({
      id: '01950f8a-0000-7abc-8def-000000000010',
      name: 'Low priority rule',
      priority: 50,
      matchMode: 'any',
      conditions: [
        { field: 'text', operator: 'contains', value: 'sqlite' },
        { field: 'text', operator: 'contains', value: 'nonexistent' },
      ],
      actions: [
        { type: 'assign_topic', topicId: SYSTEM_TOPIC_IDS['ai-ml'] },
        { type: 'add_tags', tagNames: ['sqlite'] },
      ],
      createdAt: NOW,
      updatedAt: NOW,
    });

    const highPriorityRule = SmartRuleSchema.parse({
      id: '01950f8a-0000-7abc-8def-000000000011',
      name: 'High priority GitHub + media + handle rule',
      priority: 10,
      matchMode: 'all',
      conditions: [
        { field: 'author_handle', operator: 'equals', value: 'xt3jas' },
        { field: 'domain', operator: 'ends_with', value: 'github.com' },
        { field: 'has_media', operator: 'is_true' },
        { field: 'has_link', operator: 'is_true' },
        { field: 'tag', operator: 'contains', value: 'rust' },
      ],
      actions: [
        { type: 'assign_topic', topicId: SYSTEM_TOPIC_IDS['dev-tools'] },
        { type: 'add_to_collection', collectionId: COL_ID },
        { type: 'set_read_state', readState: 'later' },
        { type: 'pin', isPinned: true },
      ],
      createdAt: NOW,
      updatedAt: NOW,
    });

    const disabledRule = SmartRuleSchema.parse({
      id: '01950f8a-0000-7abc-8def-000000000012',
      name: 'Disabled rule',
      enabled: false,
      priority: 1,
      matchMode: 'all',
      conditions: [{ field: 'text', operator: 'contains', value: 'sqlite' }],
      actions: [{ type: 'set_read_state', readState: 'archived' }],
      createdAt: NOW,
      updatedAt: NOW,
    });

    const deletedRule = SmartRuleSchema.parse({
      id: '01950f8a-0000-7abc-8def-000000000013',
      name: 'Deleted rule',
      priority: 1,
      matchMode: 'all',
      conditions: [{ field: 'text', operator: 'contains', value: 'sqlite' }],
      actions: [{ type: 'pin', isPinned: false }],
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: NOW,
    });

    const { bookmark: updated, evaluation } = applySmartRulesToBookmark(
      bm,
      [lowPriorityWinsNothing, disabledRule, deletedRule, highPriorityRule],
      { tagNames: ['rust'] },
    );

    expect(evaluation.matchedRuleIds).toEqual([highPriorityRule.id, lowPriorityWinsNothing.id]);
    expect(updated.topicId).toBe(SYSTEM_TOPIC_IDS['dev-tools']);
    expect(updated.readState).toBe('later');
    expect(updated.isPinned).toBe(true);
    expect(updated.collectionIds).toEqual([COL_ID]);
    expect(evaluation.addedTagNames).toEqual(['sqlite']);

    // Input bookmark must not be mutated
    expect(bm.topicId).toBeNull();
    expect(bm.isPinned).toBe(false);
    expect(bm.collectionIds).toEqual([]);
  });

  it('safely returns false on invalid or oversized regex patterns without throwing', () => {
    const bm = makeBookmark({ text: 'Testing regex safety' });
    const badRegexRule = SmartRuleSchema.parse({
      id: '01950f8a-0000-7abc-8def-000000000014',
      name: 'Bad regex rule',
      matchMode: 'any',
      conditions: [
        { field: 'text', operator: 'matches_regex', value: '[unclosed(' },
        { field: 'text', operator: 'matches_regex', value: 'a'.repeat(205) },
      ],
      actions: [{ type: 'pin', isPinned: true }],
      createdAt: NOW,
      updatedAt: NOW,
    });

    const result = evaluateSmartRules(bm, [badRegexRule]);
    expect(result.matchedRuleIds).toEqual([]);
  });
});
