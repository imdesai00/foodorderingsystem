import { asc, getTableColumns, inArray, sql } from 'drizzle-orm';
import { dto } from '@gl/shared';
import { db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { type D, iso, opt } from './common.js';
import { loadMedia } from './media.js';

export type CategoryRow = typeof t.categories.$inferSelect;
export type TagRow = typeof t.tags.$inferSelect;
/** A dish row without the generated full-text column. */
export type DishRow = Omit<typeof t.menuItems.$inferSelect, 'search'>;
const { search: _search, ...dishColumns } = getTableColumns(t.menuItems);
export { dishColumns };

// ---------------- taxonomy ----------------
export const categoryDto = (c: CategoryRow): D<typeof dto.CategoryDto> => ({ id: c.id, name: c.name, slug: c.slug, description: opt(c.description), sortOrder: c.sortOrder, isActive: c.isActive });
export const categoryAdminDto = (c: CategoryRow, dishCount: number): D<typeof dto.CategoryAdminDto> => ({ ...categoryDto(c), dishCount, deletedAt: c.deletedAt ? iso(c.deletedAt) : null });
export const tagDto = (x: TagRow): D<typeof dto.TagDto> => ({ id: x.id, name: x.name, slug: x.slug, kind: x.kind });

// ---------------- menu ----------------
export async function menuItemDtos(items: DishRow[], currency: string): Promise<D<typeof dto.MenuItemAdminDto>[]> {
  if (!items.length) return [];
  const itemIds = items.map((i) => i.id);
  const [cats, tagRows, imageRows] = await Promise.all([
    db.select().from(t.categories).where(inArray(t.categories.id, [...new Set(items.map((i) => i.categoryId))])),
    db.select({ menuItemId: t.menuItemTags.menuItemId, tag: getTableColumns(t.tags) }).from(t.menuItemTags).innerJoin(t.tags, sql`${t.tags.id} = ${t.menuItemTags.tagId}`)
      .where(inArray(t.menuItemTags.menuItemId, itemIds)).orderBy(asc(t.tags.name), asc(t.tags.id)),
    db.select({ menuItemId: t.menuItemImages.menuItemId, mediaId: t.menuItemImages.mediaId }).from(t.menuItemImages).where(inArray(t.menuItemImages.menuItemId, itemIds)).orderBy(asc(t.menuItemImages.position)),
  ]);
  const media = await loadMedia(imageRows.map((r) => r.mediaId));
  const catMap = new Map(cats.map((c) => [c.id, c]));
  const tagsOf = new Map<string, TagRow[]>();
  for (const r of tagRows) (tagsOf.get(r.menuItemId) ?? tagsOf.set(r.menuItemId, []).get(r.menuItemId)!).push(r.tag);
  const imagesOf = new Map<string, string[]>();
  for (const r of imageRows) (imagesOf.get(r.menuItemId) ?? imagesOf.set(r.menuItemId, []).get(r.menuItemId)!).push(r.mediaId);
  return items.map((i) => {
    const c = catMap.get(i.categoryId);
    const tags = tagsOf.get(i.id) ?? [];
    return {
      id: i.id, slug: i.slug, name: i.name, description: i.description, priceCents: i.priceCents,
      compareAtPriceCents: opt(i.compareAtPriceCents), currency,
      category: { id: i.categoryId, name: c?.name ?? '', slug: c?.slug ?? '' },
      tags: tags.filter((x) => x.kind !== 'allergen').map(tagDto),
      allergens: tags.filter((x) => x.kind === 'allergen').map(tagDto),
      ingredients: i.ingredients, images: (imagesOf.get(i.id) ?? []).map((m) => media.get(m)).filter((m): m is NonNullable<typeof m> => !!m),
      badge: opt(i.badge), servesMin: opt(i.servesMin), servesMax: opt(i.servesMax), available: i.available, featured: i.featured,
      sortOrder: i.sortOrder, orderCount: i.orderCount, deletedAt: i.deletedAt ? iso(i.deletedAt) : null, createdAt: iso(i.createdAt), updatedAt: iso(i.updatedAt),
    };
  });
}
/** Public shape: drops admin-only fields. */
export const toPublicItem = (a: D<typeof dto.MenuItemAdminDto>): D<typeof dto.MenuItemDto> => {
  const { sortOrder: _s, orderCount: _o, deletedAt: _d, createdAt: _c, updatedAt: _u, ...rest } = a;
  return rest;
};
