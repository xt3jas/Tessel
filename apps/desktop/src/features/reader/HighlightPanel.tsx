import { useEffect, useState } from 'react';
import type { Highlight, HighlightColor, HighlightScope } from '@tessel/core';
import { Highlighter, Plus, Trash2 } from 'lucide-react';

export interface HighlightPanelProps {
  bookmarkId: string;
  highlights: readonly Highlight[];
  prefilledSelection: string;
  defaultScope: HighlightScope;
  onClearPrefill?: () => void;
  onSaveHighlight: (highlight: Highlight) => void;
  onDeleteHighlight: (highlightId: string) => void;
}

const HIGHLIGHT_SWATCHES: ReadonlyArray<{
  id: HighlightColor;
  label: string;
  hex: string;
}> = [
  { id: 'yellow', label: 'Yellow', hex: '#FACC15' },
  { id: 'blue', label: 'Blue', hex: '#38BDF8' },
  { id: 'green', label: 'Green', hex: '#4ADE80' },
  { id: 'pink', label: 'Pink', hex: '#F472B6' },
  { id: 'purple', label: 'Purple', hex: '#A78BFA' },
];

const COLOR_HEX_MAP: Record<HighlightColor, string> = {
  yellow: '#FACC15',
  blue: '#38BDF8',
  green: '#4ADE80',
  pink: '#F472B6',
  purple: '#A78BFA',
};

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const hex = () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
  return `${hex()}${hex()}-${hex()}-4${hex().slice(1)}-a${hex().slice(1)}-${hex()}${hex()}${hex()}`;
}

/** Captures text highlights & margin notes for the active bookmark with inline note editing. */
export function HighlightPanel({
  bookmarkId,
  highlights,
  prefilledSelection,
  defaultScope,
  onClearPrefill,
  onSaveHighlight,
  onDeleteHighlight,
}: HighlightPanelProps) {
  const [selectedText, setSelectedText] = useState('');
  const [note, setNote] = useState('');
  const [color, setColor] = useState<HighlightColor>('yellow');
  const [scope, setScope] = useState<HighlightScope>(defaultScope);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteValue, setEditingNoteValue] = useState('');

  useEffect(() => {
    setScope(defaultScope);
  }, [defaultScope]);

  useEffect(() => {
    if (prefilledSelection.trim().length > 0) {
      setSelectedText(prefilledSelection.trim());
      setScope(defaultScope);
    }
  }, [defaultScope, prefilledSelection]);

  const handleAddHighlight = () => {
    const trimmedText = selectedText.trim();
    if (!trimmedText) return;
    const now = new Date().toISOString();
    const record: Highlight = {
      id: makeUuid(),
      bookmarkId,
      selectedText: trimmedText,
      note: note.trim() ? note.trim() : undefined,
      color,
      sourceScope: scope,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    onSaveHighlight(record);
    setSelectedText('');
    setNote('');
    onClearPrefill?.();
  };

  const handleSaveEditedNote = (existing: Highlight) => {
    const trimmed = editingNoteValue.trim();
    onSaveHighlight({
      ...existing,
      note: trimmed ? trimmed : undefined,
      updatedAt: new Date().toISOString(),
    });
    setEditingNoteId(null);
    setEditingNoteValue('');
  };

  const activeHighlights = highlights.filter((h) => !h.deletedAt);

  return (
    <section aria-label="Highlights and Margin Notes" className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Highlighter className="h-4 w-4" style={{ color: 'var(--tessel-accent)' }} />
          <h3 className="tessel-heading text-sm">
            Highlights &amp; Margin Notes ({activeHighlights.length})
          </h3>
        </div>
        <span className="tessel-mono text-[10px]" style={{ color: 'var(--tessel-text-muted)' }}>
          Select text above or paste a quote below
        </span>
      </div>

      {/* Composer */}
      <div
        className="p-3.5 border space-y-3"
        style={{
          borderRadius: 'var(--tessel-radius-control)',
          borderColor: 'var(--tessel-border-color)',
          backgroundColor: 'var(--tessel-bg-canvas)',
        }}
      >
        <div className="space-y-1.5">
          <label
            htmlFor="highlight-excerpt-input"
            className="block text-[11px] font-medium"
            style={{ color: 'var(--tessel-text-secondary)' }}
          >
            Highlighted excerpt
          </label>
          <textarea
            id="highlight-excerpt-input"
            rows={2}
            placeholder="Select text in the post/article or type a key quote…"
            value={selectedText}
            onChange={(e) => setSelectedText(e.target.value)}
            className="w-full tessel-control px-2.5 py-1.5 text-xs outline-none resize-y"
            style={{
              backgroundColor: 'var(--tessel-bg-card)',
              color: 'var(--tessel-text-primary)',
            }}
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="highlight-note-input"
            className="block text-[11px] font-medium"
            style={{ color: 'var(--tessel-text-secondary)' }}
          >
            Margin note (optional)
          </label>
          <input
            id="highlight-note-input"
            type="text"
            placeholder="Add context, why this matters, or Obsidian [[wikilink]]…"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full tessel-control px-2.5 py-1.5 text-xs outline-none"
            style={{
              backgroundColor: 'var(--tessel-bg-card)',
              color: 'var(--tessel-text-primary)',
            }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5" role="group" aria-label="Highlight Color">
            {HIGHLIGHT_SWATCHES.map((swatch) => {
              const selected = color === swatch.id;
              return (
                <button
                  key={swatch.id}
                  type="button"
                  aria-label={`${swatch.label} highlight`}
                  aria-pressed={selected}
                  onClick={() => setColor(swatch.id)}
                  className="h-5 w-5 rounded-full cursor-pointer transition-transform"
                  style={{
                    backgroundColor: swatch.hex,
                    outline: selected ? '2px solid var(--tessel-text-primary)' : 'none',
                    outlineOffset: '2px',
                  }}
                />
              );
            })}
          </div>

          <button
            type="button"
            disabled={!selectedText.trim()}
            onClick={handleAddHighlight}
            className="tessel-pressable tessel-control inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white cursor-pointer disabled:opacity-40"
            style={{ backgroundColor: 'var(--tessel-accent)' }}
          >
            <Plus className="h-3.5 w-3.5" />
            Save Highlight
          </button>
        </div>
      </div>

      {/* Existing highlights */}
      {activeHighlights.length > 0 ? (
        <div className="space-y-2.5">
          {activeHighlights.map((hl) => {
            const swatchHex = COLOR_HEX_MAP[hl.color];
            const isEditing = editingNoteId === hl.id;
            return (
              <div
                key={hl.id}
                data-highlight-id={hl.id}
                className="p-3 border space-y-2"
                style={{
                  borderRadius: 'var(--tessel-radius-control)',
                  borderColor: 'var(--tessel-border-color)',
                  borderLeft: `3px solid ${swatchHex}`,
                  backgroundColor: 'var(--tessel-bg-card)',
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--tessel-text-primary)' }}>
                    “{hl.selectedText}”
                  </p>
                  <div className="flex items-center gap-1 shrink-0">
                    <span
                      className="tessel-mono text-[10px] px-1.5 py-0.5 tessel-pill"
                      style={{
                        backgroundColor: 'var(--tessel-bg-canvas)',
                        color: 'var(--tessel-text-muted)',
                      }}
                    >
                      {hl.sourceScope}
                    </span>
                    <button
                      type="button"
                      aria-label="Delete highlight"
                      onClick={() => onDeleteHighlight(hl.id)}
                      className="tessel-pressable p-1 rounded cursor-pointer"
                      style={{ color: 'var(--tessel-text-muted)' }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {isEditing ? (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      aria-label="Edit margin note"
                      value={editingNoteValue}
                      onChange={(e) => setEditingNoteValue(e.target.value)}
                      className="flex-1 tessel-control px-2 py-1 text-xs outline-none"
                      style={{
                        backgroundColor: 'var(--tessel-bg-canvas)',
                        color: 'var(--tessel-text-primary)',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveEditedNote(hl)}
                      className="tessel-pressable tessel-control px-2.5 py-1 text-[11px] font-medium text-white cursor-pointer"
                      style={{ backgroundColor: 'var(--tessel-accent)' }}
                    >
                      Save
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <p style={{ color: 'var(--tessel-text-secondary)' }}>
                      {hl.note ? hl.note : 'No margin note'}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingNoteId(hl.id);
                        setEditingNoteValue(hl.note ?? '');
                      }}
                      className="tessel-mono hover:underline cursor-pointer"
                      style={{ color: 'var(--tessel-accent)' }}
                    >
                      {hl.note ? 'Edit note' : 'Add note'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
