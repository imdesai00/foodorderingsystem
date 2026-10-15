import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startHarness, SETUP_TOKEN, type Harness } from '../helpers/app.js';
import { PASSWORD } from '../helpers/shop.js';
import { Settings, User } from '../../src/models/index.js';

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

  it('creates the admin (verified, logged in) and the Settings document, with the shop closed', async () => {
    const c = h.client();
    const r = await c.post('/api/setup', body()).expect(201);
    expect(r.body.data.user).toMatchObject({ email: 'owner@kitchen.test', role: 'admin', emailVerified: true });
    expect((r.headers['set-cookie'] as unknown as string[]).join(';')).toContain('gl_session=');
    const s = await Settings.findById('settings');
    expect(s).toMatchObject({ businessName: 'Test Kitchen', currency: 'USD', ordersOpen: false });
    expect((await c.get('/api/auth/me').expect(200)).body.data.user.role).toBe('admin');
  });

  it('rejects a wrong or missing token and creates nothing', async () => {
    const c = h.client();
    const r = await c.post('/api/setup', body({ setupToken: 'nope-nope-nope-nope' })).expect(403);
    expect(r.body).toMatchObject({ success: false, code: 'SETUP_TOKEN_INVALID', statusCode: 403 });
    expect(await User.countDocuments()).toBe(0);
    await c.post('/api/setup', { ...body(), setupToken: undefined }).expect(400);
  });

  it('is permanently closed afterwards (409), even with the right token', async () => {
    const c = h.client();
    await c.post('/api/setup', body()).expect(201);
    const again = await h.client().post('/api/setup', body({ admin: { name: 'Evil', email: 'evil@x.test', password: PASSWORD } })).expect(409);
    expect(again.body.code).toBe('SETUP_ALREADY_DONE');
    expect(await User.countDocuments({ role: 'admin' })).toBe(1);
  });

  it('allows exactly one winner when two setups race', async () => {
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) => h.client().post('/api/setup', body({ admin: { name: 'A', email: `race${i}@x.test`, password: PASSWORD } }))),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(5);
    expect(await User.countDocuments({ role: 'admin' })).toBe(1);
    expect(await Settings.countDocuments()).toBe(1);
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
