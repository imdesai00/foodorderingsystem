import { randomBytes } from 'node:crypto';
import { count, desc, eq, inArray, or, sql } from 'drizzle-orm';
import sharp, { type Metadata } from 'sharp';
import { db, type DbOrTx } from '../db/client.js';
import * as t from '../db/schema.js';
import { containsLike } from '../db/search.js';
import { ApiError, notFound } from '../lib/ApiError.js';
import { pageOf, type Page } from '../lib/pagination.js';
import { sanitizeText } from '../lib/sanitize.js';
import { LIMITS } from '@gl/shared';
import { isFkViolation } from './catalog.js';
import { withVariants, type MediaWithVariants } from './dto/media.js';
import type { StorageService } from './storage.js';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;
const VARIANT_WIDTHS = [400, 800, 1600];
const MAIN_WIDTH = 2000;

/** Magic-byte check. The declared Content-Type is never trusted. */
export function sniffImage(buf: Buffer): 'jpeg' | 'png' | 'webp' | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

export async function processUpload(storage: StorageService, file: Buffer, alt: string, uploadedBy: string): Promise<MediaWithVariants> {
  if (!sniffImage(file)) throw ApiError.of('UPLOAD_INVALID', 'File is not a jpeg, png or webp image');
  let meta: Metadata;
  try {
    meta = await sharp(file, { limitInputPixels: MAX_PIXELS }).metadata();
  } catch {
    throw ApiError.of('UPLOAD_INVALID', 'Image could not be read');
  }
  if (!meta.width || !meta.height) throw ApiError.of('UPLOAD_INVALID', 'Image has no dimensions');

  const base = randomBytes(16).toString('hex');
  const written: string[] = [];
  try {
    // rotate() applies EXIF orientation; sharp drops metadata (GPS etc.) from output by default.
    const pipeline = () => sharp(file, { limitInputPixels: MAX_PIXELS }).rotate();
    const main = await pipeline().resize({ width: MAIN_WIDTH, withoutEnlargement: true }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
    const storageKey = `${base}.webp`;
    await storage.put(storageKey, main.data, 'image/webp');
    written.push(storageKey);

    const variants: { format: 'avif' | 'webp'; width: number; url: string }[] = [];
    const widths = [...new Set([...VARIANT_WIDTHS.filter((w) => w < main.info.width), main.info.width])];
    for (const width of widths) {
      for (const format of ['avif', 'webp'] as const) {
        if (format === 'webp' && width === main.info.width) { variants.push({ format, width, url: storage.publicUrl(storageKey) }); continue; }
        const buf = await pipeline().resize({ width, withoutEnlargement: true })[format]({ quality: format === 'avif' ? 55 : 80 }).toBuffer();
        const key = `${base}-${width}.${format === 'avif' ? 'avif' : 'webp'}`;
        await storage.put(key, buf, `image/${format}`);
        written.push(key);
        variants.push({ format, width, url: storage.publicUrl(key) });
      }
    }
    const blur = await pipeline().resize({ width: 16 }).webp({ quality: 40 }).toBuffer();

    // The row and its variants commit together or not at all.
    return await db.transaction(async (tx) => {
      const [row] = await tx.insert(t.media).values({
        storageKey, url: storage.publicUrl(storageKey), mimeType: 'image/webp', sizeBytes: main.data.length,
        width: main.info.width, height: main.info.height, blurDataUrl: `data:image/webp;base64,${blur.toString('base64')}`,
        alt: sanitizeText(alt, LIMITS.shortText), uploadedBy,
      }).returning();
      await tx.insert(t.mediaVariants).values(variants.map((v) => ({ mediaId: row!.id, ...v })));
      return { ...row!, variants };
    });
  } catch (err) {
    await Promise.allSettled(written.map((k) => storage.delete(k)));
    throw err;
  }
}

/** All object keys belonging to a Media row (main + variants), derived from the variant URLs. */
export function mediaKeys(m: { storageKey: string; variants: { url: string }[] }): string[] {
  return [...new Set([m.storageKey, ...m.variants.map((v) => v.url.split('/').pop()!)])];
}

/** Human-readable names of everything that still references the media (the RESTRICT foreign keys are what actually protect it). */
export async function mediaUsage(id: string, dbx: DbOrTx = db): Promise<string[]> {
  const has = async (q: PromiseLike<unknown[]>) => (await q).length > 0;
  // Sequential: `dbx` may be a transaction, which owns a single connection.
  const dish = await has(dbx.select({ one: sql`1` }).from(t.menuItemImages).where(eq(t.menuItemImages.mediaId, id)).limit(1));
  const settings = await has(dbx.select({ one: sql`1` }).from(t.settings).where(or(eq(t.settings.logoMediaId, id), eq(t.settings.seoOgImageMediaId, id))).limit(1));
  const home = await has(dbx.select({ one: sql`1` }).from(t.homeContent).where(or(eq(t.homeContent.heroImageMediaId, id), eq(t.homeContent.cateringImageMediaId, id))).limit(1));
  const testimonial = await has(dbx.select({ one: sql`1` }).from(t.testimonials).where(eq(t.testimonials.avatarMediaId, id)).limit(1));
  const service = await has(dbx.select({ one: sql`1` }).from(t.services).where(eq(t.services.imageMediaId, id)).limit(1));
  return [dish && 'dish', settings && 'settings', home && 'home content', testimonial && 'testimonial', service && 'service'].filter(Boolean) as string[];
}

export async function getMedia(id: string, dbx: DbOrTx = db): Promise<MediaWithVariants> {
  const [row] = await dbx.select().from(t.media).where(eq(t.media.id, id));
  if (!row) throw notFound('Media');
  return (await withVariants([row], dbx))[0]!;
}

export async function listMedia(q: { q?: string; page: number; limit: number }): Promise<Page<MediaWithVariants>> {
  const where = q.q ? containsLike(sql`lower(${t.media.alt})`, q.q) : undefined;
  const [rows, [total]] = await Promise.all([
    db.select().from(t.media).where(where).orderBy(desc(t.media.createdAt), desc(t.media.id)).limit(q.limit).offset((q.page - 1) * q.limit),
    db.select({ n: count() }).from(t.media).where(where),
  ]);
  return pageOf(await withVariants(rows), total!.n, q.page, q.limit);
}

export async function updateMediaAlt(id: string, alt: string): Promise<{ before: string; after: MediaWithVariants }> {
  const before = await getMedia(id);
  const [row] = await db.update(t.media).set({ alt: sanitizeText(alt, LIMITS.shortText) }).where(eq(t.media.id, id)).returning();
  if (!row) throw notFound('Media');
  return { before: before.alt, after: { ...row, variants: before.variants } };
}

export async function deleteMedia(storage: StorageService, id: string): Promise<MediaWithVariants> {
  const m = await getMedia(id);
  for (let attempt = 0; ; attempt++) {
    try {
      const gone = await db.delete(t.media).where(eq(t.media.id, id)).returning({ id: t.media.id });
      if (!gone.length) throw notFound('Media');
      break;
    } catch (e) {
      if (!isFkViolation(e)) throw e;
      const used = await mediaUsage(id);
      // Empty means the reference vanished between the failed delete and this lookup: try once more.
      if (used.length || attempt >= 1) throw ApiError.of('MEDIA_IN_USE', `Media is in use by: ${used.join(', ') || 'another record'}`, { usedBy: used });
    }
  }
  await Promise.allSettled(mediaKeys(m).map((k) => storage.delete(k)));
  return m;
}

export async function mediaExistsAll(ids: string[], dbx: DbOrTx = db): Promise<boolean> {
  const unique = [...new Set(ids)];
  if (!unique.length) return true;
  const [r] = await dbx.select({ n: count() }).from(t.media).where(inArray(t.media.id, unique));
  return r!.n === unique.length;
}
