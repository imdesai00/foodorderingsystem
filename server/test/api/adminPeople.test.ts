import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, count, desc, eq, sql } from 'drizzle-orm';
import type { Request } from 'express';
import { startHarness, type Harness } from '../helpers/app.js';
import { loginAs, openShop, PASSWORD, seedMenu, uniqueEmail, type Shop } from '../helpers/shop.js';
import { SLOT } from '../helpers/orders.js';
import { createCategory, createMedia, createUser } from '../factories.js';
import { db } from '../../src/db/client.js';
import * as t from '../../src/db/schema.js';
import { recordAudit } from '../../src/services/audit.js';
import { updateUser } from '../../src/services/people.js';
import type { AuthUser } from '../../src/db/types.js';

let h: Harness;
let shop: Shop;
let m: Awaited<ReturnType<typeof seedMenu>>;
beforeAll(async () => { h = await startHarness({ env: { EXPOSE_AUTH_TOKENS_IN_API: 'true' } }); });
afterAll(() => h.stop());
beforeEach(async () => { await h.reset(); shop = await openShop(h); m = await seedMenu(shop.admin); });

const two = () => [{ dishId: m.dal.id, quantity: 2 }];
const adminId = async () => (await shop.admin.get('/api/auth/me')).body.data.user.id as string;
const activeAdmins = async () => (await db.select({ n: count() }).from(t.users).where(and(eq(t.users.role, 'admin'), eq(t.users.isActive, true))))[0]!.n;
// Rows referenced by audit_logs cannot be deleted (the FK's SET NULL is itself an UPDATE, which the insert-only trigger refuses), so demote instead.
const clearAdmins = () => db.update(t.users).set({ role: 'customer' }).where(eq(t.users.role, 'admin'));
const userRow = async (id: string) => (await db.select().from(t.users).where(eq(t.users.id, id)))[0]!;
const lastAudit = async (action: string) => (await db.select().from(t.auditLogs).where(eq(t.auditLogs.action, action)).orderBy(desc(t.auditLogs.createdAt)).limit(1))[0]!;
const settingsOf = async (c = shop.admin) => (await c.get('/api/admin/settings').expect(200)).body.data;
const zone = (name: string, postalCodes: string[], feeCents = 100) => ({ name, postalCodes, feeCents, minOrderCents: 0 });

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
    const row = await lastAudit('user.create');
    expect(row).toMatchObject({ entityType: 'User', entityId: r.body.data.id, actorId: await adminId(), actorEmail: shop.adminEmail });
  });

  it('an admin cannot demote or deactivate themselves', async () => {
    const me = await adminId();
    for (const patch of [{ role: 'staff' }, { isActive: false }]) {
      expect((await shop.admin.patch(`/api/admin/users/${me}`, patch).expect(409)).body.code).toBe('SELF_MODIFICATION_FORBIDDEN');
    }
    await shop.admin.patch(`/api/admin/users/${me}`, { isVip: true }).expect(200); // harmless fields are fine
    await shop.admin.patch(`/api/admin/users/${me}`, { role: 'admin' }).expect(200); // no-op change is fine
    expect((await userRow(me)).tokenVersion).toBe(0); // neither bumped the version
  });

  it('role and active changes bump tokenVersion, VIP changes do not; the change is audited with before and after', async () => {
    const c = await loginAs(h, 'customer');
    await shop.admin.patch(`/api/admin/users/${c.id}`, { isVip: true }).expect(200);
    expect((await userRow(c.id)).tokenVersion).toBe(0);
    await shop.admin.patch(`/api/admin/users/${c.id}`, { role: 'staff' }).expect(200);
    await shop.admin.patch(`/api/admin/users/${c.id}`, { isActive: false }).expect(200);
    expect((await userRow(c.id)).tokenVersion).toBe(2);
    const row = await lastAudit('user.update');
    expect(row.changesBefore).toEqual({ role: 'staff', isActive: true, isVip: true });
    expect(row.changesAfter).toEqual({ role: 'staff', isActive: false, isVip: true });
  });

  it('an admin can deactivate another admin; that admin is logged out immediately', async () => {
    const other = await loginAs(h, 'admin');
    await shop.admin.patch(`/api/admin/users/${other.id}`, { isActive: false }).expect(200);
    await other.client.get('/api/auth/me').expect(401);
    expect(await activeAdmins()).toBe(1);
  });

  it('the service refuses to remove the last active admin, by deactivation or by demotion', async () => {
    const me = await adminId();
    const staff = await loginAs(h, 'staff');
    const actor = (await userRow(staff.id)) as unknown as AuthUser; // the guard is about the target, not the actor's rights
    await expect(updateUser(actor, me, { isActive: false })).rejects.toMatchObject({ code: 'LAST_ADMIN', status: 409 });
    await expect(updateUser(actor, me, { role: 'staff' })).rejects.toMatchObject({ code: 'LAST_ADMIN' });
    expect(await activeAdmins()).toBe(1);
    expect((await userRow(me)).tokenVersion).toBe(0); // the refused change left no trace
    const second = await loginAs(h, 'admin');
    await expect(updateUser(actor, second.id, { role: 'customer' })).resolves.toMatchObject({ after: { role: 'customer' } });
    await expect(updateUser(actor, me, { isActive: false })).rejects.toMatchObject({ code: 'LAST_ADMIN' });
  });

  it('two admins removing each other at the same instant leave exactly one active admin', async () => {
    for (const patch of [{ isActive: false }, { role: 'staff' }]) {
      for (let i = 0; i < 6; i++) {
        await clearAdmins();
        const a = await loginAs(h, 'admin');
        const b = await loginAs(h, 'admin');
        const rs = await Promise.all([a.client.patch(`/api/admin/users/${b.id}`, patch), b.client.patch(`/api/admin/users/${a.id}`, patch)]);
        const label = `${JSON.stringify(patch)} iteration ${i}: ${rs.map((r) => `${r.status} ${r.body.code ?? ''}`)}`;
        expect(await activeAdmins(), label).toBe(1);
        expect(rs.filter((r) => r.status === 200), label).toHaveLength(1);
        for (const r of rs) expect([200, 401, 403, 409], label).toContain(r.status);
      }
    }
  });

  it('three admins removing each other in a cycle always leave at least one', async () => {
    for (let i = 0; i < 5; i++) {
      await clearAdmins();
      const [a, b, c] = [await loginAs(h, 'admin'), await loginAs(h, 'admin'), await loginAs(h, 'admin')] as const;
      const rs = await Promise.all([
        a.client.patch(`/api/admin/users/${b.id}`, { isActive: false }), b.client.patch(`/api/admin/users/${c.id}`, { isActive: false }), c.client.patch(`/api/admin/users/${a.id}`, { isActive: false }),
      ]);
      const ok = rs.filter((r) => r.status === 200).length;
      expect(await activeAdmins(), `iteration ${i}: ${rs.map((r) => r.status)}`).toBe(3 - ok);
      expect(await activeAdmins()).toBeGreaterThanOrEqual(1);
    }
  });

  it('lists with filters, paginates newest first, and flags VIP', async () => {
    const c = await loginAs(h, 'customer');
    await shop.admin.patch(`/api/admin/users/${c.id}`, { isVip: true }).expect(200);
    expect((await shop.admin.get('/api/admin/users?role=customer')).body.data.items.map((u: { id: string; isVip: boolean }) => [u.id, u.isVip])).toEqual([[c.id, true]]);
    expect((await shop.admin.get('/api/admin/users?active=false')).body.data.total).toBe(0);
    expect((await shop.admin.get(`/api/admin/users?q=${c.email.slice(0, 6)}`)).body.data.total).toBeGreaterThan(0);
    await shop.admin.patch(`/api/admin/users/${randomUUID()}`, { isVip: true }).expect(404);
    for (let i = 0; i < 4; i++) await createUser({ email: `bulk${i}@example.test`, name: `Bulk ${i}`, createdAt: new Date(Date.UTC(2026, 0, 1 + i)) });
    const p1 = (await shop.admin.get('/api/admin/users?q=bulk&limit=3&page=1')).body.data;
    expect(p1).toMatchObject({ total: 4, totalPages: 2, page: 1, limit: 3 });
    expect(p1.items.map((u: { name: string }) => u.name)).toEqual(['Bulk 3', 'Bulk 2', 'Bulk 1']);
    expect((await shop.admin.get('/api/admin/users?q=bulk&limit=3&page=2')).body.data.items.map((u: { name: string }) => u.name)).toEqual(['Bulk 0']);
    expect(p1.items[0]).not.toHaveProperty('passwordHash');
    expect(JSON.stringify(p1)).not.toMatch(/Hash|\$2[aby]\$/);
  });

  it('search text is matched literally: LIKE wildcards and SQL fragments find nothing and break nothing', async () => {
    await createUser({ email: 'percent@example.test', name: '100% Real' });
    expect((await shop.admin.get('/api/admin/users?q=%25')).body.data.items.map((u: { name: string }) => u.name)).toEqual(['100% Real']);
    expect((await shop.admin.get('/api/admin/users?q=_____')).body.data.total).toBe(0);
    for (const q of ["' OR 1=1 --", "'; DROP TABLE users; --", '\\', '"', '%27%20or%20%271']) {
      const r = await shop.admin.get(`/api/admin/users?q=${encodeURIComponent(q)}`).expect(200);
      expect(r.body.data.total, q).toBe(0);
    }
    expect((await shop.admin.get('/api/admin/users?sort=createdAt;drop table users')).status).toBe(200);
    expect((await db.select({ n: count() }).from(t.users))[0]!.n).toBeGreaterThan(0);
  });
});

describe('settings', () => {
  it('rejects invalid configuration with field errors', async () => {
    await shop.admin.patch('/api/admin/settings', { deliveryZones: [zone('A', ['10001']), zone('B', ['10001'])] }).expect(400);
    await shop.admin.patch('/api/admin/settings', { deliveryZones: [zone('A', ['10001']), zone('a', ['10002'])] }).expect(400);
    await shop.admin.patch('/api/admin/settings', { weeklyHours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '18:00', close: '09:00', closed: false })) }).expect(400);
    await shop.admin.patch('/api/admin/settings', { closures: [{ date: '2026-12-25' }, { date: '2026-12-25' }] }).expect(400);
    await shop.admin.patch('/api/admin/settings', { logoMediaId: randomUUID() }).expect(400);
    await shop.admin.patch('/api/admin/settings', {}).expect(400);
    const r = await shop.admin.patch('/api/admin/settings', { taxRateBps: 99999 }).expect(400);
    expect(r.body.code).toBe('VALIDATION_ERROR');
    expect(r.body.details[0].path).toContain('taxRateBps');
    for (const bad of [{ currency: 'ZZZ' }, { timezone: 'Mars/Base' }, { pickupSlots: { slotLengthMinutes: 2, leadTimeMinutes: 0, daysAhead: 7, capacityPerSlot: 1 } }, { socialLinks: [{ platform: 'x', url: 'javascript:alert(1)' }] }]) {
      expect((await shop.admin.patch('/api/admin/settings', bad)).status, JSON.stringify(bad)).toBe(400);
    }
  });

  it('reports the same messages the document validation did', async () => {
    const msgs = async (body: object) => ((await shop.admin.patch('/api/admin/settings', body).expect(400)).body.details as { path: string[]; message: string }[]).map((d) => d.message);
    const days = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '09:00', close: '17:00', closed: false }));
    expect(await msgs({ weeklyHours: [...days.slice(0, 6), { ...days[0]! }] })).toEqual(['weeklyHours must contain exactly one entry for each day 0-6']);
    expect(await msgs({ weeklyHours: days.map((d) => (d.day === 2 ? { ...d, open: '15:00', close: '09:00' } : d)) })).toEqual(['close must be after open (overnight hours are not supported)']);
    expect(await msgs({ closures: [{ date: '2026-12-25' }, { date: '2026-12-25' }] })).toEqual(['closure dates must be unique']);
    expect(await msgs({ deliveryZones: [zone('A', ['10001']), zone('a', ['10002'])] })).toEqual(['delivery zone names must be unique']);
    expect(await msgs({ deliveryZones: [zone('A', ['10001']), zone('B', ['10 001'])] })).toEqual(['postal code 10001 appears in more than one zone']);
    expect((await shop.admin.patch('/api/admin/settings', { logoMediaId: randomUUID() }).expect(400)).body.message).toBe('Some images do not exist');
    // a closed day may keep any stored hours
    await shop.admin.patch('/api/admin/settings', { weeklyHours: days.map((d) => (d.day === 2 ? { ...d, open: '15:00', close: '09:00', closed: true } : d)) }).expect(200);
  });

  it('a rejected patch changes nothing (one transaction)', async () => {
    const before = await settingsOf();
    await shop.admin.patch('/api/admin/settings', { phone: '+15559999', closures: [{ date: '2026-12-25' }], deliveryZones: [zone('A', ['10001']), zone('B', ['10001'])] }).expect(400);
    await shop.admin.patch('/api/admin/settings', { phone: '+15559999', closures: [{ date: '2026-12-25' }], logoMediaId: randomUUID() }).expect(400);
    expect(await settingsOf()).toEqual(before);
    expect((await db.select().from(t.closures))).toHaveLength(0);
  });

  it('is a partial update: fields and lists that are not sent stay as they were', async () => {
    const before = await settingsOf();
    const r = await shop.admin.patch('/api/admin/settings', { phone: '+15559999' }).expect(200);
    expect(r.body.data).toEqual({ ...before, phone: '+15559999', updatedAt: expect.any(String) });
    expect(r.body.data.deliveryZones).toEqual(before.deliveryZones);
    expect(r.body.data.weeklyHours).toEqual(before.weeklyHours);
  });

  it('weekly hours are always seven rows ordered by day, whatever order they were sent in', async () => {
    const days = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '10:00', close: '14:00', closed: day === 3 }));
    const r = await shop.admin.patch('/api/admin/settings', { weeklyHours: [...days].reverse() }).expect(200);
    expect(r.body.data.weeklyHours).toEqual(days);
    expect(await db.select().from(t.businessHours)).toHaveLength(7);
    expect((await h.client().get('/api/public/settings')).body.data.weeklyHours).toEqual(days);
  });

  it('delivery zones, closures and social links are replaced wholesale and keep their order', async () => {
    const zones = [zone('Zeta', ['sw1a 1aa', '10003']), zone('Alpha', ['10004']), zone('Mid', ['10005'])];
    const r = await shop.admin.patch('/api/admin/settings', {
      deliveryZones: zones,
      closures: [{ date: '2026-12-25', reason: 'Christmas' }, { date: '2026-01-01' }],
      socialLinks: [{ platform: 'zz', url: 'https://example.test/z' }, { platform: 'aa', url: 'https://example.test/a' }],
    }).expect(200);
    expect(r.body.data.deliveryZones.map((z: { name: string }) => z.name)).toEqual(['Zeta', 'Alpha', 'Mid']); // position, not alphabet
    expect(r.body.data.deliveryZones[0].postalCodes).toEqual(['10003', 'SW1A1AA']); // normalised
    expect(r.body.data.closures).toEqual([{ date: '2026-01-01' }, { date: '2026-12-25', reason: 'Christmas' }]);
    expect(r.body.data.socialLinks.map((l: { platform: string }) => l.platform)).toEqual(['zz', 'aa']);
    expect(await db.select().from(t.deliveryZonePostalCodes)).toHaveLength(4);

    await shop.admin.patch('/api/admin/settings', { deliveryZones: [zone('Mid', ['10005'])], closures: [], socialLinks: [] }).expect(200);
    expect((await settingsOf()).deliveryZones.map((z: { name: string }) => z.name)).toEqual(['Mid']);
    expect(await db.select().from(t.deliveryZonePostalCodes)).toHaveLength(1); // the removed zones took their codes with them
    expect(await db.select().from(t.closures)).toHaveLength(0);
    expect(await db.select().from(t.settingsSocialLinks)).toHaveLength(0);
    await shop.admin.patch('/api/admin/settings', { deliveryZones: [] }).expect(200);
    expect(await db.select().from(t.deliveryZonePostalCodes)).toHaveLength(0);
  });

  it('a postal code can move to another zone in the same patch', async () => {
    await shop.admin.patch('/api/admin/settings', { deliveryZones: [zone('Near', ['10001']), zone('Far', ['10002'])] }).expect(200);
    const r = await shop.admin.patch('/api/admin/settings', { deliveryZones: [zone('Near', ['10002']), zone('Far', ['10001'])] }).expect(200);
    expect(r.body.data.deliveryZones.map((z: { name: string; postalCodes: string[] }) => [z.name, z.postalCodes])).toEqual([['Near', ['10002']], ['Far', ['10001']]]);
  });

  it('simultaneous patches never interleave: the stored lists are always exactly one patch', async () => {
    const sets = Array.from({ length: 6 }, (_, i) => [zone(`Zone ${i}A`, ['10001', `2000${i}`]), zone(`Zone ${i}B`, [`3000${i}`])]);
    const rs = await Promise.all(sets.map((deliveryZones) => shop.admin.patch('/api/admin/settings', { deliveryZones })));
    expect(rs.map((r) => r.status)).toEqual(Array(6).fill(200));
    const final = (await settingsOf()).deliveryZones as { name: string; postalCodes: string[] }[];
    const winner = sets.findIndex((s) => s[0]!.name === final[0]!.name);
    expect(winner).toBeGreaterThanOrEqual(0);
    expect(final.map((z) => [z.name, z.postalCodes])).toEqual(sets[winner]!.map((z) => [z.name, [...z.postalCodes].sort()]));
    expect(await db.select().from(t.deliveryZones)).toHaveLength(2);
    expect(await db.select().from(t.deliveryZonePostalCodes)).toHaveLength(3);
  });

  it('strips markup from text fields and keeps the logo reference', async () => {
    const logo = await createMedia();
    const r = await shop.admin.patch('/api/admin/settings', {
      businessName: '<b>Gathered</b> Ladle', closedMessage: 'Back <script>x</script>soon', address: '<i>1 Main St</i>',
      logoMediaId: logo.id, seo: { defaultTitle: '<b>T</b>', defaultDescription: 'D', ogImageMediaId: logo.id }, closures: [{ date: '2026-12-25', reason: '<u>Holiday</u>' }],
    }).expect(200);
    expect(r.body.data).toMatchObject({ businessName: 'Gathered Ladle', closedMessage: 'Back soon', address: '1 Main St', logoMediaId: logo.id, seo: { defaultTitle: 'T', ogImageMediaId: logo.id } });
    expect(r.body.data.closures).toEqual([{ date: '2026-12-25', reason: 'Holiday' }]);
    expect((await h.client().get('/api/public/settings')).body.data.logo).toMatchObject({ id: logo.id });
    await shop.admin.patch('/api/admin/settings', { businessName: '<b></b>' }).expect(400);
    expect((await shop.admin.patch('/api/admin/settings', { logoMediaId: null }).expect(200)).body.data.logoMediaId).toBeNull();
  });

  it('public settings never reveal postal codes; admin settings do; changes are audited with before/after', async () => {
    const pub = (await h.client().get('/api/public/settings').expect(200)).body.data;
    expect(pub.deliveryZones).toEqual([{ name: 'Near', feeCents: 300, minOrderCents: 2000 }]);
    expect(JSON.stringify(pub)).not.toContain('10001');
    expect((await shop.admin.get('/api/admin/settings')).body.data.deliveryZones[0].postalCodes).toEqual(['10001', '10002']);
    await shop.admin.patch('/api/admin/settings', { announcementBanner: { text: 'Closed Monday', active: true, tone: 'warning' }, seo: { defaultTitle: 'Test Kitchen', defaultDescription: 'Great food' } }).expect(200);
    expect((await h.client().get('/api/public/settings')).body.data).toMatchObject({ announcementBanner: { text: 'Closed Monday', active: true, tone: 'warning' }, seo: { defaultTitle: 'Test Kitchen' } });
    const row = await lastAudit('settings.update');
    expect((row.changesBefore as { announcementBanner: { active: boolean } }).announcementBanner.active).toBe(false);
    expect((row.changesAfter as { announcementBanner: { active: boolean } }).announcementBanner.active).toBe(true);
    expect(Object.keys(row.changesAfter as object).sort()).toEqual(['announcementBanner', 'seo']);
  });

  it('kill switch and closed message take effect on the very next request', async () => {
    await shop.admin.patch('/api/admin/settings', { ordersOpen: false, closedMessage: 'Back soon' }).expect(200);
    expect((await h.client().get('/api/public/settings')).body.data).toMatchObject({ ordersOpen: false, closedMessage: 'Back soon' });
    expect((await h.client().post('/api/cart/quote', { items: two(), fulfillment: 'pickup' })).body.data.ordersOpen).toBe(false);
    expect((await h.client().get(`/api/fulfillment/slots?date=${SLOT.date}`)).body.data.closedReason).toBe('ORDERS_CLOSED');
  });

  it('settings do not exist before setup: admin routes need a session, public ones answer 404', async () => {
    await h.reset();
    await h.client().get('/api/public/settings').expect(404);
    await h.client().get('/api/admin/settings').expect(401);
  });
});

describe('onboarding checklist', () => {
  const steps = async () => Object.fromEntries(((await shop.admin.get('/api/admin/onboarding').expect(200)).body.data.steps as { key: string; done: boolean }[]).map((s) => [s.key, s.done]));

  it('is derived from live counts: categories, dishes, hours, zones, hero image, ordering open', async () => {
    await h.reset();
    shop = await openShop(h, { ordersOpen: false, weeklyHours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '09:00', close: '17:00', closed: true })), deliveryZones: [] });
    expect(await steps()).toEqual({ categories: false, dishes: false, hours: false, deliveryZones: false, heroImage: false, openOrdering: false });
    await shop.admin.patch('/api/admin/settings', { weeklyHours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '09:00', close: '17:00', closed: day !== 2 })) }).expect(200);
    await shop.admin.patch('/api/admin/settings', { deliveryZones: [zone('Near', ['10001'])], ordersOpen: true }).expect(200);
    expect(await steps()).toEqual({ categories: false, dishes: false, hours: true, deliveryZones: true, heroImage: false, openOrdering: true });
    const cat = await createCategory();
    expect((await steps()).categories).toBe(true);
    await db.update(t.categories).set({ deletedAt: new Date() }).where(eq(t.categories.id, cat.id));
    expect((await steps()).categories).toBe(false); // soft-deleted rows do not count
    const complete = async () => (await shop.admin.get('/api/admin/onboarding')).body.data.complete as boolean;
    expect(await complete()).toBe(false);
    await seedMenu(shop.admin);
    const media = await createMedia();
    await db.update(t.homeContent).set({ heroImageMediaId: media.id }).where(eq(t.homeContent.id, 1));
    expect(await steps()).toEqual({ categories: true, dishes: true, hours: true, deliveryZones: true, heroImage: true, openOrdering: true });
    expect(await complete()).toBe(true);
  });
});

describe('audit log', () => {
  const seedAudit = async () => {
    await db.execute(sql`truncate audit_logs`); // drops the rows the shop setup wrote (TRUNCATE is test housekeeping; the trigger guards row UPDATE/DELETE)
    const a = await createUser({ email: 'actor.a@example.test' });
    const b = await createUser({ email: 'actor.b@example.test' });
    const row = (actorId: string, actorEmail: string, action: string, entityType: string, summary: string, at: string) =>
      ({ actorId, actorEmail, action, entityType, entityId: randomUUID(), summary, createdAt: new Date(at) });
    await db.insert(t.auditLogs).values([
      row(a.id, a.email, 'menu.create', 'MenuItem', 'Created Dal 100% fresh', '2026-07-02T03:30:00Z'), // 23:30 on 07-01 in New York
      row(a.id, a.email, 'menu.update', 'MenuItem', 'Updated Dal', '2026-07-02T10:00:00Z'),
      row(b.id, b.email, 'order.status', 'Order', 'Order GL-000001 confirmed', '2026-07-03T10:00:00Z'),
      row(b.id, b.email, 'menu.update', 'MenuItem', 'Updated Rice', '2026-07-04T10:00:00Z'),
    ]);
    return { a, b };
  };
  const list = async (qs: string) => (await shop.admin.get(`/api/admin/audit?${qs}`).expect(200)).body.data as { items: { summary: string; actorId: string }[]; total: number; totalPages: number };
  const summaries = async (qs: string) => (await list(qs)).items.map((i) => i.summary);

  it('lists newest first with pagination, and filters by actor, action, entity type and text', async () => {
    const { a, b } = await seedAudit();
    expect(await summaries('limit=3')).toEqual(['Updated Rice', 'Order GL-000001 confirmed', 'Updated Dal']);
    expect(await summaries('limit=3&page=2')).toEqual(['Created Dal 100% fresh']);
    expect((await list('limit=3')).totalPages).toBe(2);
    expect(await summaries(`actor=${a.id}`)).toEqual(['Updated Dal', 'Created Dal 100% fresh']);
    expect((await list(`actor=${randomUUID()}`)).total).toBe(0);
    expect(await summaries(`actor=${b.id}&action=menu.update`)).toEqual(['Updated Rice']);
    expect(await summaries('entityType=Order')).toEqual(['Order GL-000001 confirmed']);
    expect(await summaries('q=rice')).toEqual(['Updated Rice']);
    expect(await summaries('q=actor.a')).toEqual(['Updated Dal', 'Created Dal 100% fresh']); // actor email
    expect(await summaries('q=%25')).toEqual(['Created Dal 100% fresh']); // LIKE wildcards are literal
    expect(await summaries(`q=${encodeURIComponent("' or 1=1 --")}`)).toEqual([]);
  });

  it('date filters use the business timezone (America/New_York)', async () => {
    await seedAudit();
    expect(await summaries('from=2026-07-01&to=2026-07-01')).toEqual(['Created Dal 100% fresh']); // 03:30Z is still July 1st in New York
    expect(await summaries('from=2026-07-02&to=2026-07-02')).toEqual(['Updated Dal']);
    expect(await summaries('from=2026-07-03')).toEqual(['Updated Rice', 'Order GL-000001 confirmed']);
    expect(await summaries('to=2026-07-01')).toEqual(['Created Dal 100% fresh']);
  });

  it('redacts secrets before they reach the database and records ip and request id', async () => {
    const me = await adminId();
    const req = { user: { id: me, email: shop.adminEmail }, ip: '203.0.113.9', requestId: 'req-12345678' } as unknown as Request;
    await recordAudit(req, { action: 'x.test', entityType: 'X', entityId: 'e1', summary: 's', before: { name: 'a', passwordHash: 'h', nested: { resetToken: 't' } }, after: { apiKey: 'k', when: new Date('2026-07-01T00:00:00Z'), name: 'b' } });
    const row = await lastAudit('x.test');
    expect(row.changesBefore).toEqual({ name: 'a', passwordHash: '[REDACTED]', nested: { resetToken: '[REDACTED]' } });
    expect(row.changesAfter).toEqual({ apiKey: '[REDACTED]', when: '2026-07-01T00:00:00.000Z', name: 'b' });
    expect(row).toMatchObject({ actorId: me, ip: '203.0.113.9', requestId: 'req-12345678' });
    await expect(recordAudit({} as Request, { action: 'x', entityType: 'X', entityId: 'e', summary: '' })).rejects.toThrow(/authenticated actor/);
    const apiRow = (await list('action=x.test')).items[0]!;
    expect(apiRow).toMatchObject({ actorId: me });
  });

  it('is read-only: no route changes it and the database refuses UPDATE and DELETE', async () => {
    await seedAudit();
    const id = (await db.select().from(t.auditLogs).limit(1))[0]!.id;
    expect((await shop.admin.patch(`/api/admin/audit/${id}`, { summary: 'x' })).status).toBe(404);
    expect((await shop.admin.delete(`/api/admin/audit/${id}`)).status).toBe(404);
    expect((await shop.admin.delete('/api/admin/audit')).status).toBe(404);
    const code = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { return ((e as { cause?: { code?: string } }).cause ?? (e as { code?: string })).code; } };
    expect(await code(db.execute(sql`update audit_logs set summary = 'tampered'`))).toBe('23001');
    expect(await code(db.execute(sql`delete from audit_logs`))).toBe('23001');
    expect((await db.select({ n: count() }).from(t.auditLogs))[0]!.n).toBeGreaterThanOrEqual(4);
  });

  it('every admin mutation of this domain leaves an entry with the acting admin', async () => {
    const me = await adminId();
    await shop.admin.patch('/api/admin/settings', { ordersOpen: false }).expect(200);
    const c = await loginAs(h, 'customer');
    await shop.admin.patch(`/api/admin/users/${c.id}`, { isVip: true }).expect(200);
    const rows = await db.select().from(t.auditLogs).where(eq(t.auditLogs.actorId, me));
    expect(rows.map((r) => r.action)).toEqual(expect.arrayContaining(['settings.update', 'user.update']));
    expect(rows.every((r) => r.actorEmail === shop.adminEmail)).toBe(true);
  });
});
