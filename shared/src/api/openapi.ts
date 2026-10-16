import { z } from 'zod';
import { apiRegistry } from './registry.js';
import { ERROR_CODES, type ErrorCode } from './errors.js';
import { ENDPOINTS, csrfRequired, type Endpoint } from './endpoints.js';
import { CSRF_HEADER, SESSION_COOKIE } from './constants.js';

type Json = Record<string, unknown>;


export const opId = (e: Endpoint): string => e.id.replace(/\./g, '_');
export const oasPath = (p: string): string => p.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
export const pathParamNames = (p: string): string[] => [...p.matchAll(/:([A-Za-z0-9_]+)/g)].map((m) => m[1]!);

/** Errors the framework/middleware can produce for this endpoint, plus those listed on it. */
export function effectiveErrors(e: Endpoint): ErrorCode[] {
  const out = new Set<ErrorCode>(e.errors ?? []);
  if (e.params || e.query || e.body || e.headers) out.add('VALIDATION_ERROR');
  if (e.auth === 'user' || e.auth === 'verified' || e.auth === 'staff' || e.auth === 'admin') out.add('AUTH_REQUIRED');
  if (e.auth === 'staff' || e.auth === 'admin' || e.auth === 'verified') out.add('FORBIDDEN');
  if (e.auth === 'verified') out.add('EMAIL_NOT_VERIFIED');
  if (csrfRequired(e)) out.add('CSRF_INVALID');
  if (!e.rateLimit.startsWith('Exempt')) out.add('RATE_LIMITED');
  out.add('INTERNAL_ERROR');
  return [...out].sort((a, b) => ERROR_CODES[a].status - ERROR_CODES[b].status || a.localeCompare(b));
}

const KINDS = ['params', 'query', 'headers', 'body'] as const;

/** Registers every anonymous endpoint schema under a generated id so it becomes a component. Idempotent. */
function ensureRegistered(): void {
  for (const e of ENDPOINTS) {
    for (const k of KINDS) {
      const s = e[k];
      if (s && !apiRegistry.has(s)) apiRegistry.add(s, { id: `${opId(e)}_${k[0]!.toUpperCase()}${k.slice(1)}` });
    }
    if (e.response && !apiRegistry.has(e.response)) apiRegistry.add(e.response, { id: `${opId(e)}_Data` });
  }
}

const SAFE = 9007199254740991;
function clean(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(clean);
  if (node && typeof node === 'object') {
    const o = { ...(node as Json) };
    delete o.$schema;
    delete o.$id;
    if (o.format === 'email' || o.format === 'date-time' || o.format === 'date') delete o.pattern;
    if (o.minimum === -SAFE) delete o.minimum;
    if (o.maximum === SAFE) delete o.maximum;
    for (const k of Object.keys(o)) o[k] = clean(o[k]);
    return o;
  }
  return node;
}

const idOf = (s: z.ZodType): string => apiRegistry.get(s)!.id;
const ref = (id: string): Json => ({ $ref: `#/components/schemas/${id}` });

function convert(io: 'input' | 'output'): Record<string, Json> {
  const out = z.toJSONSchema(apiRegistry, {
    target: 'draft-2020-12', io, unrepresentable: 'any', reused: 'inline', uri: (id: string) => `#/components/schemas/${id}`,
  }) as unknown as { schemas: Record<string, Json> };
  return out.schemas;
}

function parameters(e: Endpoint, schemas: Record<string, Json>): Json[] {
  const params: Json[] = [];
  const add = (s: z.ZodType | undefined, where: 'path' | 'query' | 'header') => {
    if (!s) return;
    const sch = schemas[idOf(s)] as { properties?: Record<string, Json>; required?: string[] };
    for (const [name, prop] of Object.entries(sch.properties ?? {})) {
      const { description, ...rest } = prop as Json;
      params.push({
        name: where === 'header' ? name.replace(/(^|-)([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase()) : name,
        in: where, required: where === 'path' || (sch.required ?? []).includes(name), ...(description ? { description } : {}), schema: rest,
      });
    }
  };
  add(e.params, 'path');
  add(e.query, 'query');
  add(e.headers, 'header');
  return params;
}

function security(e: Endpoint): Json[] {
  const csrf = csrfRequired(e);
  const withCsrf = (o: Json): Json => (csrf ? { ...o, csrfToken: [] } : o);
  switch (e.auth) {
    case 'user': case 'verified': case 'staff': case 'admin': return [withCsrf({ cookieAuth: [] })];
    case 'optional': return csrf ? [withCsrf({}), withCsrf({ cookieAuth: [] })] : [{}, { cookieAuth: [] }];
    default: return csrf ? [withCsrf({})] : [];
  }
}

function responses(e: Endpoint): Json {
  const out: Record<string, Json> = {};
  const status = String(e.status ?? 200);
  if (e.responseKind === 'csv') out[status] = { description: 'CSV stream', content: { 'text/csv': { schema: { type: 'string' } } } };
  else if (e.responseKind === 'xml') out[status] = { description: 'XML', content: { 'application/xml': { schema: { type: 'string' } } } };
  else if (e.responseKind === 'text') out[status] = { description: 'Plain text', content: { 'text/plain': { schema: { type: 'string' } } } };
  else if (e.responseKind === 'manifest') out[status] = { description: 'Web app manifest', content: { 'application/manifest+json': { schema: { type: 'object' } } } };
  else if (e.responseKind === 'image') out[status] = { description: 'Image bytes', content: { 'image/*': { schema: { type: 'string', format: 'binary' } } } };
  else if (e.response) {
    out[status] = {
      description: e.status === 201 ? 'Created' : 'OK',
      content: { 'application/json': { schema: { type: 'object', required: ['success', 'data'], properties: { success: { const: true }, data: ref(idOf(e.response)), message: { type: 'string' } } } } },
    };
  }
  if (e.replay200 && out['200'] === undefined && out[status]) out['200'] = { ...out[status], description: 'Idempotent replay: the original result, header `Idempotency-Replayed: true`' };
  const byStatus = new Map<number, ErrorCode[]>();
  for (const c of effectiveErrors(e)) byStatus.set(ERROR_CODES[c].status, [...(byStatus.get(ERROR_CODES[c].status) ?? []), c]);
  for (const [st, codes] of byStatus) {
    out[String(st)] = {
      description: codes.map((c) => `\`${c}\`: ${ERROR_CODES[c].description}`).join('\n\n'),
      content: { 'application/json': { schema: ref('Error'), example: { success: false, code: codes[0], message: 'Human-readable, safe to log, not shown to end users', statusCode: st } } },
    };
  }
  return out;
}

let cached: Json | undefined;

export function buildOpenApi(): Json {
  if (cached) return cached;
  ensureRegistered();
  const input = convert('input');
  const output = convert('output');
  const requestIds = new Set<string>();
  for (const e of ENDPOINTS) for (const k of KINDS) if (e[k]) requestIds.add(idOf(e[k]!));
  const schemas: Record<string, unknown> = {};
  for (const id of Object.keys(output)) schemas[id] = clean(requestIds.has(id) ? input[id] : output[id]);
  const inputClean = Object.fromEntries(Object.entries(input).map(([k, v]) => [k, clean(v)])) as Record<string, Json>;

  const paths: Record<string, Json> = {};
  const tags: string[] = [];
  for (const e of ENDPOINTS) {
    if (!tags.includes(e.tag)) tags.push(e.tag);
    const op: Json = {
      operationId: opId(e), tags: [e.tag], summary: e.summary, ...(e.description ? { description: e.description } : {}),
      'x-auth-level': e.auth, 'x-rate-limit': e.rateLimit, security: security(e),
      parameters: parameters(e, inputClean), responses: responses(e),
    };
    if ((op.parameters as Json[]).length === 0) delete op.parameters;
    if (e.body) {
      op.requestBody = { required: true, content: { [e.bodyType === 'multipart' ? 'multipart/form-data' : 'application/json']: { schema: ref(idOf(e.body)) } } };
    }
    (paths[oasPath(e.path)] ??= {})[e.method] = op;
  }

  cached = {
    openapi: '3.1.0',
    info: {
      title: 'Gathered Ladle API', version: '0.1.0',
      description: 'Generated from the Zod schemas in @gl/shared. Success: `{success:true,data}`. Error: `{success:false,code,message,details?,statusCode}`. Money is integer minor units plus `currency`. The session is an httpOnly cookie; every non-GET must send `X-CSRF-Token` (see GET /api/auth/csrf).',
    },
    servers: [{ url: '/' }],
    tags: tags.map((name) => ({ name })),
    paths,
    components: {
      schemas,
      securitySchemes: {
        cookieAuth: { type: 'apiKey', in: 'cookie', name: SESSION_COOKIE, description: 'httpOnly session JWT' },
        csrfToken: { type: 'apiKey', in: 'header', name: CSRF_HEADER, description: 'Must equal the gl_csrf cookie (double submit); Origin must equal FRONTEND_URL' },
      },
    },
  };
  return cached;
}
