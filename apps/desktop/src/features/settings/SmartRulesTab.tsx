import { useMemo, useState } from 'react';
import {
  evaluateSmartRules,
  SmartRuleSchema,
  type Bookmark,
  type ReadState,
  type RuleAction,
  type RuleCondition,
  type RuleField,
  type RuleOperator,
  type SmartRule,
  type Tag,
} from '@tessel/core';
import { Play, Plus, Trash2, Zap } from 'lucide-react';

import type { LibrarySnapshot, TesselBridge } from '../../bridge/index.js';

export interface SmartRulesTabProps {
  snapshot: LibrarySnapshot | null;
  bridge: TesselBridge;
  onRuleSaved: (rule: SmartRule) => void;
  onLibraryUpdated: (updatedBookmarks: Bookmark[], newTags: Tag[]) => void;
}

const RULE_FIELDS: readonly { value: RuleField; label: string }[] = [
  { value: 'text', label: 'Tweet / Thread Text' },
  { value: 'domain', label: 'Link Domain' },
  { value: 'author_handle', label: 'Author @handle' },
  { value: 'content_type', label: 'Content Type' },
  { value: 'has_media', label: 'Has Media' },
  { value: 'has_link', label: 'Has External Link' },
  { value: 'tag', label: 'Tag Name' },
  { value: 'source', label: 'Ingestion Source' },
];

const RULE_OPERATORS: readonly { value: RuleOperator; label: string }[] = [
  { value: 'contains', label: 'contains' },
  { value: 'not_contains', label: 'does not contain' },
  { value: 'equals', label: 'equals' },
  { value: 'not_equals', label: 'does not equal' },
  { value: 'starts_with', label: 'starts with' },
  { value: 'ends_with', label: 'ends with' },
  { value: 'matches_regex', label: 'matches regex' },
  { value: 'is_true', label: 'is true' },
  { value: 'is_false', label: 'is false' },
];

type ActionKind = RuleAction['type'];

function makeUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const hex = () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
  return `${hex()}${hex()}-${hex()}-4${hex().slice(1)}-8${hex().slice(1)}-${hex()}${hex()}${hex()}`;
}

function slugifyTag(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return cleaned || 'tagged';
}

/**
 * Evaluates all enabled `SmartRule`s across the current library snapshot,
 * persists modified bookmarks (and newly coined tags) via `bridge`, and returns the delta.
 */
export async function executeSmartRulesOnSnapshot(
  snapshot: LibrarySnapshot,
  bridge: TesselBridge,
): Promise<{ updatedBookmarks: Bookmark[]; newTags: Tag[]; updatedCount: number }> {
  const activeBookmarks = snapshot.bookmarks.filter((b) => b.deletedAt === null);
  const tagById = new Map(snapshot.tags.map((t) => [t.id, t]));
  const tagBySlug = new Map(snapshot.tags.map((t) => [t.slug, t]));

  const newTags: Tag[] = [];
  const updatedBookmarks: Bookmark[] = [];
  const now = new Date().toISOString();

  for (const bm of activeBookmarks) {
    const existingTagNames = bm.tagIds
      .map((id) => tagById.get(id)?.name)
      .filter((name): name is string => Boolean(name));

    const evaluation = evaluateSmartRules(bm, snapshot.smartRules, {
      tagNames: existingTagNames,
    });
    if (evaluation.matchedRuleIds.length === 0) continue;

    let changed = false;
    let nextTopicId = bm.topicId;
    if (evaluation.topicId !== null && evaluation.topicId !== bm.topicId) {
      nextTopicId = evaluation.topicId;
      changed = true;
    }

    let nextReadState = bm.readState;
    if (evaluation.readState !== undefined && evaluation.readState !== bm.readState) {
      nextReadState = evaluation.readState;
      changed = true;
    }

    let nextPinned = bm.isPinned;
    if (evaluation.isPinned !== undefined && evaluation.isPinned !== bm.isPinned) {
      nextPinned = evaluation.isPinned;
      changed = true;
    }

    const nextCollectionIds = [...bm.collectionIds];
    for (const cid of evaluation.addedCollectionIds) {
      if (!nextCollectionIds.includes(cid)) {
        nextCollectionIds.push(cid);
        changed = true;
      }
    }

    const nextTagIds = [...bm.tagIds];
    for (const rawTagName of evaluation.addedTagNames) {
      const slug = slugifyTag(rawTagName);
      let tag = tagBySlug.get(slug);
      if (!tag) {
        tag = {
          id: makeUuid(),
          name: rawTagName.trim(),
          slug,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        };
        tagBySlug.set(slug, tag);
        tagById.set(tag.id, tag);
        newTags.push(tag);
        await bridge.upsertTag(tag);
      }
      if (!nextTagIds.includes(tag.id)) {
        nextTagIds.push(tag.id);
        changed = true;
      }
    }

    if (changed) {
      const nextBookmark: Bookmark = {
        ...bm,
        topicId: nextTopicId,
        readState: nextReadState,
        isPinned: nextPinned,
        collectionIds: nextCollectionIds,
        tagIds: nextTagIds,
        updatedAt: now,
      };
      await bridge.upsertBookmark(nextBookmark);
      updatedBookmarks.push(nextBookmark);
    }
  }

  return {
    updatedBookmarks,
    newTags,
    updatedCount: updatedBookmarks.length,
  };
}

export function SmartRulesTab({
  snapshot,
  bridge,
  onRuleSaved,
  onLibraryUpdated,
}: SmartRulesTabProps) {
  const topics = snapshot?.topics.filter((t) => t.deletedAt === null) ?? [];
  const collections = snapshot?.collections.filter((c) => c.deletedAt === null) ?? [];
  const activeBookmarks = useMemo(
    () => (snapshot?.bookmarks ?? []).filter((b) => b.deletedAt === null),
    [snapshot?.bookmarks],
  );
  const tagNameLookup = useMemo(
    () => new Map((snapshot?.tags ?? []).map((t) => [t.id, t.name])),
    [snapshot?.tags],
  );

  const [ruleName, setRuleName] = useState('');
  const [priority, setPriority] = useState(50);
  const [matchMode, setMatchMode] = useState<'all' | 'any'>('all');
  const [conditions, setConditions] = useState<RuleCondition[]>([
    { field: 'domain', operator: 'contains', value: 'github.com', caseSensitive: false },
  ]);

  const [actionType, setActionType] = useState<ActionKind>('set_read_state');
  const [actionTopicId, setActionTopicId] = useState(() => topics[0]?.id ?? '');
  const [actionCollectionId, setActionCollectionId] = useState(() => collections[0]?.id ?? '');
  const [actionTagsText, setActionTagsText] = useState('dev-tools, reference');
  const [actionReadState, setActionReadState] = useState<ReadState>('later');
  const [actionPin, setActionPin] = useState(true);

  const [isSaving, setIsSaving] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const buildDraftAction = (): RuleAction | null => {
    switch (actionType) {
      case 'assign_topic':
        return actionTopicId ? { type: 'assign_topic', topicId: actionTopicId } : null;
      case 'add_to_collection':
        return actionCollectionId
          ? { type: 'add_to_collection', collectionId: actionCollectionId }
          : null;
      case 'add_tags': {
        const tagNames = actionTagsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean);
        return tagNames.length > 0 ? { type: 'add_tags', tagNames } : null;
      }
      case 'set_read_state':
        return { type: 'set_read_state', readState: actionReadState };
      case 'pin':
        return { type: 'pin', isPinned: actionPin };
    }
  };

  // Live preview match count against active library bookmarks
  const draftMatchCount = useMemo(() => {
    const action = buildDraftAction();
    if (!action || conditions.length === 0) return 0;

    const now = new Date().toISOString();
    const previewParsed = SmartRuleSchema.safeParse({
      id: '01950f8a-0000-7abc-8def-000000009999',
      name: ruleName.trim() || 'Draft Preview',
      enabled: true,
      priority,
      matchMode,
      conditions,
      actions: [action],
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    if (!previewParsed.success) return 0;

    let count = 0;
    for (const bm of activeBookmarks) {
      const tagNames = bm.tagIds
        .map((id) => tagNameLookup.get(id))
        .filter((n): n is string => Boolean(n));
      const res = evaluateSmartRules(bm, [previewParsed.data], { tagNames });
      if (res.matchedRuleIds.length > 0) count += 1;
    }
    return count;
  }, [
    actionCollectionId,
    actionPin,
    actionReadState,
    actionTagsText,
    actionTopicId,
    actionType,
    activeBookmarks,
    conditions,
    matchMode,
    priority,
    ruleName,
    tagNameLookup,
  ]);

  const ruleMatchCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const rule of snapshot?.smartRules ?? []) {
      if (rule.deletedAt !== null) continue;
      let count = 0;
      for (const bm of activeBookmarks) {
        const tagNames = bm.tagIds
          .map((id) => tagNameLookup.get(id))
          .filter((n): n is string => Boolean(n));
        const res = evaluateSmartRules(bm, [rule], { tagNames });
        if (res.matchedRuleIds.length > 0) count += 1;
      }
      map.set(rule.id, count);
    }
    return map;
  }, [activeBookmarks, snapshot?.smartRules, tagNameLookup]);

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    const action = buildDraftAction();
    if (!action) {
      setErrorMessage('Configure a valid rule action before saving.');
      return;
    }

    setIsSaving(true);
    try {
      const now = new Date().toISOString();
      const parsedRule = SmartRuleSchema.parse({
        id: makeUuid(),
        name: ruleName.trim() || 'Untitled Smart Rule',
        enabled: true,
        priority: Number.isFinite(priority) ? Math.trunc(priority) : 100,
        matchMode,
        conditions,
        actions: [action],
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });

      await bridge.upsertSmartRule(parsedRule);
      onRuleSaved(parsedRule);
      setRuleName('');
      setStatusMessage(`Saved Smart Rule "${parsedRule.name}"`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save Smart Rule');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleRule = async (rule: SmartRule) => {
    const updated: SmartRule = {
      ...rule,
      enabled: !rule.enabled,
      updatedAt: new Date().toISOString(),
    };
    await bridge.upsertSmartRule(updated);
    onRuleSaved(updated);
  };

  const handleRunRulesNow = async () => {
    if (!snapshot) return;
    setIsRunning(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const result = await executeSmartRulesOnSnapshot(snapshot, bridge);
      onLibraryUpdated(result.updatedBookmarks, result.newTags);
      setStatusMessage(
        `Applied Smart Rules: updated ${result.updatedCount} bookmarks across ${activeBookmarks.length} active items.`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to run Smart Rules');
    } finally {
      setIsRunning(false);
    }
  };

  const existingRules = (snapshot?.smartRules ?? []).filter((r) => r.deletedAt === null);

  return (
    <div className="flex flex-col gap-5">
      {/* Existing rules list */}
      <section className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-medium inline-flex items-center gap-2" style={{ color: 'var(--tessel-text-primary)' }}>
              <span>Automation Rules</span>
              <span className="tessel-mono tessel-num text-[11px]" style={{ color: 'var(--tessel-text-muted)' }}>
                {existingRules.length}
              </span>
            </h3>
            <p className="text-[11px]" style={{ color: 'var(--tessel-text-muted)' }}>
              Runs automatically on sync.
            </p>
          </div>
          <button
            type="button"
            disabled={isRunning || existingRules.length === 0}
            onClick={() => void handleRunRulesNow()}
            className="tessel-pressable tessel-control px-3 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: 'var(--tessel-accent-soft)',
              color: 'var(--tessel-accent)',
            }}
          >
            <Play className="h-3.5 w-3.5" />
            {isRunning ? 'Running…' : 'Run Rules on Library'}
          </button>
        </div>

        {existingRules.length === 0 ? (
          <p className="text-xs py-1" style={{ color: 'var(--tessel-text-muted)' }}>
            No rules yet. Create one below to route or tag incoming bookmarks.
          </p>
        ) : (
          <div className="flex flex-col gap-2" data-testid="smart-rules-list">
            {existingRules.map((rule) => (
              <div
                key={rule.id}
                className="tessel-control px-3 py-2.5 flex items-center justify-between gap-3"
                style={{ backgroundColor: 'var(--tessel-bg-card)' }}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium truncate">{rule.name}</span>
                    <span className="tessel-pill px-2 py-0.5 tessel-mono text-[10px]" style={{ backgroundColor: 'var(--tessel-bg-canvas)', color: 'var(--tessel-text-muted)' }}>
                      P{rule.priority} · {rule.matchMode}
                    </span>
                    <span className="tessel-mono text-[10px]" style={{ color: 'var(--tessel-accent)' }}>
                      {ruleMatchCounts.get(rule.id) ?? 0} matches
                    </span>
                  </div>
                  <p className="tessel-mono text-[10px] mt-0.5 truncate" style={{ color: 'var(--tessel-text-secondary)' }}>
                    {rule.conditions.map((c) => `${c.field} ${c.operator}${c.value ? ` "${c.value}"` : ''}`).join(` ${rule.matchMode.toUpperCase()} `)}
                  </p>
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs shrink-0 cursor-pointer">
                  <input
                    type="checkbox"
                    aria-label={`Toggle rule ${rule.name}`}
                    checked={rule.enabled}
                    onChange={() => void handleToggleRule(rule)}
                  />
                  <span>{rule.enabled ? 'On' : 'Off'}</span>
                </label>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Create Smart Rule Builder */}
      <form
        onSubmit={(e) => void handleCreateRule(e)}
        className="border-t pt-4 flex flex-col gap-3"
        style={{ borderColor: 'var(--tessel-border-color)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--tessel-text-primary)' }}>
            <Zap className="h-3.5 w-3.5" style={{ color: 'var(--tessel-accent)' }} />
            Create Smart Rule
          </span>
          <span
            data-testid="smart-rule-preview-count"
            className="tessel-pill px-2.5 py-0.5 tessel-mono text-[10px]"
            style={{
              backgroundColor: 'var(--tessel-accent-soft)',
              color: 'var(--tessel-accent)',
            }}
          >
            Matches {draftMatchCount} of {activeBookmarks.length} bookmarks
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <input
            id="smart-rule-name"
            type="text"
            aria-label="Rule Name"
            placeholder="e.g. GitHub Repo Queue"
            value={ruleName}
            onChange={(e) => setRuleName(e.target.value)}
            className="tessel-control sm:col-span-2 px-2.5 py-1.5 text-xs outline-none"
            style={{ backgroundColor: 'var(--tessel-bg-card)', color: 'var(--tessel-text-primary)' }}
          />
          <select
            aria-label="Match Mode"
            value={matchMode}
            onChange={(e) => setMatchMode(e.target.value as 'all' | 'any')}
            className="tessel-control px-2.5 py-1.5 text-xs outline-none cursor-pointer"
            style={{ backgroundColor: 'var(--tessel-bg-card)', color: 'var(--tessel-text-primary)' }}
          >
            <option value="all">Match ALL (AND)</option>
            <option value="any">Match ANY (OR)</option>
          </select>
          <input
            id="smart-rule-priority"
            type="number"
            aria-label="Rule Priority"
            value={priority}
            onChange={(e) => setPriority(Number(e.target.value))}
            className="tessel-control px-2.5 py-1.5 text-xs outline-none"
            style={{ backgroundColor: 'var(--tessel-bg-card)', color: 'var(--tessel-text-primary)' }}
          />
        </div>

        {/* Conditions */}
        <div className="flex flex-col gap-2">
          {conditions.map((cond, idx) => {
            const hideValue = cond.operator === 'is_true' || cond.operator === 'is_false';
            return (
              <div key={idx} className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={`Condition ${idx + 1} field`}
                  value={cond.field}
                  onChange={(e) =>
                    setConditions((prev) =>
                      prev.map((c, i) => (i === idx ? { ...c, field: e.target.value as RuleField } : c)),
                    )
                  }
                  className="tessel-control px-2 py-1.5 text-xs outline-none"
                  style={{ backgroundColor: 'var(--tessel-bg-card)', color: 'var(--tessel-text-primary)' }}
                >
                  {RULE_FIELDS.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={`Condition ${idx + 1} operator`}
                  value={cond.operator}
                  onChange={(e) =>
                    setConditions((prev) =>
                      prev.map((c, i) =>
                        i === idx ? { ...c, operator: e.target.value as RuleOperator } : c,
                      ),
                    )
                  }
                  className="tessel-control px-2 py-1.5 text-xs outline-none"
                  style={{ backgroundColor: 'var(--tessel-bg-card)', color: 'var(--tessel-text-primary)' }}
                >
                  {RULE_OPERATORS.map((op) => (
                    <option key={op.value} value={op.value}>
                      {op.label}
                    </option>
                  ))}
                </select>
                {!hideValue ? (
                  <input
                    type="text"
                    aria-label={`Condition ${idx + 1} value`}
                    placeholder="Match value…"
                    value={cond.value ?? ''}
                    onChange={(e) =>
                      setConditions((prev) =>
                        prev.map((c, i) => (i === idx ? { ...c, value: e.target.value } : c)),
                      )
                    }
                    className="tessel-control flex-1 min-w-32 px-2.5 py-1.5 text-xs outline-none"
                    style={{ backgroundColor: 'var(--tessel-bg-card)', color: 'var(--tessel-text-primary)' }}
                  />
                ) : null}
                {conditions.length > 1 ? (
                  <button
                    type="button"
                    aria-label={`Remove condition ${idx + 1}`}
                    onClick={() => setConditions((prev) => prev.filter((_, i) => i !== idx))}
                    className="tessel-control p-1.5 cursor-pointer"
                    style={{ backgroundColor: 'var(--tessel-bg-card)', color: 'var(--tessel-text-muted)' }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
            );
          })}
          <button
            type="button"
            onClick={() =>
              setConditions((prev) => [
                ...prev,
                { field: 'text', operator: 'contains', value: '', caseSensitive: false },
              ])
            }
            className="self-start tessel-pressable tessel-control px-2.5 py-1 text-[11px] inline-flex items-center gap-1 cursor-pointer"
            style={{ backgroundColor: 'var(--tessel-bg-card)', color: 'var(--tessel-text-secondary)' }}
          >
            <Plus className="h-3 w-3" />
            Add Condition
          </button>
        </div>

        {/* Action */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Rule Action Type"
            value={actionType}
            onChange={(e) => setActionType(e.target.value as ActionKind)}
            className="tessel-control px-2.5 py-1.5 text-xs outline-none"
            style={{ backgroundColor: 'var(--tessel-bg-card)', color: 'var(--tessel-text-primary)' }}
          >
            <option value="set_read_state">Set Read State</option>
            <option value="add_tags">Add Tags</option>
            <option value="pin">Pin / Unpin</option>
            <option value="assign_topic" disabled={topics.length === 0}>
              Assign Topic
            </option>
            <option value="add_to_collection" disabled={collections.length === 0}>
              Add to Collection
            </option>
          </select>

          {actionType === 'set_read_state' ? (
            <select
              aria-label="Action Read State"
              value={actionReadState}
              onChange={(e) => setActionReadState(e.target.value as ReadState)}
              className="tessel-control px-2.5 py-1.5 text-xs outline-none"
              style={{ backgroundColor: 'var(--tessel-bg-card)', color: 'var(--tessel-text-primary)' }}
            >
              <option value="inbox">Inbox</option>
              <option value="later">Read Later</option>
              <option value="archived">Archived</option>
            </select>
          ) : actionType === 'add_tags' ? (
            <input
              type="text"
              aria-label="Action Tag Names"
              placeholder="comma-separated tags"
              value={actionTagsText}
              onChange={(e) => setActionTagsText(e.target.value)}
              className="tessel-control flex-1 px-2.5 py-1.5 text-xs outline-none"
              style={{ backgroundColor: 'var(--tessel-bg-card)', color: 'var(--tessel-text-primary)' }}
            />
          ) : actionType === 'pin' ? (
            <select
              aria-label="Action Pin State"
              value={actionPin ? 'true' : 'false'}
              onChange={(e) => setActionPin(e.target.value === 'true')}
              className="tessel-control px-2.5 py-1.5 text-xs outline-none"
              style={{ backgroundColor: 'var(--tessel-bg-card)', color: 'var(--tessel-text-primary)' }}
            >
              <option value="true">Pin Bookmark</option>
              <option value="false">Unpin Bookmark</option>
            </select>
          ) : actionType === 'assign_topic' ? (
            <select
              aria-label="Action Target Topic"
              value={actionTopicId}
              onChange={(e) => setActionTopicId(e.target.value)}
              className="tessel-control flex-1 px-2.5 py-1.5 text-xs outline-none"
              style={{ backgroundColor: 'var(--tessel-bg-card)', color: 'var(--tessel-text-primary)' }}
            >
              {topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          ) : (
            <select
              aria-label="Action Target Collection"
              value={actionCollectionId}
              onChange={(e) => setActionCollectionId(e.target.value)}
              className="tessel-control flex-1 px-2.5 py-1.5 text-xs outline-none"
              style={{ backgroundColor: 'var(--tessel-bg-card)', color: 'var(--tessel-text-primary)' }}
            >
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}

          <button
            type="submit"
            disabled={isSaving}
            className="tessel-pressable tessel-control px-3.5 py-1.5 text-xs font-medium cursor-pointer disabled:opacity-60"
            style={{
              backgroundColor: 'var(--tessel-accent)',
              color: '#ffffff',
            }}
          >
            {isSaving ? 'Saving…' : 'Save Smart Rule'}
          </button>
        </div>
      </form>

      {statusMessage ? (
        <p role="status" className="tessel-mono text-[11px]" style={{ color: 'var(--tessel-accent)' }}>
          {statusMessage}
        </p>
      ) : null}
      {errorMessage ? (
        <p role="alert" className="text-xs" style={{ color: '#ef4444' }}>
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
