import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startHarness, type Harness } from '../helpers/app.js';
import { openShop, orphanId, seedMenu, type Shop } from '../helpers/shop.js';

let h: Harness;
let shop: Shop;
let m: Awaited<ReturnType<typeof seedMenu>>;
beforeAll(async () => { h = await startHarness(); });
afterAll(() => h.stop());
beforeEach(async () => { await h.reset(); shop = await openShop(h); m = await seedMenu(shop.admin); });

const quote = (body: object) => h.client().post('/api/cart/quote', body);
const all = () => [{ dishId: m.dal.id, quantity: 1 }, { dishId: m.rice.id, quantity: 1 }, { dishId: m.naan.id, quantity: 1 }];

describe('PricingService via /cart/quote', () => {
  it('prices from the database and rounds tax once for the whole order (not per line)', async () => {
    const r = await quote({ items: all(), fulfillment: 'pickup' }).expect(200);
    // 900 + 333 + 450 = 1683; 8.25% = 138.8475 -> 139. Rounding each line would give 74 + 27 + 37 = 138.
    expect(r.body.data).toMatchObject({ currency: 'USD', subtotalCents: 1683, deliveryFeeCents: 0, taxCents: 139, totalCents: 1822, hasProblems: false, ordersOpen: true });
    expect(r.body.data.lines.map((l: { lineTotalCents: number }) => l.lineTotalCents)).toEqual([900, 333, 450]);
  });

  it('ignores any client-supplied price fields', async () => {
    const r = await quote({ items: [{ dishId: m.dal.id, quantity: 2, unitPriceCents: 1, priceCents: 1 }], fulfillment: 'pickup', totalCents: 1 }).expect(200);
    expect(r.body.data).toMatchObject({ subtotalCents: 1800, taxCents: 149 }); // 148.5 rounds half up
  });

  it('applies the zone fee and minimum for delivery, normalising the postal code', async () => {
    const r = await quote({ items: [{ dishId: m.dal.id, quantity: 3 }], fulfillment: 'delivery', postalCode: ' 10001 ' }).expect(200);
    expect(r.body.data).toMatchObject({ subtotalCents: 2700, deliveryFeeCents: 300, zoneName: 'Near', minimum: { requiredCents: 2000, met: true } });
    expect(r.body.data.taxCents).toBe(223); // fee not taxable by default: 2700 * 8.25% = 222.75
    expect(r.body.data.totalCents).toBe(2700 + 300 + 223);
  });

  it('taxes the delivery fee only when taxDeliveryFee is on', async () => {
    await shop.admin.patch('/api/admin/settings', { taxDeliveryFee: true }).expect(200);
    const r = await quote({ items: [{ dishId: m.dal.id, quantity: 3 }], fulfillment: 'delivery', postalCode: '10001' }).expect(200);
    expect(r.body.data.taxCents).toBe(248); // (2700 + 300) * 8.25% = 247.5
  });

  it('uses the pickup minimum for pickup and the zone minimum for delivery', async () => {
    const pickup = await quote({ items: [{ dishId: m.rice.id, quantity: 1 }], fulfillment: 'pickup' }).expect(200);
    expect(pickup.body.data.minimum).toEqual({ requiredCents: 1000, met: false });
    const delivery = await quote({ items: [{ dishId: m.dal.id, quantity: 2 }], fulfillment: 'delivery', postalCode: '10001' }).expect(200);
    expect(delivery.body.data.minimum).toEqual({ requiredCents: 2000, met: false }); // 1800 < 2000
  });

  it('rejects delivery outside every zone with ORDER_OUT_OF_DELIVERY_ZONE (422)', async () => {
    const r = await quote({ items: all(), fulfillment: 'delivery', postalCode: '99999' }).expect(422);
    expect(r.body).toMatchObject({ code: 'ORDER_OUT_OF_DELIVERY_ZONE', statusCode: 422 });
    await quote({ items: all(), fulfillment: 'delivery' }).expect(400); // postal code required
  });

  it('flags unknown, unavailable and deleted dishes instead of failing, and excludes them from totals', async () => {
    await shop.admin.patch(`/api/admin/menu/${m.rice.id}/availability`, { available: false }).expect(200);
    await shop.admin.delete(`/api/admin/menu/${m.naan.id}`).expect(200);
    const ghost = orphanId();
    const r = await quote({ items: [...all(), { dishId: ghost, quantity: 1 }], fulfillment: 'pickup' }).expect(200);
    const status = Object.fromEntries(r.body.data.lines.map((l: { dishId: string; status: string }) => [l.dishId, l.status]));
    expect(status).toEqual({ [m.dal.id]: 'ok', [m.rice.id]: 'unavailable', [m.naan.id]: 'deleted', [ghost]: 'unknown' });
    expect(r.body.data).toMatchObject({ subtotalCents: 900, hasProblems: true });
    expect(r.body.data.lines.find((l: { dishId: string }) => l.dishId === m.rice.id).name).toBe('Jeera Rice');
  });

  it('merges duplicate lines and refuses totals above 99 per dish', async () => {
    const merged = await quote({ items: [{ dishId: m.dal.id, quantity: 2 }, { dishId: m.dal.id, quantity: 3 }], fulfillment: 'pickup' }).expect(200);
    expect(merged.body.data.lines).toHaveLength(1);
    expect(merged.body.data.lines[0]).toMatchObject({ quantity: 5, lineTotalCents: 4500 });
    await quote({ items: [{ dishId: m.dal.id, quantity: 60 }, { dishId: m.dal.id, quantity: 60 }], fulfillment: 'pickup' }).expect(400);
  });

  it('validates the cart', async () => {
    await quote({ items: [], fulfillment: 'pickup' }).expect(400);
    await quote({ items: [{ dishId: 'not-an-id', quantity: 1 }], fulfillment: 'pickup' }).expect(400);
    await quote({ items: [{ dishId: m.dal.id, quantity: 0 }], fulfillment: 'pickup' }).expect(400);
    await quote({ items: [{ dishId: m.dal.id, quantity: 1.5 }], fulfillment: 'pickup' }).expect(400);
    await quote({ items: Array.from({ length: 51 }, () => ({ dishId: m.dal.id, quantity: 1 })), fulfillment: 'pickup' }).expect(400);
  });

  it('check-delivery returns fee and minimum, or 422', async () => {
    const ok = await h.client().post('/api/fulfillment/check-delivery', { postalCode: '10002' }).expect(200);
    expect(ok.body.data).toEqual({ zoneName: 'Near', feeCents: 300, minOrderCents: 2000, currency: 'USD' });
    expect((await h.client().post('/api/fulfillment/check-delivery', { postalCode: '00000' }).expect(422)).body.code).toBe('ORDER_OUT_OF_DELIVERY_ZONE');
  });

  it('works for a zero-decimal currency (JPY): amounts are whole units', async () => {
    await shop.admin.patch('/api/admin/settings', { currency: 'JPY', taxRateBps: 1000 }).expect(200);
    const r = await quote({ items: [{ dishId: m.dal.id, quantity: 1 }], fulfillment: 'pickup' }).expect(200);
    expect(r.body.data).toMatchObject({ currency: 'JPY', subtotalCents: 900, taxCents: 90, totalCents: 990 });
  });
});
