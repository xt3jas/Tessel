import { describe, expect, it } from 'vitest';
import {
  BookmarkSchema,
  CollectionSchema,
  HighlightSchema,
  SmartRuleSchema,
  TagSchema,
  TopicSchema,
  createDemoDataset,
} from '../../index.js';

describe('createDemoDataset', () => {
  it('returns the full curated 24-bookmark dataset with valid schema entities', () => {
    const dataset = createDemoDataset();

    expect(dataset.topics).toHaveLength(8);
    expect(dataset.tags).toHaveLength(16);
    expect(dataset.collections).toHaveLength(4);
    expect(dataset.bookmarks).toHaveLength(24);
    expect(dataset.highlights).toHaveLength(6);
    expect(dataset.smartRules).toHaveLength(3);

    dataset.topics.forEach((t) => expect(() => TopicSchema.parse(t)).not.toThrow());
    dataset.tags.forEach((t) => expect(() => TagSchema.parse(t)).not.toThrow());
    dataset.collections.forEach((c) => expect(() => CollectionSchema.parse(c)).not.toThrow());
    dataset.bookmarks.forEach((b) => expect(() => BookmarkSchema.parse(b)).not.toThrow());
    dataset.highlights.forEach((h) => expect(() => HighlightSchema.parse(h)).not.toThrow());
    dataset.smartRules.forEach((r) => expect(() => SmartRuleSchema.parse(r)).not.toThrow());

    // At least one nested collection exists
    expect(dataset.collections.some((c) => c.parentId !== null)).toBe(true);
  });

  it('covers all 7 content types, all 8 topics, all 3 read states, and valid foreign keys', () => {
    const dataset = createDemoDataset();

    const contentTypes = new Set(dataset.bookmarks.map((b) => b.contentType));
    expect(contentTypes).toEqual(
      new Set(['tweet', 'thread', 'article', 'video', 'repo', 'image', 'quote']),
    );

    const readStates = new Set(dataset.bookmarks.map((b) => b.readState));
    expect(readStates).toEqual(new Set(['inbox', 'later', 'archived']));

    const topicIdsInUse = new Set(dataset.bookmarks.map((b) => b.topicId));
    expect(topicIdsInUse.size).toBe(8);

    const topicIds = new Set(dataset.topics.map((t) => t.id));
    const tagIds = new Set(dataset.tags.map((t) => t.id));
    const collectionIds = new Set(dataset.collections.map((c) => c.id));
    const bookmarkIds = new Set(dataset.bookmarks.map((b) => b.id));

    for (const bm of dataset.bookmarks) {
      expect(bm.topicId).not.toBeNull();
      expect(topicIds.has(bm.topicId!)).toBe(true);
      for (const tagId of bm.tagIds) {
        expect(tagIds.has(tagId)).toBe(true);
      }
      for (const colId of bm.collectionIds) {
        expect(collectionIds.has(colId)).toBe(true);
      }
    }

    for (const hl of dataset.highlights) {
      expect(bookmarkIds.has(hl.bookmarkId)).toBe(true);
    }
  });
});
