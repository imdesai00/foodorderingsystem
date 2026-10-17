import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startHarness, SETUP_TOKEN, type Harness } from '../helpers/app.js';
import { PASSWORD } from '../helpers/shop.js';
import { count, eq } from 'drizzle-orm';
import { db } from '../../src/db/client.js';
import * as t from '../../src/db/schema.js';

const n = async (table: typeof t.users | typeof t.settings | typeof t.businessHours | typeof t.homeContent) => (await db.select({ n: count() }).from(table))[0]!.n;

let h: Harness;
beforeAll(async () => { h = await startHarness(); });
afterAll(() => h.stop());
beforeEach(() => h.reset());

const body = (over: Record<string, unknown> = {}) => ({
  setupToken: SETUP_TOKEN,
  admin: { name: 'Owner', email: 'owner@kitchen.test', password: PASSWORD },
  business: { businessName: 'Test Kitchen', currency: 'USD', timezone: 'America/New_York' },
  ...over,
});

describe('setup wizard', () => {
  it('reports needsSetup until an admin exists', async () => {
    const c = h.client();
    expect((await c.get('/api/setup/status')).body.data).toEqual({ needsSetup: true });
    await c.post('/api/setup', body()).expect(201);
    expect((await c.get('/api/setup/status')).body.data).toEqual({ needsSetup: false });
  });

  it('creates the admin (verified, logged in), the settings row (shop closed), seven closed weekday rows and an empty home-content row', async () => {
    const c = h.client();
    const r = await c.post('/api/setup', body({ business: { businessName: '<b>Test</b> Kitchen', currency: 'USD', timezone: 'America/New_York', phone: '+15550100', email: 'hi@kitchen.test', address: '1 Main St' } })).expect(201);
    expect(r.body.data.user).toMatchObject({ email: 'owner@kitchen.test', role: 'admin', emailVerified: true });
    expect((r.headers['set-cookie'] as unknown as string[]).join(';')).toContain('gl_session=');
    const [s] = await db.select().from(t.settings);
    expect(s).toMatchObject({ id: 1, businessName: 'Test Kitchen', currency: 'USD', timezone: 'America/New_York', locale: 'en-US', phone: '+15550100', email: 'hi@kitchen.test', address: '1 Main St', ordersOpen: false });
    const hours = await db.select().from(t.businessHours).orderBy(t.businessHours.day);
    expect(hours.map((x) => x.day)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(hours.every((x) => x.closed && x.openTime === '09:00' && x.closeTime === '17:00')).toBe(true);
    const home = await db.select().from(t.homeContent);
    expect(home).toHaveLength(1);
    expect(home[0]).toMatchObject({ id: 1, heroHeadline: '', cateringActive: false });
    const [admin] = await db.select().from(t.users);
    expect(admin).toMatchObject({ role: 'admin', isActive: true, tokenVersion: 0 });
    expect(admin!.passwordHash).toMatch(/^\$2[aby]\$04\$/);
    expect((await c.get('/api/auth/me').expect(200)).body.data.user.role).toBe('admin');
  });

  it('rejects a wrong or missing token and creates nothing', async () => {
    const c = h.client();
    const r = await c.post('/api/setup', body({ setupToken: 'nope-nope-nope-nope' })).expect(403);
    expect(r.body).toMatchObject({ success: false, code: 'SETUP_TOKEN_INVALID', statusCode: 403 });
    expect(await n(t.users)).toBe(0);
    expect(await n(t.settings)).toBe(0);
    await c.post('/api/setup', { ...body(), setupToken: undefined }).expect(400);
  });

  it('is permanently closed afterwards (409), even with the right token', async () => {
    const c = h.client();
    await c.post('/api/setup', body()).expect(201);
    const again = await h.client().post('/api/setup', body({ admin: { name: 'Evil', email: 'evil@x.test', password: PASSWORD } })).expect(409);
    expect(again.body.code).toBe('SETUP_ALREADY_DONE');
    expect((await db.select().from(t.users).where(eq(t.users.role, 'admin')))).toHaveLength(1);
  });

  it('allows exactly one winner when five setups race (advisory lock + zero-admin re-check)', async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) => h.client().post('/api/setup', body({ admin: { name: 'A', email: `race${i}@x.test`, password: PASSWORD } }))),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(4);
    expect(results.filter((r) => r.status === 409).every((r) => r.body.code === 'SETUP_ALREADY_DONE')).toBe(true);
    expect(await n(t.users)).toBe(1);
    expect(await n(t.settings)).toBe(1);
    expect(await n(t.businessHours)).toBe(7);
    expect(await n(t.homeContent)).toBe(1);
  });

  it('a failing setup rolls everything back (an admin email that is already taken leaves no settings behind)', async () => {
    const taken = await h.client().post('/api/auth/register', { name: 'Early Bird', email: 'owner@kitchen.test', password: PASSWORD });
    expect(taken.status).toBe(201);
    const r = await h.client().post('/api/setup', body());
    expect(r.status).toBe(409);
    expect(await n(t.settings)).toBe(0);
    expect(await n(t.businessHours)).toBe(0);
    expect(await n(t.homeContent)).toBe(0);
    expect((await db.select().from(t.users).where(eq(t.users.role, 'admin')))).toHaveLength(0);
    await h.client().post('/api/setup', body({ admin: { name: 'Owner', email: 'owner2@kitchen.test', password: PASSWORD } })).expect(201); // still possible
  });

  it('validates the body and releases the lock after a failed attempt', async () => {
    const c = h.client();
    await c.post('/api/setup', body({ business: { businessName: 'K', currency: 'ZZZ', timezone: 'America/New_York' } })).expect(400);
    await c.post('/api/setup', body({ admin: { name: 'A', email: 'a@b.co', password: 'short' } })).expect(400);
    await c.post('/api/setup', body()).expect(201); // still possible
  });

  it('public settings are 404 before setup and available after', async () => {
    const c = h.client();
    await c.get('/api/public/settings').expect(404);
    await c.post('/api/setup', body()).expect(201);
    const r = await c.get('/api/public/settings').expect(200);
    expect(r.body.data).toMatchObject({ businessName: 'Test Kitchen', ordersOpen: false, features: { aiAssistant: false } });
  });
});
