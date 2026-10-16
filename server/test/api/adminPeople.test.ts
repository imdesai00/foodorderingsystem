import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startHarness, type Harness } from '../helpers/app.js';
import { loginAs, openShop, PASSWORD, seedMenu, uniqueEmail, type Shop } from '../helpers/shop.js';
import { orderBody, place, SLOT } from '../helpers/orders.js';
import { orderAttrs, oid } from '../factories.js';
import { AuditLog, Order, User } from '../../src/models/index.js';

let h: Harness;
let shop: Shop;
let m: Awaited<ReturnType<typeof seedMenu>>;
beforeAll(async () => { h = await startHarness({ env: { EXPOSE_AUTH_TOKENS_IN_API: 'true' } }); });
afterAll(() => h.stop());
beforeEach(async () => { await h.reset(); shop = await openShop(h); m = await seedMenu(shop.admin); });

const two = () => [{ dishId: m.dal.id, quantity: 2 }];

/** Inserts an order directly with a chosen createdAt (the API always stamps "now"). */
async function insertOrder(over: Record<string, unknown>) {
  const o = new Order({ ...orderAttrs(), pickupSlot: { date: '2026-06-30', start: '12:00', end: '12:30' }, ...over });
  await o.save();
  return o;
}

describe('user management', () => {
  it('invites staff by email; the invitee sets a password through the link and can then log in as staff', async () => {
    const email = uniqueEmail('newstaff');
    const r = await shop.admin.post('/api/admin/users', { name: 'New Cook', email }).expect(201);
    expect(r.body.data).toMatchObject({ role: 'staff', isActive: true, emailVerified: true });
    const mail = h.ctx.mailer.outbox.find((x) => x.to === email)!;
    expect(mail.subject).toMatch(/set your password/i);
    const token = /token=([\w-]+)/.exec(mail.text)![1]!;
    const c = h.client();
    await c.post('/api/auth/login', { email, password: 'whatever-guess-1' }).expect(401); // no usable password yet
    await c.post('/api/auth/reset-password', { token, newPassword: PASSWORD }).expect(200);
    await c.post('/api/auth/login', { email, password: PASSWORD }).expect(200);
    await c.get('/api/admin/stats').expect(200);
    await c.get('/api/admin/users').expect(403); // staff, not admin
    await shop.admin.post('/api/admin/users', { name: 'Dup', email }).expect(409);
    await shop.admin.post('/api/admin/users', { name: 'X', email: uniqueEmail(), role: 'customer' }).expect(400);
  });
  it('an admin cannot demote or deactivate themselves', async () => {
    const me = (await shop.admin.get('/api/auth/me')).body.data.user.id as string;
    for (const patch of [{ role: 'staff' }, { isActive: false }]) {
      expect((await shop.admin.patch(`/api/admin/users/${me}`, patch).expect(409)).body.code).toBe('SELF_MODIFICATION_FORBIDDEN');
    }
    await shop.admin.patch(`/api/admin/users/${me}`, { isVip: true }).expect(200); // harmless fields are fine
    await shop.admin.patch(`/api/admin/users/${me}`, { role: 'admin' }).expect(200); // no-op change is fine
  });
  it('an admin can deactivate another admin; that admin is logged out immediately', async () => {
    const other = await loginAs(h, 'admin');
    await shop.admin.patch(`/api/admin/users/${other.id}`, { isActive: false }).expect(200);
    await other.client.get('/api/auth/me').expect(401);
    expect(await User.countDocuments({ role: 'admin', isActive: true })).toBe(1);
  });
  it('two admins removing each other at the same instant can never leave zero active admins', async () => {
    for (let i = 0; i < 12; i++) {
      await User.deleteMany({ role: 'admin' });
      const a = await loginAs(h, 'admin');
      const b = await loginAs(h, 'admin');
      const rs = await Promise.all([a.client.patch(`/api/admin/users/${b.id}`, { isActive: false }), b.client.patch(`/api/admin/users/${a.id}`, { isActive: false })]);
      expect(await User.countDocuments({ role: 'admin', isActive: true }), `iteration ${i}: ${rs.map((r) => r.status)}`).toBeGreaterThanOrEqual(1);
      for (const r of rs) expect([200, 401, 409]).toContain(r.status);
    }
  });
  it('lists with filters and flags VIP', async () => {
    const c = await loginAs(h, 'customer');
    await shop.admin.patch(`/api/admin/users/${c.id}`, { isVip: true }).expect(200);
    expect((await shop.admin.get('/api/admin/users?role=customer')).body.data.items.map((u: { id: string; isVip: boolean }) => [u.id, u.isVip])).toEqual([[c.id, true]]);
    expect((await shop.admin.get('/api/admin/users?active=false')).body.data.total).toBe(0);
    expect((await shop.admin.get(`/api/admin/users?q=${c.email.slice(0, 6)}`)).body.data.total).toBeGreaterThan(0);
    await shop.admin.patch(`/api/admin/users/${oid()}`, { isVip: true }).expect(404);
  });
});

describe('settings', () => {
  it('rejects invalid configuration with field errors', async () => {
    const zone = (name: string, codes: string[]) => ({ name, postalCodes: codes, feeCents: 100, minOrderCents: 0 });
    await shop.admin.patch('/api/admin/settings', { deliveryZones: [zone('A', ['10001']), zone('B', ['10001'])] }).expect(400);
    await shop.admin.patch('/api/admin/settings', { deliveryZones: [zone('A', ['10001']), zone('a', ['10002'])] }).expect(400);
    await shop.admin.patch('/api/admin/settings', { weeklyHours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '18:00', close: '09:00', closed: false })) }).expect(400);
    await shop.admin.patch('/api/admin/settings', { closures: [{ date: '2026-12-25' }, { date: '2026-12-25' }] }).expect(400);
    await shop.admin.patch('/api/admin/settings', { logoMediaId: oid().toString() }).expect(400);
    await shop.admin.patch('/api/admin/settings', {}).expect(400);
    const r = await shop.admin.patch('/api/admin/settings', { taxRateBps: 99999 }).expect(400);
    expect(r.body.code).toBe('VALIDATION_ERROR');
    expect(r.body.details[0].path).toContain('taxRateBps');
  });
  it('public settings never reveal postal codes; admin settings do; changes are audited with before/after', async () => {
    const pub = (await h.client().get('/api/public/settings').expect(200)).body.data;
    expect(pub.deliveryZones).toEqual([{ name: 'Near', feeCents: 300, minOrderCents: 2000 }]);
    expect(JSON.stringify(pub)).not.toContain('10001');
    expect((await shop.admin.get('/api/admin/settings')).body.data.deliveryZones[0].postalCodes).toEqual(['10001', '10002']);
    await shop.admin.patch('/api/admin/settings', { announcementBanner: { text: 'Closed Monday', active: true, tone: 'warning' }, seo: { defaultTitle: 'Test Kitchen', defaultDescription: 'Great food' } }).expect(200);
    expect((await h.client().get('/api/public/settings')).body.data).toMatchObject({ announcementBanner: { text: 'Closed Monday', active: true, tone: 'warning' }, seo: { defaultTitle: 'Test Kitchen' } });
    const row = await AuditLog.findOne({ action: 'settings.update' }).sort({ createdAt: -1 });
    expect((row!.changes.before as { announcementBanner: { active: boolean } }).announcementBanner.active).toBe(false);
    expect((row!.changes.after as { announcementBanner: { active: boolean } }).announcementBanner.active).toBe(true);
  });
  it('kill switch and closed message take effect on the very next request', async () => {
    await shop.admin.patch('/api/admin/settings', { ordersOpen: false, closedMessage: 'Back soon' }).expect(200);
    expect((await h.client().get('/api/public/settings')).body.data).toMatchObject({ ordersOpen: false, closedMessage: 'Back soon' });
    expect((await h.client().post('/api/cart/quote', { items: two(), fulfillment: 'pickup' })).body.data.ordersOpen).toBe(false);
    expect((await h.client().get(`/api/fulfillment/slots?date=${SLOT.date}`)).body.data.closedReason).toBe('ORDERS_CLOSED');
  });
});

