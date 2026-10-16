// PORT: rewrite this file for PostgreSQL (see docs/DATABASE.md). Old Mongoose version below.
import { dto } from '@gl/shared';
import { type D, id, iso, opt } from './common.js';
import { loadMedia } from './media.js';
// ---------------- taxonomy ----------------
export const categoryDto = (c: Doc<CategoryAttrs>): D<typeof dto.CategoryDto> => ({ id: id(c._id), name: c.name, slug: c.slug, description: opt(c.description), sortOrder: c.sortOrder, isActive: c.isActive });
export const categoryAdminDto = (c: Doc<CategoryAttrs>, dishCount: number): D<typeof dto.CategoryAdminDto> => ({ ...categoryDto(c), dishCount, deletedAt: c.deletedAt ? iso(c.deletedAt) : null });
export const tagDto = (t: Doc<TagAttrs>): D<typeof dto.TagDto> => ({ id: id(t._id), name: t.name, slug: t.slug, kind: t.kind });

// ---------------- menu ----------------
export async function menuItemDtos(items: Doc<MenuItemAttrs>[], currency: string): Promise<D<typeof dto.MenuItemAdminDto>[]> {
  const catIds = [...new Set(items.map((i) => id(i.categoryId)))];
  const tagIds = [...new Set(items.flatMap((i) => [...i.tagIds, ...i.allergenIds].map(id)))];
  const [cats, tags, media] = await Promise.all([
    catIds.length ? Category.find({ _id: op({ $in: catIds }) }) : [],
    tagIds.length ? Tag.find({ _id: op({ $in: tagIds }) }) : [],
    loadMedia(items.flatMap((i) => i.imageIds)),
  ]);
  const catMap = new Map(cats.map((c) => [id(c._id), c]));
  const tagMap = new Map(tags.map((t) => [id(t._id), tagDto(t)]));
  return items.map((i) => {
    const c = catMap.get(id(i.categoryId));
    return {
      id: id(i._id), slug: i.slug, name: i.name, description: i.description ?? '', priceCents: i.priceCents,
      compareAtPriceCents: opt(i.compareAtPriceCents), currency,
      category: { id: id(i.categoryId), name: c?.name ?? '', slug: c?.slug ?? '' },
      tags: i.tagIds.map((t) => tagMap.get(id(t))).filter((t): t is NonNullable<typeof t> => !!t),
      allergens: i.allergenIds.map((t) => tagMap.get(id(t))).filter((t): t is NonNullable<typeof t> => !!t),
      ingredients: i.ingredients, images: i.imageIds.map((m) => media.get(id(m))).filter((m): m is NonNullable<typeof m> => !!m),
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

