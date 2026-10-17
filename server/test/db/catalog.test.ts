import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { connectDb, db, disconnectDb, pool } from '../../src/db/client.js';
import * as t from '../../src/db/schema.js';
import { ApiError } from '../../src/lib/ApiError.js';
import * as catalog from '../../src/services/catalog.js';
import * as content from '../../src/services/content.js';
import { deleteMedia } from '../../src/services/media.js';
import type { StorageService } from '../../src/services/storage.js';
import { createCategory, createMedia, createMenuItem, createTag, newId } from '../factories.js';
import { createTestDatabase, truncateAll, type TestDatabase } from '../helpers/pg.js';

let tdb: TestDatabase;
beforeAll(async () => { tdb = await createTestDatabase(); connectDb({ url: tdb.url, max: 16 }); });
afterAll(async () => { await disconnectDb(); await tdb.drop(); });
beforeEach(async () => { await truncateAll(pool()); });

async function codeOf(p: Promise<unknown>): Promise<string | undefined> {
  try { await p; } catch (e) { return ((e as { cause?: { code?: string } }).cause ?? (e as { code?: string })).code; }
  return undefined;
}
const UNIQUE = '23505'; const CHECK = '23514'; const FK = '23503'; const BAD_ENUM = '22P02';
const settled = (ps: Promise<unknown>[]) => Promise.allSettled(ps);
const codes = (rs: PromiseSettledResult<unknown>[]) => rs.map((r) => (r.status === 'fulfilled' ? 'ok' : r.reason instanceof ApiError ? r.reason.code : `ERR:${String(r.reason)}`));
const noStorage = { delete: async () => undefined } as unknown as StorageService;

describe('catalogue constraints', () => {
  it('categories: slug format and name length are CHECKs', async () => {
    expect(await codeOf(createCategory({ slug: 'Bad Slug' }))).toBe(CHECK);
    expect(await codeOf(createCategory({ slug: 'ok-slug', name: '' }))).toBe(CHECK);
    await expect(createCategory({ slug: 'ok-slug-2' })).resolves.toBeTruthy();
  });
  it('tags: kind is a native enum; slug format is a CHECK', async () => {
    expect(await codeOf(db.execute(sql`insert into tags (name, slug, kind) values ('n', 'n', 'weird')`))).toBe(BAD_ENUM);
    expect(await codeOf(createTag({ slug: 'Bad Slug' }))).toBe(CHECK);
  });
  it('menu items: slug, name, badge and ingredient limits; a dish needs a real category', async () => {
    expect(await codeOf(createMenuItem({ slug: 'Not Valid' }))).toBe(CHECK);
    expect(await codeOf(createMenuItem({ name: '' }))).toBe(CHECK);
    expect(await codeOf(createMenuItem({ badge: 'x'.repeat(31) }))).toBe(CHECK);
    expect(await codeOf(createMenuItem({ ingredients: Array.from({ length: 61 }, () => 'x') }))).toBe(CHECK);
    expect(await codeOf(createMenuItem({ categoryId: newId() }))).toBe(FK);
    expect(await codeOf(createMenuItem({ orderCount: -1 }))).toBe(CHECK);
  });
  it('dish images: at most ten positions, no media twice on one dish, media must exist', async () => {
    const dish = await createMenuItem();
    const m = await createMedia();
    await db.insert(t.menuItemImages).values({ menuItemId: dish.id, position: 0, mediaId: m.id });
    expect(await codeOf(db.insert(t.menuItemImages).values({ menuItemId: dish.id, position: 1, mediaId: m.id }))).toBe(UNIQUE);
    expect(await codeOf(db.insert(t.menuItemImages).values({ menuItemId: dish.id, position: 10, mediaId: (await createMedia()).id }))).toBe(CHECK);
    expect(await codeOf(db.insert(t.menuItemImages).values({ menuItemId: dish.id, position: 2, mediaId: newId() }))).toBe(FK);
  });
  it('media: variant format is a native enum, widths are positive, dimensions are positive', async () => {
    const m = await createMedia();
    expect(await codeOf(db.execute(sql`insert into media_variants (media_id, format, width, url) values (${m.id}, 'bmp', 10, '/x')`))).toBe(BAD_ENUM);
    expect(await codeOf(db.insert(t.mediaVariants).values({ mediaId: m.id, format: 'webp', width: 0, url: '/x' }))).toBe(CHECK);
    expect(await codeOf(createMedia({ width: 0 }))).toBe(CHECK);
    await db.insert(t.mediaVariants).values({ mediaId: m.id, format: 'webp', width: 10, url: '/x' });
    expect(await codeOf(db.insert(t.mediaVariants).values({ mediaId: m.id, format: 'webp', width: 10, url: '/y' }))).toBe(UNIQUE);
    await db.delete(t.media).where(eq(t.media.id, m.id));
    expect(await db.select().from(t.mediaVariants)).toHaveLength(0);
  });
  it('testimonials, faqs and services: rating 1-5, slug format and unique, text lengths', async () => {
    const base = { quote: 'q', authorName: 'a' };
    expect(await codeOf(db.insert(t.testimonials).values({ ...base, rating: 6 }))).toBe(CHECK);
    expect(await codeOf(db.insert(t.testimonials).values({ ...base, rating: 0 }))).toBe(CHECK);
    await expect(db.insert(t.testimonials).values({ ...base, rating: 5 })).resolves.toBeTruthy();
    await expect(db.insert(t.testimonials).values(base)).resolves.toBeTruthy(); // rating is optional
    expect(await codeOf(db.insert(t.testimonials).values({ quote: '', authorName: 'a' }))).toBe(CHECK);
    expect(await codeOf(db.insert(t.faqs).values({ question: 'q', answer: '' }))).toBe(CHECK);
    expect(await codeOf(db.insert(t.services).values({ title: 't', slug: 'Not A Slug', summary: 's' }))).toBe(CHECK);
    await db.insert(t.services).values({ title: 't', slug: 'svc', summary: 's' });
    expect(await codeOf(db.insert(t.services).values({ title: 'u', slug: 'svc', summary: 's' }))).toBe(UNIQUE);
  });
  it('home content: icon keys and list lengths are CHECKs', async () => {
    expect(await codeOf(db.insert(t.homeTrustItems).values({ position: 0, icon: 'Bad Icon', label: 'x' }))).toBe(CHECK);
    expect(await codeOf(db.insert(t.homeTrustItems).values({ position: 0, icon: 'leaf', label: '' }))).toBe(CHECK);
    await db.insert(t.homeTrustItems).values({ position: 0, icon: 'leaf', label: 'x' });
    expect(await codeOf(db.insert(t.homeTrustItems).values({ position: 0, icon: 'leaf', label: 'y' }))).toBe(UNIQUE);
    expect(await codeOf(db.insert(t.homeBlocks).values({ kind: 'why_us', position: 0, icon: 'Bad', title: 't', body: 'b' }))).toBe(CHECK);
  });
});

describe('catalogue services under concurrency', () => {
  const dishBody = (over: Record<string, unknown>) => ({ name: 'Dish', priceCents: 100, categoryId: '', ...over }) as Parameters<typeof catalog.createDish>[0];

  it('creates with the same explicit slug: exactly one succeeds, the rest are CONFLICT', async () => {
    const cat = await createCategory();
    const rs = await settled(Array.from({ length: 8 }, (_, i) => catalog.createDish(dishBody({ name: `D${i}`, slug: 'same', categoryId: cat.id }))));
    expect(codes(rs).sort()).toEqual(['CONFLICT', 'CONFLICT', 'CONFLICT', 'CONFLICT', 'CONFLICT', 'CONFLICT', 'CONFLICT', 'ok']);
    expect(await db.select().from(t.menuItems).where(eq(t.menuItems.slug, 'same'))).toHaveLength(1);
  });

  it('creates with the same name get distinct slugs and distinct sort orders per category', async () => {
    const [a, b] = [await createCategory(), await createCategory()];
    const rs = await settled([a, b].flatMap((c) => Array.from({ length: 6 }, () => catalog.createDish(dishBody({ name: 'Same Name', categoryId: c.id })))));
    expect(codes(rs).every((c) => c === 'ok')).toBe(true);
    const rows = await db.select().from(t.menuItems);
    expect(new Set(rows.map((r) => r.slug)).size).toBe(12);
    for (const c of [a, b]) expect(new Set(rows.filter((r) => r.categoryId === c.id).map((r) => r.sortOrder)).size).toBe(6);
  });

  it('a generated slug never conflicts when a rename races for the same slug', async () => {
    const cat = await createCategory();
    const other = await createMenuItem({ categoryId: cat.id, slug: 'other' });
    const rs = await settled([
      catalog.updateDish(other.id, { slug: 'taken-name' }),
      ...Array.from({ length: 4 }, () => catalog.createDish(dishBody({ name: 'Taken Name', categoryId: cat.id }))),
    ]);
    const [upd, ...creates] = codes(rs);
    expect(creates.every((c) => c === 'ok')).toBe(true); // a generated slug is never a conflict
    expect(['ok', 'CONFLICT']).toContain(upd); // the explicit rename may lose
    const slugs = (await db.select({ s: t.menuItems.slug }).from(t.menuItems).where(isNull(t.menuItems.deletedAt))).map((r) => r.s);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('reorder racing with creates keeps sort orders unique in the category', async () => {
    const cat = await createCategory();
    const first = await Promise.all([0, 1, 2].map((i) => catalog.createDish(dishBody({ name: `Base ${i}`, categoryId: cat.id }))));
    const ids = first.map((d) => d.id);
    const rs = await settled([
      catalog.reorder('menu_items', ids),
      ...Array.from({ length: 6 }, (_, i) => catalog.createDish(dishBody({ name: `Extra ${i}`, categoryId: cat.id }))),
      catalog.reorder('menu_items', [...ids].reverse()),
      catalog.reorder('menu_items', [ids[1]!, ids[2]!, ids[0]!]),
    ]);
    expect(codes(rs).every((c) => c === 'ok')).toBe(true);
    const orders = (await db.select({ o: t.menuItems.sortOrder }).from(t.menuItems)).map((r) => r.o);
    expect(orders).toHaveLength(9);
    expect(new Set(orders).size).toBe(9);
  });

  it('reorder assigns the listed order in one statement and rejects unknown or deleted ids', async () => {
    const cat = await createCategory();
    const [a, b, c] = await Promise.all([0, 1, 2].map((i) => catalog.createDish(dishBody({ name: `D${i}`, categoryId: cat.id }))));
    await catalog.reorder('menu_items', [c!.id, a!.id, b!.id, c!.id]); // repeats are ignored
    const by = Object.fromEntries((await db.select().from(t.menuItems)).map((r) => [r.id, r.sortOrder]));
    expect(by[c!.id]! < by[a!.id]! && by[a!.id]! < by[b!.id]!).toBe(true);
    await expect(catalog.reorder('menu_items', [a!.id, newId()])).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await catalog.softDeleteDish(a!.id);
    await expect(catalog.reorder('menu_items', [a!.id, b!.id])).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('deleting a category racing with creating a dish in it never leaves a live dish in a deleted category', async () => {
    for (let i = 0; i < 6; i++) {
      const cat = await createCategory();
      const rs = await settled([catalog.deleteCategory(cat.id), catalog.createDish(dishBody({ name: `Race ${i}`, categoryId: cat.id }))]);
      const [del, create] = codes(rs);
      const outcome = `${del}/${create}`;
      expect(['ok/VALIDATION_ERROR', 'CATEGORY_IN_USE/ok'], `round ${i}`).toContain(outcome);
      const live = await db.execute(sql`select count(*)::int as n from menu_items m join categories c on c.id = m.category_id where m.deleted_at is null and c.deleted_at is not null`);
      expect((live.rows[0] as { n: number }).n).toBe(0);
    }
  });

  it('changing a tag kind racing with attaching it to a dish never produces a mis-kinded attachment', async () => {
    for (let i = 0; i < 6; i++) {
      const cat = await createCategory();
      const tag = await createTag({ kind: 'general' });
      const dish = await createMenuItem({ categoryId: cat.id });
      await settled([catalog.updateTag(tag.id, { kind: 'allergen' }), catalog.updateDish(dish.id, { tagIds: [tag.id] })]);
      const [now] = await db.select().from(t.tags).where(eq(t.tags.id, tag.id));
      const attached = (await db.select().from(t.menuItemTags).where(eq(t.menuItemTags.tagId, tag.id))).length;
      // attached as a plain tag => its kind must still be non-allergen
      expect(attached === 1 ? now!.kind !== 'allergen' : true, `round ${i}`).toBe(true);
    }
  });

  it('deleting a media row racing with attaching it to a dish never leaves a dangling reference', async () => {
    const cat = await createCategory();
    for (let i = 0; i < 12; i++) {
      const m = await createMedia();
      const dish = await createMenuItem({ categoryId: cat.id });
      const rs = await settled([deleteMedia(noStorage, m.id), catalog.updateDish(dish.id, { imageIds: [m.id] })]);
      const [del, attach] = codes(rs);
      expect(del === 'ok', `round ${i}`).toBe(attach === 'VALIDATION_ERROR');
      expect(del === 'ok' || del === 'MEDIA_IN_USE').toBe(true);
      const dangling = await db.execute(sql`select count(*)::int as n from menu_item_images i left join media m on m.id = i.media_id where m.id is null`);
      expect((dangling.rows[0] as { n: number }).n).toBe(0);
    }
  });

  it('simultaneous category creates get distinct sort orders and a deduplicated slug', async () => {
    const rs = await settled(Array.from({ length: 6 }, () => catalog.createCategory({ name: 'Desserts' })));
    expect(codes(rs).every((c) => c === 'ok')).toBe(true);
    const rows = await db.select().from(t.categories);
    expect(new Set(rows.map((r) => r.sortOrder)).size).toBe(6);
    expect(new Set(rows.map((r) => r.slug)).size).toBe(6);
    const explicit = await settled(Array.from({ length: 4 }, () => catalog.createCategory({ name: 'X', slug: 'x-slug' })));
    expect(codes(explicit).sort()).toEqual(['CONFLICT', 'CONFLICT', 'CONFLICT', 'ok']);
  });

  it('simultaneous tag creates with one (kind, slug): one wins', async () => {
    const rs = await settled(Array.from({ length: 5 }, () => catalog.createTag({ name: 'Nuts', kind: 'allergen' })));
    expect(codes(rs).sort()).toEqual(['CONFLICT', 'CONFLICT', 'CONFLICT', 'CONFLICT', 'ok']);
  });

  it('two restores of one soft-deleted dish while its slug gets reused: no duplicate live slug', async () => {
    const cat = await createCategory();
    const dish = await createMenuItem({ categoryId: cat.id, slug: 'dal' });
    await catalog.softDeleteDish(dish.id);
    const rs = await settled([catalog.restoreDish(dish.id), catalog.createDish(dishBody({ name: 'Dal', slug: 'dal', categoryId: cat.id }))]);
    expect(codes(rs).filter((c) => c === 'ok')).toHaveLength(1);
    const live = await db.select().from(t.menuItems).where(and(eq(t.menuItems.slug, 'dal'), isNull(t.menuItems.deletedAt)));
    expect(live).toHaveLength(1);
  });

  it('testimonial, FAQ and service creates racing get unique sort orders', async () => {
    const T = await Promise.all(Array.from({ length: 5 }, (_, i) => content.createTestimonial({ quote: `q${i}`, authorName: 'a' })));
    const F = await Promise.all(Array.from({ length: 5 }, (_, i) => content.createFaq({ question: `q${i}`, answer: 'a' })));
    const S = await Promise.all(Array.from({ length: 5 }, (_, i) => content.createService({ title: `s${i}`, summary: 's' })));
    for (const list of [T, F, S]) expect(new Set(list.map((x) => x.sortOrder)).size).toBe(5);
  });

  it('home content: concurrent saves never trip the unique list positions and end in one submitted state', async () => {
    const body = (n: number) => ({
      hero: { eyebrow: '', headline: `h${n}`, subheadline: '', imageMediaId: null, primaryCta: null, secondaryCta: null },
      trustItems: Array.from({ length: n }, (_, i) => ({ icon: 'leaf', label: `l${i}` })), howItWorks: [], whyUs: Array.from({ length: n }, (_, i) => ({ icon: 'star', title: `t${i}`, body: 'b' })),
      cateringBanner: { active: false, title: '', body: '', imageMediaId: null }, finalCta: { title: '', body: '' },
    });
    const rs = await settled([1, 2, 3, 4, 5, 6, 7, 8].map((n) => content.saveHome(body(n))));
    expect(codes(rs).every((c) => c === 'ok')).toBe(true);
    const final = (await content.getHome())!;
    const n = Number(final.row.heroHeadline.slice(1));
    expect(final.trustItems).toHaveLength(n);
    expect(final.whyUs).toHaveLength(n);
    expect(await db.select().from(t.homeContent)).toHaveLength(1);
  });
});

describe('service-level rules mirrored from the old model hooks', () => {
  it('a dish needs a live category; allergenIds must be allergen tags, tagIds must not be', async () => {
    const cat = await createCategory();
    const gone = await createCategory({ deletedAt: new Date() });
    const [allergen, diet] = [await createTag({ kind: 'allergen' }), await createTag({ kind: 'dietary' })];
    const base = { name: 'D', priceCents: 100, categoryId: cat.id };
    const fails = async (over: object, path: string) => {
      const e = await catalog.createDish({ ...base, ...over }).catch((x: unknown) => x);
      expect(e).toBeInstanceOf(ApiError);
      expect((e as ApiError).code).toBe('VALIDATION_ERROR');
      expect(((e as ApiError).details as { path: string[] }[]).map((d) => d.path[0])).toContain(path);
    };
    await fails({ categoryId: newId() }, 'categoryId');
    await fails({ categoryId: gone.id }, 'categoryId');
    await fails({ allergenIds: [diet.id] }, 'allergenIds');
    await fails({ tagIds: [allergen.id] }, 'tagIds');
    await fails({ tagIds: [newId()] }, 'tagIds');
    await fails({ compareAtPriceCents: 100 }, 'compareAtPriceCents');
    await fails({ servesMin: 4, servesMax: 2 }, 'servesMax');
    expect(await db.select().from(t.menuItems)).toHaveLength(0); // nothing half-written
    const ok = await catalog.createDish({ ...base, tagIds: [diet.id], allergenIds: [allergen.id], imageIds: [(await createMedia()).id] });
    expect(ok).toMatchObject({ tagIds: [diet.id], allergenIds: [allergen.id] });
    expect(ok.imageIds).toHaveLength(1);
  });

  it('a failing create rolls back every part (tags and images included)', async () => {
    const cat = await createCategory();
    const diet = await createTag({ kind: 'dietary' });
    await expect(catalog.createDish({ name: 'D', priceCents: 100, categoryId: cat.id, tagIds: [diet.id], imageIds: [newId()] })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(await db.select().from(t.menuItems)).toHaveLength(0);
    expect(await db.select().from(t.menuItemTags)).toHaveLength(0);
  });

  it('tags: unique per (kind, slug); deleting a tag detaches it from dishes', async () => {
    const tag = await catalog.createTag({ name: 'Spicy', kind: 'general' });
    await expect(catalog.createTag({ name: 'Spicy', kind: 'general' })).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(catalog.createTag({ name: 'Spicy', kind: 'dietary' })).resolves.toBeTruthy();
    const cat = await createCategory();
    const dish = await catalog.createDish({ name: 'D', priceCents: 100, categoryId: cat.id, tagIds: [tag.id] });
    await catalog.deleteTag(tag.id);
    expect((await catalog.loadDish(db, dish.id))!.tagIds).toEqual([]);
  });
});
