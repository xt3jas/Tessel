import { useCallback, useEffect, useRef, useState } from 'react';
import {
  parseIdentityPackJson,
  serializeIdentityPack,
  type AIProviderConfig,
  type IdentityPack,
} from '@tessel/core';
import {
  Check,
  Code2,
  Download,
  Redo2,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  Upload,
  X,
} from 'lucide-react';

import type { TesselBridge } from '../../bridge/index.js';
import { useIdentity } from '../../theme/index.js';
import {
  runThemeDesignerPrompt,
  THEME_DESIGNER_SUGGESTIONS,
} from './aiDesigner.js';
import { RawCodeTab } from './RawCodeTab.js';
import {
  prepareCustomPackForSave,
  slugifyIdentityId,
  summarizeIdentityChanges,
} from './themePackUtils.js';
import { VisualControlsTab } from './VisualControlsTab.js';

export interface ThemeStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  bridge: TesselBridge;
  aiConfig?: AIProviderConfig;
  onIdentitySaved?: (savedPack: IdentityPack) => Promise<void> | void;
}

type StudioTab = 'visual' | 'code';

export function ThemeStudioModal({
  isOpen,
  onClose,
  bridge,
  aiConfig,
  onIdentitySaved,
}: ThemeStudioModalProps) {
  const { committedIdentity, previewIdentityPack, saveCustomIdentity } = useIdentity();

  const [tab, setTab] = useState<StudioTab>('visual');
  const [history, setHistory] = useState<IdentityPack[]>([committedIdentity]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [baselinePack, setBaselinePack] = useState<IdentityPack>(committedIdentity);

  const [aiPrompt, setAiPrompt] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [aiReasoning, setAiReasoning] = useState<string | null>(null);
  const [aiSourceLabel, setAiSourceLabel] = useState<string | null>(null);
  const [changedSummary, setChangedSummary] = useState<string[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const draftPack = history[historyIndex] ?? baselinePack;

  // Snapshot the committed identity whenever the studio opens.
  useEffect(() => {
    if (!isOpen) return;
    setTab('visual');
    setBaselinePack(committedIdentity);
    setHistory([committedIdentity]);
    setHistoryIndex(0);
    setAiReasoning(null);
    setAiSourceLabel(null);
    setChangedSummary([]);
    setStatusMessage(null);
    setErrorMessage(null);
  }, [committedIdentity, isOpen]);

  const applyDraftChange = useCallback(
    (nextPack: IdentityPack, prevForDiff?: IdentityPack) => {
      previewIdentityPack(nextPack);
      setHistory((prevHistory) => {
        const sliced = prevHistory.slice(0, historyIndex + 1);
        const updated = [...sliced, nextPack];
        setHistoryIndex(updated.length - 1);
        return updated;
      });
      if (prevForDiff) {
        setChangedSummary(summarizeIdentityChanges(prevForDiff, nextPack));
      }
      setErrorMessage(null);
    },
    [historyIndex, previewIdentityPack],
  );

  const handleDiscardAndClose = useCallback(() => {
    previewIdentityPack(null);
    onClose();
  }, [onClose, previewIdentityPack]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleDiscardAndClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleDiscardAndClose, isOpen]);

  if (!isOpen) return null;

  const canUndo = historyIndex > 0;
  const canRedo = historyIndex < history.length - 1;

  const handleUndo = () => {
    if (!canUndo) return;
    const nextIdx = historyIndex - 1;
    const target = history[nextIdx];
    if (!target) return;
    setHistoryIndex(nextIdx);
    previewIdentityPack(target);
    setChangedSummary(summarizeIdentityChanges(baselinePack, target));
    setStatusMessage('Undid last theme adjustment');
    setErrorMessage(null);
  };

  const handleRedo = () => {
    if (!canRedo) return;
    const nextIdx = historyIndex + 1;
    const target = history[nextIdx];
    if (!target) return;
    setHistoryIndex(nextIdx);
    previewIdentityPack(target);
    setChangedSummary(summarizeIdentityChanges(baselinePack, target));
    setStatusMessage('Redid theme adjustment');
    setErrorMessage(null);
  };

  const handleReset = () => {
    previewIdentityPack(baselinePack);
    setHistory([baselinePack]);
    setHistoryIndex(0);
    setAiReasoning(null);
    setAiSourceLabel(null);
    setChangedSummary([]);
    setStatusMessage(`Reset preview to ${baselinePack.name}`);
    setErrorMessage(null);
  };

  const handleGenerateFromPrompt = async (promptOverride?: string) => {
    const query = (promptOverride ?? aiPrompt).trim();
    if (!query) {
      setErrorMessage('Describe the look and feel you want before generating.');
      return;
    }

    setIsGenerating(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const result = await runThemeDesignerPrompt(draftPack, query, aiConfig);
      setAiReasoning(result.reasoning);
      setAiSourceLabel(result.modelLabel);
      applyDraftChange(result.previewPack, draftPack);
      if (promptOverride) {
        setAiPrompt(promptOverride);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to generate theme patch');
    } finally {
      setIsGenerating(false);
    }
  };

  const loadImportedJson = (rawText: string, fileName?: string) => {
    try {
      const imported = parseIdentityPackJson(rawText);
      applyDraftChange(imported, draftPack);
      setAiReasoning(null);
      setStatusMessage(`Loaded theme pack${fileName ? ` from ${fileName}` : ''}: ${imported.name}`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Selected file is not a valid .tessel-theme.json pack',
      );
    }
  };

  const handleImportPack = async () => {
    setErrorMessage(null);
    try {
      const selected = await bridge.openTextFile('Import Tessel Theme Pack', [
        { name: 'Tessel Theme Pack', extensions: ['json'] },
      ]);
      if (selected) {
        loadImportedJson(selected.content, selected.fileName);
        return;
      }
      // Browser preview mode: trigger native file chooser input.
      if (!bridge.isNativeTauri) {
        fileInputRef.current?.click();
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to import theme pack');
    }
  };

  const handleExportPack = async () => {
    setErrorMessage(null);
    try {
      const jsonContent = serializeIdentityPack(draftPack);
      const fileSlug = slugifyIdentityId(draftPack.name || draftPack.id);
      const savedPath = await bridge.saveTextFile(
        `${fileSlug}.tessel-theme.json`,
        jsonContent,
        [{ name: 'Tessel Theme Pack', extensions: ['json'] }],
        'Export Tessel Theme Pack',
      );
      if (savedPath) {
        setStatusMessage(`Exported theme pack to ${savedPath}`);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to export theme pack');
    }
  };

  const handleSaveAndApply = async () => {
    setIsSaving(true);
    setErrorMessage(null);
    try {
      const customPack = prepareCustomPackForSave(draftPack);
      const committed = await saveCustomIdentity(customPack);
      await onIdentitySaved?.(committed);
      onClose();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save custom identity pack');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Theme Studio & AI Designer"
      className="fixed inset-0 z-50 flex justify-end p-3 sm:p-5"
      style={{ backgroundColor: 'rgba(10, 12, 16, 0.28)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleDiscardAndClose();
      }}
    >
      <div
        className="tessel-elevated w-full max-w-xl h-full flex flex-col overflow-hidden"
        style={{
          backgroundColor: 'var(--tessel-bg-elevated)',
          borderRadius: 'var(--tessel-radius-card)',
        }}
      >
        {/* Header */}
        <div
          className="px-5 py-4 border-b flex items-center justify-between gap-3"
          style={{ borderColor: 'var(--tessel-border-color)' }}
        >
          <div>
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4" style={{ color: 'var(--tessel-accent)' }} />
              <h2 className="tessel-heading text-sm sm:text-base">Theme Studio &amp; AI Designer</h2>
            </div>
            <p className="tessel-mono text-[11px] mt-0.5" style={{ color: 'var(--tessel-text-muted)' }}>
              Previewing live: {draftPack.name} ({draftPack.layout.chromeStyle})
            </p>
          </div>
          <button
            type="button"
            onClick={handleDiscardAndClose}
            aria-label="Close Theme Studio"
            className="tessel-pressable tessel-control p-1.5 cursor-pointer"
            style={{
              backgroundColor: 'var(--tessel-bg-card)',
              color: 'var(--tessel-text-secondary)',
            }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Embedded AI Theme Designer bar */}
        <div
          className="px-5 py-3.5 border-b flex flex-col gap-2.5"
          style={{
            borderColor: 'var(--tessel-border-color)',
            backgroundColor: 'var(--tessel-bg-card)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className="inline-flex items-center gap-1.5 text-xs font-medium"
              style={{ color: 'var(--tessel-text-primary)' }}
            >
              <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--tessel-accent)' }} />
              AI Theme Designer
            </span>
            {aiSourceLabel ? (
              <span
                className="tessel-pill px-2 py-0.5 tessel-mono text-[10px]"
                style={{
                  backgroundColor: 'var(--tessel-accent-soft)',
                  color: 'var(--tessel-accent)',
                }}
              >
                {aiSourceLabel}
              </span>
            ) : null}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleGenerateFromPrompt();
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              aria-label="AI Theme Designer prompt"
              placeholder='e.g. "Warm sepia editorial serif with airy spacing"'
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              className="tessel-control flex-1 px-3 py-1.5 text-xs outline-none"
              style={{
                backgroundColor: 'var(--tessel-bg-canvas)',
                color: 'var(--tessel-text-primary)',
              }}
            />
            <button
              type="submit"
              disabled={isGenerating}
              className="tessel-pressable tessel-control px-3 py-1.5 text-xs font-medium cursor-pointer disabled:opacity-60"
              style={{
                backgroundColor: 'var(--tessel-accent)',
                color: '#ffffff',
              }}
            >
              {isGenerating ? 'Styling…' : 'Generate'}
            </button>
          </form>

          <div className="flex flex-wrap gap-1.5">
            {THEME_DESIGNER_SUGGESTIONS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => void handleGenerateFromPrompt(chip.prompt)}
                className="tessel-pressable tessel-pill px-2.5 py-1 text-[10px] cursor-pointer"
                style={{
                  backgroundColor: 'var(--tessel-bg-canvas)',
                  color: 'var(--tessel-text-secondary)',
                }}
              >
                {chip.label}
              </button>
            ))}
          </div>

          {aiReasoning ? (
            <div data-testid="ai-designer-feedback" className="text-[11px] flex flex-col gap-1">
              <p style={{ color: 'var(--tessel-text-secondary)' }}>{aiReasoning}</p>
              {changedSummary.length > 0 ? (
                <p className="tessel-mono text-[10px]" style={{ color: 'var(--tessel-accent)' }}>
                  {changedSummary.join(' · ')}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Studio Mode Tabs + Undo/Redo toolbar */}
        <div
          className="px-5 py-2.5 border-b flex flex-wrap items-center justify-between gap-2"
          style={{ borderColor: 'var(--tessel-border-color)' }}
        >
          <div className="inline-flex items-center gap-1" role="tablist" aria-label="Theme Studio Mode">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'visual'}
              onClick={() => setTab('visual')}
              className="tessel-pressable tessel-control px-3 py-1 text-xs inline-flex items-center gap-1.5 cursor-pointer"
              style={{
                backgroundColor: tab === 'visual' ? 'var(--tessel-accent-soft)' : 'transparent',
                color: tab === 'visual' ? 'var(--tessel-accent)' : 'var(--tessel-text-secondary)',
              }}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Visual (5D)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'code'}
              onClick={() => setTab('code')}
              className="tessel-pressable tessel-control px-3 py-1 text-xs inline-flex items-center gap-1.5 cursor-pointer"
              style={{
                backgroundColor: tab === 'code' ? 'var(--tessel-accent-soft)' : 'transparent',
                color: tab === 'code' ? 'var(--tessel-accent)' : 'var(--tessel-text-secondary)',
              }}
            >
              <Code2 className="h-3.5 w-3.5" />
              JSON &amp; CSS
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!canUndo}
              onClick={handleUndo}
              aria-label="Undo theme change"
              className="tessel-pressable tessel-control px-2 py-1 text-xs inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
              style={{
                backgroundColor: 'var(--tessel-bg-card)',
                color: 'var(--tessel-text-secondary)',
              }}
            >
              <Undo2 className="h-3 w-3" />
              Undo
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={handleRedo}
              aria-label="Redo theme change"
              className="tessel-pressable tessel-control px-2 py-1 text-xs inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
              style={{
                backgroundColor: 'var(--tessel-bg-card)',
                color: 'var(--tessel-text-secondary)',
              }}
            >
              <Redo2 className="h-3 w-3" />
              Redo
            </button>
            <button
              type="button"
              onClick={handleReset}
              aria-label="Reset preview"
              className="tessel-pressable tessel-control px-2 py-1 text-xs inline-flex items-center gap-1 cursor-pointer"
              style={{
                backgroundColor: 'var(--tessel-bg-card)',
                color: 'var(--tessel-text-secondary)',
              }}
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          </div>
        </div>

        {/* Scrollable Studio Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {tab === 'visual' ? (
            <VisualControlsTab
              pack={draftPack}
              onChange={(nextPack) => applyDraftChange(nextPack, draftPack)}
            />
          ) : (
            <RawCodeTab
              pack={draftPack}
              onApplyPack={(nextPack) => applyDraftChange(nextPack, draftPack)}
            />
          )}
        </div>

        {/* Footer: Pack Import/Export & Commit/Rollback */}
        <div
          className="px-5 py-3.5 border-t flex flex-col gap-2"
          style={{
            borderColor: 'var(--tessel-border-color)',
            backgroundColor: 'var(--tessel-bg-card)',
          }}
        >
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

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.tessel-theme.json,application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  void file.text().then((text) => loadImportedJson(text, file.name));
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => void handleImportPack()}
                className="tessel-pressable tessel-control px-2.5 py-1.5 text-xs inline-flex items-center gap-1 cursor-pointer"
                style={{
                  backgroundColor: 'var(--tessel-bg-elevated)',
                  color: 'var(--tessel-text-primary)',
                }}
              >
                <Upload className="h-3.5 w-3.5" />
                Import Pack
              </button>
              <button
                type="button"
                onClick={() => void handleExportPack()}
                className="tessel-pressable tessel-control px-2.5 py-1.5 text-xs inline-flex items-center gap-1 cursor-pointer"
                style={{
                  backgroundColor: 'var(--tessel-bg-elevated)',
                  color: 'var(--tessel-text-primary)',
                }}
              >
                <Download className="h-3.5 w-3.5" />
                Export Pack
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDiscardAndClose}
                className="tessel-pressable tessel-control px-3 py-1.5 text-xs cursor-pointer"
                style={{
                  backgroundColor: 'var(--tessel-bg-elevated)',
                  color: 'var(--tessel-text-secondary)',
                }}
              >
                Discard
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleSaveAndApply()}
                className="tessel-pressable tessel-control px-3.5 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                style={{
                  backgroundColor: 'var(--tessel-accent)',
                  color: '#ffffff',
                }}
              >
                <Check className="h-3.5 w-3.5" />
                {isSaving ? 'Saving…' : 'Save & Apply'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
