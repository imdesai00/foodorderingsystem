import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ORDER_STATUSES, ORDER_TRANSITIONS, type OrderStatus } from '@gl/shared';
import { startHarness, type Harness } from '../helpers/app.js';
import { loginAs, openShop, orphanId, seedMenu, uniqueEmail, type Shop } from '../helpers/shop.js';
import { orderBody, place, SLOT } from '../helpers/orders.js';
import { MenuItem, Order, SlotUsage } from '../../src/models/index.js';

let h: Harness;
let shop: Shop;
let m: Awaited<ReturnType<typeof seedMenu>>;
beforeAll(async () => { h = await startHarness(); });
afterAll(() => h.stop());
beforeEach(async () => { await h.reset(); shop = await openShop(h); m = await seedMenu(shop.admin); });

const two = () => [{ dishId: m.dal.id, quantity: 2 }];
const slotCount = async (start = SLOT.start) => (await SlotUsage.findOne({ date: SLOT.date, start }))?.count ?? 0;

describe('placing an order', () => {
  it('creates a guest pickup order with server-side prices, a tracking token and a confirmation email', async () => {
    const r = await place(h.client(), { items: two() }).expect(201);
    const { order, guestAccessToken, trackingPath } = r.body.data;
    expect(order).toMatchObject({ orderNumber: 'GL-000001', status: 'pending', fulfillment: 'pickup', subtotalCents: 1800, taxCents: 149, totalCents: 1949, currency: 'USD' });
    expect(order.pickupSlot).toEqual({ date: SLOT.date, start: '12:00', end: '12:30' });
    expect(order.statusHistory).toHaveLength(1);
    expect(order).not.toHaveProperty('internalNotes');
    expect(guestAccessToken).toEqual(expect.any(String));
    expect(trackingPath).toBe(`/track/GL-000001?token=${guestAccessToken}`);
    expect(await slotCount()).toBe(1);
    const mail = h.ctx.mailer.outbox.find((x) => x.subject.includes('GL-000001'))!;
    expect(mail.to).toBe('pat@example.test');
    expect(mail.text).toContain(`/track/GL-000001?token=${guestAccessToken}`);
    expect(mail.text).toContain('Dal Tadka');
  });

  it('snapshots name and price: later menu edits do not change a placed order', async () => {
    const id = (await place(h.client(), { items: two() })).body.data.order.id;
    await shop.admin.patch(`/api/admin/menu/${m.dal.id}`, { name: 'Renamed', priceCents: 5000 }).expect(200);
    const o = await Order.findById(id);
    expect(o!.items[0]).toMatchObject({ name: 'Dal Tadka', unitPriceCents: 900, lineTotalCents: 1800 });
    expect(o).toMatchObject({ taxRateBps: 825, taxDeliveryFee: false });
  });

  it('ignores prices/totals/status/source sent by the client', async () => {
    const body = { ...orderBody({ items: two() }), totalCents: 1, status: 'completed', source: 'admin', userId: orphanId() };
    const r = await h.client().post('/api/orders', body, { 'Idempotency-Key': 'tamper-key-0001' });
    expect(r.status).toBe(400); // source "admin" is not a permitted public value
    const ok = await h.client().post('/api/orders', { ...body, source: 'agent' }, { 'Idempotency-Key': 'tamper-key-0002' }).expect(201);
    expect(ok.body.data.order).toMatchObject({ totalCents: 1949, status: 'pending' });
    const saved = await Order.findById(ok.body.data.order.id);
    expect(saved!.source).toBe('agent');
    expect(saved!.userId).toBeUndefined();
  });

  it('creates a delivery order with the zone fee and no slot reservation', async () => {
    const r = await place(h.client(), { items: [{ dishId: m.dal.id, quantity: 3 }], fulfillment: 'delivery' }).expect(201);
    expect(r.body.data.order).toMatchObject({ fulfillment: 'delivery', deliveryFeeCents: 300, deliveryZoneName: 'Near', subtotalCents: 2700, taxCents: 223, totalCents: 3223 });
    expect(r.body.data.order.deliveryAddress).toMatchObject({ line1: '1 Main St', postalCode: '10001' });
    expect(await SlotUsage.countDocuments()).toBe(0);
  });

  it('sanitises free text', async () => {
    const r = await place(h.client(), { items: two(), extra: { addressNotes: 'Ring <b>twice</b><script>alert(1)</script>' } }).expect(201);
    expect(r.body.data.order.addressNotes).toBe('Ring twice');
  });

  it('numbers orders uniquely and sequentially even when placed in parallel', async () => {
    const rs = await Promise.all(Array.from({ length: 6 }, (_, i) => place(h.client(), { items: two(), slot: { date: SLOT.date, start: `${10 + i}:00` } })));
    expect(rs.every((r) => r.status === 201)).toBe(true);
    const nums = rs.map((r) => r.body.data.order.orderNumber).sort();
    expect(nums).toEqual(['GL-000001', 'GL-000002', 'GL-000003', 'GL-000004', 'GL-000005', 'GL-000006']);
  });
});

describe('order errors', () => {
  it('ORDERS_CLOSED when the kill switch is off', async () => {
    await shop.admin.patch('/api/admin/settings', { ordersOpen: false, closedMessage: 'On holiday' }).expect(200);
    const r = await place(h.client(), { items: two() }).expect(422);
    expect(r.body).toMatchObject({ code: 'ORDERS_CLOSED', message: 'On holiday' });
    expect(await slotCount()).toBe(0);
  });
  it('ORDER_UNKNOWN_DISH for missing and deleted dishes, with the offending ids', async () => {
    const ghost = orphanId();
    const r = await place(h.client(), { items: [...two(), { dishId: ghost, quantity: 1 }] }).expect(422);
    expect(r.body).toMatchObject({ code: 'ORDER_UNKNOWN_DISH', details: { dishIds: [ghost] } });
    await shop.admin.delete(`/api/admin/menu/${m.dal.id}`).expect(200);
    expect((await place(h.client(), { items: two() }).expect(422)).body.code).toBe('ORDER_UNKNOWN_DISH');
    expect(await slotCount()).toBe(0); // nothing reserved when pricing fails
  });
  it('ORDER_DISH_UNAVAILABLE', async () => {
    await shop.admin.patch(`/api/admin/menu/${m.dal.id}/availability`, { available: false }).expect(200);
    expect((await place(h.client(), { items: two() }).expect(422)).body).toMatchObject({ code: 'ORDER_DISH_UNAVAILABLE', details: { dishIds: [m.dal.id] } });
  });
  it('ORDER_BELOW_MINIMUM (pickup and delivery use different minimums)', async () => {
    const p = await place(h.client(), { items: [{ dishId: m.rice.id, quantity: 1 }] }).expect(422);
    expect(p.body).toMatchObject({ code: 'ORDER_BELOW_MINIMUM', details: { requiredCents: 1000, subtotalCents: 333 } });
    const d = await place(h.client(), { items: two(), fulfillment: 'delivery' }).expect(422); // 1800 < 2000
    expect(d.body.details.requiredCents).toBe(2000);
  });
  it('ORDER_OUT_OF_DELIVERY_ZONE', async () => {
    expect((await place(h.client(), { items: two(), fulfillment: 'delivery', postalCode: '90210' }).expect(422)).body.code).toBe('ORDER_OUT_OF_DELIVERY_ZONE');
  });
  it('a bad order leaves no slot reserved and no order behind', async () => {
    await place(h.client(), { items: [{ dishId: m.rice.id, quantity: 1 }] }).expect(422);
    expect(await Order.countDocuments()).toBe(0);
    expect(await SlotUsage.countDocuments()).toBe(0);
  });
});

describe('pickup slot rules', () => {
  const tryslot = (date: string, start: string) => place(h.client(), { items: two(), slot: { date, start } });
  it.each([
    ['today inside the 60 min lead time (now 10:00, slot 10:30)', '2026-07-01', '10:30', 'TOO_SOON'],
    ['in the past', '2026-06-30', '12:00', 'TOO_SOON'],
    ['beyond daysAhead (7)', '2026-07-09', '12:00', 'TOO_FAR'],
    ['before opening', '2026-07-02', '07:30', 'OUTSIDE_HOURS'],
    ['after closing', '2026-07-02', '22:00', 'OUTSIDE_HOURS'],
    ['off the 30 minute grid', '2026-07-02', '12:10', 'OFF_GRID'],
  ])('rejects %s', async (_n, date, start, reason) => {
    const r = await tryslot(date, start).expect(422);
    expect(r.body).toMatchObject({ code: 'ORDER_SLOT_UNAVAILABLE', details: { reason } });
  });
  it('accepts a slot exactly at the lead time boundary (now 10:00 + 60 min = 11:00)', async () => {
    await tryslot('2026-07-01', '11:00').expect(201);
  });
  it('rejects closure dates and closed weekdays', async () => {
    await shop.admin.patch('/api/admin/settings', { closures: [{ date: '2026-07-03', reason: 'Holiday' }], weeklyHours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '08:00', close: '22:00', closed: day === 0 })) }).expect(200);
    expect((await tryslot('2026-07-03', '12:00').expect(422)).body.details.reason).toBe('CLOSED_DAY');
    expect((await tryslot('2026-07-05', '12:00').expect(422)).body.details.reason).toBe('CLOSED_DAY'); // Sunday
  });
  it('GET /fulfillment/slots lists only valid slots with remaining capacity', async () => {
    await place(h.client(), { items: two() }).expect(201);
    const r = await h.client().get(`/api/fulfillment/slots?date=${SLOT.date}`).expect(200);
    expect(r.body.data.slots).toHaveLength(28);
    expect(r.body.data.slots.find((s: { start: string }) => s.start === '12:00')).toMatchObject({ remaining: 2, end: '12:30' });
    expect(r.body.data.slots.find((s: { start: string }) => s.start === '12:30').remaining).toBe(3);
    const today = await h.client().get('/api/fulfillment/slots?date=2026-07-01').expect(200);
    expect(today.body.data.slots[0].start).toBe('11:00');
    const closed = await h.client().get('/api/fulfillment/slots?date=2026-08-30').expect(200);
    expect(closed.body.data).toMatchObject({ slots: [], closedReason: 'OUT_OF_RANGE' });
    await h.client().get('/api/fulfillment/slots?date=2026-02-30').expect(400);
  });
});

describe('slot capacity', () => {
  it('never oversells: 12 simultaneous orders for a slot with capacity 3 produce exactly 3 orders', async () => {
    const rs = await Promise.all(Array.from({ length: 12 }, (_, i) => place(h.client(), { items: two(), email: `p${i}@example.test` })));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(3);
    const failed = rs.filter((r) => r.status !== 201);
    expect(failed.every((r) => r.status === 422 && r.body.code === 'ORDER_SLOT_UNAVAILABLE' && r.body.details.reason === 'AT_CAPACITY')).toBe(true);
    expect(await Order.countDocuments()).toBe(3);
    expect(await slotCount()).toBe(3);
  });
  it('cancelling frees a place; cancelled orders do not count', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push((await place(h.client(), { items: two(), email: `q${i}@example.test` }).expect(201)).body.data.order.id);
    await place(h.client(), { items: two() }).expect(422);
    await shop.admin.patch(`/api/admin/orders/${ids[0]}/status`, { status: 'cancelled', cancelReason: 'Customer asked' }).expect(200);
    expect(await slotCount()).toBe(2);
    await place(h.client(), { items: two() }).expect(201);
    await place(h.client(), { items: two() }).expect(422);
  });
  it('different slots are independent; raising capacity takes effect immediately', async () => {
    for (let i = 0; i < 3; i++) await place(h.client(), { items: two(), email: `r${i}@example.test` }).expect(201);
    await place(h.client(), { items: two(), slot: { date: SLOT.date, start: '12:30' } }).expect(201);
    await shop.admin.patch('/api/admin/settings', { pickupSlots: { slotLengthMinutes: 30, leadTimeMinutes: 60, daysAhead: 7, capacityPerSlot: 4 } }).expect(200);
    await place(h.client(), { items: two() }).expect(201);
  });
});

describe('idempotency', () => {
  it('requires a valid Idempotency-Key', async () => {
    const r = await h.client().post('/api/orders', orderBody({ items: two() })).expect(400);
    expect(r.body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    expect((await h.client().post('/api/orders', orderBody({ items: two() }), { 'Idempotency-Key': 'short' }).expect(400)).body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    expect((await h.client().post('/api/orders', orderBody({ items: two() }), { 'Idempotency-Key': 'has spaces in it!' }).expect(400)).body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
  });

  it('same key + same body returns the original order (200), the same tracking token, and creates nothing new', async () => {
    const first = await place(h.client(), { items: two() }, 'idem-key-aaaa-0001').expect(201);
    const again = await place(h.client(), { items: two() }, 'idem-key-aaaa-0001').expect(200);
    expect(again.headers['idempotency-replayed']).toBe('true');
    expect(again.body.data.order.id).toBe(first.body.data.order.id);
    expect(again.body.data.guestAccessToken).toBe(first.body.data.guestAccessToken);
    expect(await Order.countDocuments()).toBe(1);
    expect(await slotCount()).toBe(1);
    expect(h.ctx.mailer.outbox.filter((x) => x.subject.includes('received'))).toHaveLength(1);
  });

  it('same key + different body is 409 IDEMPOTENCY_KEY_REUSED', async () => {
    await place(h.client(), { items: two() }, 'idem-key-bbbb-0002').expect(201);
    const r = await place(h.client(), { items: [{ dishId: m.dal.id, quantity: 3 }] }, 'idem-key-bbbb-0002').expect(409);
    expect(r.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await Order.countDocuments()).toBe(1);
  });

  it('is scoped: the same key from a different customer is a different request', async () => {
    const a = await place(h.client(), { items: two(), email: 'a@example.test' }, 'shared-key-0003').expect(201);
    const b = await place(h.client(), { items: two(), email: 'b@example.test' }, 'shared-key-0003').expect(201);
    expect(a.body.data.order.id).not.toBe(b.body.data.order.id);
  });

  it('collapses parallel duplicates (a double-click) into one order', async () => {
    const rs = await Promise.all(Array.from({ length: 8 }, () => place(h.client(), { items: two() }, 'double-click-0004')));
    expect(rs.every((r) => r.status === 201 || r.status === 200)).toBe(true);
    expect(new Set(rs.map((r) => r.body.data.order.id)).size).toBe(1);
    expect(await Order.countDocuments()).toBe(1);
    expect(await slotCount()).toBe(1);
    expect(h.ctx.mailer.outbox.filter((x) => x.subject.includes('received'))).toHaveLength(1);
  });

  it('a replay still works when the slot has since filled up', async () => {
    const first = await place(h.client(), { items: two() }, 'full-slot-key-0005').expect(201);
    for (let i = 0; i < 2; i++) await place(h.client(), { items: two(), email: `s${i}@example.test` }).expect(201);
    const again = await place(h.client(), { items: two() }, 'full-slot-key-0005').expect(200);
    expect(again.body.data.order.id).toBe(first.body.data.order.id);
  });
});

describe('guest tracking', () => {
  it('shows the order with the right token, hides it otherwise (identical 404s)', async () => {
    const { order, guestAccessToken } = (await place(h.client(), { items: two() })).body.data;
    const ok = await h.client().get(`/api/orders/track/${order.orderNumber}?token=${guestAccessToken}`).expect(200);
    expect(ok.body.data.id).toBe(order.id);
    const wrongToken = await h.client().get(`/api/orders/track/${order.orderNumber}?token=${'x'.repeat(43)}`).expect(404);
    const wrongOrder = await h.client().get(`/api/orders/track/GL-999999?token=${guestAccessToken}`).expect(404);
    expect(wrongToken.body).toEqual(wrongOrder.body);
    await h.client().get(`/api/orders/track/${order.orderNumber}`).expect(400);
  });
  it("one guest's token does not open another guest's order", async () => {
    const a = (await place(h.client(), { items: two(), email: 'a@example.test' })).body.data;
    const b = (await place(h.client(), { items: two(), email: 'b@example.test', slot: { date: SLOT.date, start: '13:00' } })).body.data;
    await h.client().get(`/api/orders/track/${b.order.orderNumber}?token=${a.guestAccessToken}`).expect(404);
  });
  it('guests can cancel only while pending', async () => {
    const a = (await place(h.client(), { items: two() })).body.data;
    const c = await h.client().post(`/api/orders/track/${a.order.orderNumber}/cancel`, { token: a.guestAccessToken, reason: 'Changed my mind' }).expect(200);
    expect(c.body.data).toMatchObject({ status: 'cancelled', cancelReason: 'Changed my mind' });
    expect(await slotCount()).toBe(0);
    const b = (await place(h.client(), { items: two(), email: 'b@example.test' })).body.data;
    await shop.admin.patch(`/api/admin/orders/${b.order.id}/status`, { status: 'confirmed' }).expect(200);
    expect((await h.client().post(`/api/orders/track/${b.order.orderNumber}/cancel`, { token: b.guestAccessToken }).expect(409)).body.code).toBe('ORDER_NOT_CANCELLABLE');
    await h.client().post(`/api/orders/track/${b.order.orderNumber}/cancel`, { token: 'x'.repeat(43) }).expect(404);
  });
});

describe('signed-in customers', () => {
  it('own their orders: list, detail, cancel, reorder; others cannot see them', async () => {
    const me = await loginAs(h, 'customer');
    const other = await loginAs(h, 'customer');
    const r = await place(me.client, { items: two(), email: me.email }).expect(201);
    expect(r.body.data.guestAccessToken).toBeUndefined();
    expect(r.body.data.trackingPath).toBe(`/orders/${r.body.data.order.id}`);
    const id = r.body.data.order.id;
    expect((await me.client.get('/api/orders/me').expect(200)).body.data).toMatchObject({ total: 1, items: [{ id }] });
    await me.client.get(`/api/orders/me/${id}`).expect(200);
    await other.client.get(`/api/orders/me/${id}`).expect(404);
    await other.client.post(`/api/orders/me/${id}/cancel`, {}).expect(404);
    expect((await other.client.get('/api/orders/me').expect(200)).body.data.total).toBe(0);

    await shop.admin.patch(`/api/admin/menu/${m.dal.id}/availability`, { available: false }).expect(200);
    const re = await me.client.post(`/api/orders/me/${id}/reorder`).expect(200);
    expect(re.body.data).toEqual({ lines: [], skipped: [{ dishId: m.dal.id, name: 'Dal Tadka', reason: 'unavailable' }] });
    await shop.admin.patch(`/api/admin/menu/${m.dal.id}/availability`, { available: true }).expect(200);
    expect((await me.client.post(`/api/orders/me/${id}/reorder`).expect(200)).body.data.lines).toEqual([{ dishId: m.dal.id, quantity: 2 }]);

    expect((await me.client.post(`/api/orders/me/${id}/cancel`, { reason: 'oops' }).expect(200)).body.data.status).toBe('cancelled');
    expect((await me.client.post(`/api/orders/me/${id}/cancel`, {}).expect(409)).body.code).toBe('ORDER_NOT_CANCELLABLE');
  });
  it('filters by status and paginates', async () => {
    const me = await loginAs(h, 'customer');
    for (let i = 0; i < 3; i++) await place(me.client, { items: two(), email: me.email, slot: { date: SLOT.date, start: `${10 + i}:00` } }).expect(201);
    const first = (await me.client.get('/api/orders/me?limit=2&page=1').expect(200)).body.data;
    expect(first).toMatchObject({ total: 3, totalPages: 2, limit: 2 });
    expect(first.items).toHaveLength(2);
    expect((await me.client.get('/api/orders/me?status=completed').expect(200)).body.data.total).toBe(0);
    await me.client.get('/api/orders/me?limit=500').expect(400);
  });
  it('unverified customers can order but not view history', async () => {
    const me = await loginAs(h, 'customer', { emailVerified: false });
    await place(me.client, { items: two(), email: me.email }).expect(201);
    expect((await me.client.get('/api/orders/me').expect(403)).body.code).toBe('EMAIL_NOT_VERIFIED');
  });
});

describe('status transitions', () => {
  const orderIn = async (status: OrderStatus) => {
    const o = (await place(h.client(), { items: two(), email: uniqueEmail('t'), slot: { date: SLOT.date, start: '14:00' } })).body.data.order;
    const path: Record<OrderStatus, OrderStatus[]> = { pending: [], confirmed: ['confirmed'], ready: ['confirmed', 'ready'], completed: ['confirmed', 'ready', 'completed'], cancelled: [] };
    for (const s of path[status]) await shop.admin.patch(`/api/admin/orders/${o.id}/status`, { status: s }).expect(200);
    if (status === 'cancelled') await shop.admin.patch(`/api/admin/orders/${o.id}/status`, { status: 'cancelled', cancelReason: 'test' }).expect(200);
    return o.id as string;
  };

  const pairs = ORDER_STATUSES.flatMap((from) => ORDER_STATUSES.map((to) => [from, to] as const));
  it.each(pairs)('%s -> %s follows the transition table', async (from, to) => {
    const id = await orderIn(from);
    const allowed = ORDER_TRANSITIONS[from].includes(to);
    const r = await shop.admin.patch(`/api/admin/orders/${id}/status`, { status: to, cancelReason: to === 'cancelled' ? 'because' : undefined });
    expect(r.status, `${from}->${to}`).toBe(allowed ? 200 : 409);
    if (!allowed) expect(r.body.code).toBe('ORDER_INVALID_TRANSITION');
  });

  it('appends history, emails the customer on every change, and records who did it', async () => {
    const o = (await place(h.client(), { items: two() })).body.data.order;
    h.ctx.mailer.outbox.length = 0;
    const r = await shop.admin.patch(`/api/admin/orders/${o.id}/status`, { status: 'confirmed', note: 'Starting now' }).expect(200);
    expect(r.body.data.statusHistory.map((x: { status: string }) => x.status)).toEqual(['pending', 'confirmed']);
    expect(r.body.data.statusHistory[1]).toMatchObject({ note: 'Starting now' });
    expect(r.body.data.statusHistory[1].byUserId).toEqual(expect.any(String));
    await shop.admin.patch(`/api/admin/orders/${o.id}/status`, { status: 'ready' }).expect(200);
    expect(h.ctx.mailer.outbox.map((x) => x.subject)).toEqual([expect.stringContaining('is confirmed'), expect.stringContaining('is ready')]);
  });

  it('cancelling needs a reason, shows it to the customer and releases the slot', async () => {
    const o = (await place(h.client(), { items: two() })).body.data.order;
    await shop.admin.patch(`/api/admin/orders/${o.id}/status`, { status: 'cancelled' }).expect(400);
    await shop.admin.patch(`/api/admin/orders/${o.id}/status`, { status: 'cancelled', cancelReason: 'Out of dal' }).expect(200);
    expect(await slotCount()).toBe(0);
    expect(h.ctx.mailer.outbox.at(-1)!.text).toContain('Out of dal');
  });

  it('completing increments each dish orderCount once, which drives sort=popular', async () => {
    const o = (await place(h.client(), { items: [{ dishId: m.dal.id, quantity: 2 }, { dishId: m.naan.id, quantity: 1 }] })).body.data.order;
    for (const s of ['confirmed', 'ready', 'completed']) await shop.admin.patch(`/api/admin/orders/${o.id}/status`, { status: s }).expect(200);
    expect((await MenuItem.findById(m.dal.id))!.orderCount).toBe(1);
    expect((await MenuItem.findById(m.rice.id))!.orderCount).toBe(0);
    const popular = (await h.client().get('/api/menu/items?sort=popular').expect(200)).body.data.items.map((i: { id: string }) => i.id);
    expect(popular.slice(0, 2).sort()).toEqual([m.dal.id, m.naan.id].sort());
  });

  it('two staff confirming at once: exactly one wins, one email', async () => {
    const o = (await place(h.client(), { items: two() })).body.data.order;
    h.ctx.mailer.outbox.length = 0;
    const rs = await Promise.all(Array.from({ length: 5 }, () => shop.admin.patch(`/api/admin/orders/${o.id}/status`, { status: 'confirmed' })));
    expect(rs.filter((r) => r.status === 200)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 409)).toHaveLength(4);
    expect(h.ctx.mailer.outbox).toHaveLength(1);
    expect((await Order.findById(o.id))!.statusHistory).toHaveLength(2);
  });

  it('bulk update reports per-order outcomes', async () => {
    const a = (await place(h.client(), { items: two(), email: 'a@example.test' })).body.data.order.id;
    const b = (await place(h.client(), { items: two(), email: 'b@example.test', slot: { date: SLOT.date, start: '13:00' } })).body.data.order.id;
    await shop.admin.patch(`/api/admin/orders/${b}/status`, { status: 'confirmed' }).expect(200);
    const r = await shop.admin.post('/api/admin/orders/bulk-status', { ids: [a, b], status: 'confirmed' }).expect(200);
    expect(r.body.data.updated).toEqual([a]);
    expect(r.body.data.failed).toEqual([{ id: b, code: 'ORDER_INVALID_TRANSITION', message: expect.any(String) }]);
  });
});
