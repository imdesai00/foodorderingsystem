import { asc, inArray, sql } from 'drizzle-orm';
import { dto, type IMAGE_FORMATS } from '@gl/shared';
import { db, type DbOrTx } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { type D, id, iso } from './common.js';

export type MediaRow = typeof t.media.$inferSelect;
export interface MediaVariant { format: (typeof IMAGE_FORMATS)[number]; width: number; url: string }
export type MediaWithVariants = MediaRow & { variants: MediaVariant[] };

export const mediaRef = (m: MediaWithVariants): D<typeof dto.MediaRef> => ({
  id: m.id, url: m.url, alt: m.alt, width: m.width, height: m.height, blurDataUrl: m.blurDataUrl,
  variants: m.variants.map((v) => ({ format: v.format, width: v.width, url: v.url })),
});
export const mediaDto = (m: MediaWithVariants): D<typeof dto.MediaDto> => ({ ...mediaRef(m), mimeType: m.mimeType, sizeBytes: m.sizeBytes, uploadedBy: id(m.uploadedBy), createdAt: iso(m.createdAt) });

/** Media rows with their variants (smallest first, avif before webp), in the order of `rows`. */
export async function withVariants(rows: MediaRow[], dbx: DbOrTx = db): Promise<MediaWithVariants[]> {
  if (!rows.length) return [];
  const vs = await dbx.select().from(t.mediaVariants).where(inArray(t.mediaVariants.mediaId, rows.map((r) => r.id))).orderBy(asc(t.mediaVariants.width), sql`${t.mediaVariants.format}::text`);
  const by = new Map<string, MediaVariant[]>();
  for (const v of vs) (by.get(v.mediaId) ?? by.set(v.mediaId, []).get(v.mediaId)!).push({ format: v.format, width: v.width, url: v.url });
  return rows.map((r) => ({ ...r, variants: by.get(r.id) ?? [] }));
}

export async function loadMedia(ids: (string | undefined | null)[], dbx: DbOrTx = db): Promise<Map<string, D<typeof dto.MediaRef>>> {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  if (!wanted.length) return new Map();
  const rows = await withVariants(await dbx.select().from(t.media).where(inArray(t.media.id, wanted)), dbx);
  return new Map(rows.map((m) => [m.id, mediaRef(m)]));
}
