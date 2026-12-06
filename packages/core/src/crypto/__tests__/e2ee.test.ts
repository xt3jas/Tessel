import { describe, expect, it } from 'vitest';
import {
  SyncDeltaPayloadSchema,
  createDemoDataset,
  decryptSyncPayload,
  encryptSyncPayload,
  generateRecoveryKey,
} from '../../index.js';

const TEST_ITERATIONS = 100_000;
const TEST_PASSPHRASE = 'correct-horse-battery-staple-tessel';

describe('zero-knowledge E2EE sync primitives', () => {
  it('round-trips compressed and uncompressed payloads and achieves zero-knowledge opacity', async () => {
    const demo = createDemoDataset();
    const payload = SyncDeltaPayloadSchema.parse({
      schemaVersion: 1,
      deviceId: 'macbook-pro-m3',
      generatedAt: '2026-12-06T03:30:00Z',
      bookmarks: demo.bookmarks,
      topics: demo.topics,
      tags: demo.tags,
      collections: demo.collections,
      highlights: demo.highlights,
      smartRules: demo.smartRules,
    });

    const envelopeGzip = await encryptSyncPayload(payload, TEST_PASSPHRASE, {
      iterations: TEST_ITERATIONS,
      compress: true,
      aad: 'xt3jas-vault-v1',
    });

    const envelopePlain = await encryptSyncPayload(payload, TEST_PASSPHRASE, {
      iterations: TEST_ITERATIONS,
      compress: false,
    });

    expect(envelopeGzip.version).toBe(1);
    expect(envelopeGzip.cipher).toBe('AES-256-GCM');
    expect(envelopeGzip.compression).toBe('gzip');
    expect(envelopePlain.compression).toBe('none');

    // Gzip + AES-GCM ciphertext should be meaningfully smaller than raw JSON
    const rawJsonBytes = new TextEncoder().encode(JSON.stringify(payload)).byteLength;
    expect(envelopeGzip.ciphertextB64.length).toBeLessThan(rawJsonBytes);

    // Zero-knowledge opacity: ciphertext envelope leaks zero bookmark URLs, handles, or text
    const serializedEnvelope = JSON.stringify(envelopeGzip);
    expect(serializedEnvelope).not.toContain('inkandswitch');
    expect(serializedEnvelope).not.toContain('github.com');
    expect(serializedEnvelope).not.toContain('Local-first software');
    expect(serializedEnvelope).not.toContain('obsidian');

    const decryptedGzip = await decryptSyncPayload(envelopeGzip, TEST_PASSPHRASE);
    const decryptedPlain = await decryptSyncPayload(envelopePlain, TEST_PASSPHRASE);
    expect(decryptedGzip).toEqual(payload);
    expect(decryptedPlain).toEqual(payload);
  });

  it('generates fresh salt & IV on every encryption call', async () => {
    const demo = createDemoDataset();
    const payload = SyncDeltaPayloadSchema.parse({
      schemaVersion: 1,
      deviceId: 'mac-mini',
      generatedAt: '2026-12-06T03:30:00Z',
      bookmarks: demo.bookmarks.slice(0, 2),
    });

    const first = await encryptSyncPayload(payload, TEST_PASSPHRASE, {
      iterations: TEST_ITERATIONS,
    });
    const second = await encryptSyncPayload(payload, TEST_PASSPHRASE, {
      iterations: TEST_ITERATIONS,
    });

    expect(first.kdf.saltB64).not.toBe(second.kdf.saltB64);
    expect(first.ivB64).not.toBe(second.ivB64);
    expect(first.ciphertextB64).not.toBe(second.ciphertextB64);
  });

  it('rejects wrong passphrase, tampered ciphertext, tampered AAD, and sub-100k iterations', async () => {
    const demo = createDemoDataset();
    const payload = SyncDeltaPayloadSchema.parse({
      schemaVersion: 1,
      deviceId: 'mac-studio',
      generatedAt: '2026-12-06T03:30:00Z',
      bookmarks: demo.bookmarks.slice(0, 1),
    });

    const envelope = await encryptSyncPayload(payload, TEST_PASSPHRASE, {
      iterations: TEST_ITERATIONS,
      aad: 'device:mac-studio',
    });

    await expect(decryptSyncPayload(envelope, 'wrong-passphrase')).rejects.toThrow();

    const tamperedCiphertext = {
      ...envelope,
      ciphertextB64:
        (envelope.ciphertextB64.startsWith('A') ? 'B' : 'A') +
        envelope.ciphertextB64.slice(1),
    };
    await expect(decryptSyncPayload(tamperedCiphertext, TEST_PASSPHRASE)).rejects.toThrow();

    const tamperedAad = { ...envelope, aad: 'device:attacker' };
    await expect(decryptSyncPayload(tamperedAad, TEST_PASSPHRASE)).rejects.toThrow();

    await expect(
      encryptSyncPayload(payload, TEST_PASSPHRASE, { iterations: 10_000 }),
    ).rejects.toThrow();
  });

  it('generates distinct 256-bit formatted recovery keys', () => {
    const k1 = generateRecoveryKey();
    const k2 = generateRecoveryKey();
    expect(k1).not.toBe(k2);
    expect(k1).toMatch(/^[0-9A-F]{8}(?:-[0-9A-F]{8}){7}$/);
  });
});
