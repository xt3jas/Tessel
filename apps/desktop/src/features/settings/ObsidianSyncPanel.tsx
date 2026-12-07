import { useEffect, useState } from 'react';
import type { ObsidianConfig, ObsidianSubfolderMode } from '@tessel/core';
import {
  CheckCircle2,
  Download,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FolderOpen,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';

import type {
  LibrarySnapshot,
  ObsidianMirrorReport,
  ObsidianVaultStatus,
  TesselBridge,
} from '../../bridge/index.js';
import {
  buildObsidianMirrorItems,
  buildPortableExportPayload,
  type PortableExportFormat,
} from './obsidianBuilder.js';

export interface ObsidianSyncPanelProps {
  isOpen: boolean;
  onClose: () => void;
  bridge: TesselBridge;
  snapshot: LibrarySnapshot | null;
  config: ObsidianConfig;
  onUpdateConfig: (next: ObsidianConfig) => Promise<void> | void;
}

const SUBFOLDER_MODES: readonly {
  id: ObsidianSubfolderMode;
  label: string;
  example: string;
}[] = [
  { id: 'by_topic', label: 'By Topic', example: 'AI Agents/2026-06-karpathy.md' },
  { id: 'by_month', label: 'By Month', example: '2026-06/2026-06-karpathy.md' },
  { id: 'flat', label: 'Flat Folder', example: '2026-06-karpathy.md' },
];

export function ObsidianSyncPanel({
  isOpen,
  onClose,
  bridge,
  snapshot,
  config,
  onUpdateConfig,
}: ObsidianSyncPanelProps) {
  const [vaultInput, setVaultInput] = useState(config.vaultPath ?? '');
  const [vaultStatus, setVaultStatus] = useState<ObsidianVaultStatus | null>(null);
  const [mirrorReport, setMirrorReport] = useState<ObsidianMirrorReport | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isInspecting, setIsInspecting] = useState(false);
  const [isMirroring, setIsMirroring] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<PortableExportFormat | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setVaultInput(config.vaultPath ?? '');
    setErrorMessage(null);
    if (config.vaultPath) {
      setIsInspecting(true);
      void bridge
        .inspectObsidianVault(config.vaultPath)
        .then((status) => setVaultStatus(status))
        .catch(() => setVaultStatus(null))
        .finally(() => setIsInspecting(false));
    } else {
      setVaultStatus(null);
    }
  }, [bridge, config.vaultPath, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const inspectPath = async (candidatePath: string) => {
    const trimmed = candidatePath.trim();
    if (!trimmed) {
      setVaultStatus(null);
      return null;
    }
    setIsInspecting(true);
    setErrorMessage(null);
    try {
      const status = await bridge.inspectObsidianVault(trimmed);
      setVaultStatus(status);
      return status;
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to inspect vault folder');
      return null;
    } finally {
      setIsInspecting(false);
    }
  };

  const commitVaultPath = async (rawPath: string) => {
    const normalized = rawPath.trim() ? rawPath.trim() : null;
    const nextConfig: ObsidianConfig = {
      ...config,
      vaultPath: normalized,
      enabled: normalized ? true : false,
    };
    await onUpdateConfig(nextConfig);
    if (normalized) {
      await inspectPath(normalized);
      setStatusMessage(`Vault path saved: ${normalized}`);
    } else {
      setVaultStatus(null);
      setStatusMessage('Cleared Obsidian vault path');
    }
  };

  const handleChooseFolder = async () => {
    setErrorMessage(null);
    const chosen = await bridge.pickDirectory('Select Obsidian Vault Folder');
    if (!chosen) return;
    setVaultInput(chosen);
    await commitVaultPath(chosen);
  };

  const handleMirrorNow = async () => {
    if (!snapshot) {
      setErrorMessage('Bookmark library is still loading.');
      return;
    }
    const targetPath = vaultInput.trim() || config.vaultPath || '';
    if (!targetPath) {
      setErrorMessage('Choose or enter an Obsidian vault folder first.');
      return;
    }

    setIsMirroring(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      if (targetPath !== (config.vaultPath ?? '')) {
        await onUpdateConfig({
          ...config,
          vaultPath: targetPath,
          enabled: true,
        });
      }

      const items = buildObsidianMirrorItems(snapshot, config);
      const report = await bridge.mirrorObsidianFiles(targetPath, items);
      setMirrorReport(report);
      setStatusMessage(
        `Mirrored ${report.writtenCount} written · ${report.skippedUnchangedCount} unchanged`,
      );
      await inspectPath(targetPath);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Obsidian mirror failed');
    } finally {
      setIsMirroring(false);
    }
  };

  const handleExport = async (format: PortableExportFormat) => {
    if (!snapshot) {
      setErrorMessage('Bookmark library is still loading.');
      return;
    }
    setExportingFormat(format);
    setErrorMessage(null);
    try {
      const payload = buildPortableExportPayload(format, snapshot, {
        includeThreadReplies: config.includeThreadReplies,
      });
      const savedPath = await bridge.saveTextFile(
        payload.defaultFileName,
        payload.content,
        payload.filters,
        payload.title,
      );
      if (savedPath) {
        setStatusMessage(`Exported ${format.toUpperCase()} to ${savedPath}`);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : `Failed to export ${format}`);
    } finally {
      setExportingFormat(null);
    }
  };

  const activeCount = snapshot ? snapshot.bookmarks.filter((b) => b.deletedAt === null).length : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Obsidian Vault & Exports"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(10, 12, 16, 0.56)', backdropFilter: 'blur(6px)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="tessel-elevated w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 flex flex-col gap-5"
        style={{
          backgroundColor: 'var(--tessel-bg-elevated)',
          borderRadius: 'var(--tessel-radius-card)',
        }}
      >
        <div
          className="flex items-start justify-between gap-4 border-b pb-4"
          style={{ borderColor: 'var(--tessel-border-color)' }}
        >
          <div>
            <h2 className="tessel-heading text-base">Obsidian Vault &amp; Portable Exports</h2>
            <p className="text-xs mt-1" style={{ color: 'var(--tessel-text-secondary)' }}>
              Atomically mirror bookmarks as Obsidian Markdown while preserving everything below{' '}
              <code className="tessel-mono text-[11px]">&lt;!-- tessel:user-notes --&gt;</code>.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Obsidian & Export Panel"
            className="tessel-pressable tessel-control p-1.5 cursor-pointer"
            style={{
              backgroundColor: 'var(--tessel-bg-card)',
              color: 'var(--tessel-text-secondary)',
            }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <section className="flex flex-col gap-3">
          <label
            htmlFor="obsidian-vault-path-input"
            className="text-xs font-medium"
            style={{ color: 'var(--tessel-text-primary)' }}
          >
            Obsidian Vault Folder
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="obsidian-vault-path-input"
              type="text"
              placeholder="/Users/you/Documents/Obsidian/Tessel Vault"
              value={vaultInput}
              onChange={(e) => setVaultInput(e.target.value)}
              className="tessel-control flex-1 min-w-56 px-3 py-2 text-xs outline-none"
              style={{
                backgroundColor: 'var(--tessel-bg-card)',
                color: 'var(--tessel-text-primary)',
              }}
            />
            <button
              type="button"
              onClick={() => void commitVaultPath(vaultInput)}
              className="tessel-pressable tessel-control px-3 py-2 text-xs font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--tessel-bg-card)',
                color: 'var(--tessel-text-primary)',
              }}
            >
              Save Path
            </button>
            <button
              type="button"
              onClick={() => void handleChooseFolder()}
              className="tessel-pressable tessel-control px-3 py-2 text-xs inline-flex items-center gap-1.5 cursor-pointer"
              style={{
                backgroundColor: 'var(--tessel-bg-card)',
                color: 'var(--tessel-text-primary)',
              }}
            >
              <FolderOpen className="h-3.5 w-3.5" style={{ color: 'var(--tessel-accent)' }} />
              Choose Folder…
            </button>
          </div>

          {isInspecting ? (
            <p className="tessel-mono text-[11px]" style={{ color: 'var(--tessel-text-muted)' }}>
              Inspecting vault directory…
            </p>
          ) : vaultStatus ? (
            <div
              className="tessel-control px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2"
              style={{ backgroundColor: 'var(--tessel-bg-card)' }}
            >
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck
                  className="h-3.5 w-3.5"
                  style={{
                    color:
                      vaultStatus.exists && vaultStatus.isDirectory && vaultStatus.writable
                        ? '#10b981'
                        : '#f59e0b',
                  }}
                />
                {vaultStatus.exists && vaultStatus.isDirectory
                  ? vaultStatus.writable
                    ? vaultStatus.hasObsidianConfig
                      ? 'Obsidian vault detected (.obsidian) · writable'
                      : 'Directory exists & writable'
                    : 'Directory is read-only'
                  : 'Folder not found on disk'}
              </span>
              <span className="tessel-mono text-[11px]" style={{ color: 'var(--tessel-text-muted)' }}>
                {vaultStatus.markdownFileCount} .md notes
              </span>
            </div>
          ) : null}
        </section>

        <section className="flex flex-col gap-2">
          <span className="text-xs font-medium" style={{ color: 'var(--tessel-text-primary)' }}>
            Subfolder Template
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {SUBFOLDER_MODES.map((mode) => {
              const selected = config.subfolderMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() =>
                    void onUpdateConfig({
                      ...config,
                      subfolderMode: mode.id,
                    })
                  }
                  className="tessel-pressable tessel-control p-2.5 text-left cursor-pointer"
                  style={{
                    backgroundColor: selected
                      ? 'var(--tessel-accent-soft)'
                      : 'var(--tessel-bg-card)',
                    borderColor: selected ? 'var(--tessel-accent)' : 'var(--tessel-border-color)',
                  }}
                >
                  <div
                    className="text-xs font-medium"
                    style={{
                      color: selected ? 'var(--tessel-accent)' : 'var(--tessel-text-primary)',
                    }}
                  >
                    {mode.label}
                  </div>
                  <div
                    className="tessel-mono text-[10px] mt-1 truncate"
                    style={{ color: 'var(--tessel-text-muted)' }}
                  >
                    {mode.example}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <section className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label
            className="tessel-control px-3 py-2.5 flex items-center justify-between gap-2 text-xs cursor-pointer"
            style={{ backgroundColor: 'var(--tessel-bg-card)' }}
          >
            <span>Auto-mirror after each sync</span>
            <input
              type="checkbox"
              checked={config.autoMirrorOnSync}
              onChange={(e) =>
                void onUpdateConfig({
                  ...config,
                  autoMirrorOnSync: e.target.checked,
                })
              }
            />
          </label>
          <label
            className="tessel-control px-3 py-2.5 flex items-center justify-between gap-2 text-xs cursor-pointer"
            style={{ backgroundColor: 'var(--tessel-bg-card)' }}
          >
            <span>Include full thread replies</span>
            <input
              type="checkbox"
              checked={config.includeThreadReplies}
              onChange={(e) =>
                void onUpdateConfig({
                  ...config,
                  includeThreadReplies: e.target.checked,
                })
              }
            />
          </label>
        </section>

        <section className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <span className="tessel-mono text-[11px]" style={{ color: 'var(--tessel-text-muted)' }}>
            {activeCount} active bookmarks ready to mirror
          </span>
          <button
            type="button"
            disabled={isMirroring}
            onClick={() => void handleMirrorNow()}
            className="tessel-pressable tessel-control px-4 py-2 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            style={{
              backgroundColor: 'var(--tessel-accent)',
              color: '#ffffff',
            }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isMirroring ? 'animate-spin' : ''}`} />
            {isMirroring ? 'Mirroring…' : 'Mirror All Now'}
          </button>
        </section>

        {mirrorReport ? (
          <div
            data-testid="obsidian-mirror-report"
            className="tessel-control px-3 py-2.5 text-xs flex flex-wrap items-center gap-3"
            style={{ backgroundColor: 'var(--tessel-bg-card)' }}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: '#10b981' }} />
            <span className="tessel-mono">
              {mirrorReport.writtenCount} written · {mirrorReport.skippedUnchangedCount} unchanged ·{' '}
              {mirrorReport.failedCount} failed
            </span>
          </div>
        ) : null}

        <section
          className="border-t pt-4 flex flex-col gap-2.5"
          style={{ borderColor: 'var(--tessel-border-color)' }}
        >
          <div className="flex items-center gap-1.5">
            <Download className="h-3.5 w-3.5" style={{ color: 'var(--tessel-accent)' }} />
            <span className="text-xs font-medium" style={{ color: 'var(--tessel-text-primary)' }}>
              One-Click Portable Exports
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              disabled={exportingFormat !== null}
              onClick={() => void handleExport('json')}
              className="tessel-pressable tessel-control px-3 py-2 text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
              style={{
                backgroundColor: 'var(--tessel-bg-card)',
                color: 'var(--tessel-text-primary)',
              }}
            >
              <FileJson className="h-3.5 w-3.5" style={{ color: 'var(--tessel-accent)' }} />
              Export JSON
            </button>
            <button
              type="button"
              disabled={exportingFormat !== null}
              onClick={() => void handleExport('csv')}
              className="tessel-pressable tessel-control px-3 py-2 text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
              style={{
                backgroundColor: 'var(--tessel-bg-card)',
                color: 'var(--tessel-text-primary)',
              }}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" style={{ color: 'var(--tessel-accent)' }} />
              Export CSV
            </button>
            <button
              type="button"
              disabled={exportingFormat !== null}
              onClick={() => void handleExport('markdown')}
              className="tessel-pressable tessel-control px-3 py-2 text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
              style={{
                backgroundColor: 'var(--tessel-bg-card)',
                color: 'var(--tessel-text-primary)',
              }}
            >
              <FileCode2 className="h-3.5 w-3.5" style={{ color: 'var(--tessel-accent)' }} />
              Export Markdown
            </button>
          </div>
        </section>

        {statusMessage ? (
          <p
            role="status"
            className="tessel-mono text-[11px]"
            style={{ color: 'var(--tessel-accent)' }}
          >
            {statusMessage}
          </p>
        ) : null}

        {errorMessage ? (
          <p role="alert" className="text-xs" style={{ color: '#ef4444' }}>
            {errorMessage}
          </p>
        ) : null}
      </div>
    </div>
  );
}
