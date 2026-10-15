import { randomBytes } from 'node:crypto';
import sharp, { type Metadata } from 'sharp';
import { Media, Settings, MenuItem, HomeContent, Testimonial, ServiceOffering } from '../models/index.js';
import type { Types } from 'mongoose';
import { ApiError, notFound } from '../lib/ApiError.js';
import { op } from '../models/_shared.js';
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

export async function processUpload(storage: StorageService, file: Buffer, alt: string, uploadedBy: Types.ObjectId) {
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

    return await Media.create({
      storageKey, url: storage.publicUrl(storageKey), mimeType: 'image/webp', sizeBytes: main.data.length,
      width: main.info.width, height: main.info.height, blurDataUrl: `data:image/webp;base64,${blur.toString('base64')}`,
      alt, variants, uploadedBy,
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

export async function mediaUsage(id: Types.ObjectId | string): Promise<string[]> {
  const [dish, settings, home, testimonial, service] = await Promise.all([
    MenuItem.exists({ imageIds: id }), Settings.exists({ $or: [{ logoMediaId: id }, { 'seo.ogImageMediaId': id }] }),
    HomeContent.exists({ $or: [{ 'hero.imageMediaId': id }, { 'cateringBanner.imageMediaId': id }] }),
    Testimonial.exists({ avatarMediaId: id }), ServiceOffering.exists({ imageMediaId: id }),
  ]);
  return [dish && 'dish', settings && 'settings', home && 'home content', testimonial && 'testimonial', service && 'service'].filter(Boolean) as string[];
}

export async function deleteMedia(storage: StorageService, id: string) {
  const m = await Media.findById(id);
  if (!m) throw notFound('Media');
  const used = await mediaUsage(m._id);
  if (used.length) throw ApiError.of('MEDIA_IN_USE', `Media is in use by: ${used.join(', ')}`, { usedBy: used });
  await m.deleteOne();
  await Promise.allSettled(mediaKeys(m).map((k) => storage.delete(k)));
  return m;
}

export const mediaExistsAll = async (ids: string[]): Promise<boolean> => ids.length === 0 || (await Media.countDocuments({ _id: op({ $in: ids }) })) === new Set(ids).size;
