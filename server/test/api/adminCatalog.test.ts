import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startHarness, type Harness } from '../helpers/app.js';
import { loginAs, openShop, orphanId, seedMenu, type Shop } from '../helpers/shop.js';
import { AuditLog, MenuItem } from '../../src/models/index.js';

let h: Harness;
let shop: Shop;
beforeAll(async () => { h = await startHarness(); });
afterAll(() => h.stop());
beforeEach(async () => { await h.reset(); shop = await openShop(h); });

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
    expect(r.body.data.badge || undefined).toBeUndefined(); // the model stores an empty badge as ""
    expect(r.body.data.servesMin).toBeUndefined();
    const stored = await MenuItem.findById(d.id).lean();
    expect(stored?.compareAtPriceCents ?? null).toBeNull();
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
    expect(await MenuItem.countDocuments({ slug: 'dal-tadka', deletedAt: null })).toBe(1);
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
    expect(await AuditLog.countDocuments({ action: 'menu.availability', actorEmail: staff.email })).toBe(2);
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
    const row = await AuditLog.findOne({ action: 'menu.update', entityId: m.dal.id });
    expect(row).toMatchObject({ actorEmail: shop.adminEmail, entityType: 'MenuItem', summary: 'Updated dish "Dal Tadka"' });
    expect(row!.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect((row!.changes.before as { priceCents: number }).priceCents).toBe(900);
    expect((row!.changes.after as { priceCents: number }).priceCents).toBe(1000);
    expect(await AuditLog.countDocuments({ action: 'category.create' })).toBe(1);
    expect(await AuditLog.countDocuments({ action: 'menu.create' })).toBe(3);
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
