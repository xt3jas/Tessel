import { z } from 'zod';
import { ReadStateSchema } from './bookmark.js';
import { SyncMetadataSchema, UuidSchema } from './common.js';

/** Bookmark property evaluated by a deterministic Smart Rule condition. */
export const RuleFieldSchema = z.enum([
  'text',
  'domain',
  'author_handle',
  'content_type',
  'has_media',
  'has_link',
  'tag',
  'source',
]);

/** Comparison operator used by a Smart Rule condition. */
export const RuleOperatorSchema = z.enum([
  'contains',
  'not_contains',
  'equals',
  'not_equals',
  'starts_with',
  'ends_with',
  'matches_regex',
  'is_true',
  'is_false',
]);

/** Single predicate evaluated against a bookmark during rule classification. */
export const RuleConditionSchema = z.object({
  field: RuleFieldSchema,
  operator: RuleOperatorSchema,
  value: z.string().optional(),
  caseSensitive: z.boolean().default(false),
});

/** Action applied when a Smart Rule matches a bookmark. */
export const RuleActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('assign_topic'),
    topicId: UuidSchema,
  }),
  z.object({
    type: z.literal('add_tags'),
    tagNames: z.array(z.string().min(1)).min(1),
  }),
  z.object({
    type: z.literal('add_to_collection'),
    collectionId: UuidSchema,
  }),
  z.object({
    type: z.literal('set_read_state'),
    readState: ReadStateSchema,
  }),
  z.object({
    type: z.literal('pin'),
    isPinned: z.boolean(),
  }),
]);

/** User-defined deterministic rule executed during bookmark ingestion/organization. */
export const SmartRuleSchema = SyncMetadataSchema.extend({
  name: z.string().min(1).max(80),
  enabled: z.boolean().default(true),
  priority: z.number().int().default(100),
  matchMode: z.enum(['all', 'any']).default('all'),
  conditions: z.array(RuleConditionSchema).min(1),
  actions: z.array(RuleActionSchema).min(1),
});

export type RuleField = z.infer<typeof RuleFieldSchema>;
export type RuleOperator = z.infer<typeof RuleOperatorSchema>;
export type RuleCondition = z.infer<typeof RuleConditionSchema>;
export type RuleAction = z.infer<typeof RuleActionSchema>;
export type SmartRule = z.infer<typeof SmartRuleSchema>;
