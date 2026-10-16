import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startHarness, type Harness } from '../helpers/app.js';
import { loginAs, openShop, orphanId, seedMenu, type Shop } from '../helpers/shop.js';
import { and, count, eq, isNull } from 'drizzle-orm';
import { db } from '../../src/db/client.js';
import * as t from '../../src/db/schema.js';
import { createMedia } from '../factories.js';

let h: Harness;
let shop: Shop;
beforeAll(async () => { h = await startHarness(); });
afterAll(() => h.stop());
beforeEach(async () => { await h.reset(); shop = await openShop(h); });

const auditCount = async (where: { action: string; actorEmail?: string }) => {
  const [r] = await db.select({ n: count() }).from(t.auditLogs).where(and(eq(t.auditLogs.action, where.action), where.actorEmail ? eq(t.auditLogs.actorEmail, where.actorEmail) : undefined));
  return r!.n;
};
const publicItems = async (qs = '') => (await h.client().get(`/api/menu/items${qs}`).expect(200)).body.data;

describe('menu management', () => {
  it('creates a dish with an auto slug, unique even for duplicate names', async () => {
    const cat = (await shop.admin.post('/api/admin/categories', { name: 'Mains' })).body.data.id;
    const a = await shop.admin.post('/api/admin/menu', { name: 'Butter Chicken', priceCents: 1400, categoryId: cat }).expect(201);
    const b = await shop.admin.post('/api/admin/menu', { name: 'Butter Chicken', priceCents: 1500, categoryId: cat }).expect(201);
    expect(a.body.data).toMatchObject({ slug: 'butter-chicken', available: true, featured: false, currency: 'USD' });
    expect(b.body.data.slug).toBe('butter-chicken-2');
    expect((await shop.admin.post('/api/admin/menu', { name: 'X', slug: 'butter-chicken', priceCents: 100, categoryId: cat }).expect(409)).body.code).toBe('CONFLICT');
  });

  it('validates references: category, images, allergen/dietary tag kinds, price rules', async () => {
    const cat = (await shop.admin.post('/api/admin/categories', { name: 'Mains' })).body.data.id;
    const allergen = (await shop.admin.post('/api/admin/tags', { name: 'Nuts', kind: 'allergen' })).body.data.id;
    const diet = (await shop.admin.post('/api/admin/tags', { name: 'Vegan', kind: 'dietary' })).body.data.id;
    const base = { name: 'Dish', priceCents: 1000, categoryId: cat };
    await shop.admin.post('/api/admin/menu', { ...base, categoryId: orphanId() }).expect(400);
    await shop.admin.post('/api/admin/menu', { ...base, imageIds: [orphanId()] }).expect(400);
    await shop.admin.post('/api/admin/menu', { ...base, allergenIds: [diet] }).expect(400);
    await shop.admin.post('/api/admin/menu', { ...base, tagIds: [allergen] }).expect(400);
    await shop.admin.post('/api/admin/menu', { ...base, priceCents: 10.5 }).expect(400);
    await shop.admin.post('/api/admin/menu', { ...base, priceCents: -1 }).expect(400);
    await shop.admin.post('/api/admin/menu', { ...base, compareAtPriceCents: 900 }).expect(400);
    await shop.admin.post('/api/admin/menu', { ...base, servesMin: 4, servesMax: 2 }).expect(400);
    const ok = await shop.admin.post('/api/admin/menu', { ...base, tagIds: [diet], allergenIds: [allergen], compareAtPriceCents: 1200, servesMin: 2, servesMax: 4, ingredients: ['rice'], badge: 'New' }).expect(201);
    expect(ok.body.data).toMatchObject({ compareAtPriceCents: 1200, tags: [{ slug: 'vegan', kind: 'dietary' }], allergens: [{ slug: 'nuts', kind: 'allergen' }], ingredients: ['rice'], badge: 'New' });
  });

  it('PATCH can clear compare-at price, badge and serves by sending null', async () => {
    const cat = (await shop.admin.post('/api/admin/categories', { name: 'Mains' })).body.data.id;
    const d = (await shop.admin.post('/api/admin/menu', { name: 'Dal', priceCents: 900, categoryId: cat, compareAtPriceCents: 1200, badge: 'New', servesMin: 2, servesMax: 3 }).expect(201)).body.data;
    const r = await shop.admin.patch(`/api/admin/menu/${d.id}`, { compareAtPriceCents: null, badge: null, servesMin: null, servesMax: null }).expect(200);
    expect(r.body.data.compareAtPriceCents).toBeUndefined();
    expect(r.body.data.badge).toBeUndefined();
    expect(r.body.data.servesMin).toBeUndefined();
    const [stored] = await db.select().from(t.menuItems).where(eq(t.menuItems.id, d.id));
    expect(stored).toMatchObject({ compareAtPriceCents: null, badge: null, servesMin: null, servesMax: null });
    // clearing one field leaves the others alone
    await shop.admin.patch(`/api/admin/menu/${d.id}`, { badge: 'Hot' }).expect(200);
    expect((await shop.admin.patch(`/api/admin/menu/${d.id}`, { badge: null }).expect(200)).body.data.badge || undefined).toBeUndefined();
    await shop.admin.patch(`/api/admin/menu/${d.id}`, { priceCents: null }).expect(400);
  });

  it('availability toggle removes a dish from the storefront and the order flow immediately', async () => {
    const m = await seedMenu(shop.admin);
    expect((await publicItems()).total).toBe(3);
    await shop.admin.patch(`/api/admin/menu/${m.dal.id}/availability`, { available: false }).expect(200);
    expect((await publicItems()).items.map((i: { id: string }) => i.id)).not.toContain(m.dal.id);
    await h.client().get(`/api/menu/items/${m.dal.slug}`).expect(404);
    await shop.admin.patch(`/api/admin/menu/${m.dal.id}/availability`, { available: true }).expect(200);
    await h.client().get(`/api/menu/items/${m.dal.slug}`).expect(200);
  });

  it('soft delete hides the dish, restore brings it back, and a taken slug blocks restore', async () => {
    const m = await seedMenu(shop.admin);
    await shop.admin.delete(`/api/admin/menu/${m.dal.id}`).expect(200);
    expect((await publicItems()).total).toBe(2);
    await shop.admin.get(`/api/admin/menu?deleted=true`).expect(200).then((r) => expect(r.body.data.items.map((i: { id: string }) => i.id)).toEqual([m.dal.id]));
    await shop.admin.delete(`/api/admin/menu/${m.dal.id}`).expect(404); // already deleted
    const reuse = await shop.admin.post('/api/admin/menu', { name: 'Dal Tadka', priceCents: 950, categoryId: m.categoryId }).expect(201);
    expect(reuse.body.data.slug).toBe('dal-tadka'); // slug is free again
    expect((await shop.admin.post(`/api/admin/menu/${m.dal.id}/restore`).expect(409)).body.code).toBe('CONFLICT');
    await shop.admin.delete(`/api/admin/menu/${reuse.body.data.id}`).expect(200);
    await shop.admin.post(`/api/admin/menu/${m.dal.id}/restore`).expect(200);
    expect((await publicItems()).total).toBe(3);
    const [live] = await db.select({ n: count() }).from(t.menuItems).where(and(eq(t.menuItems.slug, 'dal-tadka'), isNull(t.menuItems.deletedAt)));
    expect(live!.n).toBe(1);
  });

  it('reorders dishes and the storefront follows', async () => {
    const m = await seedMenu(shop.admin);
    await shop.admin.patch('/api/admin/menu/reorder', { ids: [m.naan.id, m.rice.id, m.dal.id] }).expect(200);
    expect((await publicItems()).items.map((i: { id: string }) => i.id)).toEqual([m.naan.id, m.rice.id, m.dal.id]);
    await shop.admin.patch('/api/admin/menu/reorder', { ids: [m.naan.id, orphanId()] }).expect(400);
  });

  it('featured flag drives ?featured=true', async () => {
    const m = await seedMenu(shop.admin);
    await shop.admin.patch(`/api/admin/menu/${m.rice.id}/featured`, { featured: true }).expect(200);
    expect((await publicItems('?featured=true')).items.map((i: { id: string }) => i.id)).toEqual([m.rice.id]);
  });

  it('public list: category/tag filters, text search, sorts and pagination', async () => {
    const m = await seedMenu(shop.admin);
    const sides = (await shop.admin.post('/api/admin/categories', { name: 'Sides' })).body.data;
    const veg = (await shop.admin.post('/api/admin/tags', { name: 'Vegan', kind: 'dietary' })).body.data.id;
    await shop.admin.patch(`/api/admin/menu/${m.rice.id}`, { categoryId: sides.id, tagIds: [veg] }).expect(200);
    expect((await publicItems(`?category=${sides.slug}`)).items.map((i: { id: string }) => i.id)).toEqual([m.rice.id]);
    expect((await publicItems('?tag=vegan')).total).toBe(1);
    expect((await publicItems('?q=garlic')).items.map((i: { id: string }) => i.id)).toEqual([m.naan.id]);
    expect((await publicItems('?sort=price_asc')).items.map((i: { priceCents: number }) => i.priceCents)).toEqual([333, 450, 900]);
    expect((await publicItems('?sort=price_desc')).items[0].priceCents).toBe(900);
    const p = await publicItems('?limit=2&page=2');
    expect(p).toMatchObject({ page: 2, limit: 2, total: 3, totalPages: 2 });
    expect(p.items).toHaveLength(1);
    expect((await publicItems('?category=nope')).total).toBe(0);
    await h.client().get('/api/menu/items?sort=drop-table').expect(400);
  });

  it('public categories/tags only include those with available dishes', async () => {
    const m = await seedMenu(shop.admin);
    await shop.admin.post('/api/admin/categories', { name: 'Empty' }).expect(201);
    await shop.admin.post('/api/admin/tags', { name: 'Unused', kind: 'general' }).expect(201);
    expect((await h.client().get('/api/menu/categories').expect(200)).body.data.map((c: { name: string }) => c.name)).toEqual(['Mains']);
    expect((await h.client().get('/api/menu/tags').expect(200)).body.data).toEqual([]);
    for (const d of [m.dal, m.rice, m.naan]) await shop.admin.patch(`/api/admin/menu/${d.id}/availability`, { available: false }).expect(200);
    expect((await h.client().get('/api/menu/categories').expect(200)).body.data).toEqual([]);
  });

  it('never exposes admin-only fields publicly', async () => {
    const m = await seedMenu(shop.admin);
    const item = (await h.client().get(`/api/menu/items/${m.dal.slug}`).expect(200)).body.data;
    for (const k of ['orderCount', 'sortOrder', 'deletedAt', 'createdAt']) expect(item).not.toHaveProperty(k);
  });
});

describe('staff access to the menu', () => {
  it('staff can list dishes and mark one unavailable (and available again), but nothing else on the menu', async () => {
    const m = await seedMenu(shop.admin);
    const staff = await loginAs(h, 'staff');
    expect((await staff.client.get('/api/admin/menu').expect(200)).body.data.total).toBe(3);
    await staff.client.patch(`/api/admin/menu/${m.dal.id}/availability`, { available: false }).expect(200);
    expect((await publicItems()).total).toBe(2);
    expect((await staff.client.get('/api/admin/menu').expect(200)).body.data.total).toBe(3); // still visible to staff so it can be switched back on
    await staff.client.patch(`/api/admin/menu/${m.dal.id}/availability`, { available: true }).expect(200);
    expect(await auditCount({ action: 'menu.availability', actorEmail: staff.email })).toBe(2);
    for (const [method, path, body] of [['post', '/api/admin/menu', { name: 'x', priceCents: 1, categoryId: m.categoryId }], ['patch', `/api/admin/menu/${m.dal.id}`, { priceCents: 1 }], ['delete', `/api/admin/menu/${m.dal.id}`, undefined], ['patch', `/api/admin/menu/${m.dal.id}/featured`, { featured: true }], ['get', `/api/admin/menu/${m.dal.id}`, undefined]] as const) {
      expect((await (staff.client[method] as (p: string, b?: object) => Promise<{ status: number }>)(path, body)).status, `${method} ${path}`).toBe(403);
    }
  });
});

describe('categories and tags', () => {
  it('blocks deleting a category that still has dishes, allows it once empty, then frees the slug', async () => {
    const m = await seedMenu(shop.admin);
    const r = await shop.admin.delete(`/api/admin/categories/${m.categoryId}`).expect(409);
    expect(r.body).toMatchObject({ code: 'CATEGORY_IN_USE', details: { dishCount: 3 } });
    for (const d of [m.dal, m.rice, m.naan]) await shop.admin.delete(`/api/admin/menu/${d.id}`).expect(200);
    await shop.admin.delete(`/api/admin/categories/${m.categoryId}`).expect(200);
    expect((await shop.admin.post('/api/admin/categories', { name: 'Mains' }).expect(201)).body.data.slug).toBe('mains');
  });
  it('lists counts, reorders, rejects duplicate slugs', async () => {
    const m = await seedMenu(shop.admin);
    const b = (await shop.admin.post('/api/admin/categories', { name: 'Desserts' })).body.data.id;
    const list = (await shop.admin.get('/api/admin/categories').expect(200)).body.data;
    expect(list.map((c: { name: string; dishCount: number }) => [c.name, c.dishCount])).toEqual([['Mains', 3], ['Desserts', 0]]);
    await shop.admin.patch('/api/admin/categories/reorder', { ids: [b, m.categoryId] }).expect(200);
    expect((await shop.admin.get('/api/admin/categories')).body.data.map((c: { name: string }) => c.name)).toEqual(['Desserts', 'Mains']);
    await shop.admin.post('/api/admin/categories', { name: 'Other', slug: 'mains' }).expect(409);
  });
  it('tag kind cannot change while in use; deleting a tag detaches it from dishes', async () => {
    const m = await seedMenu(shop.admin);
    const tag = (await shop.admin.post('/api/admin/tags', { name: 'Spicy', kind: 'general' })).body.data.id;
    await shop.admin.patch(`/api/admin/menu/${m.dal.id}`, { tagIds: [tag] }).expect(200);
    expect((await shop.admin.patch(`/api/admin/tags/${tag}`, { kind: 'allergen' }).expect(409)).body.code).toBe('CONFLICT');
    await shop.admin.patch(`/api/admin/tags/${tag}`, { name: 'Very spicy' }).expect(200);
    await shop.admin.delete(`/api/admin/tags/${tag}`).expect(200);
    expect((await shop.admin.get(`/api/admin/menu/${m.dal.id}`)).body.data.tags).toEqual([]);
    await shop.admin.post('/api/admin/tags', { name: 'Nuts', kind: 'allergen' }).expect(201);
    expect((await shop.admin.post('/api/admin/tags', { name: 'Nuts', kind: 'allergen' }).expect(409)).body.code).toBe('CONFLICT');
    await shop.admin.post('/api/admin/tags', { name: 'Nuts', kind: 'general' }).expect(201); // same name, other kind
    expect((await shop.admin.get('/api/admin/tags?kind=allergen')).body.data).toHaveLength(1);
  });
});

describe('storefront content', () => {
  it('home content is empty (never 404) before any edit, then editable and public', async () => {
    const empty = (await h.client().get('/api/public/home').expect(200)).body.data;
    expect(empty).toMatchObject({ hero: { headline: '', image: null, primaryCta: null }, trustItems: [], howItWorks: [], whyUs: [], cateringBanner: { active: false } });
    const body = {
      hero: { eyebrow: 'Home cooked', headline: 'Dinner, handled', subheadline: 'Family recipes', imageMediaId: null, primaryCta: { label: 'Order now', href: '/menu' }, secondaryCta: null },
      trustItems: [{ icon: 'leaf', label: 'Fresh daily' }], howItWorks: [{ icon: 'cart', title: 'Pick', body: 'Choose dishes' }], whyUs: [],
      cateringBanner: { active: true, title: 'Events', body: 'We cater', imageMediaId: null }, finalCta: { title: 'Hungry?', body: 'Order today' },
    };
    await shop.admin.put('/api/admin/content/home', body).expect(200);
    const pub = (await h.client().get('/api/public/home').expect(200)).body.data;
    expect(pub.hero).toMatchObject({ headline: 'Dinner, handled', primaryCta: { label: 'Order now', href: '/menu' } });
    expect(pub.trustItems).toEqual([{ icon: 'leaf', label: 'Fresh daily' }]);
    await shop.admin.put('/api/admin/content/home', { ...body, hero: { ...body.hero, imageMediaId: orphanId() } }).expect(400);
    await shop.admin.put('/api/admin/content/home', { ...body, hero: { ...body.hero, primaryCta: { label: 'x', href: 'javascript:alert(1)' } } }).expect(400);
  });

  it('testimonials: publish toggle controls visibility, reorder controls order', async () => {
    const mk = async (authorName: string, published: boolean) => (await shop.admin.post('/api/admin/testimonials', { quote: `Great ${authorName}`, authorName, rating: 5, published }).expect(201)).body.data.id as string;
    const [a, b, c] = [await mk('Ann', true), await mk('Bob', true), await mk('Cy', false)];
    expect((await h.client().get('/api/public/testimonials')).body.data.map((t: { authorName: string }) => t.authorName)).toEqual(['Ann', 'Bob']);
    await shop.admin.patch('/api/admin/testimonials/reorder', { ids: [c, b, a] }).expect(200);
    await shop.admin.patch(`/api/admin/testimonials/${c}`, { published: true }).expect(200);
    expect((await h.client().get('/api/public/testimonials')).body.data.map((t: { authorName: string }) => t.authorName)).toEqual(['Cy', 'Bob', 'Ann']);
    await shop.admin.patch(`/api/admin/testimonials/${a}`, { rating: 9 }).expect(400);
    await shop.admin.delete(`/api/admin/testimonials/${a}`).expect(200);
    expect((await shop.admin.get('/api/admin/testimonials')).body.data).toHaveLength(2);
  });

  it('FAQ answers have raw HTML stripped; unpublished FAQs stay private', async () => {
    const f = (await shop.admin.post('/api/admin/faqs', { question: 'Do you deliver?', answer: '**Yes** <script>alert(1)</script><img src=x onerror=alert(1)> to 10001', published: true }).expect(201)).body.data;
    await shop.admin.post('/api/admin/faqs', { question: 'Secret?', answer: 'draft', published: false }).expect(201);
    expect(f.answer).toBe('**Yes**  to 10001');
    expect((await h.client().get('/api/public/faqs')).body.data).toHaveLength(1);
  });

  it('services: slug routes, markdown body, unpublished hidden, duplicate slug rejected', async () => {
    const s = (await shop.admin.post('/api/admin/services', { title: 'Meal Prep', summary: 'Weekly meals', body: '# Plans\nDetails', published: true }).expect(201)).body.data;
    await shop.admin.post('/api/admin/services', { title: 'Hidden', summary: 'x', published: false }).expect(201);
    expect(s.slug).toBe('meal-prep');
    expect((await h.client().get('/api/public/services')).body.data.map((x: { slug: string }) => x.slug)).toEqual(['meal-prep']);
    expect((await h.client().get('/api/public/services/meal-prep').expect(200)).body.data.body).toBe('# Plans\nDetails');
    await h.client().get('/api/public/services/hidden').expect(404);
    expect((await shop.admin.post('/api/admin/services', { title: 'Other', slug: 'meal-prep', summary: 'x' }).expect(409)).body.code).toBe('CONFLICT');
  });
});

describe('audit trail', () => {
  it('every admin mutation above wrote an immutable audit row with actor, request id and before/after', async () => {
    const m = await seedMenu(shop.admin);
    await shop.admin.patch(`/api/admin/menu/${m.dal.id}`, { priceCents: 1000 }).expect(200);
    const [row] = await db.select().from(t.auditLogs).where(and(eq(t.auditLogs.action, 'menu.update'), eq(t.auditLogs.entityId, m.dal.id)));
    expect(row).toMatchObject({ actorEmail: shop.adminEmail, entityType: 'MenuItem', summary: 'Updated dish "Dal Tadka"' });
    expect(row!.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect((row!.changesBefore as { priceCents: number }).priceCents).toBe(900);
    expect((row!.changesAfter as { priceCents: number }).priceCents).toBe(1000);
    expect(await auditCount({ action: 'category.create' })).toBe(1);
    expect(await auditCount({ action: 'menu.create' })).toBe(3);
  });
  it('exposes no way to edit or delete audit entries', async () => {
    await seedMenu(shop.admin);
    const first = (await shop.admin.get('/api/admin/audit')).body.data.items[0];
    for (const m of ['patch', 'put', 'delete'] as const) expect((await shop.admin[m](`/api/admin/audit/${first.id}`, {})).status).toBe(404);
    expect((await shop.admin.post('/api/admin/audit', {})).status).toBe(404);
  });
  it('filters by action/entity/actor and date, newest first', async () => {
    await seedMenu(shop.admin);
    const all = (await shop.admin.get('/api/admin/audit?limit=100')).body.data;
    expect(all.items.length).toBeGreaterThanOrEqual(5);
    expect(all.items.map((i: { createdAt: string }) => i.createdAt)).toEqual([...all.items.map((i: { createdAt: string }) => i.createdAt)].sort().reverse());
    expect((await shop.admin.get('/api/admin/audit?action=menu.create')).body.data.total).toBe(3);
    expect((await shop.admin.get('/api/admin/audit?entityType=Category')).body.data.total).toBe(1);
    expect((await shop.admin.get('/api/admin/audit?from=2000-01-01&to=2000-01-02')).body.data.total).toBe(0);
    await shop.admin.get('/api/admin/audit?from=nope').expect(400);
  });
});

describe('dish references and validation details', () => {
  it('reports the failing field with the same details the model hook used', async () => {
    const cat = (await shop.admin.post('/api/admin/categories', { name: 'Mains' })).body.data.id;
    const allergen = (await shop.admin.post('/api/admin/tags', { name: 'Nuts', kind: 'allergen' })).body.data.id;
    const diet = (await shop.admin.post('/api/admin/tags', { name: 'Vegan', kind: 'dietary' })).body.data.id;
    const base = { name: 'Dish', priceCents: 1000, categoryId: cat };
    const fail = async (extra: object) => (await shop.admin.post('/api/admin/menu', { ...base, ...extra }).expect(400)).body;
    expect(await fail({ allergenIds: [diet] })).toMatchObject({ code: 'VALIDATION_ERROR', details: [{ path: ['allergenIds'], message: 'allergenIds must reference tags of kind "allergen"' }] });
    expect(await fail({ tagIds: [allergen] })).toMatchObject({ details: [{ path: ['tagIds'], message: 'tagIds must reference non-allergen tags' }] });
    expect(await fail({ tagIds: [diet], allergenIds: [diet] })).toMatchObject({ details: expect.arrayContaining([{ path: ['tagIds'], message: 'a tag may appear only once across tagIds and allergenIds' }]) });
    expect(await fail({ tagIds: [orphanId()] })).toMatchObject({ details: [{ path: ['tagIds'], message: 'tagIds must reference non-allergen tags' }] });
    expect(await fail({ compareAtPriceCents: 1000 })).toMatchObject({ details: [{ path: ['compareAtPriceCents'], message: 'compareAtPriceCents must be greater than priceCents' }] });
    expect(await fail({ servesMin: 4, servesMax: 2 })).toMatchObject({ details: [{ path: ['servesMax'], message: 'servesMax must be >= servesMin' }] });
    expect(await fail({ categoryId: orphanId() })).toMatchObject({ details: [{ path: ['categoryId'], message: 'category does not exist or was deleted' }] });
    expect(await fail({ imageIds: [orphanId()] })).toMatchObject({ message: 'Some images do not exist', details: [{ path: ['imageIds'], message: 'unknown media id' }] });
  });

  it('PATCH validates the merged state (a new price must stay below the existing compare-at price)', async () => {
    const cat = (await shop.admin.post('/api/admin/categories', { name: 'Mains' })).body.data.id;
    const d = (await shop.admin.post('/api/admin/menu', { name: 'Dal', priceCents: 900, categoryId: cat, compareAtPriceCents: 1200, servesMin: 2, servesMax: 3 }).expect(201)).body.data;
    await shop.admin.patch(`/api/admin/menu/${d.id}`, { priceCents: 1300 }).expect(400);
    await shop.admin.patch(`/api/admin/menu/${d.id}`, { servesMax: 1 }).expect(400);
    await shop.admin.patch(`/api/admin/menu/${d.id}`, { priceCents: 1100 }).expect(200);
    await shop.admin.patch(`/api/admin/menu/${orphanId()}`, { priceCents: 1 }).expect(404);
  });

  it('dishes cannot move into or be created in a deleted category; restoring into one is a 409', async () => {
    const m = await seedMenu(shop.admin);
    const other = (await shop.admin.post('/api/admin/categories', { name: 'Sides' })).body.data.id;
    await shop.admin.delete(`/api/admin/menu/${m.dal.id}`).expect(200);
    for (const d of [m.rice, m.naan]) await shop.admin.patch(`/api/admin/menu/${d.id}`, { categoryId: other }).expect(200);
    await shop.admin.delete(`/api/admin/categories/${m.categoryId}`).expect(200);
    expect((await shop.admin.post(`/api/admin/menu/${m.dal.id}/restore`).expect(409)).body.message).toMatch(/category was deleted/);
    await shop.admin.post('/api/admin/menu', { name: 'New', priceCents: 100, categoryId: m.categoryId }).expect(400);
    await shop.admin.patch(`/api/admin/menu/${m.rice.id}`, { categoryId: m.categoryId }).expect(400);
  });

  it('keeps images in order (first is primary), replaces them atomically and ignores repeats', async () => {
    const m = await seedMenu(shop.admin);
    const [a, b, c] = [await createMedia(), await createMedia(), await createMedia()];
    const ids = async () => (await shop.admin.get(`/api/admin/menu/${m.dal.id}`)).body.data.images.map((i: { id: string }) => i.id);
    await shop.admin.patch(`/api/admin/menu/${m.dal.id}`, { imageIds: [b.id, a.id, b.id] }).expect(200);
    expect(await ids()).toEqual([b.id, a.id]);
    await shop.admin.patch(`/api/admin/menu/${m.dal.id}`, { imageIds: [c.id, a.id] }).expect(200);
    expect(await ids()).toEqual([c.id, a.id]);
    await shop.admin.patch(`/api/admin/menu/${m.dal.id}`, { imageIds: [c.id, orphanId()] }).expect(400);
    expect(await ids()).toEqual([c.id, a.id]); // the failed replace changed nothing
    await shop.admin.patch(`/api/admin/menu/${m.dal.id}`, { name: 'Renamed' }).expect(200);
    expect(await ids()).toEqual([c.id, a.id]); // an unrelated patch leaves images alone
    const many = await Promise.all(Array.from({ length: 11 }, () => createMedia()));
    await shop.admin.patch(`/api/admin/menu/${m.dal.id}`, { imageIds: many.map((x) => x.id) }).expect(400);
    await shop.admin.patch(`/api/admin/menu/${m.dal.id}`, { imageIds: many.slice(0, 10).map((x) => x.id) }).expect(200);
    expect(await ids()).toHaveLength(10);
    await shop.admin.patch(`/api/admin/menu/${m.dal.id}`, { imageIds: [] }).expect(200);
    expect(await ids()).toEqual([]);
  });

  it('replacing tags leaves allergens alone and vice versa; tag order is stable', async () => {
    const m = await seedMenu(shop.admin);
    const mk = async (name: string, kind: string) => (await shop.admin.post('/api/admin/tags', { name, kind })).body.data.id as string;
    const [vegan, spicy, nuts, milk] = [await mk('Vegan', 'dietary'), await mk('Spicy', 'general'), await mk('Nuts', 'allergen'), await mk('Milk', 'allergen')];
    await shop.admin.patch(`/api/admin/menu/${m.dal.id}`, { tagIds: [vegan, spicy], allergenIds: [nuts] }).expect(200);
    let d = (await shop.admin.patch(`/api/admin/menu/${m.dal.id}`, { allergenIds: [milk] }).expect(200)).body.data;
    expect(d.tags.map((x: { id: string }) => x.id).sort()).toEqual([vegan, spicy].sort());
    expect(d.allergens.map((x: { id: string }) => x.id)).toEqual([milk]);
    d = (await shop.admin.patch(`/api/admin/menu/${m.dal.id}`, { tagIds: [] }).expect(200)).body.data;
    expect(d.tags).toEqual([]);
    expect(d.allergens.map((x: { id: string }) => x.id)).toEqual([milk]);
  });

  it('category dish counts ignore deleted dishes', async () => {
    const m = await seedMenu(shop.admin);
    await shop.admin.delete(`/api/admin/menu/${m.dal.id}`).expect(200);
    expect((await shop.admin.get('/api/admin/categories')).body.data[0].dishCount).toBe(2);
    const r = await shop.admin.patch(`/api/admin/categories/${m.categoryId}`, { name: 'Mains!' }).expect(200);
    expect(r.body.data).toMatchObject({ name: 'Mains!', dishCount: 2 });
  });
});

describe('text handling and injection', () => {
  it('strips markup from names and rejects names that are nothing but markup', async () => {
    const cat = (await shop.admin.post('/api/admin/categories', { name: '<i>Mains</i>' })).body.data;
    expect(cat.name).toBe('Mains');
    const d = (await shop.admin.post('/api/admin/menu', { name: '<b>Hot</b> dal<script>alert(1)</script>', description: '<img src=x onerror=alert(1)>Tasty', priceCents: 100, categoryId: cat.id, badge: '<u>New</u>', ingredients: ['<b>rice</b>'] }).expect(201)).body.data;
    expect(d).toMatchObject({ name: 'Hot dal', description: 'Tasty', badge: 'New', ingredients: ['rice'] });
    await shop.admin.post('/api/admin/menu', { name: '<b></b>', priceCents: 100, categoryId: cat.id }).expect(400);
    await shop.admin.post('/api/admin/tags', { name: '<b></b>', kind: 'general' }).expect(400);
  });

  it('operator-like JSON in bodies and queries is rejected or treated as a literal string', async () => {
    const m = await seedMenu(shop.admin);
    await shop.admin.post('/api/admin/menu', { name: { $ne: null }, priceCents: 100, categoryId: m.categoryId }).expect(400);
    await shop.admin.post('/api/admin/menu', { name: 'x', priceCents: { $gt: 0 }, categoryId: m.categoryId }).expect(400);
    await shop.admin.patch(`/api/admin/menu/${m.dal.id}`, { categoryId: { $ne: null } }).expect(400);
    await shop.admin.patch('/api/admin/menu/reorder', { ids: [{ $ne: null }] }).expect(400);
    for (const qs of ['category[$ne]=x', 'tag[$regex]=.*', 'category=$ne', 'tag=.*']) {
      const r = await h.client().get(`/api/menu/items?${qs}`);
      expect([200, 400], qs).toContain(r.status);
      if (r.status === 200) expect(r.body.data.total, qs).toBe(3); // an unknown key is ignored, never read as an operator
    }
    await h.client().get(`/api/menu/items/${encodeURIComponent("' or 1=1 --")}`).expect(400);
    for (const q of ["'; drop table menu_items; --", '" or ""="', '%', '_', '\\', '&|!:*', '$ne']) {
      const r = await h.client().get(`/api/menu/items?q=${encodeURIComponent(q)}`);
      expect(r.status, q).toBe(200);
      expect((await shop.admin.get('/api/admin/menu?q=' + encodeURIComponent(q)).expect(200)).body.data.total, q).toBe(0);
    }
    expect((await publicItems()).total).toBe(3);
  });

  it('LIKE wildcards in the admin search are literal', async () => {
    const cat = (await shop.admin.post('/api/admin/categories', { name: 'Mains' })).body.data.id;
    await shop.admin.post('/api/admin/menu', { name: '100% Veg Thali', priceCents: 100, categoryId: cat }).expect(201);
    await shop.admin.post('/api/admin/menu', { name: 'Plain Rice', priceCents: 100, categoryId: cat }).expect(201);
    expect((await shop.admin.get('/api/admin/menu?q=' + encodeURIComponent('%'))).body.data.total).toBe(1);
    expect((await shop.admin.get('/api/admin/menu?q=veg')).body.data.total).toBe(1);
    expect((await shop.admin.get('/api/admin/menu?q=_')).body.data.total).toBe(0);
  });

  it('text search ranks name matches above description matches', async () => {
    const cat = (await shop.admin.post('/api/admin/categories', { name: 'Mains' })).body.data.id;
    const desc = (await shop.admin.post('/api/admin/menu', { name: 'Aloo Gobi', description: 'with a hint of paneer', priceCents: 100, categoryId: cat }).expect(201)).body.data.id;
    const name = (await shop.admin.post('/api/admin/menu', { name: 'Palak Paneer', priceCents: 100, categoryId: cat }).expect(201)).body.data.id;
    expect((await publicItems('?q=paneer')).items.map((i: { id: string }) => i.id)).toEqual([name, desc]);
    expect((await publicItems('?q=paneer&sort=newest')).items).toHaveLength(2);
    expect((await publicItems('?q=paneer&category=nope')).total).toBe(0);
  });

  it('popular sort follows orderCount', async () => {
    const m = await seedMenu(shop.admin);
    await db.update(t.menuItems).set({ orderCount: 7 }).where(eq(t.menuItems.id, m.naan.id));
    await db.update(t.menuItems).set({ orderCount: 3 }).where(eq(t.menuItems.id, m.rice.id));
    expect((await publicItems('?sort=popular')).items.map((i: { id: string }) => i.id)).toEqual([m.naan.id, m.rice.id, m.dal.id]);
  });
});

describe('concurrency over HTTP', () => {
  it('two simultaneous creates with the same explicit slug: exactly one wins, the other gets 409', async () => {
    const cat = (await shop.admin.post('/api/admin/categories', { name: 'Mains' })).body.data.id;
    const rs = await Promise.all([1, 2, 3, 4].map((i) => shop.admin.post('/api/admin/menu', { name: `Dish ${i}`, slug: 'same-slug', priceCents: 100, categoryId: cat })));
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409, 409, 409]);
    expect(rs.filter((r) => r.status === 409).every((r) => r.body.code === 'CONFLICT')).toBe(true);
  });

  it('simultaneous creates with the same name all succeed with distinct slugs and distinct sort orders', async () => {
    const cat = (await shop.admin.post('/api/admin/categories', { name: 'Mains' })).body.data.id;
    const rs = await Promise.all(Array.from({ length: 6 }, () => shop.admin.post('/api/admin/menu', { name: 'Butter Chicken', priceCents: 100, categoryId: cat })));
    expect(rs.map((r) => r.status)).toEqual(Array(6).fill(201));
    expect(new Set(rs.map((r) => r.body.data.slug)).size).toBe(6);
    expect(new Set(rs.map((r) => r.body.data.sortOrder)).size).toBe(6);
  });

  it('reorder racing with creates keeps sort orders unique', async () => {
    const m = await seedMenu(shop.admin);
    const ids = [m.naan.id, m.rice.id, m.dal.id];
    const rs = await Promise.all([
      shop.admin.patch('/api/admin/menu/reorder', { ids }),
      ...Array.from({ length: 5 }, (_, i) => shop.admin.post('/api/admin/menu', { name: `Extra ${i}`, priceCents: 100, categoryId: m.categoryId })),
      shop.admin.patch('/api/admin/menu/reorder', { ids: [...ids].reverse() }),
    ]);
    expect(rs.every((r) => r.status === 200 || r.status === 201)).toBe(true);
    const orders = (await shop.admin.get('/api/admin/menu?limit=100')).body.data.items.map((i: { sortOrder: number }) => i.sortOrder);
    expect(orders).toHaveLength(8);
    expect(new Set(orders).size).toBe(8);
  });
});

describe('storefront content details', () => {
  const emptyHome = { hero: { eyebrow: '', headline: '', subheadline: '', imageMediaId: null, primaryCta: null, secondaryCta: null }, trustItems: [], howItWorks: [], whyUs: [], cateringBanner: { active: false, title: '', body: '', imageMediaId: null }, finalCta: { title: '', body: '' } };

  it('home content may be completely empty, and every PUT replaces the lists wholesale', async () => {
    const saved = (await shop.admin.put('/api/admin/content/home', emptyHome).expect(200)).body.data;
    expect(saved).toMatchObject(emptyHome);
    expect(saved.updatedAt).toEqual(expect.any(String));
    const full = {
      ...emptyHome,
      hero: { ...emptyHome.hero, headline: 'Hi', primaryCta: { label: 'Order', href: '/menu' }, secondaryCta: { label: 'Docs', href: 'https://example.test/x' } },
      trustItems: [{ icon: 'leaf', label: 'A' }, { icon: 'star', label: 'B' }, { icon: 'heart', label: 'C' }],
      howItWorks: [{ icon: 'cart', title: 'One', body: 'x' }, { icon: 'clock', title: 'Two', body: 'y' }],
      whyUs: [{ icon: 'star', title: 'Why', body: 'z' }],
    };
    expect((await shop.admin.put('/api/admin/content/home', full).expect(200)).body.data).toMatchObject(full);
    const again = { ...full, trustItems: [{ icon: 'heart', label: 'C' }], howItWorks: [], whyUs: [{ icon: 'a', title: 'T', body: 'B' }, { icon: 'b', title: 'T2', body: 'B2' }] };
    await shop.admin.put('/api/admin/content/home', again).expect(200);
    expect((await shop.admin.get('/api/admin/content/home').expect(200)).body.data).toMatchObject(again);
    const pub = (await h.client().get('/api/public/home').expect(200)).body.data;
    expect(pub).toMatchObject({ trustItems: again.trustItems, howItWorks: [], whyUs: again.whyUs, hero: { secondaryCta: { href: 'https://example.test/x' } } });
    expect(await db.select().from(t.homeContent)).toHaveLength(1);
    await shop.admin.put('/api/admin/content/home', { ...emptyHome, hero: { ...emptyHome.hero, primaryCta: null, secondaryCta: null } }).expect(200);
    expect((await shop.admin.get('/api/admin/content/home')).body.data.hero).toMatchObject({ primaryCta: null, secondaryCta: null });
  });

  it('home content rejects bad icons, unsafe links, oversized lists, and keeps the old content when a PUT fails', async () => {
    const ok = { ...emptyHome, trustItems: [{ icon: 'leaf', label: 'Fresh' }] };
    await shop.admin.put('/api/admin/content/home', ok).expect(200);
    await shop.admin.put('/api/admin/content/home', { ...ok, trustItems: [{ icon: 'Bad Icon', label: 'x' }] }).expect(400);
    await shop.admin.put('/api/admin/content/home', { ...ok, hero: { ...ok.hero, primaryCta: { label: 'Go', href: '//evil.test' } } }).expect(400);
    await shop.admin.put('/api/admin/content/home', { ...ok, trustItems: Array.from({ length: 9 }, () => ({ icon: 'leaf', label: 'x' })) }).expect(400);
    await shop.admin.put('/api/admin/content/home', { ...ok, trustItems: [{ icon: 'leaf', label: 'Changed' }], hero: { ...ok.hero, imageMediaId: orphanId() } }).expect(400);
    expect((await shop.admin.get('/api/admin/content/home')).body.data.trustItems).toEqual([{ icon: 'leaf', label: 'Fresh' }]);
  });

  it('simultaneous home PUTs end in exactly one of the submitted states', async () => {
    const variants = [1, 2, 3, 4, 5, 6].map((n) => ({ ...emptyHome, trustItems: Array.from({ length: n }, (_, i) => ({ icon: 'leaf', label: `v${n}-${i}` })), whyUs: [{ icon: 'star', title: `t${n}`, body: 'b' }] }));
    const rs = await Promise.all(variants.map((v) => shop.admin.put('/api/admin/content/home', v)));
    expect(rs.map((r) => r.status)).toEqual(Array(6).fill(200));
    const final = (await shop.admin.get('/api/admin/content/home')).body.data;
    expect(variants.some((v) => JSON.stringify(v.trustItems) === JSON.stringify(final.trustItems) && v.whyUs[0]!.title === final.whyUs[0].title && final.whyUs.length === 1)).toBe(true);
  });

  it('testimonials: rating can be cleared with null, avatars must exist and are returned publicly', async () => {
    const avatar = await createMedia();
    const t1 = (await shop.admin.post('/api/admin/testimonials', { quote: 'Lovely', authorName: 'Ann', authorDetail: 'Regular', rating: 4, avatarMediaId: avatar.id, published: true }).expect(201)).body.data;
    expect(t1).toMatchObject({ rating: 4, avatarMediaId: avatar.id, authorDetail: 'Regular' });
    await shop.admin.post('/api/admin/testimonials', { quote: 'x', authorName: 'y', avatarMediaId: orphanId() }).expect(400);
    await shop.admin.patch(`/api/admin/testimonials/${t1.id}`, { avatarMediaId: orphanId() }).expect(400);
    const pub = (await h.client().get('/api/public/testimonials')).body.data;
    expect(pub[0]).toMatchObject({ authorName: 'Ann', rating: 4, avatar: { id: avatar.id } });
    const cleared = (await shop.admin.patch(`/api/admin/testimonials/${t1.id}`, { rating: null, avatarMediaId: null }).expect(200)).body.data;
    expect(cleared.rating).toBeUndefined();
    expect(cleared.avatarMediaId).toBeNull();
    expect(cleared.quote).toBe('Lovely'); // untouched
    await shop.admin.patch(`/api/admin/testimonials/${t1.id}`, { rating: 0 }).expect(400);
    await shop.admin.patch(`/api/admin/testimonials/${orphanId()}`, { published: true }).expect(404);
    await shop.admin.delete(`/api/admin/testimonials/${orphanId()}`).expect(404);
  });

  it('FAQ and service markdown keeps markdown syntax but loses raw HTML', async () => {
    const f = (await shop.admin.post('/api/admin/faqs', { question: 'Q?', answer: '**bold** <img src=x onerror=alert(1)> and <script>x</script>ok\n> quote', published: true }).expect(201)).body.data;
    expect(f.answer).toBe('**bold**  and ok\n> quote');
    expect((await shop.admin.patch(`/api/admin/faqs/${f.id}`, { answer: 'new <b>x</b>' }).expect(200)).body.data.answer).toBe('new x');
    const s = (await shop.admin.post('/api/admin/services', { title: 'T', summary: 'S', body: '# H\n<iframe src=//x></iframe>' }).expect(201)).body.data;
    expect(s.body).toBe('# H');
    await shop.admin.post('/api/admin/faqs', { question: 'Q', answer: '<b></b>' }).expect(400);
  });

  it('FAQs and services: reorder, publish toggles and unknown ids', async () => {
    const mk = async (q: string) => (await shop.admin.post('/api/admin/faqs', { question: q, answer: 'a', published: true }).expect(201)).body.data.id as string;
    const [a, b, c] = [await mk('A?'), await mk('B?'), await mk('C?')];
    await shop.admin.patch('/api/admin/faqs/reorder', { ids: [c, a, b] }).expect(200);
    expect((await h.client().get('/api/public/faqs')).body.data.map((x: { question: string }) => x.question)).toEqual(['C?', 'A?', 'B?']);
    await shop.admin.patch(`/api/admin/faqs/${a}`, { published: false }).expect(200);
    expect((await h.client().get('/api/public/faqs')).body.data).toHaveLength(2);
    expect((await shop.admin.get('/api/admin/faqs')).body.data.map((x: { id: string }) => x.id)).toEqual([c, a, b]);
    await shop.admin.patch('/api/admin/faqs/reorder', { ids: [c, orphanId()] }).expect(400);
    await shop.admin.delete(`/api/admin/faqs/${b}`).expect(200);
    await shop.admin.delete(`/api/admin/faqs/${b}`).expect(404);

    const s1 = (await shop.admin.post('/api/admin/services', { title: 'One', summary: 's', published: true }).expect(201)).body.data;
    const s2 = (await shop.admin.post('/api/admin/services', { title: 'Two', summary: 's', published: true }).expect(201)).body.data;
    await shop.admin.patch('/api/admin/services/reorder', { ids: [s2.id, s1.id] }).expect(200);
    expect((await h.client().get('/api/public/services')).body.data.map((x: { slug: string }) => x.slug)).toEqual(['two', 'one']);
    expect((await shop.admin.patch(`/api/admin/services/${s2.id}`, { slug: 'one' }).expect(409)).body.code).toBe('CONFLICT');
    await shop.admin.patch(`/api/admin/services/${s2.id}`, { slug: 'two' }).expect(200); // own slug is not a conflict
    await shop.admin.patch(`/api/admin/services/${s2.id}`, { slug: 'Not A Slug' }).expect(400);
    await shop.admin.post('/api/admin/services', { title: 'Dup', slug: 'Not A Slug', summary: 's' }).expect(400);
    const dup = (await shop.admin.post('/api/admin/services', { title: 'One', summary: 's' }).expect(201)).body.data;
    expect(dup.slug).toBe('one-2');
  });

  it('simultaneous service creates: one explicit slug wins, generated slugs never collide', async () => {
    const same = await Promise.all([1, 2, 3].map((i) => shop.admin.post('/api/admin/services', { title: `S${i}`, slug: 'dup', summary: 's' })));
    expect(same.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    const gen = await Promise.all(Array.from({ length: 5 }, () => shop.admin.post('/api/admin/services', { title: 'Same title', summary: 's' })));
    expect(gen.map((r) => r.status)).toEqual(Array(5).fill(201));
    expect(new Set(gen.map((r) => r.body.data.slug)).size).toBe(5);
    expect(new Set(gen.map((r) => r.body.data.sortOrder)).size).toBe(5);
  });
});
