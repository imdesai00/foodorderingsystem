import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { connectDb, db, disconnectDb, pool } from '../../src/db/client.js';
import * as t from '../../src/db/schema.js';
import { createCategory, createMedia, createMenuItem, createOrder, createSettings, createTag, createUser, newId } from '../factories.js';
import { createTestDatabase, truncateAll, type TestDatabase } from '../helpers/pg.js';

let tdb: TestDatabase;
beforeAll(async () => { tdb = await createTestDatabase(); connectDb({ url: tdb.url, max: 12 }); });
afterAll(async () => { await disconnectDb(); await tdb.drop(); });
beforeEach(async () => { await truncateAll(pool()); });

/** The pg error code behind a rejected statement (drizzle wraps it in `cause`). */
async function codeOf(p: Promise<unknown>): Promise<string | undefined> {
  try { await p; } catch (e) { return ((e as { cause?: { code?: string } }).cause ?? (e as { code?: string })).code; }
  return undefined;
}
const UNIQUE = '23505'; const CHECK = '23514'; const FK = '23503'; const RESTRICT = '23001';

describe('users', () => {
  it('emails are unique and must be lower-case', async () => {
    await createUser({ email: 'a@example.test' });
    expect(await codeOf(createUser({ email: 'a@example.test' }))).toBe(UNIQUE);
    expect(await codeOf(createUser({ email: 'Mixed@Example.test' }))).toBe(CHECK);
  });
  it('defaults to an active, unverified customer with token version 0', async () => {
    const u = await createUser();
    expect(u).toMatchObject({ role: 'customer', isActive: true, isVip: false, emailVerified: false, tokenVersion: 0 });
  });
  it('rejects an unknown role (native enum)', async () => {
    expect(await codeOf(db.execute(sql`update users set role = 'owner'`).then(() => createUser().then((u) => db.execute(sql`update users set role = 'owner' where id = ${u.id}`))))).toBe('22P02');
  });
  it('updated_at is bumped by the trigger, even for raw SQL', async () => {
    const u = await createUser();
    await new Promise((r) => setTimeout(r, 15));
    await db.execute(sql`update users set name = 'Changed' where id = ${u.id}`);
    const [after] = await db.select().from(t.users).where(eq(t.users.id, u.id));
    expect(after!.updatedAt.getTime()).toBeGreaterThan(u.updatedAt.getTime());
  });
});

describe('categories and menu items', () => {
  it('slug is unique only among non-deleted rows', async () => {
    const c = await createCategory({ slug: 'mains' });
    expect(await codeOf(createCategory({ slug: 'mains' }))).toBe(UNIQUE);
    await db.update(t.categories).set({ deletedAt: new Date() }).where(eq(t.categories.id, c.id));
    await expect(createCategory({ slug: 'mains' })).resolves.toBeTruthy();
    const dish = await createMenuItem({ slug: 'dal' });
    expect(await codeOf(createMenuItem({ slug: 'dal', categoryId: dish.categoryId }))).toBe(UNIQUE);
    await db.update(t.menuItems).set({ deletedAt: new Date() }).where(eq(t.menuItems.id, dish.id));
    await expect(createMenuItem({ slug: 'dal', categoryId: dish.categoryId })).resolves.toBeTruthy();
  });
  it('a category cannot be removed while dishes reference it', async () => {
    const dish = await createMenuItem();
    expect(await codeOf(db.delete(t.categories).where(eq(t.categories.id, dish.categoryId)))).toMatch(/^23503|^23001/);
  });
  it('enforces price, compare-at and serves rules', async () => {
    expect(await codeOf(createMenuItem({ priceCents: -1 }))).toBe(CHECK);
    expect(await codeOf(createMenuItem({ priceCents: 1000, compareAtPriceCents: 1000 }))).toBe(CHECK);
    await expect(createMenuItem({ priceCents: 1000, compareAtPriceCents: 1200 })).resolves.toBeTruthy();
    expect(await codeOf(createMenuItem({ servesMin: 4, servesMax: 2 }))).toBe(CHECK);
    expect(await codeOf(createMenuItem({ servesMin: 0 }))).toBe(CHECK);
  });
  it('tags: unique per (kind, slug); join rows are unique and cascade from both sides', async () => {
    const tag = await createTag({ slug: 'vegan', kind: 'dietary' });
    expect(await codeOf(createTag({ slug: 'vegan', kind: 'dietary' }))).toBe(UNIQUE);
    await expect(createTag({ slug: 'vegan', kind: 'general' })).resolves.toBeTruthy();
    const dish = await createMenuItem();
    await db.insert(t.menuItemTags).values({ menuItemId: dish.id, tagId: tag.id });
    expect(await codeOf(db.insert(t.menuItemTags).values({ menuItemId: dish.id, tagId: tag.id }))).toBe(UNIQUE);
    await db.delete(t.tags).where(eq(t.tags.id, tag.id));
    expect(await db.select().from(t.menuItemTags)).toHaveLength(0);
  });
  it('full-text search finds dishes by name and description', async () => {
    await createMenuItem({ name: 'Butter Chicken', description: 'creamy tomato gravy' });
    await createMenuItem({ name: 'Garlic Naan', description: 'blistered flatbread' });
    const hit = async (q: string) => (await db.select({ n: t.menuItems.name }).from(t.menuItems).where(sql`${t.menuItems.search} @@ websearch_to_tsquery('simple', ${q})`)).map((r) => r.n);
    expect(await hit('chicken')).toEqual(['Butter Chicken']);
    expect(await hit('flatbread')).toEqual(['Garlic Naan']);
    expect(await hit("'; drop table users; --")).toEqual([]);
  });
});

describe('media', () => {
  it('cannot be deleted while any row references it (every media FK is RESTRICT)', async () => {
    const m = await createMedia();
    const dish = await createMenuItem();
    await db.insert(t.menuItemImages).values({ menuItemId: dish.id, position: 0, mediaId: m.id });
    expect(await codeOf(db.delete(t.media).where(eq(t.media.id, m.id)))).toMatch(/^23503|^23001/);
    await db.delete(t.menuItemImages);
    await createSettings({ logoMediaId: m.id });
    expect(await codeOf(db.delete(t.media).where(eq(t.media.id, m.id)))).toMatch(/^23503|^23001/);
    await db.update(t.settings).set({ logoMediaId: null });
    await expect(db.delete(t.media).where(eq(t.media.id, m.id))).resolves.toBeTruthy();
  });
  it('validates mime type, size and the unique storage key', async () => {
    const m = await createMedia({ storageKey: 'one.webp' });
    expect(await codeOf(createMedia({ storageKey: 'one.webp', uploadedBy: m.uploadedBy }))).toBe(UNIQUE);
    expect(await codeOf(createMedia({ mimeType: 'image/gif' }))).toBe(CHECK);
    expect(await codeOf(createMedia({ sizeBytes: 6 * 1024 * 1024 }))).toBe(CHECK);
  });
});

describe('orders', () => {
  it('stores consistent orders with their lines and history', async () => {
    const o = await createOrder();
    expect(o).toMatchObject({ status: 'pending', source: 'web', subtotalCents: 2133, taxCents: 176, totalCents: 2309 });
    expect(await db.select().from(t.orderItems).where(eq(t.orderItems.orderId, o.id))).toHaveLength(2);
  });
  it('an order number can never change after the order exists', async () => {
    const o = await createOrder();
    expect(await codeOf(db.update(t.orders).set({ orderNumber: 'GL-999999' }).where(eq(t.orders.id, o.id)))).toBe(RESTRICT);
  });
  it('order numbers and idempotency keys are unique', async () => {
    const o = await createOrder({ idempotencyKey: 'k1' });
    expect(await codeOf(createOrder({ orderNumber: o.orderNumber }))).toBe(UNIQUE);
    expect(await codeOf(createOrder({ idempotencyKey: 'k1' }))).toBe(UNIQUE);
    await createOrder(); await createOrder(); // several orders without a key are fine
  });
  it('totals must add up and money cannot be negative', async () => {
    expect(await codeOf(createOrder({ totalCents: 1 }))).toBe(CHECK);
    expect(await codeOf(createOrder({ deliveryFeeCents: -5 }))).toBe(CHECK);
  });
  it('pickup and delivery have the right shape', async () => {
    expect(await codeOf(createOrder({ pickupDate: null }))).toBe(CHECK);
    expect(await codeOf(createOrder({ deliveryCity: 'New York' }))).toBe(CHECK);
    expect(await codeOf(createOrder({ fulfillment: 'delivery' }))).toBe(CHECK);
    const d = await createOrder({ fulfillment: 'delivery', pickupDate: null, pickupStart: null, pickupEnd: null, deliveryLine1: '1 Main St', deliveryCity: 'New York', deliveryPostalCode: '10001', deliveryZoneName: 'Near', deliveryFeeCents: 300 });
    expect(d.totalCents).toBe(2133 + 300 + 176); // tax applies to the subtotal only (taxDeliveryFee is off)
  });
  it('a cancelled order needs a reason; emails are stored lower-case', async () => {
    expect(await codeOf(createOrder({ status: 'cancelled', cancelReason: '' }))).toBe(CHECK);
    expect(await codeOf(createOrder({ customerEmail: 'Pat@Example.test' }))).toBe(CHECK);
  });
  it('line totals must equal quantity x unit price; dishes cannot be hard-deleted once ordered', async () => {
    const o = await createOrder();
    expect(await codeOf(db.insert(t.orderItems).values({ orderId: o.id, position: 5, dishId: (await createMenuItem()).id, name: 'X', quantity: 2, unitPriceCents: 100, lineTotalCents: 199 }))).toBe(CHECK);
    const [line] = await db.select().from(t.orderItems).where(eq(t.orderItems.orderId, o.id));
    expect(await codeOf(db.delete(t.menuItems).where(eq(t.menuItems.id, line!.dishId)))).toMatch(/^23503|^23001/);
  });
  it('deleting an order cascades to its lines and history; deleting the user only detaches it', async () => {
    const u = await createUser();
    const o = await createOrder({ userId: u.id });
    await db.delete(t.users).where(eq(t.users.id, u.id));
    expect((await db.select().from(t.orders).where(eq(t.orders.id, o.id)))[0]!.userId).toBeNull();
    await db.delete(t.orders).where(eq(t.orders.id, o.id));
    expect(await db.select().from(t.orderItems)).toHaveLength(0);
    expect(await db.select().from(t.orderStatusHistory)).toHaveLength(0);
  });
  it('the admin search expression is trigram-indexed and matches name, number, email and phone', async () => {
    await createOrder({ customerName: 'Ada Lovelace', customerEmail: 'ada@analytical.test', customerPhone: '+15551234' });
    const { containsLike, orderSearchText } = await import('../../src/db/search.js');
    const find = async (q: string) => (await db.select({ id: t.orders.id }).from(t.orders).where(containsLike(orderSearchText, q))).length;
    expect(await find('lovelace')).toBe(1);
    expect(await find('ANALYTICAL')).toBe(1);
    expect(await find('1234')).toBe(1);
    expect(await find('%')).toBe(0); // LIKE wildcards are matched literally
    expect(await find('nobody')).toBe(0);
    const plan = (await pool().query(`set enable_seqscan = off; explain select 1 from orders where lower(order_number || ' ' || customer_name || ' ' || customer_email || ' ' || customer_phone) ilike '%ada%'`)) as unknown as { rows?: unknown[] }[];
    expect(JSON.stringify(plan)).toContain('orders_search_trgm_idx');
  });
});

describe('slot usage', () => {
  it('count cannot go negative', async () => {
    expect(await codeOf(db.insert(t.slotUsage).values({ date: '2026-07-02', start: '12:00', count: -1 }))).toBe(CHECK);
  });
  it('the conditional upsert never exceeds capacity, even with 25 racing reservations', async () => {
    const reserve = async (capacity: number) => {
      const r = await db.execute(sql`
        insert into slot_usage (date, start, count) values ('2026-07-02', '12:00', 1)
        on conflict (date, start) do update set count = slot_usage.count + 1 where slot_usage.count < ${capacity}
        returning count`);
      return r.rows.length === 1;
    };
    const results = await Promise.all(Array.from({ length: 25 }, () => reserve(3)));
    expect(results.filter(Boolean)).toHaveLength(3);
    const [row] = await db.select().from(t.slotUsage);
    expect(row!.count).toBe(3);
  });
});

describe('settings and delivery zones', () => {
  it('is a singleton', async () => {
    await createSettings();
    expect(await codeOf(db.insert(t.settings).values({ id: 2, businessName: 'X', currency: 'USD', timezone: 'UTC' }))).toBe(CHECK);
    expect(await codeOf(db.insert(t.settings).values({ businessName: 'X', currency: 'USD', timezone: 'UTC' }))).toBe(UNIQUE);
  });
  it('weekday rows: one per day, 0-6, close after open unless closed', async () => {
    await createSettings();
    expect(await codeOf(db.insert(t.businessHours).values({ day: 3, openTime: '09:00', closeTime: '10:00' }))).toBe(UNIQUE);
    expect(await codeOf(db.insert(t.businessHours).values({ day: 7, openTime: '09:00', closeTime: '10:00' }))).toBe(CHECK);
    expect(await codeOf(db.update(t.businessHours).set({ closed: false, openTime: '18:00', closeTime: '09:00' }).where(eq(t.businessHours.day, 1)))).toBe(CHECK);
    await expect(db.update(t.businessHours).set({ closed: false, openTime: '08:00', closeTime: '22:00' }).where(eq(t.businessHours.day, 1))).resolves.toBeTruthy();
    expect(await codeOf(db.update(t.businessHours).set({ openTime: '25:00' }).where(eq(t.businessHours.day, 2)))).toBe(CHECK);
  });
  it('a postal code can belong to only one zone; zone names are unique ignoring case', async () => {
    await createSettings();
    const [a] = await db.insert(t.deliveryZones).values({ name: 'Near', feeCents: 300 }).returning();
    const [b] = await db.insert(t.deliveryZones).values({ name: 'Far', feeCents: 600 }).returning();
    expect(await codeOf(db.insert(t.deliveryZones).values({ name: 'NEAR', feeCents: 1 }))).toBe(UNIQUE);
    await db.insert(t.deliveryZonePostalCodes).values({ postalCode: '10001', zoneId: a!.id });
    expect(await codeOf(db.insert(t.deliveryZonePostalCodes).values({ postalCode: '10001', zoneId: b!.id }))).toBe(UNIQUE);
    await db.delete(t.deliveryZones).where(eq(t.deliveryZones.id, a!.id));
    expect(await db.select().from(t.deliveryZonePostalCodes)).toHaveLength(0);
  });
  it('slot settings stay in range and only http(s) social links are accepted', async () => {
    await createSettings();
    expect(await codeOf(db.update(t.settings).set({ capacityPerSlot: 0 }))).toBe(CHECK);
    expect(await codeOf(db.update(t.settings).set({ taxRateBps: 10001 }))).toBe(CHECK);
    expect(await codeOf(db.insert(t.settingsSocialLinks).values({ platform: 'x', url: 'javascript:alert(1)' }))).toBe(CHECK);
    await expect(db.insert(t.settingsSocialLinks).values({ platform: 'x', url: 'https://example.test/me' })).resolves.toBeTruthy();
  });
});

describe('home content', () => {
  it('is a singleton whose CTA label and href are both set or both empty; list positions are unique', async () => {
    await db.insert(t.homeContent).values({});
    expect(await codeOf(db.insert(t.homeContent).values({}))).toBe(UNIQUE);
    expect(await codeOf(db.update(t.homeContent).set({ heroPrimaryCtaLabel: 'Order' }))).toBe(CHECK);
    await db.insert(t.homeBlocks).values({ kind: 'why_us', position: 0, icon: 'star', title: 'a', body: 'b' });
    expect(await codeOf(db.insert(t.homeBlocks).values({ kind: 'why_us', position: 0, icon: 'star', title: 'a', body: 'b' }))).toBe(UNIQUE);
    await expect(db.insert(t.homeBlocks).values({ kind: 'how_it_works', position: 0, icon: 'star', title: 'a', body: 'b' })).resolves.toBeTruthy();
  });
});

describe('audit log', () => {
  it('is insert-only: UPDATE and DELETE are rejected by the database', async () => {
    const u = await createUser();
    const [row] = await db.insert(t.auditLogs).values({ actorId: u.id, actorEmail: u.email, action: 'x.y', entityType: 'X', entityId: newId(), changesAfter: { a: 1 } }).returning();
    expect(await codeOf(db.update(t.auditLogs).set({ summary: 'tampered' }).where(eq(t.auditLogs.id, row!.id)))).toBe(RESTRICT);
    expect(await codeOf(db.delete(t.auditLogs).where(eq(t.auditLogs.id, row!.id)))).toBe(RESTRICT);
    expect(await db.select().from(t.auditLogs)).toHaveLength(1);
  });
  it('survives deleting the acting user (actor_id becomes null, the email snapshot stays)', async () => {
    const u = await createUser();
    await db.insert(t.auditLogs).values({ actorId: u.id, actorEmail: u.email, action: 'x.y', entityType: 'X', entityId: 'e' });
    await db.delete(t.users).where(eq(t.users.id, u.id));
    const [row] = await db.select().from(t.auditLogs);
    expect(row).toMatchObject({ actorId: null, actorEmail: u.email });
    // only that detachment is allowed: editing anything else, or re-pointing the entry, still fails
    expect(await codeOf(db.update(t.auditLogs).set({ summary: 'tampered' }).where(eq(t.auditLogs.id, row!.id)))).toBe(RESTRICT);
  });
});

describe('order numbers', () => {
  it('come from a sequence that never repeats under concurrency', async () => {
    const nums = await Promise.all(Array.from({ length: 30 }, async () => (await db.execute(sql`select nextval('order_number_seq') as n`)).rows[0]!.n as number));
    expect(new Set(nums).size).toBe(30);
    expect(Math.min(...nums)).toBe(1);
  });
});
