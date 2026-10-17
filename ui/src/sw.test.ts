import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import { beforeEach, describe, expect, it } from 'vitest';

const res = (status: number, type: ResponseType): Response => Object.defineProperty(new Response('body', { status }), 'type', { value: type });

/** Loads public/sw.js into a sandbox with a fake service-worker global, and gives tests the registered listeners. */
function load(respond: () => Response = () => res(200, 'basic')) {
  const listeners: Record<string, (e: unknown) => void> = {};
  const store = new Map<string, Map<string, Response>>();
  const fetched: string[] = [];
  const cacheApi = {
    keys: async () => [...store.keys()],
    delete: async (n: string) => store.delete(n),
    open: async (n: string) => {
      const m = store.get(n) ?? new Map<string, Response>();
      store.set(n, m);
      return { match: async (r: { url: string }) => m.get(r.url)?.clone(), put: async (r: { url: string }, res: Response) => { m.set(r.url, res); }, keys: async () => [...m.keys()].map((url) => ({ url })), delete: async (r: { url: string }) => m.delete(r.url) };
    },
  };
  const self = { location: { origin: 'https://shop.example.org' }, skipWaiting: () => undefined, clients: { claim: async () => undefined }, addEventListener: (t: string, fn: (e: unknown) => void) => { listeners[t] = fn; } };
  const ctx = createContext({ self, caches: cacheApi, URL, Response, fetch: async (r: { url: string }) => { fetched.push(r.url); return respond(); } });
  runInContext(readFileSync(resolve(import.meta.dirname, '../public/sw.js'), 'utf8'), ctx);
  const fetchOf = async (url: string, init: { method?: string; mode?: string; destination?: string } = {}) => {
    let responded: Promise<Response> | undefined;
    listeners.fetch!({ request: { url, method: init.method ?? 'GET', mode: init.mode ?? 'cors', destination: init.destination ?? 'script' }, respondWith: (p: Promise<Response>) => { responded = p; } });
    if (responded) await responded;
    return { intercepted: !!responded, store, fetched };
  };
  return { listeners, store, fetched, fetchOf };
}

const O = 'https://shop.example.org';
let sw: ReturnType<typeof load>;
beforeEach(() => { sw = load(); });

describe('service worker caching rules', () => {
  it('caches hashed build assets and icons, and serves them from the cache the second time', async () => {
    await sw.fetchOf(`${O}/assets/index-AbC123.js`);
    expect(sw.fetched).toHaveLength(1);
    await sw.fetchOf(`${O}/assets/index-AbC123.js`);
    expect(sw.fetched).toHaveLength(1); // second hit came from the cache
    await sw.fetchOf(`${O}/icons/icon-192.png`);
    expect([...sw.store.get('gl-static-v1')!.keys()].sort()).toEqual([`${O}/assets/index-AbC123.js`, `${O}/icons/icon-192.png`]);
  });

  it('never touches the API, the admin, uploads, generated SEO files or page navigations', async () => {
    const never = [
      `${O}/api/menu/items`, `${O}/api/admin/orders`, `${O}/api/cart/quote`, `${O}/api/auth/me`, `${O}/uploads/abc.webp`, `${O}/sitemap.xml`, `${O}/robots.txt`, `${O}/manifest.webmanifest`,
      `${O}/menu`, `${O}/admin`, `${O}/admin/orders`, `${O}/index.html`, `${O}/sw.js`,
    ];
    for (const u of never) expect((await sw.fetchOf(u)).intercepted, u).toBe(false);
    expect((await sw.fetchOf(`${O}/admin`, { mode: 'navigate', destination: 'document' })).intercepted).toBe(false);
    expect(sw.store.size).toBe(0);
  });

  it('ignores writes, cross-origin requests and URLs with a query string (even under /assets/)', async () => {
    expect((await sw.fetchOf(`${O}/assets/a.js`, { method: 'POST' })).intercepted).toBe(false);
    expect((await sw.fetchOf('https://cdn.other.test/assets/a.js')).intercepted).toBe(false);
    expect((await sw.fetchOf(`${O}/assets/a.js?v=2`)).intercepted).toBe(false);
  });

  it('does not store failed, partial or opaque responses', async () => {
    for (const make of [() => res(404, 'basic'), () => res(206, 'basic'), () => res(200, 'opaque')]) {
      const s2 = load(make);
      await s2.fetchOf(`${O}/assets/missing-AbC.js`);
      await new Promise((r) => setTimeout(r, 10));
      expect([...(s2.store.get('gl-static-v1')?.keys() ?? [])]).toEqual([]);
    }
  });

  it('activation removes older cache versions only', async () => {
    const s = load();
    s.store.set('gl-static-v0', new Map());
    s.store.set('something-else', new Map());
    let done: Promise<unknown> | undefined;
    s.listeners.activate!({ waitUntil: (p: Promise<unknown>) => { done = p; } });
    await done;
    expect([...s.store.keys()]).toEqual(['something-else']);
  });
});
