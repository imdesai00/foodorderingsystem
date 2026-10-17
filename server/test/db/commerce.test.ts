import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { connectDb, db, disconnectDb, pool } from '../../src/db/client.js';
import * as t from '../../src/db/schema.js';
import { reconcileSlotUsage, release } from '../../src/services/slots.js';
import { createOrder, createUser, newId } from '../factories.js';
import { createTestDatabase, truncateAll, type TestDatabase } from '../helpers/pg.js';

// Order / slot / inquiry assertions of the old models/db.test.ts and models/validation.test.ts that constraints.test.ts does not cover.
let tdb: TestDatabase;
beforeAll(async () => { tdb = await createTestDatabase(); connectDb({ url: tdb.url, max: 12 }); });
afterAll(async () => { await disconnectDb(); await tdb.drop(); });
beforeEach(async () => { await truncateAll(pool()); });

async function codeOf(p: Promise<unknown>): Promise<string | undefined> {
  try { await p; } catch (e) { return ((e as { cause?: { code?: string } }).cause ?? (e as { code?: string })).code; }
  return undefined;
}
const UNIQUE = '23505'; const CHECK = '23514'; const FK = '23503'; const BAD_ENUM = '22P02';
const usage = async (date = '2026-07-02', start = '12:00') => (await db.select().from(t.slotUsage).where(and(eq(t.slotUsage.date, date), eq(t.slotUsage.start, start))))[0]?.count;

describe('orders (beyond constraints.test.ts)', () => {
  it('rejects an unknown status, source or fulfillment (native enums) and an impossible pickup date', async () => {
    const o = await createOrder();
    expect(await codeOf(db.execute(sql`update orders set status = 'shipped' where id = ${o.id}`))).toBe(BAD_ENUM);
    expect(await codeOf(db.execute(sql`update orders set source = 'fax' where id = ${o.id}`))).toBe(BAD_ENUM);
    expect(await codeOf(createOrder({ pickupDate: '2026-02-30' }))).toBe('22008');
  });
  it('order numbers must look like GL-000123, pickup times like HH:MM, currency like USD', async () => {
    expect(await codeOf(createOrder({ orderNumber: 'X-1' }))).toBe(CHECK);
    expect(await codeOf(createOrder({ pickupStart: '25:00' }))).toBe(CHECK);
    expect(await codeOf(createOrder({ currency: 'usd' }))).toBe(CHECK);
    const o = await createOrder();
    expect(await codeOf(db.execute(sql`update orders set tax_rate_bps = 10001 where id = ${o.id}`))).toBe(CHECK);
  });
  it('a line needs quantity >= 1 and a position inside the order-line limit; an order cannot have two lines at one position', async () => {
    const o = await createOrder();
    const [line] = await db.select().from(t.orderItems).where(eq(t.orderItems.orderId, o.id));
    const row = (over: Partial<typeof t.orderItems.$inferInsert>) => db.insert(t.orderItems).values({ orderId: o.id, position: 7, dishId: line!.dishId, name: 'X', quantity: 1, unitPriceCents: 100, lineTotalCents: 100, ...over });
    expect(await codeOf(row({ quantity: 0, lineTotalCents: 0 }))).toBe(CHECK);
    expect(await codeOf(row({ position: -1 }))).toBe(CHECK);
    expect(await codeOf(row({ position: 500 }))).toBe(CHECK);
    expect(await codeOf(row({ position: 0 }))).toBe(UNIQUE);
    await expect(row({})).resolves.toBeTruthy();
  });
  it('status history belongs to an order, is ordered by insertion and survives deleting the acting user', async () => {
    const u = await createUser();
    const o = await createOrder();
    expect(await codeOf(db.insert(t.orderStatusHistory).values({ orderId: newId(), status: 'confirmed' }))).toBe(FK);
    await db.insert(t.orderStatusHistory).values([{ orderId: o.id, status: 'confirmed', byUserId: u.id, at: new Date('2026-07-01T10:00:00Z') }, { orderId: o.id, status: 'ready', byUserId: u.id, at: new Date('2026-07-01T09:00:00Z') }]);
    await db.delete(t.users).where(eq(t.users.id, u.id));
    const rows = await db.select().from(t.orderStatusHistory).where(eq(t.orderStatusHistory.orderId, o.id)).orderBy(t.orderStatusHistory.id);
    expect(rows.map((r) => r.status)).toEqual(['pending', 'confirmed', 'ready']);
    expect(rows.slice(1).every((r) => r.byUserId === null)).toBe(true);
  });
  it('an order must reference a real user; the idempotency key is unique only when present', async () => {
    expect(await codeOf(createOrder({ userId: newId() }))).toBe(FK);
    await createOrder({ idempotencyKey: null }); await createOrder({ idempotencyKey: null });
    await createOrder({ idempotencyKey: 'a' });
    expect(await codeOf(createOrder({ idempotencyKey: 'a' }))).toBe(UNIQUE);
  });
});

describe('slot usage: release and reconcile', () => {
  it('release frees exactly one place and never goes below zero', async () => {
    await db.insert(t.slotUsage).values({ date: '2026-07-02', start: '12:30', count: 1 });
    await release(db, { date: '2026-07-02', start: '12:30' });
    await release(db, { date: '2026-07-02', start: '12:30' });
    await release(db, { date: '2026-07-02', start: '12:30' });
    expect(await usage('2026-07-02', '12:30')).toBe(0);
    await release(db, { date: '2030-01-01', start: '08:00' }); // a slot nobody ever booked is a no-op, not an error
  });
  it('racing releases take back exactly the places that were held', async () => {
    await db.insert(t.slotUsage).values({ date: '2026-07-02', start: '12:00', count: 3 });
    await Promise.all(Array.from({ length: 10 }, () => release(db, { date: '2026-07-02', start: '12:00' })));
    expect(await usage()).toBe(0);
  });
  it('reconcile rebuilds counts from non-cancelled pickup orders, reports how many rows it repaired, and is idempotent', async () => {
    await createOrder(); await createOrder(); await createOrder({ status: 'cancelled' });
    await createOrder({ pickupStart: '13:00', pickupEnd: '13:30' });
    await createOrder({ fulfillment: 'delivery', pickupDate: null, pickupStart: null, pickupEnd: null, deliveryLine1: '1 Main', deliveryCity: 'NYC', deliveryPostalCode: '10001', deliveryZoneName: 'Near' });
    await db.insert(t.slotUsage).values([
      { date: '2026-07-02', start: '12:00', count: 9 }, // leaked reservations
      { date: '2026-07-02', start: '13:00', count: 1 }, // already right
      { date: '2026-07-02', start: '14:00', count: 2 }, // no orders at all
    ]);
    const later = new Date(Date.now() + 10 * 60_000);
    expect(await reconcileSlotUsage(later)).toBe(2);
    expect([await usage(), await usage('2026-07-02', '13:00'), await usage('2026-07-02', '14:00')]).toEqual([2, 1, 0]);
    expect(await reconcileSlotUsage(later)).toBe(0);
  });
  it('reconcile leaves rows alone that were touched within the grace period (a live checkout)', async () => {
    await createOrder();
    await db.insert(t.slotUsage).values({ date: '2026-07-02', start: '12:00', count: 5 });
    expect(await reconcileSlotUsage(new Date())).toBe(0);
    expect(await usage()).toBe(5);
    expect(await reconcileSlotUsage(new Date(), 0)).toBe(1);
    expect(await usage()).toBe(1);
  });
  it('slots are independent per date and start', async () => {
    await db.insert(t.slotUsage).values([{ date: '2026-07-02', start: '13:00', count: 1 }, { date: '2026-07-02', start: '13:30', count: 1 }, { date: '2026-07-03', start: '13:00', count: 1 }]);
    expect((await db.select().from(t.slotUsage))).toHaveLength(3);
    expect(await codeOf(db.insert(t.slotUsage).values({ date: '2026-07-02', start: '13:00', count: 1 }))).toBe(UNIQUE);
    expect(await codeOf(db.insert(t.slotUsage).values({ date: '2026-07-02', start: '9:00', count: 1 }))).toBe(CHECK);
  });
});

describe('catering and contact inquiries', () => {
  const catering = (over: Partial<typeof t.cateringRequests.$inferInsert> = {}) => db.insert(t.cateringRequests).values({ name: 'n', phone: '1', email: 'a@b.co', eventDate: '2026-09-01', guests: 10, ...over }).returning();
  const contact = (over: Partial<typeof t.contactMessages.$inferInsert> = {}) => db.insert(t.contactMessages).values({ name: 'n', email: 'a@b.co', message: 'hi', ...over }).returning();

  it('catering: guests 1..10000, non-negative money, lower-case email, known status, real calendar date', async () => {
    await expect(catering()).resolves.toBeTruthy();
    expect(await codeOf(catering({ guests: 0 }))).toBe(CHECK);
    expect(await codeOf(catering({ guests: 10001 }))).toBe(CHECK);
    expect(await codeOf(catering({ budgetCents: -1 }))).toBe(CHECK);
    expect(await codeOf(catering({ quotedAmountCents: -1 }))).toBe(CHECK);
    expect(await codeOf(catering({ email: 'A@B.co' }))).toBe(CHECK);
    expect(await codeOf(db.execute(sql`insert into catering_requests (name, phone, email, event_date, guests, status) values ('n', '1', 'a@b.co', '2026-09-01', 5, 'maybe')`))).toBe(BAD_ENUM);
    expect(await codeOf(catering({ eventDate: '2026-02-30' }))).toBe('22008');
    const [row] = await catering();
    expect(row).toMatchObject({ status: 'new', preferences: '', message: '', adminNotes: '', quotedAmountCents: null });
  });
  it('contact: lower-case email, 1..2000 characters, known status; read_at starts empty', async () => {
    const [row] = await contact();
    expect(row).toMatchObject({ status: 'new', readAt: null });
    expect(await codeOf(contact({ email: 'Bad@Example.test' }))).toBe(CHECK);
    expect(await codeOf(contact({ message: '' }))).toBe(CHECK);
    expect(await codeOf(contact({ message: 'x'.repeat(2001) }))).toBe(CHECK);
    expect(await codeOf(db.execute(sql`update contact_messages set status = 'spam'`))).toBe(BAD_ENUM);
  });
  it('replies need a body, belong to their request, cascade with it and keep their text when the author is deleted', async () => {
    const u = await createUser();
    const [c] = await catering();
    const [m] = await contact();
    expect(await codeOf(db.insert(t.cateringReplies).values({ requestId: c!.id, body: '', byUserId: u.id }))).toBe(CHECK);
    expect(await codeOf(db.insert(t.contactReplies).values({ messageId: newId(), body: 'x' }))).toBe(FK);
    await db.insert(t.cateringReplies).values({ requestId: c!.id, body: 'quote', byUserId: u.id });
    await db.insert(t.contactReplies).values({ messageId: m!.id, body: 'thanks', byUserId: u.id });
    await db.delete(t.users).where(eq(t.users.id, u.id));
    expect((await db.select().from(t.cateringReplies))[0]).toMatchObject({ body: 'quote', byUserId: null });
    expect((await db.select().from(t.contactReplies))[0]).toMatchObject({ body: 'thanks', byUserId: null });
    await db.delete(t.cateringRequests).where(eq(t.cateringRequests.id, c!.id));
    await db.delete(t.contactMessages).where(eq(t.contactMessages.id, m!.id));
    expect(await db.select().from(t.cateringReplies)).toHaveLength(0);
    expect(await db.select().from(t.contactReplies)).toHaveLength(0);
  });
});

describe('order numbers', () => {
  it('formatted numbers from the sequence never repeat under concurrency and keep growing', async () => {
    const nums = await Promise.all(Array.from({ length: 50 }, async () => (await db.execute(sql`select nextval('order_number_seq') as n`)).rows[0]!.n as number));
    expect(new Set(nums).size).toBe(50);
    expect(Math.min(...nums)).toBe(1);
    expect(Math.max(...nums)).toBe(50);
  });
});
