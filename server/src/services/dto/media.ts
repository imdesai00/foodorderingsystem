// PORT: rewrite this file for PostgreSQL (see docs/DATABASE.md). Old Mongoose version below.
import { dto } from '@gl/shared';
import { type D, id, iso, opt } from './common.js';
// ---------------- media ----------------
export const mediaRef = (m: Doc<MediaAttrs>): D<typeof dto.MediaRef> => ({
  id: id(m._id), url: m.url, alt: m.alt ?? '', width: m.width, height: m.height, blurDataUrl: m.blurDataUrl ?? '',
  variants: m.variants.map((v) => ({ format: v.format, width: v.width, url: v.url })),
});
export const mediaDto = (m: Doc<MediaAttrs>): D<typeof dto.MediaDto> => ({ ...mediaRef(m), mimeType: m.mimeType, sizeBytes: m.sizeBytes, uploadedBy: id(m.uploadedBy), createdAt: iso(m.createdAt) });

export async function loadMedia(ids: (Types.ObjectId | string | undefined | null)[]): Promise<Map<string, D<typeof dto.MediaRef>>> {
  const wanted = [...new Set(ids.filter(Boolean).map(String))];
  if (!wanted.length) return new Map();
  const docs = await Media.find({ _id: op({ $in: wanted }) });
  return new Map(docs.map((m) => [id(m._id), mediaRef(m)]));
}

