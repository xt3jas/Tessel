import { z } from 'zod';
import { ContentTypeSchema, ReadStateSchema } from './bookmark.js';
import { UuidSchema } from './common.js';

/** Search retrieval mode: deterministic SQLite FTS5, vector cosine, or RRF hybrid. */
export const SearchModeSchema = z.enum(['fts', 'semantic', 'hybrid']);

/** Structured bookmark search & filter query. */
export const SearchQuerySchema = z.object({
  text: z.string().default(''),
  mode: SearchModeSchema.default('hybrid'),
  topicIds: z.array(UuidSchema).optional(),
  tagIds: z.array(UuidSchema).optional(),
  collectionIds: z.array(UuidSchema).optional(),
  contentTypes: z.array(ContentTypeSchema).optional(),
  readStates: z.array(ReadStateSchema).optional(),
  pinnedOnly: z.boolean().optional(),
  limit: z.number().int().min(1).max(200).default(50),
  offset: z.number().int().nonnegative().default(0),
});

/** Ranked bookmark match returned from search. */
export const SearchResultSchema = z.object({
  bookmarkId: UuidSchema,
  score: z.number(),
  matchedBy: SearchModeSchema,
  snippet: z.string().optional(),
});

export type SearchMode = z.infer<typeof SearchModeSchema>;
export type SearchQuery = z.infer<typeof SearchQuerySchema>;
export type SearchResult = z.infer<typeof SearchResultSchema>;
