import { z } from 'zod';
import { BookmarkSchema } from '../schemas/bookmark.js';
import { IsoTimestampSchema } from '../schemas/common.js';
import {
  CollectionSchema,
  HighlightSchema,
  TagSchema,
  TopicSchema,
} from '../schemas/organization.js';
import { SmartRuleSchema } from '../schemas/rules.js';

export const DEFAULT_PBKDF2_ITERATIONS = 310_000;
export const MIN_PBKDF2_ITERATIONS = 100_000;

export const E2eeKdfParamsSchema = z.object({
  algorithm: z.literal('PBKDF2-SHA256'),
  iterations: z.number().int().min(MIN_PBKDF2_ITERATIONS),
  saltB64: z.string().min(16),
});

export const E2eeEnvelopeSchema = z.object({
  version: z.literal(1),
  cipher: z.literal('AES-256-GCM'),
  compression: z.enum(['gzip', 'none']),
  kdf: E2eeKdfParamsSchema,
  ivB64: z.string().min(12),
  ciphertextB64: z.string().min(16),
  aad: z.string().optional(),
});

export const SyncDeltaPayloadSchema = z.object({
  schemaVersion: z.literal(1),
  deviceId: z.string().min(1),
  generatedAt: IsoTimestampSchema,
  bookmarks: z.array(BookmarkSchema),
  topics: z.array(TopicSchema).default([]),
  tags: z.array(TagSchema).default([]),
  collections: z.array(CollectionSchema).default([]),
  highlights: z.array(HighlightSchema).default([]),
  smartRules: z.array(SmartRuleSchema).default([]),
});

export type E2eeKdfParams = z.infer<typeof E2eeKdfParamsSchema>;
export type E2eeEnvelope = z.infer<typeof E2eeEnvelopeSchema>;
export type SyncDeltaPayload = z.infer<typeof SyncDeltaPayloadSchema>;

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();

function getWebCrypto(): Crypto {
  if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) {
    throw new Error('WebCrypto subtle API is unavailable in this runtime.');
  }
  return globalThis.crypto;
}

function toOwnedBuffer(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(bytes.byteLength));
  out.set(bytes);
  return out;
}

/** Encodes bytes to Base64 using bounded chunks so large payloads never overflow the call stack. */
export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 8192;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/** Decodes a Base64 string into an ArrayBuffer-backed `Uint8Array`. */
export function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/** Generates a cryptographically random salt (`16` bytes by default). */
export function generateSalt(byteLength = 16): Uint8Array<ArrayBuffer> {
  const salt = new Uint8Array(new ArrayBuffer(byteLength));
  getWebCrypto().getRandomValues(salt);
  return salt;
}

/** Generates a 256-bit user recovery key formatted as uppercase hyphenated hex groups. */
export function generateRecoveryKey(): string {
  const bytes = new Uint8Array(new ArrayBuffer(32));
  getWebCrypto().getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join('');
  return hex.match(/.{1,8}/g)?.join('-') ?? hex;
}

/** Derives an AES-256-GCM master key from a user passphrase and salt via PBKDF2-SHA256. */
export async function deriveMasterKey(
  passphrase: string,
  salt: Uint8Array,
  iterations = DEFAULT_PBKDF2_ITERATIONS,
): Promise<CryptoKey> {
  if (!passphrase || passphrase.trim().length === 0) {
    throw new Error('Passphrase must be non-empty.');
  }
  if (!Number.isInteger(iterations) || iterations < MIN_PBKDF2_ITERATIONS) {
    throw new Error(`PBKDF2 iterations must be at least ${MIN_PBKDF2_ITERATIONS}.`);
  }

  const cryptoApi = getWebCrypto();
  const baseKey = await cryptoApi.subtle.importKey(
    'raw',
    toOwnedBuffer(TEXT_ENCODER.encode(passphrase)),
    'PBKDF2',
    false,
    ['deriveKey'],
  );

  return cryptoApi.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toOwnedBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    {
      name: 'AES-GCM',
      length: 256,
    },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function compressGzip(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

async function decompressGzip(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

export interface EncryptSyncOptions {
  iterations?: number;
  compress?: boolean;
  aad?: string;
}

/**
 * Compresses (gzip by default) and encrypts a Phase 2 sync delta payload client-side
 * using PBKDF2-SHA256 + AES-256-GCM before any bytes leave the user's device.
 */
export async function encryptSyncPayload(
  payload: SyncDeltaPayload,
  passphrase: string,
  options: EncryptSyncOptions = {},
): Promise<E2eeEnvelope> {
  const validatedPayload = SyncDeltaPayloadSchema.parse(payload);
  const iterations = options.iterations ?? DEFAULT_PBKDF2_ITERATIONS;
  const shouldCompress = options.compress !== false;

  const plaintextJson = toOwnedBuffer(TEXT_ENCODER.encode(JSON.stringify(validatedPayload)));
  const preparedBytes = shouldCompress ? await compressGzip(plaintextJson) : plaintextJson;

  const salt = generateSalt(16);
  const iv = generateSalt(12);
  const key = await deriveMasterKey(passphrase, salt, iterations);

  const algorithm: AesGcmParams = {
    name: 'AES-GCM',
    iv,
    ...(options.aad !== undefined
      ? { additionalData: toOwnedBuffer(TEXT_ENCODER.encode(options.aad)) }
      : {}),
  };

  const ciphertextBuffer = await getWebCrypto().subtle.encrypt(algorithm, key, preparedBytes);
  const ciphertextBytes = new Uint8Array(ciphertextBuffer);

  return E2eeEnvelopeSchema.parse({
    version: 1,
    cipher: 'AES-256-GCM',
    compression: shouldCompress ? 'gzip' : 'none',
    kdf: {
      algorithm: 'PBKDF2-SHA256',
      iterations,
      saltB64: bytesToBase64(salt),
    },
    ivB64: bytesToBase64(iv),
    ciphertextB64: bytesToBase64(ciphertextBytes),
    ...(options.aad !== undefined ? { aad: options.aad } : {}),
  });
}

/**
 * Decrypts and schema-validates a zero-knowledge `E2eeEnvelope` using the user's passphrase.
 * Throws if the passphrase is wrong or if ciphertext, IV, or AAD was tampered with.
 */
export async function decryptSyncPayload(
  envelope: E2eeEnvelope,
  passphrase: string,
): Promise<SyncDeltaPayload> {
  const validatedEnvelope = E2eeEnvelopeSchema.parse(envelope);
  const salt = base64ToBytes(validatedEnvelope.kdf.saltB64);
  const iv = base64ToBytes(validatedEnvelope.ivB64);
  const ciphertext = base64ToBytes(validatedEnvelope.ciphertextB64);
  const key = await deriveMasterKey(
    passphrase,
    salt,
    validatedEnvelope.kdf.iterations,
  );

  const algorithm: AesGcmParams = {
    name: 'AES-GCM',
    iv,
    ...(validatedEnvelope.aad !== undefined
      ? { additionalData: toOwnedBuffer(TEXT_ENCODER.encode(validatedEnvelope.aad)) }
      : {}),
  };

  const decryptedBuffer = await getWebCrypto().subtle.decrypt(algorithm, key, ciphertext);
  const decryptedBytes = new Uint8Array(decryptedBuffer);
  const plainBytes =
    validatedEnvelope.compression === 'gzip'
      ? await decompressGzip(decryptedBytes)
      : decryptedBytes;

  const parsedJson: unknown = JSON.parse(TEXT_DECODER.decode(plainBytes));
  return SyncDeltaPayloadSchema.parse(parsedJson);
}
