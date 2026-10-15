import { req } from '@gl/shared';
import { issuesToErrors, type FieldMap } from '@/lib/form';
import type { Dto, MediaRef } from '@/lib/types';

export type Dish = Dto<'MenuItemAdminDto'>;
export type DishFlag = 'available' | 'featured';

/** Mirrors the server's slugify so the preview matches what will be stored. */
export function slugify(input: string): string {
  const s = input.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100);
  return s || 'item';
}

/** "1,500.50" -> 150050. undefined for blank, NaN for junk or more decimals than the currency has. */
export function toMinorUnits(input: string, digits: number): number | undefined {
  const t = input.replace(/[\s,]/g, '');
  if (!t) return undefined;
  const m = /^(\d+)(?:\.(\d*))?$/.exec(t);
  if (!m) return NaN;
  const frac = m[2] ?? '';
  if (frac.length > digits) return NaN;
  return Number(m[1]) * 10 ** digits + Number(frac.padEnd(digits, '0') || '0');
}

/** 150050 -> "1500.50" (plain, editable form). */
export function fromMinorUnits(cents: number, digits: number): string {
  return (cents / 10 ** digits).toFixed(digits);
}

export function arrayMove<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (from === to || from < 0 || to < 0 || from >= next.length || to >= next.length) return next;
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

/**
 * Reordering a filtered/paged subset: the subset keeps the slots it already occupies in the full order, filled in the new
 * subset order, so hidden dishes never move. Ids of the subset that the full list lacks (a concurrent delete) are dropped.
 */
export function mergeSubsetOrder(all: readonly string[], after: readonly string[]): string[] {
  const inAll = new Set(all);
  const subset = after.filter((id) => inAll.has(id));
  const slots = new Set(subset);
  let k = 0;
  return all.map((id) => (slots.has(id) ? subset[k++]! : id));
}

/** Where a move lands, or null when it would fall off either end. */
export function moveTarget(index: number, dir: -1 | 1, length: number): number | null {
  const to = index + dir;
  return to < 0 || to >= length ? null : to;
}

// ---------- optimistic overrides ----------
export interface Override<T> { value: T; base: unknown }
/** An override applies while the server data it was made against is still on screen; fresh data replaces it. */
export const activeOverride = <T,>(o: Override<T> | undefined, data: unknown): T | undefined => (o && o.base === data ? o.value : undefined);

export function applyFlagOverrides(items: readonly Dish[], overrides: Record<string, Override<Partial<Record<DishFlag, boolean>>> | undefined>, data: unknown): Dish[] {
  return items.map((d) => {
    const o = activeOverride(overrides[d.id], data);
    return o ? { ...d, ...o } : d;
  });
}

// ---------- form ----------
export interface DishForm {
  name: string; slug: string; slugTouched: boolean; description: string; price: string; compareAt: string; categoryId: string;
  tagIds: string[]; allergenIds: string[]; ingredients: string[]; badge: string; images: MediaRef[];
  servesMin: string; servesMax: string; available: boolean; featured: boolean;
}

export const blankForm = (categoryId = ''): DishForm => ({
  name: '', slug: '', slugTouched: false, description: '', price: '', compareAt: '', categoryId, tagIds: [], allergenIds: [], ingredients: [],
  badge: '', images: [], servesMin: '', servesMax: '', available: true, featured: false,
});

export function dishToForm(d: Dish, digits: number): DishForm {
  return {
    name: d.name, slug: d.slug, slugTouched: true, description: d.description, price: fromMinorUnits(d.priceCents, digits),
    compareAt: d.compareAtPriceCents === undefined ? '' : fromMinorUnits(d.compareAtPriceCents, digits), categoryId: d.category.id,
    tagIds: d.tags.map((t) => t.id), allergenIds: d.allergens.map((t) => t.id), ingredients: [...d.ingredients], badge: d.badge ?? '', images: d.images,
    servesMin: d.servesMin === undefined ? '' : String(d.servesMin), servesMax: d.servesMax === undefined ? '' : String(d.servesMax),
    available: d.available, featured: d.featured,
  };
}

export const effectiveSlug = (f: DishForm): string => (f.slugTouched ? f.slug : slugify(f.name));

export const isDirty = (a: DishForm, b: DishForm): boolean => JSON.stringify({ ...a, images: a.images.map((i) => i.id) }) !== JSON.stringify({ ...b, images: b.images.map((i) => i.id) });

const FIELDS: FieldMap = {
  name: { field: 'name', label: 'Name' }, slug: { field: 'slug', label: 'Slug' }, description: { field: 'description', label: 'Description' },
  priceCents: { field: 'price', label: 'Price' }, compareAtPriceCents: { field: 'compareAt', label: 'Compare-at amount' }, categoryId: { field: 'categoryId', label: 'Category' },
  tagIds: { field: 'tagIds', label: 'Tags' }, allergenIds: { field: 'allergenIds', label: 'Allergens' }, ingredients: { field: 'ingredients', label: 'Ingredients' },
  imageIds: { field: 'images', label: 'Images' }, badge: { field: 'badge', label: 'Badge' }, servesMin: { field: 'servesMin', label: 'Serves from' }, servesMax: { field: 'servesMax', label: 'Serves up to' },
};
/** Server VALIDATION_ERROR field paths -> form field keys. */
export function serverFieldErrors(fe: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [path, message] of Object.entries(fe)) out[FIELDS[path.split('.')[0]!]?.field ?? '_form'] ??= message;
  return out;
}

export type BodyResult = { ok: true; body: Record<string, unknown> } | { ok: false; errors: Record<string, string> };

/**
 * Builds the request body and validates it with the shared Zod schema. Optional numbers that were set cannot be cleared:
 * the API has no way to express "remove" (JSON drops undefined and the schema rejects null), so say so instead of silently ignoring it.
 */
export function formToBody(f: DishForm, digits: number, original?: Dish): BodyResult {
  const errors: Record<string, string> = {};
  const price = toMinorUnits(f.price, digits);
  if (price === undefined) errors.price = 'Enter a price.'; else if (Number.isNaN(price)) errors.price = digits === 0 ? 'Enter a whole number.' : `Enter an amount like 12 or 12.${'50'.padEnd(digits, '0').slice(0, digits)}.`;
  const compare = toMinorUnits(f.compareAt, digits);
  if (Number.isNaN(compare)) errors.compareAt = 'Enter an amount like 15 or 15.00.';
  const min = f.servesMin.trim() === '' ? undefined : Number(f.servesMin);
  const max = f.servesMax.trim() === '' ? undefined : Number(f.servesMax);
  if (min !== undefined && !Number.isInteger(min)) errors.servesMin = 'Enter a whole number.';
  if (max !== undefined && !Number.isInteger(max)) errors.servesMax = 'Enter a whole number.';
  if (min !== undefined && max !== undefined && min > max && !errors.servesMin) errors.servesMax = 'Must be at least the minimum.';
  if (original) {
    if (original.compareAtPriceCents !== undefined && compare === undefined) errors.compareAt = 'A compare-at amount cannot be removed once set. Change it instead.';
    if (original.servesMin !== undefined && min === undefined) errors.servesMin = 'This cannot be removed once set. Change it instead.';
    if (original.servesMax !== undefined && max === undefined) errors.servesMax = 'This cannot be removed once set. Change it instead.';
  }
  const slug = effectiveSlug(f);
  const body: Record<string, unknown> = {
    name: f.name.trim(), description: f.description.trim(), priceCents: price, categoryId: f.categoryId,
    tagIds: f.tagIds, allergenIds: f.allergenIds, ingredients: f.ingredients, imageIds: f.images.map((i) => i.id), badge: f.badge.trim(),
    available: f.available, featured: f.featured,
  };
  if (compare !== undefined && !Number.isNaN(compare)) body.compareAtPriceCents = compare;
  if (min !== undefined) body.servesMin = min;
  if (max !== undefined) body.servesMax = max;
  if (original ? slug !== original.slug : f.slugTouched && f.slug.trim()) body.slug = slug;
  if (!f.categoryId) delete body.categoryId;

  const parsed = (original ? req.MenuPatchBody : req.MenuCreateBody).safeParse(body);
  if (!parsed.success) Object.assign(errors, { ...issuesToErrors(parsed.error.issues, FIELDS), ...errors });
  if (!f.categoryId) errors.categoryId = 'Choose a category.';
  return Object.keys(errors).length || !parsed.success ? { ok: false, errors } : { ok: true, body: parsed.data as Record<string, unknown> };
}
