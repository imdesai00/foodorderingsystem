import { Schema, model } from 'mongoose';
import { LIMITS, TAG_KINDS } from '@gl/shared';
import { baseOptions, slugField } from './_shared.js';
import { text } from '../lib/sanitize.js';
import type { TagAttrs } from './types.js';
export type { TagAttrs };

const tagSchema = new Schema<TagAttrs>(
  {
    name: { type: String, required: true, trim: true, maxlength: LIMITS.label, set: text(LIMITS.label) },
    slug: slugField,
    kind: { type: String, enum: [...TAG_KINDS], required: true, default: 'general' },
  },
  baseOptions(),
);
tagSchema.index({ kind: 1, slug: 1 }, { unique: true });

export const Tag = model('Tag', tagSchema);
