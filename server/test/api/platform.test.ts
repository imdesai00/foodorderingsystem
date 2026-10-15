import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ENDPOINTS, ERROR_CODES, effectiveErrors } from '@gl/shared';
import { createApp } from '../../src/app.js';
import { ConfigError, loadConfig } from '../../src/config/env.js';
import type { AppContext } from '../../src/context.js';
import { stripMongoKeys } from '../../src/http/middleware/basics.js';
import { Order, SlotUsage, User } from '../../src/models/index.js';
import { reconcileSlotUsage } from '../../src/services/slots.js';
import { signSession } from '../../src/services/auth.js';
import { createStorage } from '../../src/services/storage.js';
import { FRONTEND, startHarness, testEnv, type Harness } from '../helpers/app.js';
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
  const prod = { NODE_ENV: 'production', SMTP_HOST: 'smtp.example.test', SMTP_PORT: '587', SMTP_USER: 'u', SMTP_PASS: 'p', SMTP_FROM: 'Kitchen <hi@example.test>' };

  it('accepts a minimal valid environment and applies defaults', () => {
    const c = loadConfig(env());
    expect(c).toMatchObject({ port: 4000, dbName: 'gathered_ladle', aiModel: 'gpt-4o-mini', frontendUrl: FRONTEND, exposeAuthTokens: false });
    expect(c.storage).toEqual({ driver: 'local', uploadDir: './uploads' });
  });
  it('refuses to start without MONGO_URL or with a short JWT_SECRET (always, in every environment)', () => {
    for (const nodeEnv of ['development', 'test', 'production']) {
      expect(() => loadConfig(env({ ...prod, NODE_ENV: nodeEnv, JWT_SECRET: 'short' }))).toThrow(/JWT_SECRET/);
      expect(() => loadConfig(env({ ...prod, NODE_ENV: nodeEnv, JWT_SECRET: undefined }))).toThrow(/JWT_SECRET/);
    }
    expect(() => loadConfig(env({ MONGO_URL: undefined }))).toThrow(/MONGO_URL/);
    expect(() => loadConfig(env({ SETUP_TOKEN: 'tooshort' }))).toThrow(/SETUP_TOKEN/);
  });
  it('lists every problem at once', () => {
    try { loadConfig({ NODE_ENV: 'production' }); expect.unreachable(); } catch (e) {
      expect(e).toBeInstanceOf(ConfigError);
      const msg = (e as ConfigError).message;
      expect(msg).toMatch(/MONGO_URL/);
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
    const spy = vi.spyOn(mongoose.connection.db!, 'admin').mockImplementation(() => ({ ping: async () => { throw new Error('down'); } }) as never);
    try { expect((await h.client().get('/ready').expect(503)).body.code).toBe('SERVICE_UNAVAILABLE'); } finally { spy.mockRestore(); }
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
  it('stripMongoKeys removes $-prefixed and dotted keys at any depth, in place', () => {
    const body = { a: 1, $where: 'x', nested: { $gt: 1, 'a.b': 2, ok: [{ $ne: 1, fine: true }] }, 'x.y': 1 };
    stripMongoKeys(body);
    expect(body).toEqual({ a: 1, nested: { ok: [{ fine: true }] } });
  });
  it('operator objects in a login body cannot bypass authentication', async () => {
    await loginAs(h, 'customer');
    const r = await h.client().post('/api/auth/login', { email: { $ne: null }, password: { $ne: null } });
    expect(r.status).toBe(400);
    expect((await h.client().post('/api/auth/login', { email: 'a@b.co', password: 'x', $where: 'sleep(5000)' })).status).toBe(401);
  });
  it('operator objects as ids are rejected by validation', async () => {
    const r = await place(h.client(), { items: [{ dishId: { $ne: null } as never, quantity: 1 }] });
    expect(r.status).toBe(400);
  });
  it('query-string operators are inert', async () => {
    await seedMenu(shop.admin);
    const base = (await h.client().get('/api/menu/items').expect(200)).body.data.total;
    for (const q of ['category[$ne]=x', 'q[$regex]=.*', 'tag[$gt]=', 'sort[$ne]=price_asc', '$where=1']) {
      const r = await h.client().get(`/api/menu/items?${q}`);
      expect([200, 400], q).toContain(r.status);
      if (r.status === 200) expect(r.body.data.total, q).toBe(base);
    }
  });
});

describe('every endpoint is mounted and behaves as documented', () => {
  const OID = '0123456789abcdef01234567';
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
    const config = loadConfig(testEnv({ NODE_ENV: 'production', SMTP_HOST: 'smtp.example.test', SMTP_PORT: '587', SMTP_USER: 'u', SMTP_PASS: 'p', SMTP_FROM: 'k@example.test', UPLOAD_DIR: (h.config.storage as { uploadDir: string }).uploadDir, COOKIE_DOMAIN: '.example.test' }));
    return { config, mailer: { send: async () => undefined, outbox: [] }, storage: createStorage(config), now: () => new Date(h.clock.now), aiModel: () => undefined };
  };
  const quietly = async <T>(fn: () => PromiseLike<T> | T): Promise<T> => {
    const e = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const l = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try { return await fn(); } finally { e.mockRestore(); l.mockRestore(); }
  };
  const sessionCookie = async (ctx: AppContext) => `gl_session=${signSession(ctx, (await User.findOne({ role: 'admin' }))!)}`;

  it('never leaks stack traces, file paths or provider errors on a 500', async () => {
    const ctx = prodCtx();
    const app = createApp(ctx, { enabled: false });
    const cookie = await sessionCookie(ctx);
    const spy = vi.spyOn(Order, 'find').mockImplementation((() => { throw new Error('connect ECONNREFUSED 10.1.2.3:27017 at /srv/app/node_modules/x.js:12'); }) as never);
    try {
      const res = await quietly(() => request(app).get('/api/admin/orders').set('Cookie', cookie));
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ success: false, code: 'INTERNAL_ERROR', message: 'Something went wrong', statusCode: 500 });
      expect(JSON.stringify(res.body)).not.toMatch(/ECONNREFUSED|node_modules|\.js:|stack/);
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
    await SlotUsage.collection.insertMany([
      { date: '2026-07-02', start: '15:00', count: 2, createdAt: old, updatedAt: old }, // leaked, stale
      { date: '2026-07-02', start: '15:30', count: 1, createdAt: new Date(), updatedAt: new Date() }, // in flight right now
    ]);
    await SlotUsage.collection.updateOne({ date: '2026-07-02', start: '12:00' }, { $set: { count: 3, updatedAt: old } }); // over-counted (raw driver: Mongoose would refresh updatedAt)
    const fixed = await reconcileSlotUsage(new Date());
    expect(fixed).toBe(2);
    const by = Object.fromEntries((await SlotUsage.find()).map((s) => [s.start, s.count]));
    expect(by).toEqual({ '12:00': 1, '15:00': 0, '15:30': 1 });
  });
});

describe('process lifecycle (real child process)', () => {
  const run = (env: Record<string, string>) =>
    spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], { cwd: serverDir, env: { PATH: process.env.PATH ?? '', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const collect = (p: ReturnType<typeof run>) => { let out = ''; p.stdout!.on('data', (d) => (out += d)); p.stderr!.on('data', (d) => (out += d)); return () => out; };

  it('exits 1 with a clear message when the environment is invalid', async () => {
    const p = run({ NODE_ENV: 'production', MONGO_URL: 'mongodb://localhost:1' });
    const out = collect(p);
    const [code] = (await once(p, 'exit')) as [number];
    expect(code).toBe(1);
    expect(out()).toMatch(/JWT_SECRET/);
  }, 30_000);

  it('exits 1 when MongoDB is unreachable', async () => {
    const p = run({ ...testEnv({ NODE_ENV: 'development' }), MONGO_URL: 'mongodb://127.0.0.1:1/?serverSelectionTimeoutMS=500', PORT: '4871' });
    const [code] = (await once(p, 'exit')) as [number];
    expect(code).toBe(1);
  }, 30_000);

  it('refuses to start while setup is pending without SETUP_TOKEN', async () => {
    const mongo = await MongoMemoryServer.create();
    try {
      const { SETUP_TOKEN: _omit, ...env } = testEnv({ NODE_ENV: 'development' });
      void _omit;
      const p = run({ ...env, MONGO_URL: mongo.getUri(), DB_NAME: 'lifecycle_a', PORT: '4872' });
      const out = collect(p);
      const [code] = (await once(p, 'exit')) as [number];
      expect(code).toBe(1);
      expect(out()).toMatch(/SETUP_TOKEN is required/);
    } finally { await mongo.stop(); }
  }, 60_000);

  it('starts, serves, logs the AI notice, and shuts down cleanly on SIGTERM (exit 0)', async () => {
    const mongo = await MongoMemoryServer.create();
    try {
      const p = run({ ...testEnv({ NODE_ENV: 'development' }), MONGO_URL: mongo.getUri(), DB_NAME: 'lifecycle_b', PORT: '4873', UPLOAD_DIR: '/tmp/gl-lifecycle' });
      const out = collect(p);
      await vi.waitFor(() => expect(out()).toContain('API listening on :4873'), { timeout: 20_000, interval: 100 });
      expect(out()).toContain('OPENAI_API_KEY is not set');
      expect((await fetch('http://127.0.0.1:4873/health')).status).toBe(200);
      expect((await fetch('http://127.0.0.1:4873/api/setup/status').then((r) => r.json())).data).toEqual({ needsSetup: true });
      p.kill('SIGTERM');
      const [code] = (await once(p, 'exit')) as [number | null];
      expect(code).toBe(0);
      expect(out()).toContain('SIGTERM received');
    } finally { await mongo.stop(); }
  }, 60_000);
});

