import { z } from 'zod';

/** UUID string (UUIDv7 in persistence, any valid UUID accepted at boundary). */
export const UuidSchema = z.string().uuid();

/** ISO-8601 UTC/offset timestamp string. */
export const IsoTimestampSchema = z.string().datetime({ offset: true });

/** 6- or 8-digit hex color string (e.g. `#3B82F6` or `#3B82F680`). */
export const HexColorSchema = z
  .string()
  .regex(/^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, 'Expected 6- or 8-digit hex color');

/** Lowercase kebab-case slug identifier. */
export const SlugSchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Expected lowercase kebab-case slug');

/** Shared sync metadata with soft-delete tombstone for Phase 2 E2EE delta sync. */
export const SyncMetadataSchema = z.object({
  id: UuidSchema,
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
  deletedAt: IsoTimestampSchema.nullable().default(null),
});

export type Uuid = z.infer<typeof UuidSchema>;
export type IsoTimestamp = z.infer<typeof IsoTimestampSchema>;
export type HexColor = z.infer<typeof HexColorSchema>;
export type Slug = z.infer<typeof SlugSchema>;
export type SyncMetadata = z.infer<typeof SyncMetadataSchema>;
