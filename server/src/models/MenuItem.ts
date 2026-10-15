import { Schema, model, type HydratedDocument } from 'mongoose';
import { LIMITS } from '@gl/shared';
import { baseOptions, deletedAtField, intField, moneyField, NOT_DELETED, op, NOT_DELETED_INDEX, objectIdRef, slugField } from './_shared.js';
import { text } from '../lib/sanitize.js';
import { Category } from './Category.js';
import { Tag } from './Tag.js';
import type { MenuItemAttrs } from './types.js';
export type { MenuItemAttrs };

const menuItemSchema = new Schema<MenuItemAttrs>(
  {
    slug: slugField,
    name: { type: String, required: true, trim: true, maxlength: LIMITS.name, set: text(LIMITS.name) },
    description: { type: String, default: '', trim: true, maxlength: LIMITS.description, set: text(LIMITS.description) },
    priceCents: moneyField(),
    compareAtPriceCents: moneyField(false),
    categoryId: objectIdRef('Category', true),
    tagIds: { type: [Schema.Types.ObjectId], ref: 'Tag', default: [] },
    allergenIds: { type: [Schema.Types.ObjectId], ref: 'Tag', default: [] },
    ingredients: {
      type: [{ type: String, trim: true, maxlength: LIMITS.label, set: text(LIMITS.label) }],
      default: [],
      validate: { validator: (a: string[]) => a.length <= LIMITS.maxIngredients, message: `at most ${LIMITS.maxIngredients} ingredients` },
    },
    // First entry is the primary image.
    imageIds: {
      type: [Schema.Types.ObjectId],
      ref: 'Media',
      default: [],
      validate: { validator: (a: unknown[]) => a.length <= LIMITS.maxImagesPerDish, message: `at most ${LIMITS.maxImagesPerDish} images` },
    },
    badge: { type: String, trim: true, maxlength: 30, set: text(30) },
    servesMin: intField({ min: 1, max: 100 }),
    servesMax: intField({ min: 1, max: 100 }),
    available: { type: Boolean, default: true },
    featured: { type: Boolean, default: false },
    sortOrder: intField({ default: 0 }),
    // Denormalized; incremented once when an order containing the dish becomes `completed`.
    orderCount: intField({ default: 0, min: 0 }),
    deletedAt: deletedAtField,
  },
  baseOptions(),
);

menuItemSchema.index({ slug: 1 }, { unique: true, partialFilterExpression: NOT_DELETED_INDEX });
menuItemSchema.index({ categoryId: 1, sortOrder: 1 });
menuItemSchema.index({ available: 1, deletedAt: 1 });
menuItemSchema.index({ featured: 1, deletedAt: 1, sortOrder: 1 });
menuItemSchema.index({ name: 'text', description: 'text' });

export type MenuItemDoc = HydratedDocument<MenuItemAttrs>;

menuItemSchema.pre('validate', async function (this: MenuItemDoc) {
  if (this.compareAtPriceCents != null && this.compareAtPriceCents <= this.priceCents) {
    this.invalidate('compareAtPriceCents', 'compareAtPriceCents must be greater than priceCents');
  }
  if (this.servesMin != null && this.servesMax != null && this.servesMax < this.servesMin) {
    this.invalidate('servesMax', 'servesMax must be >= servesMin');
  }
  const ids = [...this.tagIds, ...this.allergenIds].map(String);
  if (new Set(ids).size !== ids.length) this.invalidate('tagIds', 'a tag may appear only once across tagIds and allergenIds');

  if (this.isNew || this.isModified('categoryId')) {
    const cat = await Category.exists({ _id: this.categoryId, ...NOT_DELETED });
    if (!cat) this.invalidate('categoryId', 'category does not exist or was deleted');
  }
  if (this.isNew || this.isModified('allergenIds')) {
    const n = await Tag.countDocuments({ _id: op({ $in: this.allergenIds }), kind: 'allergen' });
    if (n !== this.allergenIds.length) this.invalidate('allergenIds', 'allergenIds must reference tags of kind "allergen"');
  }
  if (this.isNew || this.isModified('tagIds')) {
    const n = await Tag.countDocuments({ _id: op({ $in: this.tagIds }), kind: op({ $ne: 'allergen' }) });
    if (n !== this.tagIds.length) this.invalidate('tagIds', 'tagIds must reference non-allergen tags');
  }
});

export const MenuItem = model('MenuItem', menuItemSchema);

/**
 * Text search. `sanitizeFilter` rejects `$text` unless its value is trusted. `term` is only ever used as the `$search`
 * string (callers pass a Zod-validated string), never as an operator object.
 */
export const searchMenuText = (term: string) => MenuItem.find({ $text: op({ $search: String(term) }), ...NOT_DELETED });
