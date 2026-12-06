import type { Bookmark, ReadState } from '../schemas/bookmark.js';
import type { RuleCondition, RuleOperator, SmartRule } from '../schemas/rules.js';
import { normalizeDomain } from './classifier.js';

export interface RuleEvaluationContext {
  /** Resolved tag names currently attached to the bookmark (used when `field === 'tag'`). */
  tagNames?: readonly string[];
}

export interface SmartRulesEvaluationResult {
  matchedRuleIds: string[];
  topicId: string | null;
  addedTagNames: string[];
  addedCollectionIds: string[];
  readState?: ReadState;
  isPinned?: boolean;
}

const MAX_REGEX_LENGTH = 200;

function matchString(
  candidate: string,
  operator: RuleOperator,
  rawTarget: string,
  caseSensitive: boolean,
): boolean {
  const left = caseSensitive ? candidate : candidate.toLowerCase();
  const right = caseSensitive ? rawTarget : rawTarget.toLowerCase();

  switch (operator) {
    case 'contains':
      return left.includes(right);
    case 'not_contains':
      return !left.includes(right);
    case 'equals':
      return left === right;
    case 'not_equals':
      return left !== right;
    case 'starts_with':
      return left.startsWith(right);
    case 'ends_with':
      return left.endsWith(right);
    case 'matches_regex': {
      if (!rawTarget || rawTarget.length > MAX_REGEX_LENGTH) {
        return false;
      }
      try {
        const flags = caseSensitive ? '' : 'i';
        const regex = new RegExp(rawTarget, flags);
        return regex.test(candidate);
      } catch {
        return false;
      }
    }
    case 'is_true':
    case 'is_false':
      return false;
  }
}

function matchStringList(
  candidates: readonly string[],
  operator: RuleOperator,
  rawTarget: string,
  caseSensitive: boolean,
): boolean {
  if (operator === 'not_contains' || operator === 'not_equals') {
    return candidates.every((item) => matchString(item, operator, rawTarget, caseSensitive));
  }
  return candidates.some((item) => matchString(item, operator, rawTarget, caseSensitive));
}

function matchBoolean(value: boolean, operator: RuleOperator, rawTarget?: string): boolean {
  switch (operator) {
    case 'is_true':
      return value === true;
    case 'is_false':
      return value === false;
    case 'equals':
      return rawTarget !== undefined && String(value) === rawTarget.trim().toLowerCase();
    case 'not_equals':
      return rawTarget !== undefined && String(value) !== rawTarget.trim().toLowerCase();
    default:
      return false;
  }
}

/** Evaluates a single Smart Rule condition against a bookmark. */
export function evaluateCondition(
  bookmark: Bookmark,
  condition: RuleCondition,
  context: RuleEvaluationContext = {},
): boolean {
  const { field, operator, caseSensitive } = condition;
  const rawValue = condition.value ?? '';

  switch (field) {
    case 'text': {
      const fullText = [bookmark.text, ...bookmark.threadTweets.map((t) => t.text)].join('\n');
      return matchString(fullText, operator, rawValue, caseSensitive);
    }
    case 'domain': {
      const domains = bookmark.links.map((link) =>
        normalizeDomain(link.domain || link.expandedUrl),
      );
      return matchStringList(domains, operator, normalizeDomain(rawValue) || rawValue, caseSensitive);
    }
    case 'author_handle': {
      const normalizedHandle = bookmark.authorHandle.replace(/^@/, '');
      const normalizedTarget = rawValue.replace(/^@/, '');
      return matchString(normalizedHandle, operator, normalizedTarget, caseSensitive);
    }
    case 'content_type':
      return matchString(bookmark.contentType, operator, rawValue, caseSensitive);
    case 'has_media':
      return matchBoolean(bookmark.media.length > 0, operator, rawValue);
    case 'has_link':
      return matchBoolean(bookmark.links.length > 0, operator, rawValue);
    case 'tag':
      return matchStringList(context.tagNames ?? [], operator, rawValue, caseSensitive);
    case 'source':
      return matchString(bookmark.source, operator, rawValue, caseSensitive);
  }
}

/**
 * Evaluates all enabled, non-deleted Smart Rules in priority order (lower `priority` runs first).
 * For scalar overrides (`topicId`, `readState`, `isPinned`), the highest-priority matching rule
 * wins. List additions (`add_tags`, `add_to_collection`) are deduplicated across all matches.
 */
export function evaluateSmartRules(
  bookmark: Bookmark,
  rules: readonly SmartRule[],
  context: RuleEvaluationContext = {},
): SmartRulesEvaluationResult {
  const activeRules = [...rules]
    .filter((rule) => rule.enabled && rule.deletedAt === null)
    .sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));

  const matchedRuleIds: string[] = [];
  let topicId: string | null = null;
  let readState: ReadState | undefined;
  let isPinned: boolean | undefined;
  const addedTagNames: string[] = [];
  const addedCollectionIds: string[] = [];

  for (const rule of activeRules) {
    const matched =
      rule.matchMode === 'all'
        ? rule.conditions.every((cond) => evaluateCondition(bookmark, cond, context))
        : rule.conditions.some((cond) => evaluateCondition(bookmark, cond, context));

    if (!matched) continue;
    matchedRuleIds.push(rule.id);

    for (const action of rule.actions) {
      switch (action.type) {
        case 'assign_topic':
          if (topicId === null) {
            topicId = action.topicId;
          }
          break;
        case 'add_tags':
          for (const tag of action.tagNames) {
            const normalized = tag.trim().toLowerCase();
            if (normalized && !addedTagNames.includes(normalized)) {
              addedTagNames.push(normalized);
            }
          }
          break;
        case 'add_to_collection':
          if (!addedCollectionIds.includes(action.collectionId)) {
            addedCollectionIds.push(action.collectionId);
          }
          break;
        case 'set_read_state':
          if (readState === undefined) {
            readState = action.readState;
          }
          break;
        case 'pin':
          if (isPinned === undefined) {
            isPinned = action.isPinned;
          }
          break;
      }
    }
  }

  return {
    matchedRuleIds,
    topicId,
    addedTagNames,
    addedCollectionIds,
    ...(readState !== undefined ? { readState } : {}),
    ...(isPinned !== undefined ? { isPinned } : {}),
  };
}

/** Immutably applies matching Smart Rules to a bookmark and returns the evaluation summary. */
export function applySmartRulesToBookmark(
  bookmark: Bookmark,
  rules: readonly SmartRule[],
  context: RuleEvaluationContext = {},
): { bookmark: Bookmark; evaluation: SmartRulesEvaluationResult } {
  const evaluation = evaluateSmartRules(bookmark, rules, context);

  if (evaluation.matchedRuleIds.length === 0) {
    return { bookmark, evaluation };
  }

  const mergedCollectionIds = Array.from(
    new Set([...bookmark.collectionIds, ...evaluation.addedCollectionIds]),
  );

  const updated: Bookmark = {
    ...bookmark,
    topicId: evaluation.topicId ?? bookmark.topicId,
    collectionIds: mergedCollectionIds,
    readState: evaluation.readState ?? bookmark.readState,
    isPinned: evaluation.isPinned ?? bookmark.isPinned,
  };

  return { bookmark: updated, evaluation };
}
