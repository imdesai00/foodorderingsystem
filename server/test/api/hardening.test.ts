import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { loadConfig } from '../../src/config/env.js';
import { createDb, db, pool } from '../../src/db/client.js';
import { logger } from '../../src/lib/logger.js';
import { sql } from 'drizzle-orm';
import { PgRateLimitStore, purgeRateLimits } from '../../src/http/middleware/rateLimitStore.js';
import { FRONTEND, startHarness, testEnv, type Harness } from '../helpers/app.js';
import { PASSWORD, uniqueEmail } from '../helpers/shop.js';

let h: Harness;
beforeAll(async () => { h = await startHarness(); });
afterAll(() => h.stop());
beforeEach(async () => { await h.reset(); });

describe('CSRF origin check', () => {
  it('rejects an unsafe request that carries no Origin at all, even with a valid token pair', async () => {
    const c = h.client();
    const token = await c.token();
    const body = { email: uniqueEmail(), password: PASSWORD };
    const r = await c.agent.post('/api/auth/login').set('X-CSRF-Token', token).send(body).expect(403);
    expect(r.body.code).toBe('CSRF_INVALID');
    await c.agent.post('/api/auth/login').set('X-CSRF-Token', token).set('Origin', FRONTEND).send(body).expect(401);
  });
});

describe('PostgreSQL rate-limit store', () => {
  it('counts hits atomically, restarts after the window, and supports decrement and reset', async () => {
    const store = new PgRateLimitStore('t');
    store.init({ windowMs: 400 } as never);
    const hits = await Promise.all(Array.from({ length: 20 }, () => store.increment('k')));
    expect(hits.map((x) => x.totalHits).sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    await store.decrement('k');
    expect((await store.increment('k')).totalHits).toBe(20);
    await new Promise((r) => setTimeout(r, 450));
    expect((await store.increment('k')).totalHits).toBe(1); // window over: restarts
    await store.resetKey('k');
    expect((await store.increment('k')).totalHits).toBe(1);
    expect((await store.increment('another-key')).totalHits).toBe(1); // counters are per key
    expect((await new PgRateLimitStore('other-scope').increment('k')).totalHits).toBe(1); // and per scope
  });

  it('one limit holds across two API instances (a counter in memory could not do that)', async () => {
    // Each createApp() has its own limiter objects, like two processes would; only the database is shared.
    const email = uniqueEmail();
    const statuses: number[] = [];
    // The login limit is 10 per 15 minutes per IP + email. Alternate instances so neither alone sees more than 6 hits.
    const instances = [h.clientWith({ enabled: true, store: 'postgres' }), h.clientWith({ enabled: true, store: 'postgres' })];
    for (let i = 0; i < 12; i++) {
      const c = instances[i % 2]!;
      const token = await c.token();
      const r = await c.agent.post('/api/auth/login').set('X-CSRF-Token', token).set('Origin', FRONTEND).set('X-Forwarded-For', '203.0.113.9').send({ email, password: 'wrong-password-1' });
      statuses.push(r.status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
  });

  it('fails open when the limiter store breaks (a limiter outage must not take the site down)', async () => {
    await db.execute(sql`drop table rate_limits`);
    try {
      const c = h.clientWith({ enabled: true, store: 'postgres' });
      const token = await c.token();
      const r = await c.agent.post('/api/auth/login').set('X-CSRF-Token', token).set('Origin', FRONTEND).send({ email: uniqueEmail(), password: PASSWORD });
      expect(r.status).toBe(401); // the request was served (wrong credentials), not 500 or 429
    } finally {
      await db.execute(sql`create unlogged table rate_limits (key text primary key, count integer not null, reset_at timestamptz not null)`);
    }
  });

  it('purges only expired counters', async () => {
    const store = new PgRateLimitStore('p');
    store.init({ windowMs: 60_000 } as never);
    await store.increment('live');
    await db.execute(sql`insert into rate_limits (key, count, reset_at) values ('p:old', 3, now() - interval '10 minutes')`);
    expect(await purgeRateLimits()).toBe(1);
    expect((await db.execute(sql`select key from rate_limits`)).rows.map((r) => r.key)).toEqual(['p:live']);
  });
});

describe('production configuration', () => {
  const prod = (over: Record<string, string> = {}) => loadConfig(testEnv({
    NODE_ENV: 'production', SETUP_TOKEN: 'k3Fq8Zp2Lm9Xv4Rt7Wb1', FRONTEND_URL: 'https://shop.example.org', JWT_SECRET: 'x7Kq2mP9vL4nR8tW1yB6cD3fG5hJ0aZ_Q', DATABASE_URL: 'postgres://u:p@db/gl',
    SMTP_HOST: 'smtp.mail.test', SMTP_PORT: '587', SMTP_USER: 'u', SMTP_PASS: 'p', SMTP_FROM: 'Kitchen <no-reply@shop.example.org>', ...over,
  }));
  it('accepts a sound production environment and defaults the limiter store to postgres', () => {
    const c = prod();
    expect(c.rateLimitStore).toBe('postgres');
    expect(c.dbStatementTimeoutMs).toBe(15000);
  });
  it('requires https for the public URL (localhost excepted for local production-like runs)', () => {
    expect(() => prod({ FRONTEND_URL: 'http://shop.example.org' })).toThrow(/https/);
    expect(() => prod({ FRONTEND_URL: 'http://localhost:8080' })).not.toThrow();
  });
  it('refuses placeholder secrets', () => {
    expect(() => prod({ JWT_SECRET: 'change-me-to-a-long-random-string-of-32+chars' })).toThrow(/placeholder/);
    expect(() => prod({ SETUP_TOKEN: 'change-me-setup-token' })).toThrow(/SETUP_TOKEN/);
  });
  it('outside production the limiter store defaults to memory and secrets are not policed', () => {
    const c = loadConfig(testEnv({ JWT_SECRET: 'change-me-to-a-long-random-string-of-32+chars' }));
    expect(c.rateLimitStore).toBe('memory');
  });
});

describe('statement timeout', () => {
  it('aborts a runaway statement instead of holding the connection', async () => {
    const handle = createDb({ url: (h.ctx.config.databaseUrl.startsWith('postgres://unused') ? process.env.GL_TEST_PG_URL! : h.ctx.config.databaseUrl), max: 1, statementTimeoutMs: 300 });
    try {
      const t0 = Date.now();
      await expect(handle.pool.query('select pg_sleep(5)')).rejects.toMatchObject({ code: '57014' });
      expect(Date.now() - t0).toBeLessThan(3000);
    } finally { await handle.close(); }
  });
});

describe('database failures', () => {
  it('a connection-level failure is a 503 the client can retry, not a 500', async () => {
    const spy = vi.spyOn(pool(), 'query').mockRejectedValue(Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' }));
    try {
      const r = await h.client().get('/api/menu/items').expect(503);
      expect(r.body.code).toBe('SERVICE_UNAVAILABLE');
    } finally { spy.mockRestore(); }
    await h.client().get('/health').expect(200);
    await h.client().get('/ready').expect(200); // and the app recovers by itself once the database is back
  });

  it('never logs bound query parameters or the raw database error text', async () => {
    const lines: string[] = [];
    const log = vi.spyOn(logger, 'error').mockImplementation((msg: string, meta?: unknown) => { lines.push(`${msg} ${JSON.stringify(meta)}`); });
    const secret = 'hunter2-secret-value';
    const spy = vi.spyOn(pool(), 'query')
      .mockRejectedValueOnce(Object.assign(new Error(`Failed query: select * from users where email = $1\nparams: ${secret}`), { code: 'XX000', detail: `Key (email)=(${secret})` }))
      .mockRejectedValueOnce(new Error(`Failed query: select 1\nparams: ${secret}`));
    try {
      await h.client().get('/api/menu/items').expect(500);
      await h.client().get('/api/menu/items').expect(500);
    } finally { spy.mockRestore(); log.mockRestore(); }
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines.join('\n')).not.toContain(secret);
    expect(lines.join('\n')).toContain('postgres XX000'); // an unmapped database error is logged, but only as SQLSTATE
  });
});

describe('migrations', () => {
  it('several instances starting at once take turns: all finish, the schema is applied once', async () => {
    const { createTestDatabase } = await import('../helpers/pg.js');
    const { runMigrations } = await import('../../src/db/client.js');
    const adminUrl = process.env.GL_TEST_PG_URL!;
    const { default: pg } = await import('pg');
    const name = `gl_mig_${Date.now().toString(36)}`;
    const admin = new pg.Client({ connectionString: new URL(`/postgres`, adminUrl).toString() });
    await admin.connect();
    await admin.query(`create database ${name}`);
    const url = new URL(`/${name}`, adminUrl).toString();
    const handles = Array.from({ length: 4 }, () => createDb({ url, max: 2 }));
    try {
      await Promise.all(handles.map((x) => runMigrations(x)));
      const c = new pg.Client({ connectionString: url });
      await c.connect();
      const applied = await c.query('select count(*)::int as n from drizzle.__drizzle_migrations');
      expect(applied.rows[0].n).toBe(3);
      await c.end();
    } finally {
      await Promise.all(handles.map((x) => x.close()));
      await admin.query(`drop database ${name} with (force)`);
      await admin.end();
    }
    void createTestDatabase;
  });
});

describe('secrets never appear in API responses', () => {
  it('no key containing "hash" or "password" in any response of the main endpoints', async () => {
    const { openShop, loginAs, seedMenu } = await import('../helpers/shop.js');
    const { place } = await import('../helpers/orders.js');
    const shop = await openShop(h);
    const m = await seedMenu(shop.admin);
    const order = (await place(h.client(), { items: [{ dishId: m.dal.id, quantity: 2 }] }).expect(201)).body.data;
    const cust = await loginAs(h, 'customer');
    const bodies: unknown[] = [
      (await cust.client.get('/api/auth/me')).body, (await shop.admin.get('/api/admin/users')).body, (await shop.admin.get('/api/admin/orders')).body,
      (await shop.admin.get(`/api/admin/orders/${order.order.id}`)).body, (await shop.admin.get('/api/admin/customers')).body, (await shop.admin.get('/api/admin/settings')).body,
      (await shop.admin.get('/api/admin/audit')).body, order, (await h.client().get('/api/public/settings')).body,
    ];
    const bad: string[] = [];
    const walk = (v: unknown, path: string) => {
      if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (/hash|password/i.test(k) && !/^(newPassword|currentPassword)$/.test(k)) bad.push(`${path}.${k}`); walk(x, `${path}.${k}`); }
    };
    bodies.forEach((b, i) => walk(b, `body${i}`));
    expect(bad).toEqual([]);
  });
});

describe('proxy and docs exposure', () => {
  it('trust proxy: the limiter keys on the client IP from X-Forwarded-For (one proxy hop)', async () => {
    const c = h.clientWith({ enabled: true, store: 'memory' });
    const token = await c.token();
    const email = uniqueEmail();
    const attempt = (ip: string) => c.agent.post('/api/auth/login').set('X-CSRF-Token', token).set('Origin', FRONTEND).set('X-Forwarded-For', ip).send({ email, password: 'wrong-password-1' });
    for (let i = 0; i < 10; i++) expect((await attempt('198.51.100.1')).status).toBe(401);
    expect((await attempt('198.51.100.1')).status).toBe(429);
    expect((await attempt('198.51.100.2')).status).toBe(401); // another client behind the same proxy is unaffected
  });

  it('API docs are served outside production and not in production unless enabled', async () => {
    const { createApp } = await import('../../src/app.js');
    const mk = (env: Record<string, string>) => createApp({ ...h.ctx, config: loadConfig(testEnv({ UPLOAD_DIR: '/tmp', ...env })) }, { enabled: false });
    await request(mk({})).get('/api/docs.json').expect(200);
    const prodEnv = { NODE_ENV: 'production', SETUP_TOKEN: 'k3Fq8Zp2Lm9Xv4Rt7Wb1', FRONTEND_URL: 'https://shop.example.org', JWT_SECRET: 'x7Kq2mP9vL4nR8tW1yB6cD3fG5hJ0aZ_Q', SMTP_HOST: 'smtp.mail.test', SMTP_PORT: '587', SMTP_USER: 'u', SMTP_PASS: 'p', SMTP_FROM: 'a@b.co' };
    await request(mk(prodEnv)).get('/api/docs.json').expect(404);
    await request(mk({ ...prodEnv, API_DOCS_ENABLED: 'true' })).get('/api/docs.json').expect(200);
  });
});

describe('robots.txt and web manifest', () => {
  it('robots.txt keeps crawlers out of the admin, API and private pages and names the sitemap', async () => {
    const r = await h.client().get('/robots.txt').expect(200);
    expect(r.headers['content-type']).toMatch(/text\/plain/);
    expect(r.text).toContain('User-agent: *');
    for (const p of ['/admin', '/api/', '/order', '/orders', '/track/', '/profile', '/login']) expect(r.text).toContain(`Disallow: ${p}`);
    expect(r.text).not.toMatch(/Disallow: \/menu|Disallow: \/\s*$/m); // public pages stay crawlable
    expect(r.text).toContain(`Sitemap: ${FRONTEND}/sitemap.xml`);
  });

  it('the manifest is 404 before setup and then follows the Settings (name, description, locale), with install icons', async () => {
    await h.client().get('/manifest.webmanifest').expect(404);
    const { openShop } = await import('../helpers/shop.js');
    const shop = await openShop(h);
    await shop.admin.patch('/api/admin/settings', { businessName: 'Maple & Ladle Kitchen', seo: { defaultTitle: 'Maple', defaultDescription: 'Fresh family food.', ogImageMediaId: null } }).expect(200);
    const r = await h.client().get('/manifest.webmanifest').expect(200);
    expect(r.headers['content-type']).toMatch(/application\/manifest\+json/);
    const m = JSON.parse(r.text) as { name: string; short_name: string; description: string; lang: string; display: string; start_url: string; icons: { src: string; sizes: string; purpose: string }[] };
    expect(m).toMatchObject({ name: 'Maple & Ladle Kitchen', short_name: 'Maple & Ladl', description: 'Fresh family food.', lang: 'en-US', display: 'standalone', start_url: '/' });
    expect(m.icons.map((i) => `${i.sizes}:${i.purpose}`)).toEqual(['192x192:any', '512x512:any', '512x512:maskable']);
  });
});

describe('rate limiter scope', () => {
  it('uploaded images and health probes are exempt from the global limit; other routes are not', async () => {
    const c = h.clientWith({ enabled: true, store: 'memory' });
    const hit = (path: string) => c.agent.get(path).set('X-Forwarded-For', '192.0.2.77');
    // the global limit is 1200 per window; prove exemption by observing the headers rather than burning 1200 requests
    const api = await hit('/api/menu/categories');
    expect(api.headers['ratelimit']).toBeTruthy();
    expect((await hit('/health')).headers['ratelimit']).toBeUndefined();
    expect((await hit('/uploads/does-not-exist.webp')).headers['ratelimit']).toBeUndefined();
  });

  it('RATE_LIMIT_DISABLED works outside production and is refused in production', () => {
    expect(loadConfig(testEnv({ RATE_LIMIT_DISABLED: 'true' })).rateLimitEnabled).toBe(false);
    expect(loadConfig(testEnv()).rateLimitEnabled).toBe(true);
    expect(() => loadConfig(testEnv({ NODE_ENV: 'production', RATE_LIMIT_DISABLED: 'true', SETUP_TOKEN: 'k3Fq8Zp2Lm9Xv4Rt7Wb1', FRONTEND_URL: 'https://shop.example.org', JWT_SECRET: 'x7Kq2mP9vL4nR8tW1yB6cD3fG5hJ0aZ_Q', SMTP_HOST: 'smtp.mail.test', SMTP_PORT: '587', SMTP_USER: 'u', SMTP_PASS: 'p', SMTP_FROM: 'a@b.co' }))).toThrow(/RATE_LIMIT_DISABLED/);
  });
});
