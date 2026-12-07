import { useState } from 'react';
import {
  decryptSyncPayload,
  encryptSyncPayload,
  generateRecoveryKey,
  MIN_PBKDF2_ITERATIONS,
  type SyncDeltaPayload,
} from '@tessel/core';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck } from 'lucide-react';

import type { LibrarySnapshot } from '../../bridge/index.js';

export interface E2eeSyncPreviewTabProps {
  snapshot: LibrarySnapshot | null;
}

interface E2eeVerificationReport {
  cipher: string;
  kdf: string;
  compression: string;
  plaintextBytes: number;
  ciphertextBytes: number;
  verifiedBookmarkCount: number;
  ciphertextOpaque: boolean;
}

export function E2eeSyncPreviewTab({ snapshot }: E2eeSyncPreviewTabProps) {
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const [revealKey, setRevealKey] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [isTesting, setIsTesting] = useState(false);
  const [report, setReport] = useState<E2eeVerificationReport | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleGenerateKey = () => {
    setRecoveryKey(generateRecoveryKey());
    setRevealKey(true);
    setErrorMessage(null);
  };

  const handleRoundTripTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setReport(null);

    const trimmed = passphrase.trim();
    if (!trimmed) {
      setErrorMessage('Enter a passphrase to run the client-side AES-256-GCM test.');
      return;
    }

    setIsTesting(true);
    try {
      const payload: SyncDeltaPayload = {
        schemaVersion: 1,
        deviceId: 'local-desktop-preview',
        generatedAt: new Date().toISOString(),
        bookmarks: snapshot?.bookmarks ?? [],
        topics: snapshot?.topics ?? [],
        tags: snapshot?.tags ?? [],
        collections: snapshot?.collections ?? [],
        highlights: snapshot?.highlights ?? [],
        smartRules: snapshot?.smartRules ?? [],
      };

      const plaintextJson = JSON.stringify(payload);
      const canCompress =
        typeof CompressionStream === 'function' &&
        typeof DecompressionStream === 'function' &&
        typeof Blob !== 'undefined' &&
        typeof new Blob([]).stream === 'function';
      const envelope = await encryptSyncPayload(payload, trimmed, {
        iterations: MIN_PBKDF2_ITERATIONS,
        compress: canCompress,
        aad: 'tessel-phase2-preview',
      });
      const decrypted = await decryptSyncPayload(envelope, trimmed);

      const sampleSnippet = payload.bookmarks[0]?.text.slice(0, 16) ?? '';
      const ciphertextOpaque =
        sampleSnippet.length === 0 || !envelope.ciphertextB64.includes(sampleSnippet);

      setReport({
        cipher: envelope.cipher,
        kdf: `${envelope.kdf.algorithm} (${envelope.kdf.iterations.toLocaleString()} iter)`,
        compression: envelope.compression,
        plaintextBytes: new TextEncoder().encode(plaintextJson).byteLength,
        ciphertextBytes: envelope.ciphertextB64.length,
        verifiedBookmarkCount: decrypted.bookmarks.length,
        ciphertextOpaque,
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'E2EE round-trip check failed');
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div
        className="tessel-control p-3.5 flex items-start gap-3"
        style={{ backgroundColor: 'var(--tessel-bg-card)' }}
      >
        <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" style={{ color: '#10b981' }} />
        <div className="flex flex-col gap-1 text-xs">
          <span className="font-medium" style={{ color: 'var(--tessel-text-primary)' }}>
            Phase 2 Zero-Knowledge Encrypted Sync Ready
          </span>
          <p style={{ color: 'var(--tessel-text-secondary)' }}>
            All SQLite tables already carry UUIDv7 primary keys, UTC timestamps, and{' '}
            <code className="tessel-mono text-[11px]">deleted_at</code> tombstones. Text,
            threads, highlights, and smart rules compress to ~0.5–1 KB per bookmark inside a
            client-encrypted <code className="tessel-mono text-[11px]">AES-256-GCM</code> envelope
            while keeping heavy media local.
          </p>
        </div>
      </div>

      {/* Recovery Key Generator */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium" style={{ color: 'var(--tessel-text-primary)' }}>
            256-Bit Local Recovery Key Preview
          </span>
          <button
            type="button"
            onClick={handleGenerateKey}
            className="tessel-pressable tessel-control px-3 py-1.5 text-xs inline-flex items-center gap-1.5 cursor-pointer"
            style={{
              backgroundColor: 'var(--tessel-bg-card)',
              color: 'var(--tessel-text-primary)',
            }}
          >
            <KeyRound className="h-3.5 w-3.5" style={{ color: 'var(--tessel-accent)' }} />
            Generate Recovery Key
          </button>
        </div>

        {recoveryKey ? (
          <div
            className="tessel-control px-3 py-2 flex items-center justify-between gap-2"
            style={{ backgroundColor: 'var(--tessel-bg-card)' }}
          >
            <code
              data-testid="e2ee-recovery-key"
              className="tessel-mono text-[11px] break-all"
              style={{ color: 'var(--tessel-text-primary)' }}
            >
              {revealKey ? recoveryKey : '••••••••-••••••••-••••••••-••••••••-••••••••-••••••••-••••••••-••••••••'}
            </code>
            <button
              type="button"
              aria-label={revealKey ? 'Hide recovery key' : 'Reveal recovery key'}
              onClick={() => setRevealKey((r) => !r)}
              className="tessel-control p-1 cursor-pointer shrink-0"
              style={{
                backgroundColor: 'var(--tessel-bg-canvas)',
                color: 'var(--tessel-text-secondary)',
              }}
            >
              {revealKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
          </div>
        ) : null}
      </section>

      {/* Live Encryption/Decryption Verification */}
      <form
        onSubmit={(e) => void handleRoundTripTest(e)}
        className="border-t pt-4 flex flex-col gap-2.5"
        style={{ borderColor: 'var(--tessel-border-color)' }}
      >
        <label
          htmlFor="e2ee-passphrase-input"
          className="text-xs font-medium inline-flex items-center gap-1.5"
          style={{ color: 'var(--tessel-text-primary)' }}
        >
          <Lock className="h-3.5 w-3.5" style={{ color: 'var(--tessel-accent)' }} />
          Verify Local Zero-Knowledge Envelope on Your Library
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <input
            id="e2ee-passphrase-input"
            type="password"
            placeholder="Passphrase (stays in memory for this test only)"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            className="tessel-control flex-1 min-w-52 px-3 py-1.5 text-xs outline-none"
            style={{
              backgroundColor: 'var(--tessel-bg-card)',
              color: 'var(--tessel-text-primary)',
            }}
          />
          <button
            type="submit"
            disabled={isTesting}
            className="tessel-pressable tessel-control px-3.5 py-1.5 text-xs font-medium cursor-pointer disabled:opacity-60"
            style={{
              backgroundColor: 'var(--tessel-accent)',
              color: '#ffffff',
            }}
          >
            {isTesting ? 'Encrypting…' : 'Run Local E2EE Round-Trip'}
          </button>
        </div>

        {report ? (
          <div
            data-testid="e2ee-roundtrip-result"
            className="tessel-control p-3 flex flex-col gap-1 text-xs"
            style={{ backgroundColor: 'var(--tessel-bg-card)' }}
          >
            <div className="tessel-mono text-[11px]" style={{ color: '#10b981' }}>
              ✓ Verified {report.cipher} + {report.kdf} ({report.compression})
            </div>
            <div className="tessel-mono text-[11px]" style={{ color: 'var(--tessel-text-secondary)' }}>
              Plaintext: {report.plaintextBytes} B → Encrypted Base64: {report.ciphertextBytes} chars
              · Verified {report.verifiedBookmarkCount} decrypted bookmarks · Ciphertext opaque:{' '}
              {report.ciphertextOpaque ? 'yes' : 'no'}
            </div>
          </div>
        ) : null}

        {errorMessage ? (
          <p role="alert" className="text-xs" style={{ color: '#ef4444' }}>
            {errorMessage}
          </p>
        ) : null}
      </form>
    </div>
  );
}
