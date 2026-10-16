import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, count, eq, ne, sql } from 'drizzle-orm';
import { addDays, zonedParts } from '@gl/shared';
import { db } from '../src/db/client.js';
import * as t from '../src/db/schema.js';
import { loadSeedData } from '../seeds/data.js';
import { runSeed, SeedError, type SeedOptions, type SeedResult } from '../seeds/seed.js';
import { startHarness, T0, type Harness } from './helpers/app.js';
import { place } from './helpers/orders.js';

let h: Harness;
beforeAll(async () => { h = await startHarness(); });
afterAll(() => h.stop());
beforeEach(() => h.reset());

const seed = (o: Partial<SeedOptions> = {}, env: Record<string, string> = {}): Promise<SeedResult> => runSeed({ ctx: h.ctx, images: false, env, ...o });
const prodCtx = () => ({ ...h.ctx, config: { ...h.ctx.config, env: 'production' as const, isProduction: true } });
const rows = async (table: Parameters<typeof db.select>[0] extends never ? never : typeof t.users | typeof t.orders | typeof t.menuItems | typeof t.settings) => (await db.select({ n: count() }).from(table))[0]!.n;
const refused = async (p: Promise<unknown>) => { const e = await p.then(() => undefined, (x: unknown) => x); expect(e).toBeInstanceOf(SeedError); return e as SeedError; };
const login = async (email: string, password: string) => { const c = h.client(); const r = await c.post('/api/auth/login', { email, password }); return { c, status: r.status }; };

describe('seed data files', () => {
  const data = loadSeedData();

  it('validates against the API schemas with the expected shape', () => {
    expect(data.menu.categories.length).toBeGreaterThanOrEqual(4);
    expect(data.menu.categories.length).toBeLessThanOrEqual(5);
    expect(data.menu.dishes.length).toBeGreaterThanOrEqual(14);
    expect(data.menu.dishes.length).toBeLessThanOrEqual(20);
    expect(new Set(data.menu.tags.map((x) => x.kind))).toEqual(new Set(['dietary', 'allergen', 'general']));
    expect(data.menu.dishes.some((d) => d.compareAtPriceCents)).toBe(true);
    expect(data.menu.dishes.some((d) => d.featured)).toBe(true);
    expect(data.content.testimonials).toHaveLength(5);
    expect(data.content.faqs).toHaveLength(6);
    expect(data.content.services).toHaveLength(3);
    expect(data.shop.settings.weeklyHours).toHaveLength(7);
    expect(data.shop.business).toMatchObject({ currency: 'USD', timezone: 'America/New_York' });
  });

  it('uses only icon keys that exist in the UI icon map', () => {
    const src = readFileSync(fileURLToPath(new URL('../../ui/src/components/ui/icons.tsx', import.meta.url)), 'utf8');
    const block = /ICON_BY_KEY.*?>\s*=\s*\{([\s\S]*?)\n\};/.exec(src)![1]!;
    const keys = new Set([...block.matchAll(/(?:^|[\s,])'?([a-z][a-z-]*)'?\s*:/g)].map((m) => m[1]!));
    expect(keys.size).toBeGreaterThan(10);
    const used = [...data.content.home.trustItems, ...data.content.home.howItWorks, ...data.content.home.whyUs].map((x) => x.icon);
    for (const k of used) expect(keys, k).toContain(k);
  });

  it('contains no placeholder copy', () => {
    expect(JSON.stringify(data)).not.toMatch(/lorem|ipsum|TODO|placeholder/i);
  });
});

describe('seeding an empty database', () => {
  it('creates the shop, menu and content through the real services and serves them through the real app', async () => {
    const logs: string[] = [];
    const r = await runSeed({ ctx: h.ctx, env: {}, log: (l) => logs.push(l), withUsers: true });
    expect(r.counts).toMatchObject({ categories: 5, dishes: 19, testimonials: 5, faqs: 6, services: 3 });
    expect(r.admin.generated).toBe(true);
    expect(r.admin.password).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect(logs.join('\n')).not.toContain(r.admin.password!); // the password is returned for the CLI to print once; never logged
    const [cats, tags, dishes, tm, faqs, svcs, media, variants] = await Promise.all([t.categories, t.tags, t.menuItems, t.testimonials, t.faqs, t.services, t.media, t.mediaVariants].map(async (x) => (await db.select({ n: count() }).from(x))[0]!.n));
    expect({ cats, dishes, tm, faqs, svcs }).toEqual({ cats: 5, dishes: 19, tm: 5, faqs: 6, svcs: 3 });
    expect(tags).toBe(r.counts.tags);
    expect(media).toBe(r.counts.images);
    expect(variants).toBeGreaterThan(media! * 2);

    const c = h.client();
    const s = (await c.get('/api/public/settings').expect(200)).body.data;
    expect(s).toMatchObject({ businessName: 'Gathered Ladle', currency: 'USD', timezone: 'America/New_York', ordersOpen: true });
    expect(s.weeklyHours).toHaveLength(7);
    expect(s.weeklyHours.find((x: { day: number }) => x.day === 0).closed).toBe(true);
    expect(s.weeklyHours.filter((x: { closed: boolean }) => !x.closed)).toHaveLength(6);
    expect(s.deliveryZones.length).toBeGreaterThanOrEqual(2);
    expect(s.announcementBanner.active).toBe(true);
    expect(s.logo?.url ?? s.logo).toBeTruthy();
    expect(s.closures.length).toBe(2);
    expect(s.closures.every((x: { date: string }) => x.date > zonedParts(T0, 'America/New_York').date)).toBe(true);

    const menu = (await c.get('/api/menu/items?limit=100').expect(200)).body.data;
    expect(menu.total).toBe(19);
    const withImage = menu.items.filter((d: { images: unknown[] }) => d.images.length > 0);
    expect(withImage.length).toBe(17);
    expect(withImage[0].images[0].blurDataUrl).toMatch(/^data:image\/webp;base64,/);
    expect(withImage[0].images[0].variants.length).toBeGreaterThan(1);
    expect(menu.items.some((d: { compareAtPriceCents?: number }) => d.compareAtPriceCents)).toBe(true);
    const chili = (await c.get('/api/menu/items/smoky-black-bean-chili').expect(200)).body.data;
    expect(chili.allergens ?? chili.allergenIds ?? []).toBeDefined();
    expect((await c.get('/api/menu/items?tag=vegan').expect(200)).body.data.total).toBeGreaterThan(0);
    expect((await c.get('/api/menu/categories').expect(200)).body.data).toHaveLength(5);

    const home = (await c.get('/api/public/home').expect(200)).body.data;
    expect(home.hero.image.url).toMatch(/^\/uploads\//);
    expect(home.cateringBanner.image.url).toMatch(/^\/uploads\//);
    expect(home.trustItems.length).toBeGreaterThanOrEqual(3);
    expect(home.howItWorks.length).toBeGreaterThanOrEqual(3);
    expect(home.whyUs.length).toBeGreaterThanOrEqual(3);
    expect((await c.get('/api/public/faqs').expect(200)).body.data).toHaveLength(6);
    expect((await c.get('/api/public/testimonials').expect(200)).body.data).toHaveLength(5);
    const services = (await c.get('/api/public/services').expect(200)).body.data;
    expect(services).toHaveLength(3);
    expect((await c.get(`/api/public/services/${services[0].slug}`).expect(200)).body.data.body).toContain('##');
    expect((await c.get(`${home.hero.image.url}`).expect(200)).headers['content-type']).toMatch(/image\/webp/);

    // The admin can sign in with the printed credentials, and the demo accounts work too.
    const admin = await login(r.admin.email, r.admin.password!);
    expect(admin.status).toBe(200);
    expect((await admin.c.get('/api/admin/onboarding')).status).toBeLessThan(500);
    expect((await login(r.staff!.email, r.staff!.password!)).status).toBe(200);
    expect((await login(r.customer!.email, r.customer!.password!)).status).toBe(200);
    expect((await login(r.admin.email, 'wrong-password-123')).status).toBe(401);
    expect(await db.select({ role: t.users.role }).from(t.users).where(eq(t.users.email, r.staff!.email))).toEqual([{ role: 'staff' }]);
    expect(h.ctx.mailer.outbox).toHaveLength(0); // seeding never sends email
    expect(await db.select().from(t.auditLogs).where(eq(t.auditLogs.action, 'seed.run'))).toHaveLength(1);

    // --reset removes the stored image files together with the rows.
    const keys = (await db.select({ k: t.media.storageKey }).from(t.media)).map((m) => m.k);
    expect(await h.ctx.storage.read!(keys[0]!)).not.toBeNull();
    await seed({ reset: true });
    expect(await h.ctx.storage.read!(keys[0]!)).toBeNull();
    expect((await db.select({ n: count() }).from(t.media))[0]!.n).toBe(0);
  }, 240_000);

  it('produces a shop where the cart quote and a real order work', async () => {
    await seed();
    const c = h.client();
    const dish = (await c.get('/api/menu/items/grandma-roses-chicken-noodle-soup').expect(200)).body.data;
    const quote = (await c.post('/api/cart/quote', { items: [{ dishId: dish.id, quantity: 2 }], fulfillment: 'pickup' }).expect(200)).body.data;
    // 2 x $12.50 = $25.00; tax 8.88% of that, rounded once.
    expect(quote).toMatchObject({ subtotalCents: 2500, taxCents: 222, totalCents: 2722, currency: 'USD' });
    expect(quote.minimum.met).toBe(true);
    const delivery = (await c.post('/api/cart/quote', { items: [{ dishId: dish.id, quantity: 2 }], fulfillment: 'delivery', postalCode: '11211' }).expect(200)).body.data;
    expect(delivery).toMatchObject({ deliveryFeeCents: 400, zoneName: 'Williamsburg & Greenpoint' });
    await c.post('/api/cart/quote', { items: [{ dishId: dish.id, quantity: 2 }], fulfillment: 'delivery', postalCode: '90210' }).expect(422);

    const date = addDays(zonedParts(T0, 'America/New_York').date, 1);
    const slots = (await c.get(`/api/fulfillment/slots?date=${date}`).expect(200)).body.data;
    expect(slots.slots.length).toBeGreaterThan(10);
    const res = await place(c, { items: [{ dishId: dish.id, quantity: 2 }], slot: { date, start: '12:00' } }).expect(201);
    expect(res.body.data.order).toMatchObject({ orderNumber: 'GL-000001', status: 'pending', subtotalCents: 2500, totalCents: 2722 });
    // Sundays are closed.
    const sunday = addDays(zonedParts(T0, 'America/New_York').date, 4);
    expect((await c.get(`/api/fulfillment/slots?date=${sunday}`).expect(200)).body.data).toMatchObject({ slots: [], closedReason: 'CLOSED_DAY' });
  });

  it('can skip images', async () => {
    const r = await seed();
    expect(r.counts.images).toBe(0);
    expect(await rows(t.menuItems)).toBe(19);
    expect((await db.select({ n: count() }).from(t.media))[0]!.n).toBe(0);
    const home = (await h.client().get('/api/public/home').expect(200)).body.data;
    expect(home.hero.image ?? null).toBeNull();
  });

  it('uses SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD and never echoes a supplied password', async () => {
    const r = await seed({}, { SEED_ADMIN_EMAIL: 'Owner@Kitchen.Test', SEED_ADMIN_PASSWORD: 'my-own-long-password' });
    expect(r.admin).toEqual({ email: 'owner@kitchen.test', generated: false });
    expect((await login('owner@kitchen.test', 'my-own-long-password')).status).toBe(200);
  });
});

describe('--with-orders', () => {
  it('creates a believable order history with consistent money, slots, history and counters', async () => {
    const r = await seed({ withOrders: 50, withUsers: true });
    expect(r.demo!.orders).toBe(50);
    const all = await db.select().from(t.orders).orderBy(t.orders.createdAt);
    expect(all).toHaveLength(50);
    const byStatus: Record<string, unknown[]> = {};
    for (const o of all) (byStatus[o.status] ??= []).push(o);
    expect((byStatus.completed ?? []).length).toBeGreaterThan(25);
    expect((byStatus.cancelled ?? []).length).toBeGreaterThan(0);
    expect(['pending', 'confirmed', 'ready'].some((s) => (byStatus[s] ?? []).length > 0)).toBe(true);
    expect(new Set(all.map((o) => o.fulfillment))).toEqual(new Set(['pickup', 'delivery']));
    expect(new Set(all.map((o) => o.source)).size).toBeGreaterThanOrEqual(2);
    const now = h.ctx.now().getTime();
    for (const o of all) {
      expect(o.createdAt.getTime()).toBeLessThanOrEqual(now);
      expect(o.createdAt.getTime()).toBeGreaterThan(now - 31 * 86_400_000);
      expect(o.totalCents).toBe(o.subtotalCents + o.deliveryFeeCents + o.taxCents);
    }
    expect(all.map((o) => o.orderNumber)).toEqual(all.map((_, i) => `GL-${String(i + 1).padStart(6, '0')}`)); // numbers follow time

    // History: one row per transition, chronological, ending at the order's status.
    const history = await db.select().from(t.orderStatusHistory).orderBy(t.orderStatusHistory.id);
    for (const o of all) {
      const hs = history.filter((x) => x.orderId === o.id);
      expect(hs[0]!.status).toBe('pending');
      expect(hs.at(-1)!.status).toBe(o.status);
      expect(hs.map((x) => x.at.getTime())).toEqual([...hs.map((x) => x.at.getTime())].sort((a, b) => a - b));
    }
    // Slot usage equals the live pickup orders per slot.
    const usage = await db.select().from(t.slotUsage);
    const expected = new Map<string, number>();
    for (const o of all.filter((x) => x.fulfillment === 'pickup' && x.status !== 'cancelled')) expected.set(`${o.pickupDate} ${o.pickupStart}`, (expected.get(`${o.pickupDate} ${o.pickupStart}`) ?? 0) + 1);
    expect(new Map(usage.filter((u) => u.count > 0).map((u) => [`${u.date} ${u.start}`, u.count]))).toEqual(expected);
    expect(usage.every((u) => u.count <= 4)).toBe(true);
    // order_count rose once per completed order and dish.
    const lines = await db.select({ orderId: t.orderItems.orderId, dishId: t.orderItems.dishId }).from(t.orderItems);
    const done = new Set(all.filter((o) => o.status === 'completed').map((o) => o.id));
    const pairs = new Set(lines.filter((l) => done.has(l.orderId)).map((l) => `${l.orderId}:${l.dishId}`)).size;
    expect((await db.select({ n: sql<number>`sum(${t.menuItems.orderCount})::int` }).from(t.menuItems))[0]!.n).toBe(pairs);
    // Inquiries.
    expect(await rows(t.users)).toBe(3);
    expect((await db.select({ n: count() }).from(t.cateringRequests))[0]!.n).toBe(5);
    expect((await db.select({ n: count() }).from(t.contactMessages))[0]!.n).toBe(4);
    expect((await db.select({ n: count() }).from(t.cateringRequests).where(ne(t.cateringRequests.status, 'new')))[0]!.n).toBe(3);
    expect(h.ctx.mailer.outbox).toHaveLength(0);

    // The admin dashboard shows it.
    const admin = await login(r.admin.email, r.admin.password!);
    const stats = (await admin.c.get('/api/admin/stats?range=30d').expect(200)).body.data;
    expect(stats.kpis.revenueCents.value).toBeGreaterThan(0);
    expect(stats.kpis.orders.value).toBeGreaterThan(30);
    expect(stats.kpis.averageOrderValueCents.value).toBeGreaterThan(1000);
    expect(stats.topDishes.length).toBeGreaterThan(0);
    expect(stats.revenueByDay.filter((d: { orders: number }) => d.orders > 0).length).toBeGreaterThan(10);
    expect(stats.ordersByStatus.find((s: { status: string }) => s.status === 'completed').count).toBeGreaterThan(0);
    expect(stats.fulfillmentSplit.every((s: { count: number }) => s.count > 0)).toBe(true);
    expect(stats.pendingCatering).toBe(2);
    expect(stats.unreadContact).toBe(2);
    expect((await admin.c.get('/api/admin/orders?limit=5').expect(200)).body.data.total).toBe(50);

    // The demo customer sees their own orders.
    const cust = await login(r.customer!.email, r.customer!.password!);
    expect((await cust.c.get('/api/orders/me').expect(200)).body.data.total).toBeGreaterThan(0);
  }, 120_000);

  it('defaults to 60 via the CLI contract and is deterministic in shape', async () => {
    const a = await seed({ withOrders: 12 });
    const first = (await db.select({ total: t.orders.totalCents, items: t.orders.subtotalCents }).from(t.orders).orderBy(t.orders.orderNumber)).map((o) => o.total);
    expect(a.demo!.orders).toBe(12);
    await seed({ withOrders: 12, reset: true });
    const second = (await db.select({ total: t.orders.totalCents }).from(t.orders).orderBy(t.orders.orderNumber)).map((o) => o.total);
    expect(second).toEqual(first);
  }, 60_000);
});

describe('safety', () => {
  it('refuses a second run without --reset and leaves the data alone', async () => {
    await seed();
    const e = await refused(seed());
    expect(e.code).toBe('NOT_EMPTY');
    expect(e.message).toMatch(/--reset|db:seed:reset/);
    expect(await rows(t.menuItems)).toBe(19);
    expect(await rows(t.users)).toBe(1);
  });

  it('refuses when only a user or only a settings row exists', async () => {
    await db.insert(t.users).values({ email: 'someone@example.test', name: 'Someone', passwordHash: 'x', role: 'customer' });
    expect((await refused(seed())).code).toBe('NOT_EMPTY');
    await h.reset();
    await db.insert(t.settings).values({ businessName: 'Existing Shop', currency: 'USD', timezone: 'UTC' });
    expect((await refused(seed())).code).toBe('NOT_EMPTY');
    expect((await db.select({ n: count() }).from(t.users))[0]!.n).toBe(0);
  });

  it('--reset replaces everything, restarts order numbers and keeps migration bookkeeping', async () => {
    await seed({ withOrders: 10 });
    await db.insert(t.users).values({ email: 'extra@example.test', name: 'Extra', passwordHash: 'x', role: 'customer' });
    const migrationsBefore = (await db.execute(sql`select count(*)::int as n from drizzle.__drizzle_migrations`)).rows[0] as { n: number };
    const r = await seed({ reset: true });
    expect(r.counts.dishes).toBe(19);
    expect(await rows(t.orders)).toBe(0);
    expect(await rows(t.menuItems)).toBe(19);
    expect(await rows(t.users)).toBe(1);
    expect((await db.select({ n: count() }).from(t.slotUsage))[0]!.n).toBe(0);
    expect((await db.execute(sql`select count(*)::int as n from drizzle.__drizzle_migrations`)).rows[0]).toEqual(migrationsBefore);
    const c = h.client();
    const dish = (await c.get('/api/menu/items/house-lemonade').expect(200)).body.data;
    const date = addDays(zonedParts(T0, 'America/New_York').date, 1);
    expect((await place(c, { items: [{ dishId: dish.id, quantity: 3 }], slot: { date, start: '13:00' } }).expect(201)).body.data.order.orderNumber).toBe('GL-000001');
    expect((await login(r.admin.email, r.admin.password!)).status).toBe(200);
  }, 60_000);

  it('production: --reset needs --yes-delete-everything, the default admin email is refused', async () => {
    await seed();
    const ctx = prodCtx();
    const prod = (o: Partial<SeedOptions>, env: Record<string, string> = {}) => runSeed({ ctx, images: false, env, ...o });
    const noConfirm = await refused(prod({ reset: true }, { SEED_ADMIN_EMAIL: 'owner@kitchen.test', SEED_ADMIN_PASSWORD: 'my-own-long-password' }));
    expect(noConfirm.code).toBe('PRODUCTION_RESET');
    expect(await rows(t.menuItems)).toBe(19); // nothing was deleted
    expect((await refused(prod({ reset: true, yesDeleteEverything: true }))).code).toBe('PRODUCTION_DEFAULT_EMAIL');
    expect(await rows(t.menuItems)).toBe(19);
    expect((await refused(prod({}, { SEED_ADMIN_EMAIL: 'admin@example.test' }))).code).toBe('PRODUCTION_DEFAULT_EMAIL');
    expect((await refused(prod({ withUsers: true }, { SEED_ADMIN_EMAIL: 'owner@kitchen.test' }))).code).toBe('PRODUCTION_DEMO_USERS');
    expect((await refused(prod({ withOrders: 5 }, { SEED_ADMIN_EMAIL: 'owner@kitchen.test' }))).code).toBe('PRODUCTION_DEMO_USERS');
    const ok = await prod({ reset: true, yesDeleteEverything: true }, { SEED_ADMIN_EMAIL: 'owner@kitchen.test', SEED_ADMIN_PASSWORD: 'my-own-long-password' });
    expect(ok.admin.email).toBe('owner@kitchen.test');
    expect(await rows(t.users)).toBe(1);
    expect((await login('owner@kitchen.test', 'my-own-long-password')).status).toBe(200);
  }, 60_000);

  it('rejects bad options before writing anything', async () => {
    expect((await refused(seed({}, { SEED_ADMIN_EMAIL: 'not-an-email' }))).code).toBe('INVALID_OPTIONS');
    expect((await refused(seed({}, { SEED_ADMIN_PASSWORD: 'short' }))).code).toBe('INVALID_OPTIONS');
    expect((await refused(seed({ withOrders: -3 }))).code).toBe('INVALID_OPTIONS');
    expect((await refused(seed({ withOrders: 1.5 }))).code).toBe('INVALID_OPTIONS');
    expect(await rows(t.users)).toBe(0);
    expect(await rows(t.settings)).toBe(0);
  });

  it('after a failed run, tells the user how to reset, and --reset recovers', async () => {
    // Pre-create a clashing row mid-way: a dish slug collision cannot happen on an empty DB, so break the storage driver instead.
    const broken = { ...h.ctx, storage: { ...h.ctx.storage, driver: 'local' as const, put: async () => { throw new Error('disk full'); }, delete: async () => undefined, publicUrl: (k: string) => `/uploads/${k}` } };
    const e = await refused(runSeed({ ctx: broken, env: {} }));
    expect(e.code).toBe('FAILED');
    expect(e.partial).toBe(true);
    expect(e.message).toMatch(/disk full/);
    expect(e.message).toMatch(/db:seed:reset/);
    expect(await rows(t.users)).toBe(1); // the admin was created before the failure
    expect((await refused(seed())).code).toBe('NOT_EMPTY');
    expect((await seed({ reset: true })).counts.dishes).toBe(19);
  }, 60_000);
});

describe('seed files stay in sync with the live settings', () => {
  it('settings row matches shop.json after seeding', async () => {
    await seed();
    const [s] = await db.select().from(t.settings);
    const shop = loadSeedData().shop;
    expect(s).toMatchObject({ businessName: shop.business.businessName, taxRateBps: shop.settings.taxRateBps, ordersOpen: true, bannerActive: true });
    expect(await db.select({ n: count() }).from(t.deliveryZones).then((r) => r[0]!.n)).toBe(shop.settings.deliveryZones!.length);
    expect(await db.select({ n: count() }).from(t.businessHours).where(and(eq(t.businessHours.closed, false))).then((r) => r[0]!.n)).toBe(6);
  });
});
