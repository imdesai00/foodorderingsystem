import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiHttpError } from './errors';
import { api, assetUrl, resetCsrf } from './api';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let calls: { url: string; init: RequestInit }[];
let queue: (Response | Error)[];

beforeEach(() => {
  resetCsrf();
  calls = [];
  queue = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const next = queue.shift();
    if (!next) throw new Error('unexpected request');
    if (next instanceof Error) throw next;
    return next;
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe('api client', () => {
  it('unwraps data and sends cookies, but no CSRF header on reads', async () => {
    queue.push(json(200, { success: true, data: { a: 1 } }));
    expect(await api.get('/api/x', { query: { q: 'dal', empty: '' } })).toEqual({ a: 1 });
    expect(calls[0]!.url).toContain('/api/x?q=dal');
    expect(calls[0]!.url).not.toContain('empty');
    expect(calls[0]!.init.credentials).toBe('include');
    expect((calls[0]!.init.headers as Record<string, string>)['X-CSRF-Token']).toBeUndefined();
  });

  it('fetches a CSRF token before the first write and reuses it', async () => {
    queue.push(json(200, { success: true, data: { csrfToken: 'tok' } }), json(201, { success: true, data: 1 }), json(201, { success: true, data: 2 }));
    await api.post('/api/y', { a: 1 });
    await api.post('/api/y', { a: 2 });
    expect(calls).toHaveLength(3);
    expect((calls[1]!.init.headers as Record<string, string>)['X-CSRF-Token']).toBe('tok');
    expect((calls[2]!.init.headers as Record<string, string>)['X-CSRF-Token']).toBe('tok');
  });

  it('retries a rejected CSRF token exactly once with a fresh one', async () => {
    queue.push(
      json(200, { success: true, data: { csrfToken: 'old' } }), json(403, { success: false, code: 'CSRF_INVALID', message: 'x' }),
      json(200, { success: true, data: { csrfToken: 'new' } }), json(200, { success: true, data: 'ok' }),
    );
    expect(await api.post('/api/z', {})).toBe('ok');
    expect((calls[3]!.init.headers as Record<string, string>)['X-CSRF-Token']).toBe('new');
  });

  it('gives up after one CSRF retry', async () => {
    const bad = () => json(403, { success: false, code: 'CSRF_INVALID', message: 'x' });
    queue.push(json(200, { success: true, data: { csrfToken: 'a' } }), bad(), json(200, { success: true, data: { csrfToken: 'b' } }), bad());
    await expect(api.post('/api/z', {})).rejects.toMatchObject({ code: 'CSRF_INVALID' });
  });

  it('turns API errors into ApiHttpError with code, status and details', async () => {
    queue.push(json(422, { success: false, code: 'VALIDATION_ERROR', message: 'bad', details: [{ path: ['a'] }] }));
    const err = await api.get('/api/x').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiHttpError);
    expect(err).toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
  });

  it('maps unknown codes and non-JSON bodies to UNKNOWN, and network failures to NETWORK', async () => {
    queue.push(json(500, { success: false, code: 'SOMETHING_NEW' }));
    await expect(api.get('/a')).rejects.toMatchObject({ code: 'UNKNOWN', status: 500 });
    queue.push(new Response('<html>bad gateway</html>', { status: 502 }));
    await expect(api.get('/b')).rejects.toMatchObject({ code: 'UNKNOWN', status: 502 });
    queue.push(new TypeError('Failed to fetch'));
    await expect(api.get('/c')).rejects.toMatchObject({ code: 'NETWORK', status: 0 });
  });

  it('rethrows aborts untouched so callers can ignore them', async () => {
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' });
    queue.push(abort);
    await expect(api.get('/a')).rejects.toBe(abort);
  });

  it('assetUrl prefixes API-relative media only', () => {
    expect(assetUrl('/uploads/a.jpg')).toMatch(/^http.*\/uploads\/a\.jpg$/);
    expect(assetUrl('https://cdn.example/a.jpg')).toBe('https://cdn.example/a.jpg');
    expect(assetUrl('data:image/png;base64,AAA')).toBe('data:image/png;base64,AAA');
  });
});

describe('same-origin deployment (VITE_API_URL empty)', () => {
  it('builds absolute URLs against the page origin and leaves asset URLs relative', async () => {
    vi.stubEnv('VITE_API_URL', '');
    vi.resetModules();
    const mod = await import('./api');
    queue.push(json(200, { success: true, data: 1 }));
    await mod.api.get('/api/x', { query: { a: '1' } });
    expect(calls.at(-1)!.url).toBe(`${window.location.origin}/api/x?a=1`);
    expect(mod.assetUrl('/uploads/a.jpg')).toBe('/uploads/a.jpg');
    vi.unstubAllEnvs();
  });
});
