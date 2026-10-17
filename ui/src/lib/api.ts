import { CSRF_HEADER, ERROR_CODES, type ErrorCode } from '@gl/shared';
import { ApiHttpError } from './errors';

export const API_URL = ((import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:4000').replace(/\/$/, '');

/** Media from the local storage driver is API-relative (/uploads/...); S3 URLs are already absolute. */
export const assetUrl = (url: string): string => (/^https?:\/\//.test(url) || url.startsWith('data:') ? url : `${API_URL}${url}`);

let csrfToken: string | undefined;
let csrfInflight: Promise<string> | undefined;

async function fetchCsrf(): Promise<string> {
  csrfInflight ??= (async () => {
    try {
      const res = await fetch(`${API_URL}/api/auth/csrf`, { credentials: 'include' });
      const body = (await res.json()) as { data: { csrfToken: string } };
      csrfToken = body.data.csrfToken;
      return csrfToken;
    } finally {
      csrfInflight = undefined;
    }
  })();
  return csrfInflight;
}
export const resetCsrf = (): void => { csrfToken = undefined; };

type Query = Record<string, string | number | boolean | undefined | null>;
export interface RequestOptions {
  query?: Query;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

function toUrl(path: string, query?: Query): string {
  // An empty VITE_API_URL means "same origin" (UI and API behind one host, e.g. the nginx setup in docker-compose.yml).
  const u = new URL(path.startsWith('http') ? path : `${API_URL}${path}`, typeof window === 'undefined' ? 'http://localhost' : window.location.origin);
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, String(v));
  return u.toString();
}

async function send(method: string, path: string, opts: RequestOptions, retried: boolean): Promise<unknown> {
  const write = method !== 'GET';
  const headers: Record<string, string> = { Accept: 'application/json', ...opts.headers };
  if (write) headers[CSRF_HEADER] = csrfToken ?? (await fetchCsrf());
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';

  let res: Response;
  try {
    res = await fetch(toUrl(path, opts.query), { method, credentials: 'include', headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body), signal: opts.signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiHttpError(0, 'NETWORK');
  }

  let payload: { success?: boolean; data?: unknown; code?: string; message?: string; details?: unknown } | undefined;
  try { payload = (await res.json()) as typeof payload; } catch { /* non-JSON body */ }

  if (res.ok && payload?.success) return payload.data;

  const code = (payload?.code && payload.code in ERROR_CODES ? payload.code : 'UNKNOWN') as ErrorCode | 'UNKNOWN';
  // A stale CSRF cookie/token pair is recoverable exactly once.
  if (code === 'CSRF_INVALID' && write && !retried) {
    resetCsrf();
    return send(method, path, opts, true);
  }
  throw new ApiHttpError(res.status, code, payload?.details, payload?.message);
}

export const api = {
  get: <T>(path: string, opts: RequestOptions = {}) => send('GET', path, opts, false) as Promise<T>,
  post: <T>(path: string, body?: unknown, opts: RequestOptions = {}) => send('POST', path, { ...opts, body }, false) as Promise<T>,
  patch: <T>(path: string, body?: unknown, opts: RequestOptions = {}) => send('PATCH', path, { ...opts, body }, false) as Promise<T>,
  put: <T>(path: string, body?: unknown, opts: RequestOptions = {}) => send('PUT', path, { ...opts, body }, false) as Promise<T>,
  delete: <T>(path: string, opts: RequestOptions = {}) => send('DELETE', path, opts, false) as Promise<T>,
};
