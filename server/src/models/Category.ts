import { Schema, model } from 'mongoose';
import { LIMITS } from '@gl/shared';
import { baseOptions, deletedAtField, intField, NOT_DELETED, NOT_DELETED_INDEX, slugField } from './_shared.js';
import { text } from '../lib/sanitize.js';
import type { CategoryAttrs } from './types.js';
export type { CategoryAttrs };

const categorySchema = new Schema<CategoryAttrs>(
  {
    name: { type: String, required: true, trim: true, maxlength: LIMITS.name, set: text(LIMITS.name) },
    slug: slugField,
    description: { type: String, trim: true, maxlength: LIMITS.description, set: text(LIMITS.description) },
    sortOrder: intField({ default: 0 }),
    isActive: { type: Boolean, default: true },
    deletedAt: deletedAtField,
  },
  baseOptions(),
);

// Slug is unique only among non-deleted categories so a deleted slug can be reused.
categorySchema.index({ slug: 1 }, { unique: true, partialFilterExpression: NOT_DELETED_INDEX });
categorySchema.index({ deletedAt: 1, isActive: 1, sortOrder: 1 });

export const Category = model('Category', categorySchema);
