import { z } from 'zod';
import { HexColorSchema, SlugSchema, SyncMetadataSchema, UuidSchema } from './common.js';

/** High-level topic bucket assigned deterministically or via BYOK AI. */
export const TopicSchema = SyncMetadataSchema.extend({
  name: z.string().min(1).max(60),
  slug: SlugSchema,
  description: z.string().max(240).optional(),
  color: HexColorSchema,
  icon: z.string().max(40).optional(),
  isSystem: z.boolean().default(false),
});

/** Cross-cutting semantic tag attached to one or more bookmarks. */
export const TagSchema = SyncMetadataSchema.extend({
  name: z.string().min(1).max(50),
  slug: SlugSchema,
  color: HexColorSchema.optional(),
});

/** User-curated hierarchical collection or folder. */
export const CollectionSchema = SyncMetadataSchema.extend({
  name: z.string().min(1).max(80),
  slug: SlugSchema,
  description: z.string().max(240).optional(),
  icon: z.string().max(40).optional(),
  color: HexColorSchema.optional(),
  parentId: UuidSchema.nullable().default(null),
});

/** Supported highlight marker colors in the Reader Drawer. */
export const HighlightColorSchema = z.enum(['yellow', 'blue', 'green', 'pink', 'purple']);

/** Content surface where a highlight was captured. */
export const HighlightScopeSchema = z.enum(['tweet', 'thread', 'article']);

/** Text highlight and optional margin note attached to a bookmark. */
export const HighlightSchema = SyncMetadataSchema.extend({
  bookmarkId: UuidSchema,
  selectedText: z.string().min(1),
  note: z.string().optional(),
  color: HighlightColorSchema.default('yellow'),
  sourceScope: HighlightScopeSchema.default('tweet'),
  startOffset: z.number().int().nonnegative().optional(),
  endOffset: z.number().int().nonnegative().optional(),
});

export type Topic = z.infer<typeof TopicSchema>;
export type Tag = z.infer<typeof TagSchema>;
export type Collection = z.infer<typeof CollectionSchema>;
export type HighlightColor = z.infer<typeof HighlightColorSchema>;
export type HighlightScope = z.infer<typeof HighlightScopeSchema>;
export type Highlight = z.infer<typeof HighlightSchema>;
