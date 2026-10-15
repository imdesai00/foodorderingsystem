import { Schema, model } from 'mongoose';
import { IMAGE_FORMATS, LIMITS } from '@gl/shared';
import { baseOptions, intField, objectIdRef } from './_shared.js';
import { text } from '../lib/sanitize.js';
import type { MediaAttrs } from './types.js';
export type { MediaAttrs };

const variantSchema = new Schema(
  {
    format: { type: String, enum: [...IMAGE_FORMATS], required: true },
    width: intField({ required: true, min: 1 }),
    url: { type: String, required: true, maxlength: LIMITS.url },
  },
  { _id: false },
);

const mediaSchema = new Schema<MediaAttrs>(
  {
    storageKey: { type: String, required: true, maxlength: 300 },
    url: { type: String, required: true, maxlength: LIMITS.url },
    mimeType: { type: String, required: true, enum: ['image/jpeg', 'image/png', 'image/webp', 'image/avif'] },
    sizeBytes: intField({ required: true, min: 1, max: 5 * 1024 * 1024 }),
    width: intField({ required: true, min: 1 }),
    height: intField({ required: true, min: 1 }),
    // tiny base64 data URL (<= ~2 KB) used as a blur-up placeholder
    blurDataUrl: { type: String, default: '', maxlength: 4000 },
    alt: { type: String, default: '', trim: true, maxlength: LIMITS.shortText, set: text(LIMITS.shortText) },
    variants: { type: [variantSchema], default: [] },
    uploadedBy: objectIdRef('User', true),
  },
  baseOptions(),
);
mediaSchema.index({ storageKey: 1 }, { unique: true });
mediaSchema.index({ createdAt: -1 });

export const Media = model('Media', mediaSchema);
