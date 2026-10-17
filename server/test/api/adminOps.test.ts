import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startHarness, type Harness } from '../helpers/app.js';
import { loginAs, openShop, seedMenu, type Shop } from '../helpers/shop.js';
import { orderBody, place, SLOT } from '../helpers/orders.js';
import { and, count, eq } from 'drizzle-orm';
import { createOrder as insertOrder, newId } from '../factories.js';
import { db } from '../../src/db/client.js';
import { auditLogs, cateringReplies, contactReplies, orderItems, orders, userAddresses } from '../../src/db/schema.js';

let h: Harness;
let shop: Shop;
let m: Awaited<ReturnType<typeof seedMenu>>;
beforeAll(async () => { h = await startHarness({ env: { EXPOSE_AUTH_TOKENS_IN_API: 'true' } }); });
afterAll(() => h.stop());
beforeEach(async () => { await h.reset(); shop = await openShop(h); m = await seedMenu(shop.admin); });

const two = () => [{ dishId: m.dal.id, quantity: 2 }];

const audits = async (action: string, actorId?: string) =>
  (await db.select({ n: count() }).from(auditLogs).where(and(eq(auditLogs.action, action), actorId ? eq(auditLogs.actorId, actorId) : undefined)))[0]!.n;

describe('walk-in / phone orders', () => {
  it('staff can place an order inside the lead time with skipAvailabilityChecks, and it is audited', async () => {
    const staff = await loginAs(h, 'staff');
    const body = { ...orderBody({ items: two(), slot: { date: '2026-07-01', start: '10:30' } }), skipAvailabilityChecks: true, initialStatus: 'confirmed', internalNotes: 'Phoned in', sendEmail: false };
    expect((await staff.client.post('/api/admin/orders', { ...body, skipAvailabilityChecks: false }).expect(422)).body.details.reason).toBe('TOO_SOON');
    const r = await staff.client.post('/api/admin/orders', body).expect(201);
    expect(r.body.data).toMatchObject({ status: 'confirmed', source: 'admin', internalNotes: 'Phoned in', totalCents: 1949 });
    expect(r.body.data.statusHistory[0].byUserId).toBe(staff.id);
    expect(h.ctx.mailer.outbox).toHaveLength(0);
    expect(await audits('order.create', staff.id)).toBe(1);
  });
  it('can bypass the shop being closed and slot capacity, but never sells unknown or unavailable dishes', async () => {
    await shop.admin.patch('/api/admin/settings', { ordersOpen: false }).expect(200);
    const body = { ...orderBody({ items: two() }), skipAvailabilityChecks: true };
    for (let i = 0; i < 4; i++) await shop.admin.post('/api/admin/orders', body).expect(201); // capacity is 3
    await shop.admin.post('/api/admin/orders', { ...body, items: [{ dishId: newId(), quantity: 1 }] }).expect(422);
    await shop.admin.patch(`/api/admin/menu/${m.dal.id}/availability`, { available: false }).expect(200);
    expect((await shop.admin.post('/api/admin/orders', body).expect(422)).body.code).toBe('ORDER_DISH_UNAVAILABLE');
  });
  it('without the bypass it obeys the same rules as the public flow', async () => {
    await shop.admin.patch('/api/admin/settings', { ordersOpen: false }).expect(200);
    expect((await shop.admin.post('/api/admin/orders', orderBody({ items: two() })).expect(422)).body.code).toBe('ORDERS_CLOSED');
  });
  it('can be attached to a registered customer', async () => {
    const cust = await loginAs(h, 'customer');
    const r = await shop.admin.post('/api/admin/orders', { ...orderBody({ items: two() }), userId: cust.id }).expect(201);
    expect(r.body.data.userId).toBe(cust.id);
    expect((await cust.client.get('/api/orders/me').expect(200)).body.data.total).toBe(1);
  });
});

describe('order list, search and export', () => {
  it('filters, searches (regex-safe), sorts and paginates', async () => {
    await place(h.client(), { items: two(), email: 'ann@example.test', extra: { customer: { name: 'Ann Lee', email: 'ann@example.test', phone: '+15551111' } } }).expect(201);
    const bob = (await place(h.client(), { items: [{ dishId: m.dal.id, quantity: 3 }], fulfillment: 'delivery', email: 'bob@example.test', extra: { customer: { name: 'Bob', email: 'bob@example.test', phone: '+15552222' } } }).expect(201)).body.data.order;
    await shop.admin.patch(`/api/admin/orders/${bob.id}/status`, { status: 'confirmed' }).expect(200);
    const q = async (qs: string) => (await shop.admin.get(`/api/admin/orders?${qs}`).expect(200)).body.data;
    expect((await q('')).total).toBe(2);
    expect((await q('status=confirmed')).items.map((o: { id: string }) => o.id)).toEqual([bob.id]);
    expect((await q('fulfillment=pickup')).total).toBe(1);
    // tab counts ignore the status filter but honour every other one, so one request feeds all tabs
    expect((await q('')).statusCounts).toEqual({ pending: 1, confirmed: 1, ready: 0, completed: 0, cancelled: 0 });
    expect((await q('status=confirmed')).statusCounts).toEqual({ pending: 1, confirmed: 1, ready: 0, completed: 0, cancelled: 0 });
    expect((await q('fulfillment=pickup')).statusCounts).toEqual({ pending: 1, confirmed: 0, ready: 0, completed: 0, cancelled: 0 });
    expect((await q('q=ann%40example')).total).toBe(1);
    expect((await q('q=GL-000002')).items[0].id).toBe(bob.id);
    expect((await q('q=%2B15552222')).total).toBe(1);
    expect((await q('q=.*')).total).toBe(0); // regex metacharacters are escaped
    expect((await q('sort=-totalCents')).items[0].id).toBe(bob.id);
    expect((await q('sort=totalCents')).items[0].id).not.toBe(bob.id);
    expect((await q('limit=1&page=2')).items).toHaveLength(1);
    expect((await q('source=admin')).total).toBe(0);
    expect((await q('slotDate=2026-07-02')).total).toBe(1);
    await shop.admin.get('/api/admin/orders?status=bogus').expect(400);
  });
  it('date range is evaluated in the business timezone', async () => {
    // 03:30Z on Jul 1 is 23:30 on Jun 30 in New York; 04:30Z is 00:30 Jul 1.
    const late = await insertOrder({ orderNumber: 'GL-000101', createdAt: new Date('2026-07-01T03:30:00Z') });
    const early = await insertOrder({ orderNumber: 'GL-000102', createdAt: new Date('2026-07-01T04:30:00Z') });
    const ids = async (qs: string) => (await shop.admin.get(`/api/admin/orders?${qs}`)).body.data.items.map((o: { id: string }) => o.id);
    expect(await ids('from=2026-06-30&to=2026-06-30')).toEqual([late.id]);
    expect(await ids('from=2026-07-01&to=2026-07-01')).toEqual([early.id]);
    expect((await ids('from=2026-06-30&to=2026-07-01')).sort()).toEqual([late.id, early.id].sort());
  });
  it('detail includes internal notes; notes are editable and audited', async () => {
    const o = (await place(h.client(), { items: two() })).body.data.order;
    const r = await shop.admin.patch(`/api/admin/orders/${o.id}/notes`, { internalNotes: 'Allergic to <b>nuts</b>' }).expect(200);
    expect(r.body.data.internalNotes).toBe('Allergic to nuts');
    expect((await shop.admin.get(`/api/admin/orders/${o.id}`).expect(200)).body.data.internalNotes).toBe('Allergic to nuts');
    await shop.admin.get(`/api/admin/orders/${newId()}`).expect(404);
    expect(await audits('order.notes')).toBe(1);
  });

  it('CSV export streams, honours filters, quotes cells and defuses spreadsheet formulas', async () => {
    const evil = { name: '=HYPERLINK("http://evil","click")', email: 'evil@example.test', phone: '+15550100' };
    await place(h.client(), { items: two(), extra: { customer: evil, addressNotes: '@SUM(1+1), "quoted"\nline2' } }).expect(201);
    await place(h.client(), { items: two(), email: 'ok@example.test', slot: { date: SLOT.date, start: '13:00' } }).expect(201);
    const res = await shop.admin.get('/api/admin/orders/export.csv').buffer(true).parse((r, cb) => { let d = ''; r.setEncoding('utf8'); r.on('data', (c) => (d += c)); r.on('end', () => cb(null, d)); });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain('orders.csv');
    const csv = res.body as unknown as string;
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe('"Order","Created","Status","Customer","Email","Phone","Fulfillment","Pickup date","Pickup start","Address","Zone","Items","Subtotal","Delivery","Tax","Total","Currency","Source","Notes"');
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"",""click"")"`); // leading = neutralised, quotes doubled
    expect(csv).toContain(`"'@SUM(1+1), ""quoted""\nline2"`);
    expect(csv).toContain('"19.49"');
    expect(csv).not.toMatch(/,=HYPERLINK/);
    const filtered = (await shop.admin.get('/api/admin/orders/export.csv?q=ok%40example').buffer(true).parse((r, cb) => { let d = ''; r.setEncoding('utf8'); r.on('data', (c) => (d += c)); r.on('end', () => cb(null, d)); })).body as unknown as string;
    expect(filtered.trim().split('\r\n')).toHaveLength(2);
  });
});

describe('dashboard stats', () => {
  it('computes KPIs and previous-period values from non-cancelled orders in the business timezone', async () => {
    h.clock.now = new Date('2026-07-10T16:00:00Z'); // Fri 12:00 NY. 7d window = Jul 4..Jul 10, previous = Jun 27..Jul 3
    const mk = (n: number, iso: string, total: number, extra: Record<string, unknown> = {}) =>
      insertOrder({ orderNumber: `GL-00020${n}`, createdAt: new Date(iso), taxRateBps: 0, items: [{ dishId: m.dal.id, name: 'Dal Tadka', quantity: 1, unitPriceCents: total }], ...extra });
    await mk(1, '2026-07-10T15:00:00Z', 1000, { status: 'completed' });
    await mk(2, '2026-07-10T01:00:00Z', 2000); // 21:00 Jul 9 NY
    await mk(3, '2026-07-05T12:00:00Z', 3000, { fulfillment: 'delivery', pickupDate: null, pickupStart: null, pickupEnd: null, deliveryLine1: 'a', deliveryCity: 'b', deliveryPostalCode: '10001', deliveryZoneName: 'Near' });
    await mk(4, '2026-07-06T12:00:00Z', 9999, { status: 'cancelled', cancelReason: 'x' });
    await mk(5, '2026-07-01T12:00:00Z', 500); // previous period
    await mk(6, '2026-07-03T12:00:00Z', 1500); // previous period
    await mk(7, '2026-06-01T12:00:00Z', 7777); // outside both
    await loginAs(h, 'customer', { createdAt: new Date('2026-07-09T12:00:00Z') }); // joined inside the window

    const s = (await shop.admin.get('/api/admin/stats?range=7d').expect(200)).body.data;
    expect(s.kpis.revenueCents).toEqual({ value: 6000, previous: 2000 });
    expect(s.kpis.orders).toEqual({ value: 3, previous: 2 });
    expect(s.kpis.averageOrderValueCents).toEqual({ value: 2000, previous: 1000 });
    expect(s.kpis.newCustomers.value).toBe(1);
    expect(s.revenueByDay).toHaveLength(7);
    expect(s.revenueByDay.map((d: { date: string }) => d.date)).toEqual(['2026-07-04', '2026-07-05', '2026-07-06', '2026-07-07', '2026-07-08', '2026-07-09', '2026-07-10']);
    expect(s.revenueByDay.find((d: { date: string }) => d.date === '2026-07-09')).toMatchObject({ revenueCents: 2000, orders: 1 }); // timezone bucketing
    expect(s.revenueByDay.find((d: { date: string }) => d.date === '2026-07-10')).toMatchObject({ revenueCents: 1000 });
    expect(s.revenueByDay.find((d: { date: string }) => d.date === '2026-07-06')).toMatchObject({ revenueCents: 0, orders: 0 }); // cancelled excluded
    expect(Object.fromEntries(s.ordersByStatus.map((o: { status: string; count: number }) => [o.status, o.count]))).toEqual({ pending: 2, confirmed: 0, ready: 0, completed: 1, cancelled: 1 });
    expect(Object.fromEntries(s.fulfillmentSplit.map((o: { fulfillment: string; revenueCents: number }) => [o.fulfillment, o.revenueCents]))).toEqual({ pickup: 3000, delivery: 3000 });
    expect(s.topDishes[0]).toMatchObject({ name: 'Dal Tadka', quantity: 3, revenueCents: 6000 });
    expect(s.topDishes.length).toBeLessThanOrEqual(5);
    expect(s.recentOrders.length).toBeLessThanOrEqual(10);
    expect(s.currency).toBe('USD');

    const today = (await shop.admin.get('/api/admin/stats?range=today').expect(200)).body.data;
    expect(today.kpis.revenueCents.value).toBe(1000); // Jul 10 in New York holds order 1 only (order 2 is Jul 9 local time)
    expect(today.revenueByDay).toHaveLength(1);
    const custom = (await shop.admin.get('/api/admin/stats?range=custom&from=2026-07-05&to=2026-07-05').expect(200)).body.data;
    expect(custom.kpis.revenueCents).toEqual({ value: 3000, previous: 0 });
    await shop.admin.get('/api/admin/stats?range=custom').expect(400);
    await shop.admin.get('/api/admin/stats?range=custom&from=2026-07-06&to=2026-07-05').expect(400);
  });
  it('is safe on a brand new shop (all zeros, no division by zero)', async () => {
    const s = (await shop.admin.get('/api/admin/stats?range=30d').expect(200)).body.data;
    expect(s.kpis.averageOrderValueCents).toEqual({ value: 0, previous: 0 });
    expect(s.revenueByDay).toHaveLength(30);
    expect(s.topDishes).toEqual([]);
  });
  it('counts pending catering and unread contact', async () => {
    await h.client().post('/api/catering', { name: 'A', phone: '5550100', email: 'a@example.test', eventDate: '2026-09-01', guests: 30, message: 'Wedding' }).expect(201);
    await h.client().post('/api/contact', { name: 'B', email: 'b@example.test', message: 'Hi' }).expect(201);
    const s = (await shop.admin.get('/api/admin/stats').expect(200)).body.data;
    expect(s).toMatchObject({ pendingCatering: 1, unreadContact: 1 });
  });
});

describe('inquiries', () => {
  const contact = { name: 'Dana', email: 'dana@example.test', message: 'Do you do gluten free?' };
  it('stores messages, silently drops honeypot hits, and emails the owner', async () => {
    await h.client().post('/api/contact', contact).expect(201);
    const bot = await h.client().post('/api/contact', { ...contact, website: 'http://spam.example' }).expect(201);
    expect(bot.body.data.message).toBeTruthy();
    expect((await shop.admin.get('/api/admin/contact')).body.data.total).toBe(1);
    expect(h.ctx.mailer.outbox.filter((x) => x.to === 'owner@kitchen.test')).toHaveLength(1);
    await h.client().post('/api/contact', { ...contact, email: 'nope' }).expect(400);
    await h.client().post('/api/catering', { name: 'A', phone: '5550100', email: 'a@example.test', eventDate: '2026-09-01', guests: 0, message: 'x' }).expect(400);
  });
  it('contact: reading marks it read; replying emails the customer, stores the reply, marks replied', async () => {
    await h.client().post('/api/contact', contact).expect(201);
    const id = (await shop.admin.get('/api/admin/contact')).body.data.items[0].id;
    expect((await shop.admin.get(`/api/admin/contact/${id}`).expect(200)).body.data.status).toBe('read');
    h.ctx.mailer.outbox.length = 0;
    const r = await shop.admin.post(`/api/admin/contact/${id}/reply`, { body: 'Yes, on request!' }).expect(201);
    expect(r.body.data).toMatchObject({ status: 'replied', replies: [{ body: 'Yes, on request!' }] });
    expect(h.ctx.mailer.outbox[0]).toMatchObject({ to: 'dana@example.test', text: 'Yes, on request!' });
    await shop.admin.patch(`/api/admin/contact/${id}`, { status: 'archived' }).expect(200);
    expect((await shop.admin.get('/api/admin/contact?status=archived')).body.data.total).toBe(1);
  });
  it('catering: status/quote/notes update and reply', async () => {
    await h.client().post('/api/catering', { name: 'Eve', phone: '5550100', email: 'eve@example.test', eventDate: '2026-09-01', guests: 40, budgetCents: 100000, message: 'Wedding' }).expect(201);
    const id = (await shop.admin.get('/api/admin/catering')).body.data.items[0].id;
    const u = await shop.admin.patch(`/api/admin/catering/${id}`, { status: 'quoted', quotedAmountCents: 95000, adminNotes: 'Needs tasting' }).expect(200);
    expect(u.body.data).toMatchObject({ status: 'quoted', quotedAmountCents: 95000, adminNotes: 'Needs tasting', guests: 40, eventDate: '2026-09-01T00:00:00.000Z' });
    const r = await shop.admin.post(`/api/admin/catering/${id}/reply`, { body: 'Quote attached', subject: 'Your quote' }).expect(201);
    expect(r.body.data.replies).toHaveLength(1);
    expect(h.ctx.mailer.outbox.at(-1)).toMatchObject({ to: 'eve@example.test', subject: expect.stringContaining('Your quote') });
    await shop.admin.patch(`/api/admin/catering/${id}`, { status: 'booked', quotedAmountCents: null }).expect(200);
  });
});

describe('customers', () => {
  it('combines registered customers and guests, with spend excluding cancelled orders', async () => {
    const reg = await loginAs(h, 'customer');
    await place(reg.client, { items: two(), email: reg.email }).expect(201);
    const g1 = (await place(h.client(), { items: two(), email: 'guest@example.test', slot: { date: SLOT.date, start: '13:00' } }).expect(201)).body.data.order;
    await place(h.client(), { items: two(), email: 'guest@example.test', slot: { date: SLOT.date, start: '13:30' } }).expect(201);
    await shop.admin.patch(`/api/admin/orders/${g1.id}/status`, { status: 'cancelled', cancelReason: 'x' }).expect(200);
    const never = await loginAs(h, 'customer');
    const list = (await shop.admin.get('/api/admin/customers?limit=100').expect(200)).body.data;
    const by = Object.fromEntries(list.items.map((c: { email: string }) => [c.email, c]));
    expect(by[reg.email]).toMatchObject({ registered: true, orderCount: 1, lifetimeSpendCents: 1949, key: `user:${reg.id}` });
    expect(by['guest@example.test']).toMatchObject({ registered: false, orderCount: 1, lifetimeSpendCents: 1949, key: 'guest:guest@example.test' });
    expect(by[never.email]).toMatchObject({ registered: true, orderCount: 0, lastOrderAt: null });
    expect((await shop.admin.get('/api/admin/customers?registered=false')).body.data.total).toBe(1);
    expect((await shop.admin.get('/api/admin/customers?q=guest')).body.data.total).toBe(1);
    expect(list.items.some((c: { email: string }) => c.email === shop.adminEmail)).toBe(false); // staff/admin are not customers

    const d = await shop.admin.get(`/api/admin/customers/${encodeURIComponent('guest:guest@example.test')}`).expect(200);
    expect(d.body.data.orders).toHaveLength(2);
    expect((await shop.admin.get(`/api/admin/customers/user:${reg.id}`).expect(200)).body.data.orders).toHaveLength(1);
    await shop.admin.get('/api/admin/customers/guest:nobody@example.test').expect(404);
  });
});

describe('search, notifications, onboarding', () => {
  it('global search finds orders, customers and dishes without treating input as a regex', async () => {
    await place(h.client(), { items: two(), email: 'zed@example.test', extra: { customer: { name: 'Zed Zebra', email: 'zed@example.test', phone: '+15550100' } } }).expect(201);
    const r = (await shop.admin.get('/api/admin/search?q=zed').expect(200)).body.data;
    expect(r.orders).toHaveLength(1);
    expect(r.customers).toEqual([{ key: 'guest:zed@example.test', name: 'Zed Zebra', email: 'zed@example.test' }]);
    expect((await shop.admin.get('/api/admin/search?q=dal').expect(200)).body.data.dishes).toHaveLength(1);
    expect((await shop.admin.get('/api/admin/search?q=.*').expect(200)).body.data).toEqual({ orders: [], customers: [], dishes: [] });
    await shop.admin.get('/api/admin/search?q=a').expect(400);
  });
  it('notification counts reset when marked seen, per user', async () => {
    const staff = await loginAs(h, 'staff');
    await place(h.client(), { items: two() }).expect(201);
    await h.client().post('/api/contact', { name: 'A', email: 'a@example.test', message: 'hi' }).expect(201);
    const n = (await staff.client.get('/api/admin/notifications/summary').expect(200)).body.data;
    expect(n).toMatchObject({ newOrders: 1, newContact: 1, newCatering: 0, pendingOrders: 1 });
    await new Promise((r) => setTimeout(r, 5));
    await staff.client.post('/api/admin/notifications/seen').expect(200);
    expect((await staff.client.get('/api/admin/notifications/summary')).body.data).toMatchObject({ newOrders: 0, newContact: 0, pendingOrders: 1 });
    expect((await shop.admin.get('/api/admin/notifications/summary')).body.data.newOrders).toBe(1); // another user's marker is independent
  });
  it('onboarding checklist tracks real shop state and completes only when everything is done', async () => {
    await h.reset();
    const fresh = await openShop(h, { ordersOpen: false, deliveryZones: [], weeklyHours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '09:00', close: '17:00', closed: true })) });
    const steps = async () => (await fresh.admin.get('/api/admin/onboarding').expect(200)).body.data as { steps: { key: string; done: boolean }[]; complete: boolean };
    expect((await steps()).steps.every((s) => !s.done)).toBe(true);
    await seedMenu(fresh.admin);
    await fresh.admin.patch('/api/admin/settings', { weeklyHours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '09:00', close: '17:00', closed: false })), deliveryZones: [{ name: 'Z', postalCodes: ['1'.repeat(5)], feeCents: 0, minOrderCents: 0 }], ordersOpen: true }).expect(200);
    const partial = await steps();
    expect(Object.fromEntries(partial.steps.map((s) => [s.key, s.done]))).toEqual({ categories: true, dishes: true, hours: true, deliveryZones: true, heroImage: false, openOrdering: true });
    expect(partial.complete).toBe(false);
  });
});

describe('order list edge cases', () => {
  it('LIKE wildcards in the search are matched literally', async () => {
    await place(h.client(), { items: two(), email: 'under_score@example.test', extra: { customer: { name: '100% Real', email: 'under_score@example.test', phone: '+15550100' } } }).expect(201);
    await place(h.client(), { items: two(), email: 'other@example.test', slot: { date: SLOT.date, start: '13:00' } }).expect(201);
    const total = async (q: string) => (await shop.admin.get(`/api/admin/orders?q=${encodeURIComponent(q)}`).expect(200)).body.data.total;
    expect(await total('%')).toBe(1);
    expect(await total('_')).toBe(1);
    expect(await total('100%')).toBe(1);
    expect(await total('\\')).toBe(0);
    expect(await total("x' or '1'='1")).toBe(0);
    expect(await total('REAL')).toBe(1); // case-insensitive
  });
  it('sorts by every whitelisted field in both directions; unknown fields fall back to newest first', async () => {
    const a = (await place(h.client(), { items: two(), email: 'a@example.test' }).expect(201)).body.data.order;
    const b = (await place(h.client(), { items: [{ dishId: m.dal.id, quantity: 3 }], email: 'b@example.test', slot: { date: SLOT.date, start: '13:00' } }).expect(201)).body.data.order;
    await shop.admin.patch(`/api/admin/orders/${b.id}/status`, { status: 'confirmed' }).expect(200);
    const ids = async (sort: string) => (await shop.admin.get(`/api/admin/orders?sort=${encodeURIComponent(sort)}`).expect(200)).body.data.items.map((o: { id: string }) => o.id);
    expect(await ids('orderNumber')).toEqual([a.id, b.id]);
    expect(await ids('-orderNumber')).toEqual([b.id, a.id]);
    expect(await ids('totalCents')).toEqual([a.id, b.id]);
    expect(await ids('-status')).toEqual([a.id, b.id]); // "pending" > "confirmed" alphabetically
    expect(await ids('status')).toEqual([b.id, a.id]);
    expect(await ids('createdAt')).toEqual([a.id, b.id]);
    expect(await ids('-createdAt')).toEqual([b.id, a.id]);
    expect(await ids('passwordHash; drop table orders')).toEqual([b.id, a.id]);
    expect((await shop.admin.get('/api/admin/orders').expect(200)).body.data.total).toBe(2);
  });
  it('operator-like values in the query string are rejected or treated as plain strings', async () => {
    await place(h.client(), { items: two() }).expect(201);
    for (const qs of ['status[$ne]=pending', 'q[$ne]=x', 'fulfillment[$in][]=pickup']) {
      const r = await shop.admin.get(`/api/admin/orders?${qs}`);
      expect([200, 400]).toContain(r.status);
      if (r.status === 200) expect(r.body.data.total).toBe(1); // the bracketed key is just an unknown parameter: nothing was filtered or injected
    }
    expect((await shop.admin.get('/api/admin/orders?q=%7B%22%24ne%22%3A%22x%22%7D').expect(200)).body.data.total).toBe(0);
  });
});

describe('CSV export at scale', () => {
  /** Bulk-inserts `n` pickup orders over 40 distinct instants (so many rows tie on created_at), bypassing the API. */
  async function bulkOrders(n: number) {
    const base = Date.parse('2026-06-01T12:00:00Z');
    const rows = Array.from({ length: n }, (_, i) => ({
      orderNumber: `GL-${String(900000 + i)}`, customerName: `Bulk ${i}`, customerEmail: `bulk${i}@example.test`, customerPhone: '+15550100', fulfillment: 'pickup' as const,
      pickupDate: '2026-07-02', pickupStart: '12:00', pickupEnd: '12:30', subtotalCents: 900, taxCents: 0, totalCents: 900, currency: 'USD', taxRateBps: 0,
      createdAt: new Date(base + (i % 40) * 60_000),
    }));
    for (let i = 0; i < rows.length; i += 500) {
      const inserted = await db.insert(orders).values(rows.slice(i, i + 500)).returning({ id: orders.id });
      await db.insert(orderItems).values(inserted.map((o) => ({ orderId: o.id, position: 0, dishId: m.dal.id, name: 'Dal Tadka', quantity: 1, unitPriceCents: 900, lineTotalCents: 900 })));
    }
  }
  const csvOf = async (qs = '') => ((await shop.admin.get(`/api/admin/orders/export.csv${qs}`).buffer(true).parse((r, cb) => { let d = ''; r.setEncoding('utf8'); r.on('data', (c) => (d += c)); r.on('end', () => cb(null, d)); })).body as unknown as string).trimEnd().split('\r\n');

  it('pages through keyset batches without skipping or repeating rows, even when thousands share a timestamp', async () => {
    await bulkOrders(1203);
    const lines = await csvOf();
    expect(lines).toHaveLength(1204);
    const numbers = lines.slice(1).map((l) => l.split(',')[0]!);
    expect(new Set(numbers).size).toBe(1203);
    const created = lines.slice(1).map((l) => l.split(',')[1]!);
    expect([...created].sort().reverse()).toEqual(created); // newest first
  });
  it('honours sort direction across batch boundaries', async () => {
    await bulkOrders(1100);
    const asc = (await csvOf('?sort=orderNumber')).slice(1).map((l) => l.split(',')[0]!);
    expect(asc).toHaveLength(1100);
    expect(asc).toEqual([...asc].sort());
    const desc = (await csvOf('?sort=-orderNumber')).slice(1).map((l) => l.split(',')[0]!);
    expect(desc).toEqual([...desc].sort().reverse());
    expect(new Set(desc).size).toBe(1100);
  });
});

describe('dashboard stats: top dishes', () => {
  it('lists the five best sellers by quantity then revenue, counting only non-cancelled orders', async () => {
    h.clock.now = new Date(); // the factory stamps real creation times
    const dishes = [m.dal, m.rice, m.naan];
    for (let i = 0; i < 3; i++) dishes.push({ ...m.dal, id: (await shop.admin.post('/api/admin/menu', { name: `Extra ${i}`, priceCents: 100 * (i + 1), categoryId: m.categoryId }).expect(201)).body.data.id, name: `Extra ${i}`, priceCents: 100 * (i + 1) });
    const sells = [5, 4, 3, 2, 2, 1];
    for (const [i, q] of sells.entries()) await insertOrder({ orderNumber: `GL-00030${i}`, taxRateBps: 0, items: [{ dishId: dishes[i]!.id, name: dishes[i]!.name, quantity: q, unitPriceCents: dishes[i]!.priceCents }] });
    await insertOrder({ orderNumber: 'GL-000399', taxRateBps: 0, status: 'cancelled', items: [{ dishId: dishes[5]!.id, name: dishes[5]!.name, quantity: 50, unitPriceCents: 1 }] });
    const top = (await shop.admin.get('/api/admin/stats?range=today').expect(200)).body.data.topDishes as { name: string; quantity: number }[];
    expect(top).toHaveLength(5);
    expect(top.map((t) => t.quantity)).toEqual([5, 4, 3, 2, 2]);
    // equal quantity: the higher revenue wins (Extra 1 = 2 x 200 beats Extra 0 = 2 x 100)
    expect(top.slice(3).map((t) => t.name)).toEqual(['Extra 1', 'Extra 0']);
  });
});

describe('customers: guests, registered and merged', () => {
  it("a registered customer's guest-checkout orders count toward their one row; the guest key does not exist for them", async () => {
    const reg = await loginAs(h, 'customer');
    await place(reg.client, { items: two(), email: reg.email }).expect(201);
    await place(h.client(), { items: two(), email: reg.email, slot: { date: SLOT.date, start: '13:00' } }).expect(201); // same email, signed out
    const list = (await shop.admin.get('/api/admin/customers?limit=100').expect(200)).body.data.items as { email: string; key: string; orderCount: number; lifetimeSpendCents: number }[];
    const mine = list.filter((c) => c.email === reg.email);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ key: `user:${reg.id}`, orderCount: 2, lifetimeSpendCents: 3898 });
    await shop.admin.get(`/api/admin/customers/${encodeURIComponent(`guest:${reg.email}`)}`).expect(404);
    expect((await shop.admin.get(`/api/admin/customers/user:${reg.id}`).expect(200)).body.data.orders).toHaveLength(2);
    expect((await shop.admin.get('/api/admin/search?q=' + encodeURIComponent(reg.email)).expect(200)).body.data.customers).toEqual([{ key: `user:${reg.id}`, name: 'customer person', email: reg.email }]);
  });
  it('filters by vip, orders by last order then email, paginates, and returns saved addresses in the detail', async () => {
    const vip = await loginAs(h, 'customer', { isVip: true });
    const plain = await loginAs(h, 'customer');
    await place(h.client(), { items: two(), email: 'zeta@example.test' }).expect(201);
    await place(plain.client, { items: two(), email: plain.email, slot: { date: SLOT.date, start: '13:00' } }).expect(201);
    await db.insert(userAddresses).values({ userId: vip.id, label: 'Home', line1: '1 Main St', city: 'New York', postalCode: '10001' });
    expect((await shop.admin.get('/api/admin/customers?vip=true').expect(200)).body.data.items.map((c: { email: string }) => c.email)).toEqual([vip.email]);
    const all = (await shop.admin.get('/api/admin/customers?limit=100').expect(200)).body.data.items.map((c: { email: string }) => c.email);
    expect(all).toEqual([plain.email, 'zeta@example.test', vip.email]); // most recent order first, never-ordered last
    const page = (await shop.admin.get('/api/admin/customers?limit=2&page=2').expect(200)).body.data;
    expect(page).toMatchObject({ total: 3, totalPages: 2 });
    expect(page.items.map((c: { email: string }) => c.email)).toEqual([vip.email]);
    const detail = (await shop.admin.get(`/api/admin/customers/user:${vip.id}`).expect(200)).body.data;
    expect(detail.savedAddresses).toEqual([expect.objectContaining({ label: 'Home', line1: '1 Main St', city: 'New York', postalCode: '10001' })]);
    await shop.admin.get('/api/admin/customers/user:not-a-uuid').expect(404);
    await shop.admin.get(`/api/admin/customers/user:${newId()}`).expect(404);
  });
});

describe('inquiries: lists, errors and reply semantics', () => {
  it('lists newest first, filters by status, searches literally, and 404s unknown ids', async () => {
    await h.client().post('/api/contact', { name: 'Ann_1', email: 'ann@example.test', message: 'first' }).expect(201);
    await h.client().post('/api/contact', { name: 'Bob', email: 'bob@example.test', message: '100% sure' }).expect(201);
    const list = async (qs: string) => (await shop.admin.get(`/api/admin/contact?${qs}`).expect(200)).body.data;
    expect((await list('')).items.map((c: { name: string }) => c.name)).toEqual(['Bob', 'Ann_1']);
    expect((await list('q=%25')).total).toBe(1);
    expect((await list('q=_')).total).toBe(1);
    expect((await list('status=read')).total).toBe(0);
    await shop.admin.get(`/api/admin/contact/${newId()}`).expect(404);
    await shop.admin.get(`/api/admin/catering/${newId()}`).expect(404);
    await shop.admin.patch(`/api/admin/contact/${newId()}`, { status: 'read' }).expect(404);
    await shop.admin.post(`/api/admin/catering/${newId()}/reply`, { body: 'x' }).expect(404);
  });
  it('opening a message marks it read once; replying keeps replies in order and sets replied', async () => {
    await h.client().post('/api/contact', { name: 'Dana', email: 'dana@example.test', message: 'hello' }).expect(201);
    const id = (await shop.admin.get('/api/admin/contact')).body.data.items[0].id;
    const first = (await shop.admin.get(`/api/admin/contact/${id}`).expect(200)).body.data;
    expect(first).toMatchObject({ status: 'read' });
    const readAt = first.readAt;
    expect(readAt).toEqual(expect.any(String));
    expect((await shop.admin.get(`/api/admin/contact/${id}`).expect(200)).body.data.readAt).toBe(readAt);
    await shop.admin.post(`/api/admin/contact/${id}/reply`, { body: 'one' }).expect(201);
    const r = await shop.admin.post(`/api/admin/contact/${id}/reply`, { body: 'two' }).expect(201);
    expect(r.body.data.replies.map((x: { body: string }) => x.body)).toEqual(['one', 'two']);
    expect(r.body.data.status).toBe('replied');
  });
  it('a catering reply moves new -> contacted but never downgrades a later status', async () => {
    await h.client().post('/api/catering', { name: 'Eve', phone: '5550100', email: 'eve@example.test', eventDate: '2026-09-01', guests: 40, message: 'Wedding' }).expect(201);
    const id = (await shop.admin.get('/api/admin/catering')).body.data.items[0].id;
    expect((await shop.admin.post(`/api/admin/catering/${id}/reply`, { body: 'hi' }).expect(201)).body.data.status).toBe('contacted');
    await shop.admin.patch(`/api/admin/catering/${id}`, { status: 'booked' }).expect(200);
    expect((await shop.admin.post(`/api/admin/catering/${id}/reply`, { body: 'again' }).expect(201)).body.data.status).toBe('booked');
  });
  it('a failed email stores no reply and leaves the status alone', async () => {
    await h.client().post('/api/contact', { name: 'Fay', email: 'fay@example.test', message: 'hello' }).expect(201);
    const id = (await shop.admin.get('/api/admin/contact')).body.data.items[0].id;
    const send = h.ctx.mailer.send;
    h.ctx.mailer.send = async () => { throw new Error('smtp down'); };
    try { await shop.admin.post(`/api/admin/contact/${id}/reply`, { body: 'x' }).expect(500); } finally { h.ctx.mailer.send = send; }
    expect((await db.select({ n: count() }).from(contactReplies))[0]!.n).toBe(0);
    expect((await db.select({ n: count() }).from(cateringReplies))[0]!.n).toBe(0);
    expect((await shop.admin.get(`/api/admin/contact/${id}`)).body.data.status).toBe('read');
  });
  it('stores inquiry text sanitised and lower-cases the email', async () => {
    await h.client().post('/api/contact', { name: 'Gus <b>G</b>', email: 'Gus@Example.TEST', message: 'Hi <script>alert(1)</script>there' }).expect(201);
    const c = (await shop.admin.get('/api/admin/contact')).body.data.items[0];
    expect(c).toMatchObject({ name: 'Gus G', email: 'gus@example.test', message: 'Hi there' });
  });
});
