import { z } from 'zod';
import { IsoTimestampSchema, SyncMetadataSchema, UuidSchema } from './common.js';

/** Classified content format of a bookmarked X post. */
export const ContentTypeSchema = z.enum([
  'tweet',
  'thread',
  'article',
  'video',
  'repo',
  'image',
  'quote',
]);

/** Reading queue triage state. */
export const ReadStateSchema = z.enum(['inbox', 'later', 'archived']);

/** Ingestion adapter that produced a bookmark record. */
export const BookmarkSourceSchema = z.enum([
  'x_session',
  'x_api_v2',
  'paste_url',
  'json_import',
  'demo',
]);

/** Media attachment metadata (stored as remote URLs; never uploaded to cloud sync DB). */
export const MediaItemSchema = z.object({
  id: z.string().min(1),
  type: z.enum(['image', 'video', 'gif']),
  url: z.string().url(),
  previewUrl: z.string().url().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  altText: z.string().optional(),
  durationMs: z.number().int().nonnegative().optional(),
});

/** Extracted external URL referenced inside a tweet or thread. */
export const ExternalLinkSchema = z.object({
  url: z.string().url(),
  expandedUrl: z.string().url(),
  displayUrl: z.string().optional(),
  domain: z.string().min(1),
  title: z.string().optional(),
  description: z.string().optional(),
});

/** Snapshot of a quoted tweet embedded inside a bookmark. */
export const QuoteTweetSnapshotSchema = z.object({
  externalId: z.string().min(1),
  url: z.string().url(),
  authorName: z.string().min(1),
  authorHandle: z.string().min(1),
  authorAvatarUrl: z.string().url().optional(),
  text: z.string(),
  createdAt: IsoTimestampSchema.optional(),
  media: z.array(MediaItemSchema).default([]),
});

/** Individual reply tweet belonging to a bookmarked thread. */
export const ThreadTweetSchema = z.object({
  id: UuidSchema,
  bookmarkId: UuidSchema,
  externalId: z.string().min(1),
  position: z.number().int().nonnegative(),
  text: z.string(),
  media: z.array(MediaItemSchema).default([]),
  links: z.array(ExternalLinkSchema).default([]),
  createdAt: IsoTimestampSchema,
});

/** On-demand unfurled external article content cached locally for Reader Mode. */
export const ArticleCacheSchema = z.object({
  bookmarkId: UuidSchema,
  url: z.string().url(),
  title: z.string().min(1),
  byline: z.string().optional(),
  siteName: z.string().optional(),
  heroImageUrl: z.string().url().optional(),
  markdownContent: z.string(),
  readingTimeMin: z.number().int().positive(),
  fetchedAt: IsoTimestampSchema,
});

/** Primary bookmarked tweet record with sync metadata and organization links. */
export const BookmarkSchema = SyncMetadataSchema.extend({
  externalId: z.string().min(1),
  url: z.string().url(),
  authorName: z.string().min(1),
  authorHandle: z.string().min(1),
  authorAvatarUrl: z.string().url().optional(),
  text: z.string(),
  summary: z.string().optional(),
  contentType: ContentTypeSchema.default('tweet'),
  media: z.array(MediaItemSchema).default([]),
  links: z.array(ExternalLinkSchema).default([]),
  quote: QuoteTweetSnapshotSchema.nullable().default(null),
  threadTweets: z.array(ThreadTweetSchema).default([]),
  topicId: UuidSchema.nullable().default(null),
  tagIds: z.array(UuidSchema).default([]),
  collectionIds: z.array(UuidSchema).default([]),
  readState: ReadStateSchema.default('inbox'),
  isPinned: z.boolean().default(false),
  source: BookmarkSourceSchema,
  bookmarkedAt: IsoTimestampSchema,
  tweetCreatedAt: IsoTimestampSchema.optional(),
  likeCount: z.number().int().nonnegative().optional(),
  repostCount: z.number().int().nonnegative().optional(),
  replyCount: z.number().int().nonnegative().optional(),
  viewCount: z.number().int().nonnegative().optional(),
});

export type ContentType = z.infer<typeof ContentTypeSchema>;
export type ReadState = z.infer<typeof ReadStateSchema>;
export type BookmarkSource = z.infer<typeof BookmarkSourceSchema>;
export type MediaItem = z.infer<typeof MediaItemSchema>;
export type ExternalLink = z.infer<typeof ExternalLinkSchema>;
export type QuoteTweetSnapshot = z.infer<typeof QuoteTweetSnapshotSchema>;
export type ThreadTweet = z.infer<typeof ThreadTweetSchema>;
export type ArticleCache = z.infer<typeof ArticleCacheSchema>;
export type Bookmark = z.infer<typeof BookmarkSchema>;
