import type { z } from 'zod';
import type { req } from '@gl/shared';
import { Category, MenuItem, Tag } from '../models/index.js';
import type { MenuItemDoc } from '../models/index.js';
import { op } from '../models/_shared.js';
import { ApiError, notFound } from '../lib/ApiError.js';
import { escapeRegex, slugify, uniqueSlug } from '../lib/text.js';
import { pageOf } from '../lib/pagination.js';
import { menuItemDtos } from './dto.js';
import { mediaExistsAll } from './media.js';

/** The few Mongoose model methods the ordering helpers need (typed structurally; the model union has incompatible overloads). */
export interface SortableModel {
  countDocuments(filter: object): Promise<number>;
  bulkWrite(ops: object[]): Promise<unknown>;
  findOne(filter: object): { sort(s: object): { select(f: string): Promise<{ sortOrder: number } | null> } };
}
export const sortable = (m: unknown): SortableModel => m as SortableModel;

/** Persists a drag-and-drop order. Ids must all exist; spacing of 10 leaves room for later inserts. */
export async function reorder(model: SortableModel, ids: string[], scope: Record<string, unknown> = {}): Promise<void> {
  const unique = [...new Set(ids)];
  const found = await model.countDocuments({ _id: op({ $in: unique }), ...scope });
  if (found !== unique.length) throw ApiError.of('BAD_REQUEST', 'Some ids do not exist');
  await model.bulkWrite(unique.map((id, i) => ({ updateOne: { filter: { _id: id }, update: { $set: { sortOrder: i * 10 } } } })));
}

export async function nextSort(model: SortableModel, scope: Record<string, unknown> = {}): Promise<number> {
  const last = await model.findOne(scope).sort({ sortOrder: -1 }).select('sortOrder');
  return (last?.sortOrder ?? -10) + 10;
}

// ---------------- menu ----------------
type DishInput = z.infer<typeof req.MenuCreateBody>;

async function assertRefs(b: Partial<DishInput>): Promise<void> {
  if (b.imageIds && !(await mediaExistsAll(b.imageIds))) throw ApiError.of('VALIDATION_ERROR', 'Some images do not exist', [{ path: ['imageIds'], message: 'unknown media id' }]);
}

export async function listMenu(q: z.infer<typeof req.AdminMenuQuery>, currency: string) {
  const filter: Record<string, unknown> = { deletedAt: q.deleted === 'true' ? op({ $ne: null }) : null };
  if (q.category) filter.categoryId = q.category;
  if (q.available) filter.available = q.available === 'true';
  if (q.q) filter.name = op({ $regex: escapeRegex(q.q), $options: 'i' });
  const sort: Record<string, 1 | -1> = q.sort === 'name' ? { name: 1 } : q.sort === '-createdAt' ? { createdAt: -1 } : { categoryId: 1, sortOrder: 1, _id: 1 };
  const [docs, total] = await Promise.all([MenuItem.find(filter).sort(sort).skip((q.page - 1) * q.limit).limit(q.limit), MenuItem.countDocuments(filter)]);
  return pageOf(await menuItemDtos(docs, currency), total, q.page, q.limit);
}

export async function createDish(b: DishInput): Promise<MenuItemDoc> {
  await assertRefs(b);
  const slug = b.slug ?? (await uniqueSlug(slugify(b.name), (s) => MenuItem.exists({ slug: s, deletedAt: null }).then(Boolean)));
  if (b.slug && (await MenuItem.exists({ slug, deletedAt: null }))) throw ApiError.of('CONFLICT', 'A dish with that slug already exists');
  return MenuItem.create({ ...b, slug, sortOrder: await nextSort(sortable(MenuItem), { categoryId: b.categoryId, deletedAt: null }) });
}

export async function updateDish(id: string, b: z.infer<typeof req.MenuPatchBody>): Promise<{ before: MenuItemDoc; after: MenuItemDoc }> {
  const dish = await MenuItem.findOne({ _id: id, deletedAt: null });
  if (!dish) throw notFound('Dish');
  await assertRefs(b as Partial<DishInput>);
  const before = dish.toObject() as unknown as MenuItemDoc;
  if (b.slug && b.slug !== dish.slug && (await MenuItem.exists({ slug: b.slug, deletedAt: null, _id: op({ $ne: dish._id }) }))) throw ApiError.of('CONFLICT', 'A dish with that slug already exists');
  // null means "clear it": Mongoose unsets a path set to undefined.
  const { compareAtPriceCents, badge, servesMin, servesMax, ...rest } = b;
  dish.set(rest);
  if (compareAtPriceCents !== undefined) dish.compareAtPriceCents = compareAtPriceCents ?? undefined;
  if (badge !== undefined) dish.badge = badge ?? undefined;
  if (servesMin !== undefined) dish.servesMin = servesMin ?? undefined;
  if (servesMax !== undefined) dish.servesMax = servesMax ?? undefined;
  await dish.save();
  return { before, after: dish };
}

export async function softDeleteDish(id: string): Promise<MenuItemDoc> {
  const dish = await MenuItem.findOneAndUpdate({ _id: id, deletedAt: null }, { $set: { deletedAt: new Date() } }, { new: true });
  if (!dish) throw notFound('Dish');
  return dish;
}

export async function restoreDish(id: string): Promise<MenuItemDoc> {
  const dish = await MenuItem.findOne({ _id: id, deletedAt: op({ $ne: null }) });
  if (!dish) throw notFound('Dish');
  if (await MenuItem.exists({ slug: dish.slug, deletedAt: null })) throw ApiError.of('CONFLICT', 'Another dish now uses this slug; rename it before restoring');
  if (!(await Category.exists({ _id: dish.categoryId, deletedAt: null }))) throw ApiError.of('CONFLICT', 'The dish category was deleted; restore or change it first');
  dish.deletedAt = null;
  await dish.save();
  return dish;
}

export async function setFlag(id: string, flag: 'available' | 'featured', value: boolean): Promise<MenuItemDoc> {
  const dish = await MenuItem.findOneAndUpdate({ _id: id, deletedAt: null }, { $set: { [flag]: value } }, { new: true });
  if (!dish) throw notFound('Dish');
  return dish;
}

// ---------------- categories ----------------
export async function categoriesWithCounts() {
  const cats = await Category.find({ deletedAt: null }).sort({ sortOrder: 1, name: 1 });
  const counts = await MenuItem.aggregate<{ _id: unknown; n: number }>([{ $match: { deletedAt: null } }, { $group: { _id: '$categoryId', n: { $sum: 1 } } }]);
  const byId = new Map(counts.map((c) => [String(c._id), c.n]));
  return cats.map((c) => ({ cat: c, count: byId.get(String(c._id)) ?? 0 }));
}

export async function createCategory(b: z.infer<typeof req.CategoryBody>) {
  const slug = b.slug ?? (await uniqueSlug(slugify(b.name), (s) => Category.exists({ slug: s, deletedAt: null }).then(Boolean)));
  if (b.slug && (await Category.exists({ slug, deletedAt: null }))) throw ApiError.of('CONFLICT', 'A category with that slug already exists');
  return Category.create({ ...b, slug, sortOrder: await nextSort(sortable(Category), { deletedAt: null }) });
}
export async function updateCategory(id: string, b: z.infer<typeof req.CategoryPatchBody>) {
  const c = await Category.findOne({ _id: id, deletedAt: null });
  if (!c) throw notFound('Category');
  const before = c.toObject();
  if (b.slug && b.slug !== c.slug && (await Category.exists({ slug: b.slug, deletedAt: null, _id: op({ $ne: c._id }) }))) throw ApiError.of('CONFLICT', 'A category with that slug already exists');
  c.set(b);
  await c.save();
  return { before, after: c };
}
export async function deleteCategory(id: string) {
  const c = await Category.findOne({ _id: id, deletedAt: null });
  if (!c) throw notFound('Category');
  const n = await MenuItem.countDocuments({ categoryId: c._id, deletedAt: null });
  if (n) throw ApiError.of('CATEGORY_IN_USE', `${n} dish${n === 1 ? '' : 'es'} still use this category`, { dishCount: n });
  c.deletedAt = new Date();
  await c.save();
  return c;
}

// ---------------- tags ----------------
export async function createTag(b: z.infer<typeof req.TagBody>) {
  const slug = b.slug ?? slugify(b.name);
  if (await Tag.exists({ kind: b.kind, slug })) throw ApiError.of('CONFLICT', 'A tag with that name already exists');
  return Tag.create({ ...b, slug });
}
export async function updateTag(id: string, b: z.infer<typeof req.TagPatchBody>) {
  const t = await Tag.findById(id);
  if (!t) throw notFound('Tag');
  const before = t.toObject();
  if (b.kind && b.kind !== t.kind && (await MenuItem.exists({ $or: [{ tagIds: t._id }, { allergenIds: t._id }] }))) {
    throw ApiError.of('CONFLICT', 'This tag is used by dishes; its kind cannot change');
  }
  const kind = b.kind ?? t.kind;
  const slug = b.slug ?? (b.name ? slugify(b.name) : t.slug);
  if ((slug !== t.slug || kind !== t.kind) && (await Tag.exists({ kind, slug, _id: op({ $ne: t._id }) }))) throw ApiError.of('CONFLICT', 'A tag with that name already exists');
  t.set({ ...b, slug });
  await t.save();
  return { before, after: t };
}
export async function deleteTag(id: string) {
  const t = await Tag.findByIdAndDelete(id);
  if (!t) throw notFound('Tag');
  await MenuItem.updateMany({ $or: [{ tagIds: t._id }, { allergenIds: t._id }] }, { $pull: { tagIds: t._id, allergenIds: t._id } });
  return t;
}
