import { and, asc, count, desc, eq, exists, getTableColumns, inArray, isNotNull, isNull, ne, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { z } from 'zod';
import { LIMITS, type req } from '@gl/shared';
import { db, type DbOrTx, type Tx } from '../db/client.js';
import * as t from '../db/schema.js';
import { containsLike } from '../db/search.js';
import { ApiError, notFound } from '../lib/ApiError.js';
import { pageOf, type Page } from '../lib/pagination.js';
import { sanitizeText } from '../lib/sanitize.js';
import { slugify, uniqueSlug } from '../lib/text.js';
import { dishColumns, type CategoryRow, type DishRow, type TagRow } from './dto/catalog.js';
import { mediaExistsAll } from './media.js';

// ---------------- shared helpers (also used by content.ts and media.ts) ----------------
/** The pg error behind a rejected statement (drizzle wraps it in `cause`). */
export const pgErr = (e: unknown): { code?: string; constraint?: string } => {
  const c = (e as { cause?: unknown } | null)?.cause;
  return (c && typeof c === 'object' ? c : (e ?? {})) as { code?: string; constraint?: string };
};
export const isUnique = (e: unknown, constraint: string): boolean => { const p = pgErr(e); return p.code === '23505' && p.constraint === constraint; };
export const isFkViolation = (e: unknown): boolean => ['23503', '23001'].includes(pgErr(e).code ?? '');

/** Plain-JSON copy for audit snapshots (dates become ISO strings). */
export const plain = (v: unknown): unknown => JSON.parse(JSON.stringify(v));

export interface Issue { path: string[]; message: string }
export const validationFailed = (issues: Issue[]): ApiError => ApiError.of('VALIDATION_ERROR', 'Validation failed', issues);

/** Text field cleaning that mirrors the old model setters (tags stripped, trimmed, capped); required fields must survive it. */
export const clean = (v: string, max: number): string => sanitizeText(v, max);
export function cleanRequired(path: string, v: string, max: number): string {
  const s = sanitizeText(v, max);
  if (!s) throw validationFailed([{ path: [path], message: `${path} is required` }]);
  return s;
}

/** Serialises writers of one logical key for the rest of the transaction. */
export const lockKey = (tx: DbOrTx, key: string): Promise<unknown> => tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);

// ---------------- ordering ----------------
type SortKind = 'menu_items' | 'categories' | 'testimonials' | 'faqs' | 'services';
const SORTABLE: Record<SortKind, { table: PgTable; id: AnyPgColumn; deletedAt?: AnyPgColumn }> = {
  menu_items: { table: t.menuItems, id: t.menuItems.id, deletedAt: t.menuItems.deletedAt },
  categories: { table: t.categories, id: t.categories.id, deletedAt: t.categories.deletedAt },
  testimonials: { table: t.testimonials, id: t.testimonials.id },
  faqs: { table: t.faqs, id: t.faqs.id },
  services: { table: t.services, id: t.services.id },
};
/** Creates and reorders of one list take this lock, so sort orders never collide. */
export const lockSort = (tx: DbOrTx, kind: SortKind): Promise<unknown> => lockKey(tx, `sort:${kind}`);

/** Persists a drag-and-drop order in one UPDATE. Ids must all exist; spacing of 10 leaves room for later inserts. */
export async function reorder(kind: SortKind, ids: string[]): Promise<void> {
  const unique = [...new Set(ids)];
  const cfg = SORTABLE[kind];
  await db.transaction(async (tx) => {
    await lockSort(tx, kind);
    const where = cfg.deletedAt ? and(inArray(cfg.id, unique), isNull(cfg.deletedAt)) : inArray(cfg.id, unique);
    const [found] = await tx.select({ n: count() }).from(cfg.table).where(where);
    if (found!.n !== unique.length) throw ApiError.of('BAD_REQUEST', 'Some ids do not exist');
    const values = sql.join(unique.map((id, i) => sql`(${id}::uuid, ${i * 10}::int)`), sql`, `);
    await tx.execute(sql`update ${cfg.table} as x set sort_order = v.pos from (values ${values}) as v(id, pos) where x.id = v.id`);
  });
}

async function nextSort(tx: DbOrTx, table: PgTable, col: AnyPgColumn, where?: SQL): Promise<number> {
  const [r] = await tx.select({ m: sql<number | null>`max(${col})` }).from(table).where(where);
  return (r?.m ?? -10) + 10;
}
export const nextSortOrder = (tx: DbOrTx, kind: 'testimonials' | 'faqs' | 'services'): Promise<number> => {
  const table = { testimonials: t.testimonials, faqs: t.faqs, services: t.services }[kind];
  return nextSort(tx, table, table.sortOrder);
};

// ---------------- menu ----------------
type DishInput = z.infer<typeof req.MenuCreateBody>;
type DishPatch = z.infer<typeof req.MenuPatchBody>;
/** A dish row plus the ids of its tags, allergens and images (images in display order). */
export type DishFull = DishRow & { tagIds: string[]; allergenIds: string[]; imageIds: string[] };

export async function loadDish(dbx: DbOrTx, id: string): Promise<DishFull | undefined> {
  const [row] = await dbx.select(dishColumns).from(t.menuItems).where(eq(t.menuItems.id, id));
  if (!row) return undefined;
  // Sequential: `dbx` may be a transaction, which owns a single connection.
  const tagRows = await dbx.select({ id: t.tags.id, kind: t.tags.kind }).from(t.menuItemTags).innerJoin(t.tags, eq(t.tags.id, t.menuItemTags.tagId)).where(eq(t.menuItemTags.menuItemId, id)).orderBy(asc(t.tags.name), asc(t.tags.id));
  const imageRows = await dbx.select({ mediaId: t.menuItemImages.mediaId }).from(t.menuItemImages).where(eq(t.menuItemImages.menuItemId, id)).orderBy(asc(t.menuItemImages.position));
  return { ...row, tagIds: tagRows.filter((x) => x.kind !== 'allergen').map((x) => x.id), allergenIds: tagRows.filter((x) => x.kind === 'allergen').map((x) => x.id), imageIds: imageRows.map((x) => x.mediaId) };
}

export async function getDish(id: string): Promise<DishRow> {
  const [row] = await db.select(dishColumns).from(t.menuItems).where(eq(t.menuItems.id, id));
  if (!row) throw notFound('Dish');
  return row;
}

const IMAGES_MISSING = () => ApiError.of('VALIDATION_ERROR', 'Some images do not exist', [{ path: ['imageIds'], message: 'unknown media id' }]);

/** The old pre('validate') hook: category must be live, allergenIds must be allergen tags, tagIds must not be, no tag twice, price/serves rules. */
async function validateDish(tx: Tx, next: { priceCents: number; compareAtPriceCents: number | null; servesMin: number | null; servesMax: number | null; tagIds: string[]; allergenIds: string[] },
  check: { categoryId?: string; tags: boolean; allergens: boolean }): Promise<void> {
  const issues: Issue[] = [];
  if (next.compareAtPriceCents != null && next.compareAtPriceCents <= next.priceCents) issues.push({ path: ['compareAtPriceCents'], message: 'compareAtPriceCents must be greater than priceCents' });
  if (next.servesMin != null && next.servesMax != null && next.servesMax < next.servesMin) issues.push({ path: ['servesMax'], message: 'servesMax must be >= servesMin' });
  const all = [...next.tagIds, ...next.allergenIds];
  if (new Set(all).size !== all.length) issues.push({ path: ['tagIds'], message: 'a tag may appear only once across tagIds and allergenIds' });
  if (check.categoryId) {
    // FOR SHARE: a concurrent category delete (which counts dishes under FOR UPDATE) cannot slip between this check and the insert.
    const [c] = await tx.select({ id: t.categories.id }).from(t.categories).where(and(eq(t.categories.id, check.categoryId), isNull(t.categories.deletedAt))).for('share');
    if (!c) issues.push({ path: ['categoryId'], message: 'category does not exist or was deleted' });
  }
  const kinds = async (ids: string[]) => (ids.length ? tx.select({ id: t.tags.id, kind: t.tags.kind }).from(t.tags).where(inArray(t.tags.id, ids)).for('share') : []);
  if (check.allergens) {
    const found = await kinds(next.allergenIds);
    if (found.filter((x) => x.kind === 'allergen').length !== new Set(next.allergenIds).size) issues.push({ path: ['allergenIds'], message: 'allergenIds must reference tags of kind "allergen"' });
  }
  if (check.tags) {
    const found = await kinds(next.tagIds);
    if (found.filter((x) => x.kind !== 'allergen').length !== new Set(next.tagIds).size) issues.push({ path: ['tagIds'], message: 'tagIds must reference non-allergen tags' });
  }
  if (issues.length) throw validationFailed(issues);
}

async function setDishTags(tx: Tx, dishId: string, group: 'allergen' | 'other', ids: string[]): Promise<void> {
  const inGroup = group === 'allergen' ? eq(t.tags.kind, 'allergen') : ne(t.tags.kind, 'allergen');
  await tx.delete(t.menuItemTags).where(and(eq(t.menuItemTags.menuItemId, dishId), inArray(t.menuItemTags.tagId, tx.select({ id: t.tags.id }).from(t.tags).where(inGroup))));
  if (ids.length) await tx.insert(t.menuItemTags).values([...new Set(ids)].map((tagId) => ({ menuItemId: dishId, tagId })));
}
async function setDishImages(tx: Tx, dishId: string, ids: string[]): Promise<void> {
  await tx.delete(t.menuItemImages).where(eq(t.menuItemImages.menuItemId, dishId));
  const unique = [...new Set(ids)];
  if (!unique.length) return;
  try {
    await tx.insert(t.menuItemImages).values(unique.map((mediaId, position) => ({ menuItemId: dishId, position, mediaId })));
  } catch (e) {
    // A media row deleted between our existence check and this insert: the RESTRICT foreign key is the backstop.
    if (isFkViolation(e)) throw IMAGES_MISSING();
    throw e;
  }
}

const cleanIngredients = (a: string[]) => a.map((x) => clean(x, LIMITS.label)).filter(Boolean);

export async function createDish(b: DishInput): Promise<DishFull> {
  const name = cleanRequired('name', b.name, LIMITS.name);
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.transaction(async (tx) => {
        if (b.imageIds && !(await mediaExistsAll(b.imageIds, tx))) throw IMAGES_MISSING();
        const tagIds = b.tagIds ?? [];
        const allergenIds = b.allergenIds ?? [];
        await validateDish(tx, { priceCents: b.priceCents, compareAtPriceCents: b.compareAtPriceCents ?? null, servesMin: b.servesMin ?? null, servesMax: b.servesMax ?? null, tagIds, allergenIds }, { categoryId: b.categoryId, tags: true, allergens: true });
        await lockSort(tx, 'menu_items');
        const taken = async (slug: string) => (await tx.select({ id: t.menuItems.id }).from(t.menuItems).where(and(eq(t.menuItems.slug, slug), isNull(t.menuItems.deletedAt))).limit(1)).length > 0;
        const slug = b.slug ?? (await uniqueSlug(slugify(name), taken));
        if (b.slug && (await taken(slug))) throw ApiError.of('CONFLICT', 'A dish with that slug already exists');
        const sortOrder = await nextSort(tx, t.menuItems, t.menuItems.sortOrder, and(eq(t.menuItems.categoryId, b.categoryId), isNull(t.menuItems.deletedAt)));
        const badge = b.badge ? clean(b.badge, 30) : null;
        const [row] = await tx.insert(t.menuItems).values({
          slug, name, description: clean(b.description ?? '', LIMITS.description), priceCents: b.priceCents, compareAtPriceCents: b.compareAtPriceCents ?? null, categoryId: b.categoryId,
          ingredients: cleanIngredients(b.ingredients ?? []), badge: badge || null, servesMin: b.servesMin ?? null, servesMax: b.servesMax ?? null,
          available: b.available ?? true, featured: b.featured ?? false, sortOrder,
        }).returning({ id: t.menuItems.id });
        await setDishTags(tx, row!.id, 'other', tagIds);
        await setDishTags(tx, row!.id, 'allergen', allergenIds);
        await setDishImages(tx, row!.id, b.imageIds ?? []);
        return (await loadDish(tx, row!.id))!;
      });
    } catch (e) {
      if (isUnique(e, 'menu_items_slug_live_key')) {
        if (b.slug) throw ApiError.of('CONFLICT', 'A dish with that slug already exists');
        if (attempt < 5) continue;
      }
      throw e;
    }
  }
}

export async function updateDish(id: string, b: DishPatch): Promise<{ before: DishFull; after: DishFull }> {
  try {
    return await db.transaction(async (tx) => {
      const [cur] = await tx.select(dishColumns).from(t.menuItems).where(and(eq(t.menuItems.id, id), isNull(t.menuItems.deletedAt))).for('update');
      if (!cur) throw notFound('Dish');
      if (b.imageIds && !(await mediaExistsAll(b.imageIds, tx))) throw IMAGES_MISSING();
      const before = (await loadDish(tx, id))!;
      if (b.slug && b.slug !== cur.slug) {
        const [dup] = await tx.select({ id: t.menuItems.id }).from(t.menuItems).where(and(eq(t.menuItems.slug, b.slug), isNull(t.menuItems.deletedAt), ne(t.menuItems.id, id))).limit(1);
        if (dup) throw ApiError.of('CONFLICT', 'A dish with that slug already exists');
      }
      const pick = <K extends 'compareAtPriceCents' | 'servesMin' | 'servesMax'>(k: K): number | null => (b[k] !== undefined ? (b[k] ?? null) : cur[k]);
      const tagIds = b.tagIds ?? before.tagIds;
      const allergenIds = b.allergenIds ?? before.allergenIds;
      await validateDish(tx, { priceCents: b.priceCents ?? cur.priceCents, compareAtPriceCents: pick('compareAtPriceCents'), servesMin: pick('servesMin'), servesMax: pick('servesMax'), tagIds, allergenIds },
        { categoryId: b.categoryId && b.categoryId !== cur.categoryId ? b.categoryId : undefined, tags: !!b.tagIds, allergens: !!b.allergenIds });

      const set: Partial<typeof t.menuItems.$inferInsert> = { updatedAt: new Date() };
      if (b.slug !== undefined) set.slug = b.slug;
      if (b.name !== undefined) set.name = cleanRequired('name', b.name, LIMITS.name);
      if (b.description !== undefined) set.description = clean(b.description, LIMITS.description);
      if (b.priceCents !== undefined) set.priceCents = b.priceCents;
      if (b.categoryId !== undefined) set.categoryId = b.categoryId;
      if (b.ingredients !== undefined) set.ingredients = cleanIngredients(b.ingredients);
      if (b.compareAtPriceCents !== undefined) set.compareAtPriceCents = b.compareAtPriceCents;
      if (b.badge !== undefined) set.badge = b.badge ? clean(b.badge, 30) || null : null;
      if (b.servesMin !== undefined) set.servesMin = b.servesMin;
      if (b.servesMax !== undefined) set.servesMax = b.servesMax;
      if (b.available !== undefined) set.available = b.available;
      if (b.featured !== undefined) set.featured = b.featured;
      await tx.update(t.menuItems).set(set).where(eq(t.menuItems.id, id));
      if (b.tagIds) await setDishTags(tx, id, 'other', b.tagIds);
      if (b.allergenIds) await setDishTags(tx, id, 'allergen', b.allergenIds);
      if (b.imageIds) await setDishImages(tx, id, b.imageIds);
      return { before, after: (await loadDish(tx, id))! };
    });
  } catch (e) {
    if (isUnique(e, 'menu_items_slug_live_key')) throw ApiError.of('CONFLICT', 'A dish with that slug already exists');
    throw e;
  }
}

export async function softDeleteDish(id: string): Promise<DishRow> {
  const [row] = await db.update(t.menuItems).set({ deletedAt: new Date() }).where(and(eq(t.menuItems.id, id), isNull(t.menuItems.deletedAt))).returning(dishColumns);
  if (!row) throw notFound('Dish');
  return row;
}

const SLUG_TAKEN = () => ApiError.of('CONFLICT', 'Another dish now uses this slug; rename it before restoring');
export async function restoreDish(id: string): Promise<DishRow> {
  try {
    return await db.transaction(async (tx) => {
      const [dish] = await tx.select(dishColumns).from(t.menuItems).where(and(eq(t.menuItems.id, id), isNotNull(t.menuItems.deletedAt))).for('update');
      if (!dish) throw notFound('Dish');
      const [dup] = await tx.select({ id: t.menuItems.id }).from(t.menuItems).where(and(eq(t.menuItems.slug, dish.slug), isNull(t.menuItems.deletedAt))).limit(1);
      if (dup) throw SLUG_TAKEN();
      const [cat] = await tx.select({ id: t.categories.id }).from(t.categories).where(and(eq(t.categories.id, dish.categoryId), isNull(t.categories.deletedAt))).for('share');
      if (!cat) throw ApiError.of('CONFLICT', 'The dish category was deleted; restore or change it first');
      const [row] = await tx.update(t.menuItems).set({ deletedAt: null }).where(eq(t.menuItems.id, id)).returning(dishColumns);
      return row!;
    });
  } catch (e) {
    if (isUnique(e, 'menu_items_slug_live_key')) throw SLUG_TAKEN();
    throw e;
  }
}

export async function setFlag(id: string, flag: 'available' | 'featured', value: boolean): Promise<DishRow> {
  const [row] = await db.update(t.menuItems).set({ [flag]: value }).where(and(eq(t.menuItems.id, id), isNull(t.menuItems.deletedAt))).returning(dishColumns);
  if (!row) throw notFound('Dish');
  return row;
}

export async function listMenu(q: z.infer<typeof req.AdminMenuQuery>): Promise<Page<DishRow>> {
  const where = and(
    q.deleted === 'true' ? isNotNull(t.menuItems.deletedAt) : isNull(t.menuItems.deletedAt),
    q.category ? eq(t.menuItems.categoryId, q.category) : undefined,
    q.available ? eq(t.menuItems.available, q.available === 'true') : undefined,
    q.q ? containsLike(sql`lower(${t.menuItems.name})`, q.q) : undefined,
  );
  const order = q.sort === 'name' ? [asc(t.menuItems.name), asc(t.menuItems.id)] : q.sort === '-createdAt' ? [desc(t.menuItems.createdAt), desc(t.menuItems.id)] : [asc(t.menuItems.categoryId), asc(t.menuItems.sortOrder), asc(t.menuItems.id)];
  const [rows, [total]] = await Promise.all([
    db.select(dishColumns).from(t.menuItems).where(where).orderBy(...order).limit(q.limit).offset((q.page - 1) * q.limit),
    db.select({ n: count() }).from(t.menuItems).where(where),
  ]);
  return pageOf(rows, total!.n, q.page, q.limit);
}

// ---------------- public menu ----------------
const liveAvailable = and(isNull(t.menuItems.deletedAt), eq(t.menuItems.available, true));

export async function publicCategories(): Promise<CategoryRow[]> {
  return db.select().from(t.categories).where(and(isNull(t.categories.deletedAt), eq(t.categories.isActive, true),
    exists(db.select({ one: sql`1` }).from(t.menuItems).where(and(eq(t.menuItems.categoryId, t.categories.id), liveAvailable)))))
    .orderBy(asc(t.categories.sortOrder), asc(t.categories.name));
}

export async function publicTags(): Promise<TagRow[]> {
  return db.select().from(t.tags).where(exists(db.select({ one: sql`1` }).from(t.menuItemTags).innerJoin(t.menuItems, eq(t.menuItems.id, t.menuItemTags.menuItemId))
    .where(and(eq(t.menuItemTags.tagId, t.tags.id), liveAvailable))))
    .orderBy(sql`${t.tags.kind}::text`, asc(t.tags.name));
}

export async function publicItems(q: z.infer<typeof req.MenuItemsQuery>): Promise<Page<DishRow>> {
  const tsq = q.q ? sql`websearch_to_tsquery('simple', ${q.q})` : undefined;
  const where = and(
    liveAvailable,
    q.category ? eq(t.menuItems.categoryId, db.select({ id: t.categories.id }).from(t.categories).where(and(eq(t.categories.slug, q.category), isNull(t.categories.deletedAt), eq(t.categories.isActive, true)))) : undefined,
    q.tag ? exists(db.select({ one: sql`1` }).from(t.menuItemTags).innerJoin(t.tags, eq(t.tags.id, t.menuItemTags.tagId)).where(and(eq(t.menuItemTags.menuItemId, t.menuItems.id), eq(t.tags.slug, q.tag)))) : undefined,
    q.featured === 'true' ? eq(t.menuItems.featured, true) : undefined,
    tsq ? sql`${t.menuItems.search} @@ ${tsq}` : undefined,
  );
  const m = t.menuItems;
  const bySort = {
    popular: [desc(m.orderCount), asc(m.sortOrder)], price_asc: [asc(m.priceCents), asc(m.sortOrder)], price_desc: [desc(m.priceCents), asc(m.sortOrder)], newest: [desc(m.createdAt)],
  } as const;
  const order: SQL[] = q.sort ? [...bySort[q.sort]] : tsq ? [sql`ts_rank(${m.search}, ${tsq}) desc`, asc(m.sortOrder), asc(m.name)] : [asc(m.sortOrder), asc(m.name)];
  const [rows, [total]] = await Promise.all([
    db.select(dishColumns).from(m).where(where).orderBy(...order, asc(m.id)).limit(q.limit).offset((q.page - 1) * q.limit),
    db.select({ n: count() }).from(m).where(where),
  ]);
  return pageOf(rows, total!.n, q.page, q.limit);
}

export async function publicItem(slug: string): Promise<DishRow> {
  const [row] = await db.select(dishColumns).from(t.menuItems).where(and(eq(t.menuItems.slug, slug), liveAvailable));
  if (!row) throw notFound('Dish');
  return row;
}

// ---------------- categories ----------------
export async function categoriesWithCounts(): Promise<{ cat: CategoryRow; count: number }[]> {
  const rows = await db.select({ cat: getTableColumns(t.categories), n: count(t.menuItems.id) }).from(t.categories)
    .leftJoin(t.menuItems, and(eq(t.menuItems.categoryId, t.categories.id), isNull(t.menuItems.deletedAt)))
    .where(isNull(t.categories.deletedAt)).groupBy(t.categories.id).orderBy(asc(t.categories.sortOrder), asc(t.categories.name));
  return rows.map((r) => ({ cat: r.cat, count: r.n }));
}
export async function dishCount(categoryId: string, dbx: DbOrTx = db): Promise<number> {
  const [r] = await dbx.select({ n: count() }).from(t.menuItems).where(and(eq(t.menuItems.categoryId, categoryId), isNull(t.menuItems.deletedAt)));
  return r!.n;
}

const CATEGORY_SLUG_TAKEN = () => ApiError.of('CONFLICT', 'A category with that slug already exists');
export async function createCategory(b: z.infer<typeof req.CategoryBody>): Promise<CategoryRow> {
  const name = cleanRequired('name', b.name, LIMITS.name);
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.transaction(async (tx) => {
        await lockSort(tx, 'categories');
        const taken = async (slug: string) => (await tx.select({ id: t.categories.id }).from(t.categories).where(and(eq(t.categories.slug, slug), isNull(t.categories.deletedAt))).limit(1)).length > 0;
        const slug = b.slug ?? (await uniqueSlug(slugify(name), taken));
        if (b.slug && (await taken(slug))) throw CATEGORY_SLUG_TAKEN();
        const sortOrder = await nextSort(tx, t.categories, t.categories.sortOrder, isNull(t.categories.deletedAt));
        const [row] = await tx.insert(t.categories).values({ name, slug, description: b.description === undefined ? null : clean(b.description, LIMITS.description), isActive: b.isActive ?? true, sortOrder }).returning();
        return row!;
      });
    } catch (e) {
      if (isUnique(e, 'categories_slug_live_key')) {
        if (b.slug) throw CATEGORY_SLUG_TAKEN();
        if (attempt < 5) continue;
      }
      throw e;
    }
  }
}
export async function updateCategory(id: string, b: z.infer<typeof req.CategoryPatchBody>): Promise<{ before: CategoryRow; after: CategoryRow }> {
  try {
    return await db.transaction(async (tx) => {
      const [before] = await tx.select().from(t.categories).where(and(eq(t.categories.id, id), isNull(t.categories.deletedAt))).for('update');
      if (!before) throw notFound('Category');
      if (b.slug && b.slug !== before.slug) {
        const [dup] = await tx.select({ id: t.categories.id }).from(t.categories).where(and(eq(t.categories.slug, b.slug), isNull(t.categories.deletedAt), ne(t.categories.id, id))).limit(1);
        if (dup) throw CATEGORY_SLUG_TAKEN();
      }
      const set: Partial<typeof t.categories.$inferInsert> = { updatedAt: new Date() };
      if (b.name !== undefined) set.name = cleanRequired('name', b.name, LIMITS.name);
      if (b.slug !== undefined) set.slug = b.slug;
      if (b.description !== undefined) set.description = clean(b.description, LIMITS.description);
      if (b.isActive !== undefined) set.isActive = b.isActive;
      const [after] = await tx.update(t.categories).set(set).where(eq(t.categories.id, id)).returning();
      return { before, after: after! };
    });
  } catch (e) {
    if (isUnique(e, 'categories_slug_live_key')) throw CATEGORY_SLUG_TAKEN();
    throw e;
  }
}
export async function deleteCategory(id: string): Promise<CategoryRow> {
  return db.transaction(async (tx) => {
    // FOR UPDATE pairs with the FOR SHARE that dish writes take on their category.
    const [c] = await tx.select().from(t.categories).where(and(eq(t.categories.id, id), isNull(t.categories.deletedAt))).for('update');
    if (!c) throw notFound('Category');
    const n = await dishCount(id, tx);
    if (n) throw ApiError.of('CATEGORY_IN_USE', `${n} dish${n === 1 ? '' : 'es'} still use this category`, { dishCount: n });
    const [row] = await tx.update(t.categories).set({ deletedAt: new Date() }).where(eq(t.categories.id, id)).returning();
    return row!;
  });
}

// ---------------- tags ----------------
export async function listTags(kind?: TagRow['kind']): Promise<TagRow[]> {
  return db.select().from(t.tags).where(kind ? eq(t.tags.kind, kind) : undefined).orderBy(sql`${t.tags.kind}::text`, asc(t.tags.name));
}

const TAG_TAKEN = () => ApiError.of('CONFLICT', 'A tag with that name already exists');
export async function createTag(b: z.infer<typeof req.TagBody>): Promise<TagRow> {
  const name = cleanRequired('name', b.name, LIMITS.label);
  const slug = b.slug ?? slugify(name);
  try {
    const [row] = await db.insert(t.tags).values({ name, slug, kind: b.kind }).returning();
    return row!;
  } catch (e) {
    if (isUnique(e, 'tags_kind_slug_key')) throw TAG_TAKEN();
    throw e;
  }
}
export async function updateTag(id: string, b: z.infer<typeof req.TagPatchBody>): Promise<{ before: TagRow; after: TagRow }> {
  try {
    return await db.transaction(async (tx) => {
      // FOR UPDATE pairs with the FOR SHARE that dish writes take on their tags, so a kind change cannot race an attach.
      const [before] = await tx.select().from(t.tags).where(eq(t.tags.id, id)).for('update');
      if (!before) throw notFound('Tag');
      if (b.kind && b.kind !== before.kind) {
        const [used] = await tx.select({ one: sql`1` }).from(t.menuItemTags).where(eq(t.menuItemTags.tagId, id)).limit(1);
        if (used) throw ApiError.of('CONFLICT', 'This tag is used by dishes; its kind cannot change');
      }
      const name = b.name === undefined ? before.name : cleanRequired('name', b.name, LIMITS.label);
      const slug = b.slug ?? (b.name ? slugify(name) : before.slug);
      const [after] = await tx.update(t.tags).set({ name, slug, kind: b.kind ?? before.kind, updatedAt: new Date() }).where(eq(t.tags.id, id)).returning();
      return { before, after: after! };
    });
  } catch (e) {
    if (isUnique(e, 'tags_kind_slug_key')) throw TAG_TAKEN();
    throw e;
  }
}
/** Dishes lose the tag through the ON DELETE CASCADE of menu_item_tags. */
export async function deleteTag(id: string): Promise<TagRow> {
  const [row] = await db.delete(t.tags).where(eq(t.tags.id, id)).returning();
  if (!row) throw notFound('Tag');
  return row;
}
