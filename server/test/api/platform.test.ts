import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { ENDPOINTS, ERROR_CODES, effectiveErrors } from '@gl/shared';
import { createApp } from '../../src/app.js';
import { ConfigError, loadConfig } from '../../src/config/env.js';
import type { AppContext } from '../../src/context.js';
import { db, pool } from '../../src/db/client.js';
import * as t from '../../src/db/schema.js';
import { reconcileSlotUsage } from '../../src/services/slots.js';
import { signSession } from '../../src/services/auth.js';
import { createStorage } from '../../src/services/storage.js';
import { FRONTEND, startHarness, testEnv, type Harness } from '../helpers/app.js';
import { createTestDatabase, dbUrl } from '../helpers/pg.js';
import { loginAs, openShop, seedMenu, type Shop } from '../helpers/shop.js';
import { place } from '../helpers/orders.js';

const serverDir = resolve(fileURLToPath(new URL('.', import.meta.url)), '../..');
let h: Harness;
let shop: Shop;
beforeAll(async () => { h = await startHarness(); });
afterAll(() => h.stop());
beforeEach(async () => { await h.reset(); shop = await openShop(h); });

describe('configuration (fails fast)', () => {
  const env = (o: Record<string, string | undefined> = {}) => ({ ...testEnv(), ...o }) as Record<string, string | undefined>;
  const prod = { NODE_ENV: 'production', SMTP_HOST: 'smtp.example.test', SMTP_PORT: '587', SMTP_USER: 'u', SMTP_PASS: 'p', SMTP_FROM: 'Kitchen <hi@example.test>', SETUP_TOKEN: 'k3Vx9-prod-setup-Qz7' };

  it('accepts a minimal valid environment and applies defaults', () => {
    const c = loadConfig(env());
    expect(c).toMatchObject({ port: 4000, databaseUrl: 'postgres://unused/unused', dbPoolMax: 10, dbSsl: false, aiModel: 'gpt-4o-mini', frontendUrl: FRONTEND, exposeAuthTokens: false });
    expect(c.storage).toEqual({ driver: 'local', uploadDir: './uploads' });
  });
  it('refuses to start without a valid DATABASE_URL or with a short JWT_SECRET (always, in every environment)', () => {
    for (const nodeEnv of ['development', 'test', 'production']) {
      expect(() => loadConfig(env({ ...prod, NODE_ENV: nodeEnv, JWT_SECRET: 'short' }))).toThrow(/JWT_SECRET/);
      expect(() => loadConfig(env({ ...prod, NODE_ENV: nodeEnv, JWT_SECRET: undefined }))).toThrow(/JWT_SECRET/);
    }
    expect(() => loadConfig(env({ DATABASE_URL: undefined }))).toThrow(/DATABASE_URL/);
    expect(() => loadConfig(env({ DATABASE_URL: 'mysql://localhost/gl' }))).toThrow(/postgres/);
    expect(() => loadConfig(env({ DATABASE_URL: 'localhost:5432/gl' }))).toThrow(/postgres/);
    expect(() => loadConfig(env({ SETUP_TOKEN: 'tooshort' }))).toThrow(/SETUP_TOKEN/);
  });
  it('accepts postgres:// and postgresql:// URLs and reads the pool settings', () => {
    expect(loadConfig(env({ DATABASE_URL: 'postgresql://u:p@db.example.test:5432/gl?sslmode=require' })).databaseUrl).toBe('postgresql://u:p@db.example.test:5432/gl?sslmode=require');
    expect(loadConfig(env({ DB_POOL_MAX: '25', DB_SSL: 'true' }))).toMatchObject({ dbPoolMax: 25, dbSsl: true });
    expect(() => loadConfig(env({ DB_POOL_MAX: '0' }))).toThrow(/DB_POOL_MAX/);
    expect(() => loadConfig(env({ DB_POOL_MAX: 'many' }))).toThrow(/DB_POOL_MAX/);
  });
  it('lists every problem at once', () => {
    try { loadConfig({ NODE_ENV: 'production' }); expect.unreachable(); } catch (e) {
      expect(e).toBeInstanceOf(ConfigError);
      const msg = (e as ConfigError).message;
      expect(msg).toMatch(/DATABASE_URL/);
      expect(msg).toMatch(/JWT_SECRET/);
    }
  });
  it('requires SMTP in production only', () => {
    expect(() => loadConfig(env({ NODE_ENV: 'production' }))).toThrow(/SMTP/);
    expect(() => loadConfig(env({ ...prod, SMTP_PASS: undefined }))).toThrow(/SMTP/);
    expect(loadConfig(env(prod)).smtp).toMatchObject({ host: 'smtp.example.test', port: 587 });
    expect(loadConfig(env()).smtp).toBeUndefined();
  });
  it('forces EXPOSE_AUTH_TOKENS_IN_API off in production', () => {
    expect(loadConfig(env({ EXPOSE_AUTH_TOKENS_IN_API: 'true' })).exposeAuthTokens).toBe(true);
    expect(loadConfig(env({ ...prod, EXPOSE_AUTH_TOKENS_IN_API: 'true' })).exposeAuthTokens).toBe(false);
  });
  it('s3 storage needs its settings', () => {
    expect(() => loadConfig(env({ STORAGE_DRIVER: 's3' }))).toThrow(/S3_BUCKET/);
    const c = loadConfig(env({ STORAGE_DRIVER: 's3', S3_REGION: 'auto', S3_BUCKET: 'b', S3_ACCESS_KEY_ID: 'k', S3_SECRET_ACCESS_KEY: 's', S3_PUBLIC_URL: 'https://cdn.example.test/' }));
    expect(c.storage).toMatchObject({ driver: 's3', bucket: 'b', publicUrl: 'https://cdn.example.test' });
  });
  it('uses bcrypt cost 12 outside tests', () => {
    expect(loadConfig(env()).bcryptCost).toBe(4);
    expect(loadConfig(env(prod)).bcryptCost).toBe(12);
  });
});

describe('HTTP platform', () => {
  it('sets security headers, hides the framework, and relaxes CSP only for /api/docs', async () => {
    const r = await h.client().get('/health').expect(200);
    expect(r.headers['x-powered-by']).toBeUndefined();
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['content-security-policy']).toContain("default-src 'none'");
    expect(r.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(r.headers['content-security-policy']).not.toContain('unsafe-inline');
    expect(r.headers['strict-transport-security']).toBeDefined();
    const docs = await h.client().get('/api/docs/').expect(200);
    expect(docs.headers['content-security-policy']).toContain("'unsafe-inline'");
  });
  it('CORS allows only FRONTEND_URL, with credentials', async () => {
    const ok = await request(h.app).options('/api/orders').set('Origin', FRONTEND).set('Access-Control-Request-Method', 'POST').set('Access-Control-Request-Headers', 'content-type,x-csrf-token,idempotency-key');
    expect(ok.status).toBe(204);
    expect(ok.headers['access-control-allow-origin']).toBe(FRONTEND);
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    expect(ok.headers['access-control-allow-headers']).toMatch(/X-CSRF-Token/i);
    const bad = await request(h.app).get('/health').set('Origin', 'https://evil.example');
    expect(bad.headers['access-control-allow-origin']).not.toBe('https://evil.example');
    expect(bad.headers['access-control-allow-origin']).toBe(FRONTEND);
  });
  it('issues an x-request-id on every response, honouring a sane incoming one', async () => {
    const a = await h.client().get('/health');
    expect(a.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect((await h.client().get('/health').set('x-request-id', 'trace-abc-12345')).headers['x-request-id']).toBe('trace-abc-12345');
    expect((await h.client().get('/health').set('x-request-id', 'bad id with spaces & <script>')).headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });
  it('unknown routes get the JSON error envelope', async () => {
    const r = await h.client().get('/api/nope').expect(404);
    expect(r.body).toEqual({ success: false, code: 'NOT_FOUND', message: 'Route not found', statusCode: 404 });
  });
  it('rejects malformed JSON (400) and bodies above 1 MB (413)', async () => {
    const c = h.client();
    const t = await c.token();
    const bad = await c.agent.post('/api/auth/login').set('X-CSRF-Token', t).set('Origin', FRONTEND).set('Content-Type', 'application/json').send('{"email": ');
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('BAD_REQUEST');
    const big = await c.agent.post('/api/contact').set('X-CSRF-Token', t).set('Origin', FRONTEND).send({ name: 'x', email: 'a@b.co', message: 'y'.repeat(1_100_000) });
    expect(big.status).toBe(413);
    expect(big.body.code).toBe('PAYLOAD_TOO_LARGE');
  });
  it('/ready pings the database and reports 503 when it is unreachable', async () => {
    await h.client().get('/ready').expect(200);
    const spy = vi.spyOn(pool(), 'query').mockRejectedValue(new Error('connect ECONNREFUSED 127.0.0.1:5432'));
    try {
      const r = await h.client().get('/ready').expect(503);
      expect(r.body).toMatchObject({ success: false, code: 'SERVICE_UNAVAILABLE', statusCode: 503 });
      expect(JSON.stringify(r.body)).not.toMatch(/ECONNREFUSED|5432/);
    } finally { spy.mockRestore(); }
    await h.client().get('/ready').expect(200); // recovers as soon as the database does
  });
  it('/health never touches the database', async () => {
    const spy = vi.spyOn(pool(), 'query').mockRejectedValue(new Error('down'));
    try { await h.client().get('/health').expect(200); } finally { spy.mockRestore(); }
  });
  it('sitemap lists static pages, available dishes and published services', async () => {
    const m = await seedMenu(shop.admin);
    await shop.admin.patch(`/api/admin/menu/${m.rice.id}/availability`, { available: false }).expect(200);
    await shop.admin.post('/api/admin/services', { title: 'Meal Prep', summary: 's', published: true }).expect(201);
    await shop.admin.post('/api/admin/services', { title: 'Draft', summary: 's', published: false }).expect(201);
    const r = await h.client().get('/sitemap.xml').expect(200);
    expect(r.headers['content-type']).toContain('application/xml');
    expect(r.text).toContain(`${FRONTEND}/menu?dish=${m.dal.slug}`);
    expect(r.text).not.toContain(m.rice.slug);
    expect(r.text).toContain(`${FRONTEND}/services/meal-prep`);
    expect(r.text).not.toContain('draft');
  });
});

describe('injection handling', () => {
  it('operator-shaped JSON in a login body is rejected by validation and cannot bypass authentication', async () => {
    await loginAs(h, 'customer');
    for (const body of [
      { email: { $ne: null }, password: { $ne: null } },
      { email: { $gt: '' }, password: { $gt: '' } },
      { email: ['a@b.co'], password: 'x' },
      { email: 'a@b.co', password: { $ne: 'x' } },
      { email: { toString: 'x' }, password: 1 },
    ]) expect((await h.client().post('/api/auth/login', body)).status, JSON.stringify(body)).toBe(400);
    // unknown keys are dropped by the schema, so they can never reach a query
    expect((await h.client().post('/api/auth/login', { email: 'a@b.co', password: 'x', $where: 'sleep(5000)', role: 'admin' })).status).toBe(401);
  });
  it('SQL metacharacters in credentials, tokens and ids are plain text: rejected by validation or simply not found', async () => {
    const c = await loginAs(h, 'customer');
    const probes = ["' OR '1'='1", "'; DROP TABLE users; --", '" OR ""="', '\\', '%', '_', '\u0000', "1; SELECT pg_sleep(5)"];
    for (const p of probes) {
      expect([400, 401], p).toContain((await h.client().post('/api/auth/login', { email: `${p}@x.co`, password: p })).status);
      expect([400, 401], p).toContain((await h.client().post('/api/auth/login', { email: c.email, password: p })).status);
      expect((await h.client().post('/api/auth/reset-password', { token: p.padEnd(24, 'x'), newPassword: 'reset-password-123' })).status, p).toBe(400);
      expect([200, 400], p).toContain((await h.client().post('/api/auth/forgot-password', { email: `${p}@x.co` })).status); // a generic answer or a validation error, never a database error
      expect((await c.client.patch(`/api/auth/me/addresses/${encodeURIComponent(p)}`, { line1: 'x' })).status, p).toBe(400);
    }
    expect((await db.select().from(t.users).where(eq(t.users.email, c.email))).length).toBe(1);
    expect((await h.client().post('/api/auth/login', { email: c.email, password: "' OR '1'='1" })).status).toBe(401);
  });
  it('operator objects and SQL text as ids are rejected by validation', async () => {
    for (const dishId of [{ $ne: null }, { $gt: '' }, "1' OR '1'='1", '00000000-0000-0000-0000-000000000000 OR 1=1']) {
      const r = await place(h.client(), { items: [{ dishId: dishId as never, quantity: 1 }] });
      expect(r.status, JSON.stringify(dishId)).toBe(400);
    }
  });
  it('query-string operators and SQL probes are inert: same results or a 400, never an error', async () => {
    await seedMenu(shop.admin);
    const base = (await h.client().get('/api/menu/items').expect(200)).body.data.total;
    expect(base).toBeGreaterThan(0);
    const probes = [
      'category[$ne]=x', 'q[$regex]=.*', 'tag[$gt]=', 'sort[$ne]=price_asc', '$where=1',
      `q=${encodeURIComponent("' OR '1'='1")}`, `q=${encodeURIComponent("'; DROP TABLE menu_items; --")}`, `sort=${encodeURIComponent('price; DROP TABLE users')}`,
      `sort=${encodeURIComponent('(select 1)')}`, `category=${encodeURIComponent("x' OR 1=1 --")}`, 'q=%25', 'q=_', `tag=${encodeURIComponent("1' UNION SELECT password_hash FROM users --")}`,
    ];
    for (const q of probes) {
      const r = await h.client().get(`/api/menu/items?${q}`);
      expect([200, 400], q).toContain(r.status);
      if (r.status === 200) {
        expect(r.body.data.total, q).toBeLessThanOrEqual(base);
        expect(JSON.stringify(r.body), q).not.toMatch(/\$2[aby]\$|password_hash/);
      }
    }
    const sort = (await h.client().get(`/api/menu/items?sort=${encodeURIComponent('name; DROP TABLE users')}`)).status;
    expect([200, 400]).toContain(sort);
    expect((await db.select().from(t.menuItems)).length).toBe(3); // the table survived every probe
    expect((await db.select().from(t.users)).length).toBeGreaterThan(0);
  });
  it('the same probes against the admin search and sort parameters return normal results', async () => {
    const m = await seedMenu(shop.admin);
    await place(h.client(), { items: [{ dishId: m.dal.id, quantity: 2 }] }).expect(201);
    for (const path of ['/api/admin/orders', '/api/admin/users', '/api/admin/audit', '/api/admin/menu']) {
      for (const q of ["' OR '1'='1", "'; DROP TABLE orders; --", '%', '_']) {
        const r = await shop.admin.get(`${path}?q=${encodeURIComponent(q)}`);
        expect(r.status, `${path} ${q}`).toBe(200);
        expect(r.body.data.total, `${path} ${q}`).toBe(0);
      }
      const sorted = await shop.admin.get(`${path}?sort=${encodeURIComponent('createdAt; DROP TABLE orders')}`);
      expect([200, 400], path).toContain(sorted.status);
    }
    expect((await shop.admin.get('/api/admin/orders')).body.data.total).toBe(1);
  });
});

describe('every endpoint is mounted and behaves as documented', () => {
  const OID = '01234567-89ab-4def-8123-456789abcdef';
  const PARAMS: Record<string, string> = { slug: 'x', orderNumber: 'GL-000001', key: 'guest:nobody@example.test' };
  const concrete = (p: string) => p.replace(/:([A-Za-z0-9_]+)/g, (_m, n: string) => PARAMS[n] ?? (n === 'key' && p.includes('uploads') ? `${'a'.repeat(32)}.webp` : OID));
  const documentedStatuses = (e: (typeof ENDPOINTS)[number]) => new Set([e.status ?? 200, ...(e.replay200 ? [200] : []), ...effectiveErrors(e).map((c) => ERROR_CODES[c].status)]);

  it('no endpoint is a route-not-found, and every status it returns is documented in the OpenAPI', async () => {
    const admin = shop.admin;
    const undocumented: string[] = [];
    for (const e of ENDPOINTS) {
      if (e.id === 'system.setup' || e.id === 'auth.logout') continue; // would change the session/setup state being used
      const path = concrete(e.path);
      const r = e.method === 'get' ? await admin.get(path) : await admin[e.method](path, {});
      expect(r.body?.message, `${e.method} ${e.path}`).not.toBe('Route not found');
      if (!documentedStatuses(e).has(r.status)) undocumented.push(`${e.method.toUpperCase()} ${e.path} -> ${r.status} ${r.body?.code ?? ''}`);
    }
    expect(undocumented).toEqual([]);
  });
});

describe('production behaviour', () => {
  const prodCtx = (): AppContext => {
    const config = loadConfig(testEnv({ NODE_ENV: 'production', SMTP_HOST: 'smtp.example.test', SMTP_PORT: '587', SMTP_USER: 'u', SMTP_PASS: 'p', SMTP_FROM: 'k@example.test', SETUP_TOKEN: 'k3Vx9-prod-setup-Qz7', UPLOAD_DIR: (h.config.storage as { uploadDir: string }).uploadDir, COOKIE_DOMAIN: '.example.test' }));
    return { config, mailer: { send: async () => undefined, outbox: [] }, storage: createStorage(config), now: () => new Date(h.clock.now), aiModel: () => undefined };
  };
  const quietly = async <T>(fn: () => PromiseLike<T> | T): Promise<T> => {
    const e = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const l = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try { return await fn(); } finally { e.mockRestore(); l.mockRestore(); }
  };
  const sessionCookie = async (ctx: AppContext) => `gl_session=${signSession(ctx, (await db.select().from(t.users).where(eq(t.users.role, 'admin')))[0]!)}`;

  it('never leaks stack traces, file paths or provider errors on a 500', async () => {
    const ctx = prodCtx();
    const app = createApp(ctx, { enabled: false });
    const cookie = await sessionCookie(ctx);
    const real = pool().query.bind(pool()) as (...a: unknown[]) => unknown;
    const spy = vi.spyOn(pool(), 'query').mockImplementation(((q: unknown, ...rest: unknown[]) => {
      const text = typeof q === 'string' ? q : (q as { text?: string }).text ?? '';
      return text.includes('from "orders"') ? Promise.reject(new Error('connect ECONNREFUSED 10.1.2.3:5432 at /srv/app/node_modules/x.js:12')) : real(q, ...rest);
    }) as never);
    try {
      const res = await quietly(() => request(app).get('/api/admin/orders').set('Cookie', cookie));
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ success: false, code: 'INTERNAL_ERROR', message: 'Something went wrong', statusCode: 500 });
      expect(JSON.stringify(res.body)).not.toMatch(/ECONNREFUSED|node_modules|\.js:|stack|5432|10\.1\.2\.3/);
      expect(res.headers['x-request-id']).toBeDefined();
    } finally { spy.mockRestore(); }
  });

  it('marks cookies Secure and scopes them to COOKIE_DOMAIN', async () => {
    const app = createApp(prodCtx(), { enabled: false });
    const cookies = (await request(app).get('/api/auth/csrf')).headers['set-cookie'] as unknown as string[];
    expect(cookies.join(';')).toMatch(/Secure/i);
    expect(cookies.join(';')).toMatch(/Domain=\.?example\.test/i);
    const ctx = prodCtx();
    const login = await request(createApp(ctx, { enabled: false })).post('/api/auth/login').set('Origin', FRONTEND).set('Cookie', cookies.map((c) => c.split(';')[0]).join('; ')).set('X-CSRF-Token', /gl_csrf=([^;]+)/.exec(cookies.join(';'))![1]!).send({ email: shop.adminEmail, password: 'correct-horse-battery' });
    expect(login.status).toBe(200);
    const session = (login.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('gl_session='))!;
    expect(session).toMatch(/HttpOnly/i);
    expect(session).toMatch(/Secure/i);
    expect(session).toMatch(/SameSite=Lax/i);
    expect(login.body.data.devToken).toBeUndefined();
  });
});

describe('secrets stay out of logs and mail headers', () => {
  it('request logs never contain query strings (guest tracking tokens)', async () => {
    const config = loadConfig(testEnv({ NODE_ENV: 'development', UPLOAD_DIR: (h.config.storage as { uploadDir: string }).uploadDir }));
    const ctx: AppContext = { ...h.ctx, config };
    const lines: string[] = [];
    const spy = vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown) => { lines.push(String(chunk)); return true; }) as never);
    try {
      await request(createApp(ctx, { enabled: false })).get('/api/orders/track/GL-000001?token=SUPER-SECRET-TOKEN-VALUE');
      await new Promise((r) => setTimeout(r, 20));
    } finally { spy.mockRestore(); }
    const log = lines.join('');
    expect(log).toContain('GET /api/orders/track/GL-000001 ');
    expect(log).not.toContain('SUPER-SECRET-TOKEN-VALUE');
    expect(log).not.toContain('token=');
  });

  it('newlines in customer-supplied names cannot inject mail headers', async () => {
    await h.client().post('/api/contact', { name: 'Eve\r\nBcc: attacker@evil.test', email: 'eve@example.test', message: 'hello' }).expect(201);
    const notice = h.ctx.mailer.outbox.find((m) => m.to === 'owner@kitchen.test')!;
    expect(notice.subject).not.toMatch(/[\r\n]/);
    expect(notice.subject).toContain('Eve');
  });
});

describe('resilience', () => {
  it('a failing mail server never fails the order', async () => {
    const m = await seedMenu(shop.admin);
    const spy = vi.spyOn(h.ctx.mailer, 'send').mockRejectedValue(new Error('SMTP down'));
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const r = await place(h.client(), { items: [{ dishId: m.dal.id, quantity: 2 }] }).expect(201);
      expect(r.body.data.order.orderNumber).toBe('GL-000001');
    } finally { spy.mockRestore(); errors.mockRestore(); }
  });

  it('reconcileSlotUsage repairs leaked reservations but never touches fresh ones or real orders', async () => {
    const m = await seedMenu(shop.admin);
    await place(h.client(), { items: [{ dishId: m.dal.id, quantity: 2 }] }).expect(201); // real order in 12:00
    const old = new Date(Date.now() - 10 * 60_000);
    // INSERT keeps explicit timestamps (the updated_at trigger only fires on UPDATE), which is how a stale row is simulated.
    await db.delete(t.slotUsage).where(eq(t.slotUsage.start, '12:00'));
    await db.insert(t.slotUsage).values([
      { date: '2026-07-02', start: '12:00', count: 3, createdAt: old, updatedAt: old }, // over-counted
      { date: '2026-07-02', start: '15:00', count: 2, createdAt: old, updatedAt: old }, // leaked, stale
      { date: '2026-07-02', start: '15:30', count: 1 }, // in flight right now
    ]);
    const fixed = await reconcileSlotUsage(new Date());
    expect(fixed).toBe(2);
    const by = Object.fromEntries((await db.select().from(t.slotUsage)).map((s) => [s.start, s.count]));
    expect(by).toEqual({ '12:00': 1, '15:00': 0, '15:30': 1 });
    expect(await reconcileSlotUsage(new Date())).toBe(0); // idempotent
  });
});

describe('process lifecycle (real child process)', () => {
  const run = (env: Record<string, string>) =>
    spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], { cwd: serverDir, env: { PATH: process.env.PATH ?? '', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const collect = (p: ReturnType<typeof run>) => { let out = ''; p.stdout!.on('data', (d) => (out += d)); p.stderr!.on('data', (d) => (out += d)); return () => out; };
  /** A private database for the child process, created from the migrated template and dropped afterwards. */
  const withDatabase = async (fn: (url: string) => Promise<void>) => {
    const tdb = await createTestDatabase();
    try { await fn(tdb.url); } finally { await tdb.drop(); }
  };

  it('exits 1 with a clear message when the environment is invalid', async () => {
    const p = run({ NODE_ENV: 'production', DATABASE_URL: 'postgres://127.0.0.1:1/none' });
    const out = collect(p);
    const [code] = (await once(p, 'exit')) as [number];
    expect(code).toBe(1);
    expect(out()).toMatch(/JWT_SECRET/);
  }, 30_000);

  it('exits 1 when DATABASE_URL is not a PostgreSQL URL', async () => {
    const p = run({ ...testEnv({ NODE_ENV: 'development' }), DATABASE_URL: 'mysql://127.0.0.1:3306/gl', PORT: '4870' });
    const out = collect(p);
    const [code] = (await once(p, 'exit')) as [number];
    expect(code).toBe(1);
    expect(out()).toMatch(/DATABASE_URL/);
  }, 30_000);

  it('exits 1 when PostgreSQL is unreachable', async () => {
    const p = run({ ...testEnv({ NODE_ENV: 'development' }), DATABASE_URL: 'postgres://postgres@127.0.0.1:1/none', PORT: '4871' });
    const [code] = (await once(p, 'exit')) as [number];
    expect(code).toBe(1);
  }, 30_000);

  it('refuses to start while setup is pending without SETUP_TOKEN', async () => {
    await withDatabase(async (url) => {
      const { SETUP_TOKEN: _omit, ...env } = testEnv({ NODE_ENV: 'development' });
      void _omit;
      const p = run({ ...env, DATABASE_URL: url, PORT: '4872' });
      const out = collect(p);
      const [code] = (await once(p, 'exit')) as [number];
      expect(code).toBe(1);
      expect(out()).toMatch(/SETUP_TOKEN is required/);
    });
  }, 60_000);

  it('starts, serves, logs the AI notice, and shuts down cleanly on SIGTERM (exit 0)', async () => {
    await withDatabase(async (url) => {
      const p = run({ ...testEnv({ NODE_ENV: 'development' }), DATABASE_URL: url, PORT: '4873', UPLOAD_DIR: '/tmp/gl-lifecycle' });
      const out = collect(p);
      await vi.waitFor(() => expect(out()).toContain('API listening on :4873'), { timeout: 20_000, interval: 100 });
      expect(out()).toContain('OPENAI_API_KEY is not set');
      expect((await fetch('http://127.0.0.1:4873/health')).status).toBe(200);
      expect((await fetch('http://127.0.0.1:4873/ready')).status).toBe(200);
      expect((await fetch('http://127.0.0.1:4873/api/setup/status').then((r) => r.json())).data).toEqual({ needsSetup: true });
      p.kill('SIGTERM');
      const [code] = (await once(p, 'exit')) as [number | null];
      expect(code).toBe(0);
      expect(out()).toContain('SIGTERM received');
    });
  }, 60_000);

  it('applies the migrations to an empty database at startup, so a fresh deployment needs no manual step', async () => {
    const admin = new pg.Client({ connectionString: dbUrl(process.env.GL_TEST_PG_URL!, 'postgres') });
    const name = `gl_empty_${Date.now().toString(36)}`;
    await admin.connect();
    await admin.query(`CREATE DATABASE ${name}`);
    try {
      const p = run({ ...testEnv({ NODE_ENV: 'development' }), DATABASE_URL: dbUrl(process.env.GL_TEST_PG_URL!, name), PORT: '4874', UPLOAD_DIR: '/tmp/gl-lifecycle' });
      const out = collect(p);
      await vi.waitFor(() => expect(out()).toContain('API listening on :4874'), { timeout: 30_000, interval: 100 });
      expect((await fetch('http://127.0.0.1:4874/api/setup/status').then((r) => r.json())).data).toEqual({ needsSetup: true });
      p.kill('SIGTERM');
      expect(((await once(p, 'exit')) as [number | null])[0]).toBe(0);
      const check = new pg.Client({ connectionString: dbUrl(process.env.GL_TEST_PG_URL!, name) });
      await check.connect();
      try { expect((await check.query("select count(*)::int as n from pg_tables where schemaname = 'public' and tablename in ('users','settings','audit_logs')")).rows[0].n).toBe(3); } finally { await check.end(); }
    } finally {
      await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.end();
    }
  }, 90_000);
});
