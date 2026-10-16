import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import request from 'supertest';
import SwaggerParser from '@apidevtools/swagger-parser';
import { describe, expect, it } from 'vitest';
import { ENDPOINTS, ERROR_CODES, buildOpenApi, csrfRequired, effectiveErrors, oasPath, pathParamNames } from '@gl/shared';
import { docsRouter } from '../../src/docs/router.js';
import { generateApiMarkdown } from '../../src/docs/markdown.js';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../..');
const key = (e: { method: string; path: string }) => `${e.method.toUpperCase()} ${e.path}`;

/** Every endpoint named in the original spec, verbatim. */
const crud = (base: string) => [`GET ${base}`, `POST ${base}`, `PATCH ${base}/reorder`, `PATCH ${base}/:id`, `DELETE ${base}/:id`];
const SPEC = [
  'GET /health', 'GET /ready', 'GET /api/setup/status', 'POST /api/setup',
  'POST /api/auth/register', 'POST /api/auth/login', 'POST /api/auth/logout', 'GET /api/auth/me', 'PATCH /api/auth/profile',
  'POST /api/auth/change-password', 'POST /api/auth/forgot-password', 'POST /api/auth/reset-password', 'POST /api/auth/verify-email',
  'POST /api/auth/resend-verification', 'GET /api/auth/me/addresses', 'POST /api/auth/me/addresses', 'PATCH /api/auth/me/addresses/:addressId', 'DELETE /api/auth/me/addresses/:addressId',
  'GET /api/public/settings', 'GET /api/public/home', 'GET /api/public/testimonials', 'GET /api/public/faqs', 'GET /api/public/services', 'GET /api/public/services/:slug',
  'GET /api/menu/categories', 'GET /api/menu/tags', 'GET /api/menu/items', 'GET /api/menu/items/:slug',
  'GET /api/fulfillment/slots', 'POST /api/fulfillment/check-delivery', 'POST /api/cart/quote',
  'POST /api/orders', 'GET /api/orders/me', 'GET /api/orders/me/:orderId', 'POST /api/orders/me/:orderId/cancel', 'POST /api/orders/me/:orderId/reorder',
  'GET /api/orders/track/:orderNumber', 'POST /api/orders/track/:orderNumber/cancel',
  'POST /api/catering', 'POST /api/contact', 'POST /api/agent/chat',
  'GET /api/admin/stats', 'GET /api/admin/search', 'GET /api/admin/notifications/summary', 'POST /api/admin/notifications/seen',
  'GET /api/admin/orders', 'GET /api/admin/orders/:id', 'POST /api/admin/orders', 'PATCH /api/admin/orders/:id/status',
  'POST /api/admin/orders/bulk-status', 'PATCH /api/admin/orders/:id/notes', 'GET /api/admin/orders/export.csv',
  'GET /api/admin/menu', 'POST /api/admin/menu', 'GET /api/admin/menu/:id', 'PATCH /api/admin/menu/:id', 'DELETE /api/admin/menu/:id',
  'POST /api/admin/menu/:id/restore', 'PATCH /api/admin/menu/:id/availability', 'PATCH /api/admin/menu/:id/featured', 'PATCH /api/admin/menu/reorder',
  'GET /api/admin/categories', 'POST /api/admin/categories', 'PATCH /api/admin/categories/:id', 'DELETE /api/admin/categories/:id', 'PATCH /api/admin/categories/reorder',
  'GET /api/admin/tags', 'POST /api/admin/tags', 'PATCH /api/admin/tags/:id', 'DELETE /api/admin/tags/:id',
  'POST /api/admin/media', 'GET /api/admin/media', 'PATCH /api/admin/media/:id', 'DELETE /api/admin/media/:id',
  'GET /api/admin/content/home', 'PUT /api/admin/content/home',
  ...crud('/api/admin/testimonials'), ...crud('/api/admin/faqs'), ...crud('/api/admin/services'),
  'GET /api/admin/catering', 'GET /api/admin/catering/:id', 'PATCH /api/admin/catering/:id', 'POST /api/admin/catering/:id/reply',
  'GET /api/admin/contact', 'GET /api/admin/contact/:id', 'PATCH /api/admin/contact/:id', 'POST /api/admin/contact/:id/reply',
  'GET /api/admin/customers', 'GET /api/admin/customers/:key',
  'GET /api/admin/users', 'POST /api/admin/users', 'PATCH /api/admin/users/:id',
  'GET /api/admin/settings', 'PATCH /api/admin/settings', 'GET /api/admin/audit',
];
const ADDED = ['GET /api/auth/csrf', 'GET /sitemap.xml', 'GET /robots.txt', 'GET /manifest.webmanifest', 'GET /uploads/:key', 'GET /api/admin/onboarding'];

describe('contract completeness', () => {
  const have = ENDPOINTS.map(key);
  it('contains every endpoint listed in the spec', () => {
    expect(SPEC.filter((s) => !have.includes(s))).toEqual([]);
  });
  it('contains nothing beyond the spec except the flagged additions', () => {
    expect(have.filter((h) => !SPEC.includes(h)).sort()).toEqual([...ADDED].sort());
  });
  it('has no duplicate (method, path) or operationId', () => {
    expect(new Set(have).size).toBe(have.length);
    expect(new Set(ENDPOINTS.map((e) => e.id)).size).toBe(ENDPOINTS.length);
  });
  it('declares static segments before sibling :param routes (Express matches in order)', () => {
    ENDPOINTS.forEach((e, i) => {
      const parts = e.path.split('/');
      const last = parts.at(-1)!;
      if (last.startsWith(':')) return;
      const sibling = ENDPOINTS.findIndex((o) => o.method === e.method && o.path === [...parts.slice(0, -1), ':id'].join('/'));
      if (sibling !== -1) expect(sibling, `${key(e)} must be declared before its :id sibling`).toBeGreaterThan(i);
    });
  });
  it('every path parameter has a schema and vice versa', () => {
    const doc = buildOpenApi() as { paths: Record<string, Record<string, { parameters?: { name: string; in: string }[] }>> };
    for (const e of ENDPOINTS) {
      const declared = (doc.paths[oasPath(e.path)]![e.method]!.parameters ?? []).filter((p) => p.in === 'path').map((p) => p.name).sort();
      expect(declared, key(e)).toEqual(pathParamNames(e.path).sort());
    }
  });
  it('every admin route enforces a role; every non-GET requires CSRF', () => {
    for (const e of ENDPOINTS.filter((x) => x.path.startsWith('/api/admin'))) expect(['staff', 'admin'], key(e)).toContain(e.auth);
    for (const e of ENDPOINTS.filter((x) => x.method !== 'get')) expect(csrfRequired(e), key(e)).toBe(true);
  });
  it('spec role split: staff routes vs [admin] groups', () => {
    const staffExact = ['GET /api/admin/menu', 'PATCH /api/admin/menu/:id/availability']; // staff can see dishes and mark them unavailable, nothing more
    const staffPrefixes = ['/api/admin/stats', '/api/admin/search', '/api/admin/notifications', '/api/admin/orders', '/api/admin/catering', '/api/admin/contact', '/api/admin/customers', '/api/admin/onboarding'];
    for (const e of ENDPOINTS.filter((x) => x.path.startsWith('/api/admin'))) {
      const staff = staffExact.includes(key(e)) || staffPrefixes.some((p) => e.path.startsWith(p));
      expect(e.auth, key(e)).toBe(staff ? 'staff' : 'admin');
    }
  });
  it('every endpoint lists only known error codes, and declares a rate limit', () => {
    for (const e of ENDPOINTS) {
      expect(e.rateLimit.length, key(e)).toBeGreaterThan(0);
      for (const c of effectiveErrors(e)) expect(ERROR_CODES, `${key(e)} ${c}`).toHaveProperty(c);
    }
  });
  it('POST /orders requires Idempotency-Key and documents the replay', () => {
    const e = ENDPOINTS.find((x) => x.id === 'orders.create')!;
    expect(e.headers).toBeDefined();
    expect(e.replay200).toBe(true);
    for (const c of ['ORDER_UNKNOWN_DISH', 'ORDER_DISH_UNAVAILABLE', 'ORDERS_CLOSED', 'ORDER_BELOW_MINIMUM', 'ORDER_SLOT_UNAVAILABLE', 'ORDER_OUT_OF_DELIVERY_ZONE'] as const) expect(e.errors).toContain(c);
  });
});

describe('OpenAPI document', () => {
  it('is valid OpenAPI 3.1 (every $ref resolves)', async () => {
    const doc = structuredClone(buildOpenApi());
    expect((doc as { openapi: string }).openapi).toBe('3.1.0');
    await expect(SwaggerParser.validate(doc as never)).resolves.toBeDefined();
  });
  it('has one operation per endpoint and no path left unconverted', () => {
    const doc = buildOpenApi() as { paths: Record<string, Record<string, unknown>> };
    const ops = Object.values(doc.paths).flatMap((p) => Object.keys(p));
    expect(ops).toHaveLength(ENDPOINTS.length);
    expect(Object.keys(doc.paths).some((p) => p.includes(':'))).toBe(false);
  });
  it('money fields are integers and no secret field is ever in a response schema', () => {
    const schemas = (buildOpenApi() as { components: { schemas: Record<string, { properties?: Record<string, { type?: string }> }> } }).components.schemas;
    for (const [name, s] of Object.entries(schemas)) {
      for (const [prop, v] of Object.entries(s.properties ?? {})) {
        if (/Cents$/.test(prop) && v.type) expect(v.type, `${name}.${prop}`).toBe('integer');
        if (!/Body$|Form$/.test(name)) expect(prop, `${name}.${prop}`).not.toMatch(/passwordHash|TokenHash|guestAccessTokenHash|idempotencyRequestHash|postalCodes.*public/i);
      }
    }
    const pub = schemas.PublicSettings!.properties!;
    expect(JSON.stringify(pub.deliveryZones)).not.toContain('postalCodes');
  });
  it('docs/openapi.json and docs/API.md are up to date (run `npm run docs:api`)', () => {
    expect(JSON.parse(readFileSync(resolve(root, 'docs/openapi.json'), 'utf8'))).toEqual(JSON.parse(JSON.stringify(buildOpenApi())));
    expect(readFileSync(resolve(root, 'docs/API.md'), 'utf8')).toBe(generateApiMarkdown());
  });
});

describe('docs router', () => {
  const app = express().use(docsRouter());
  it('serves /api/docs.json', async () => {
    const res = await request(app).get('/api/docs.json').expect(200);
    expect(res.body.openapi).toBe('3.1.0');
    expect(Object.keys(res.body.paths)).toContain('/api/orders');
  });
  it('serves Swagger UI at /api/docs', async () => {
    const res = await request(app).get('/api/docs/').expect(200);
    expect(res.text).toContain('swagger-ui');
  });
});
