import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ENDPOINTS, type Endpoint } from '@gl/shared';
import { startHarness, type Client, type Harness } from '../helpers/app.js';
import { eq } from 'drizzle-orm';
import { db } from '../../src/db/client.js';
import { users } from '../../src/db/schema.js';
import { loginAs, openShop } from '../helpers/shop.js';

let h: Harness;
let actors: { anon: Client; unverified: Client; customer: Client; staff: Client; admin: Client };

beforeAll(async () => {
  h = await startHarness();
  await openShop(h);
  actors = {
    anon: h.client(),
    unverified: (await loginAs(h, 'customer', { emailVerified: false })).client,
    customer: (await loginAs(h, 'customer')).client,
    staff: (await loginAs(h, 'staff')).client,
    admin: (await loginAs(h, 'admin')).client,
  };
});
afterAll(() => h.stop());

const OID = '01234567-89ab-4def-8123-456789abcdef';
const PARAMS: Record<string, string> = { slug: 'x', orderNumber: 'GL-000001', key: 'guest:nobody@example.test', key_: 'k' };
const concretePath = (p: string) => p.replace(/:([A-Za-z0-9_]+)/g, (_m, name: string) => PARAMS[name] ?? (name === 'key' && p.includes('uploads') ? 'a'.repeat(32) + '.webp' : OID));

async function call(c: Client, e: Endpoint) {
  const path = concretePath(e.path);
  if (e.method === 'get') return c.get(path);
  return c[e.method](path, {});
}

const status = async (c: Client, e: Endpoint) => (await call(c, e)).status;
const denied = (s: number) => s === 401 || s === 403;

describe('role guard matrix (every endpoint, declared level vs actual behaviour)', () => {
  for (const e of ENDPOINTS) {
    const label = `${e.method.toUpperCase()} ${e.path} [${e.auth}]`;
    it(label, async () => {
      switch (e.auth) {
        case 'public': case 'optional': case 'setup':
          // never gated by role: anonymous must not be turned away with 401/403 (except CSRF/setup-token rules, which are 403 only for bad credentials)
          if (e.auth !== 'setup') expect(denied(await status(actors.anon, e)), 'anon').toBe(false);
          break;
        case 'user':
          expect(await status(actors.anon, e), 'anon').toBe(401);
          for (const who of ['unverified', 'customer', 'staff', 'admin'] as const) expect(denied(await status(actors[who], e)), who).toBe(false);
          break;
        case 'verified':
          expect(await status(actors.anon, e), 'anon').toBe(401);
          expect(await status(actors.unverified, e), 'unverified').toBe(403);
          for (const who of ['customer', 'staff', 'admin'] as const) expect(denied(await status(actors[who], e)), who).toBe(false);
          break;
        case 'staff':
          expect(await status(actors.anon, e), 'anon').toBe(401);
          expect(await status(actors.customer, e), 'customer').toBe(403);
          expect(await status(actors.unverified, e), 'unverified customer').toBe(403);
          for (const who of ['staff', 'admin'] as const) expect(denied(await status(actors[who], e)), who).toBe(false);
          break;
        case 'admin':
          expect(await status(actors.anon, e), 'anon').toBe(401);
          expect(await status(actors.customer, e), 'customer').toBe(403);
          expect(await status(actors.staff, e), 'staff').toBe(403);
          expect(denied(await status(actors.admin, e)), 'admin').toBe(false);
          break;
      }
    });
  }
});

describe('guard ordering', () => {
  it('CSRF is checked before authentication on writes (no session information leaks without a token)', async () => {
    const r = await actors.anon.agent.post('/api/admin/menu').send({});
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('CSRF_INVALID');
    expect((await actors.anon.post('/api/admin/menu', {})).status).toBe(401);
  });
  it('authorisation is checked before validation, so a denied caller learns nothing about the schema', async () => {
    const r = await actors.staff.post('/api/admin/menu', { nonsense: true });
    expect(r.status).toBe(403);
    expect(r.body.details).toBeUndefined();
  });
  it('role comes from the database on every request, not from the token', async () => {
    const who = await loginAs(h, 'staff');
    await who.client.get('/api/admin/stats').expect(200);
    await db.update(users).set({ role: 'customer' }).where(eq(users.id, who.id)); // no tokenVersion bump on purpose
    await who.client.get('/api/admin/stats').expect(403);
    await db.update(users).set({ role: 'admin' }).where(eq(users.id, who.id));
    await who.client.get('/api/admin/users').expect(200);
  });
  it('a session whose user row was deleted is refused, and malformed ids are a 400 (never a database error)', async () => {
    const who = await loginAs(h, 'customer');
    await who.client.get('/api/auth/me').expect(200);
    await db.delete(users).where(eq(users.id, who.id));
    await who.client.get('/api/auth/me').expect(401);
    const admin = await loginAs(h, 'admin');
    expect((await admin.client.patch('/api/admin/users/not-a-uuid', { isVip: true })).status).toBe(400);
    expect((await admin.client.patch("/api/admin/users/1' OR '1'='1", { isVip: true })).status).toBe(400);
  });
});
