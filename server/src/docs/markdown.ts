import { ENDPOINTS, ERROR_CODES, RL, buildOpenApi, effectiveErrors, oasPath, opId, type Endpoint } from '@gl/shared';

type Json = Record<string, unknown>;
const doc = () => buildOpenApi() as { components: { schemas: Record<string, Json> } };
const comp = (name: string): Json => doc().components.schemas[name] ?? {};
const refName = (r: unknown): string | undefined => (typeof r === 'string' ? r.split('/').pop() : undefined);

function typeOf(s: Json, depth = 0): string {
  if (typeof s.$ref === 'string') return `[${refName(s.$ref)}]`;
  if (Array.isArray(s.enum)) return s.enum.map((v) => `\`${String(v)}\``).join(' \\| ');
  if ('const' in s) return `\`${String(s.const)}\``;
  const union = (s.anyOf ?? s.oneOf) as Json[] | undefined;
  if (union) return union.map((u) => typeOf(u, depth)).join(' \\| ');
  if (s.type === 'array') {
    const inner = typeOf((s.items as Json) ?? {}, depth);
    const bits = [s.minItems !== undefined || s.maxItems !== undefined ? `items ${s.minItems ?? 0}..${s.maxItems ?? ''}` : ''].filter(Boolean);
    return `${inner.includes(' ') && !inner.startsWith('{') ? `(${inner})` : inner}[]${bits.length ? ` (${bits.join(', ')})` : ''}`;
  }
  if (s.type === 'object' && s.properties && depth < 3) {
    const req = new Set((s.required as string[] | undefined) ?? []);
    return `{ ${Object.entries(s.properties as Record<string, Json>).map(([k, v]) => `${k}${req.has(k) ? '' : '?'}: ${typeOf(v, depth + 1)}`).join('; ')} }`;
  }
  const t = Array.isArray(s.type) ? s.type.join('\\|') : (s.type as string | undefined) ?? 'any';
  const bits: string[] = [];
  if (s.format) bits.push(String(s.format));
  if (s.minLength !== undefined || s.maxLength !== undefined) bits.push(`len ${s.minLength ?? 0}..${s.maxLength ?? ''}`);
  if (s.minimum !== undefined || s.maximum !== undefined) bits.push(`${s.minimum ?? ''}..${s.maximum ?? ''}`);
  if (s.default !== undefined) bits.push(`default ${JSON.stringify(s.default)}`);
  return bits.length ? `${t} (${bits.join(', ')})` : t;
}

function fields(schemaName: string): string[] {
  const s = comp(schemaName);
  const props = (s.properties ?? {}) as Record<string, Json>;
  const req = new Set((s.required as string[] | undefined) ?? []);
  if (Object.keys(props).length === 0) return [`_${typeOf(s)}_`];
  return Object.entries(props).map(([k, v]) => `\`${k}${req.has(k) ? '' : '?'}\`: ${typeOf(v)}`);
}

export const AUTH_LABEL: Record<Endpoint['auth'], string> = {
  public: 'Public', optional: 'Optional session', user: 'Signed in', verified: 'Signed in + verified email', staff: 'Staff or Admin', admin: 'Admin only', setup: 'SETUP_TOKEN',
};

export function generateApiMarkdown(): string {
  const o = buildOpenApi() as { paths: Record<string, Record<string, Json>> };
  const tags: string[] = [];
  for (const e of ENDPOINTS) if (!tags.includes(e.tag)) tags.push(e.tag);
  const out: string[] = [];
  const push = (...l: string[]) => out.push(...l);

  push(
    '# Gathered Ladle: API contract', '',
    '> **Generated** from `shared/src/api/` by `npm run docs:api`. Do not edit by hand; a test fails if this file is stale.',
    '> Machine-readable: [`docs/openapi.json`](./openapi.json) (OpenAPI 3.1), served live at `/api/docs` (Swagger UI) and `/api/docs.json`.', '',
    `${ENDPOINTS.length} endpoints. Every request schema below is the same Zod object the server validates with in Phase 3 and the UI validates with in Phase 4.`, '',
    '## Conventions', '',
    '- **Success** `{ "success": true, "data": ..., "message"?: string }`. **Error** `{ "success": false, "code", "message", "details"?, "statusCode" }`. `ApiError(status, message, code, details)` on the server.',
    '- **Money** is always integer minor units (`...Cents`) next to a `currency` field; the UI formats with `Intl.NumberFormat`. **Rates** are integer basis points. **Dates** are ISO 8601; business calendar dates are `YYYY-MM-DD` in the business timezone.',
    '- **Lists**: `?page=&limit=` (limit max 100), `q`, `sort`; response `{ items, page, limit, total, totalPages }`.',
    '- **Session**: httpOnly cookie `gl_session` (Secure in production, SameSite=Lax). Payload `{sub, tokenVersion}`; role and isActive are re-read from the database on every request. The token is never in the body in production.',
    '- **CSRF**: every non-GET needs header `X-CSRF-Token` equal to the readable `gl_csrf` cookie (double submit), and `Origin` must equal `FRONTEND_URL`. Call `GET /api/auth/csrf` first to obtain the cookie.',
    '- **Query strings** are parsed by Zod into `req.validated.query`; controllers never read `req.query`. Query booleans are the strings `true`/`false`.',
    '- **Route order**: `/reorder`, `/export.csv` and other static segments are declared before `/:id` siblings (a test enforces it).', '',
    '### Auth levels', '',
    '| Level | Meaning |', '|---|---|',
    ...Object.entries(AUTH_LABEL).map(([k, v]) => `| \`${k}\` | ${v} |`),
    '',
    '`optional` = works anonymously, uses the session if present. `verified` = customer must have `emailVerified` (staff/admin are exempt). Staff may call every `staff` route; `admin` routes are admin-only. Roles are checked from the database, never from the token.', '',
    '### Rate limits', '',
    'Limits marked *proposed* are not in the original spec and are for review.', '',
    '| Name | Limit |', '|---|---|',
    ...Object.entries(RL).map(([k, v]) => `| ${k}${['global', 'login', 'agent'].includes(k) ? '' : ' *(proposed)*'} | ${v} |`),
    '',
    '### Error codes', '',
    '| Code | HTTP | Meaning |', '|---|---|---|',
    ...Object.entries(ERROR_CODES).map(([c, v]) => `| \`${c}\` | ${v.status} | ${v.description} |`),
    '',
    '`details` for `VALIDATION_ERROR` is `[{ path: string[], message: string }]`. The UI maps `code` to friendly copy and never renders `message`.', '',
    '---', '',
  );

  const toc = tags.map((t) => `- [${t}](#${t.toLowerCase().replace(/[^a-z0-9 -]/g, '').replace(/ /g, '-')})`);
  push('## Endpoints', '', ...toc, '');

  for (const tag of tags) {
    push(`## ${tag}`, '');
    for (const e of ENDPOINTS.filter((x) => x.tag === tag)) {
      const op = o.paths[oasPath(e.path)]![e.method] as Json;
      const params = (op.parameters as Json[] | undefined) ?? [];
      push(`### \`${e.method.toUpperCase()} ${e.path}\``, '', `**${e.summary}**`, '');
      if (e.description) push(e.description, '');
      push(`- **Auth:** ${AUTH_LABEL[e.auth]}${e.method !== 'get' ? ' + CSRF' : ''}`, `- **Rate limit:** ${e.rateLimit}`, `- **operationId:** \`${opId(e)}\``);
      for (const [label, where] of [['Path params', 'path'], ['Query', 'query'], ['Headers', 'header']] as const) {
        const ps = params.filter((p) => p.in === where);
        if (ps.length) push(`- **${label}:** ${ps.map((p) => `\`${String(p.name)}${p.required ? '' : '?'}\`: ${typeOf(p.schema as Json)}`).join('; ')}`);
      }
      const bodyContent = (op.requestBody as Json | undefined)?.content as Record<string, Json> | undefined;
      if (bodyContent) {
        const [ct, v] = Object.entries(bodyContent)[0]!;
        const name = refName((v.schema as Json).$ref)!;
        push(`- **Body** (${ct}) [\`${name}\`]:`, ...fields(name).map((f) => `  - ${f}`));
      }
      const respKey = String(e.status ?? 200);
      const rs = (op.responses as Record<string, Json>)[respKey];
      if (e.response) {
        const data = ((((rs?.content as Json)['application/json'] as Json).schema as Json).properties as Json).data as Json;
        const name = refName(data.$ref)!;
        push(`- **Response ${respKey}** \`data\` [\`${name}\`]:`, ...fields(name).map((f) => `  - ${f}`));
      } else push(`- **Response ${respKey}:** ${Object.keys((rs?.content as Json) ?? {})[0] ?? 'empty'}`);
      if (e.replay200) push('- **Response 200:** idempotent replay of the original 201 (header `Idempotency-Replayed: true`)');
      push(`- **Errors:** ${effectiveErrors(e).map((c) => `\`${c}\``).join(', ')}`, '');
    }
  }

  push(
    '---', '',
    '## Additions to the original spec (flagged, not silently invented)', '',
    '| Endpoint / field | Why |', '|---|---|',
    '| `GET /api/auth/csrf` | Double-submit CSRF needs a way to obtain the cookie before the first POST (login, setup, guest checkout). |',
    '| `GET /api/admin/onboarding` | The dashboard checklist needs counts no other endpoint exposes. |',
    '| `GET /sitemap.xml` | Phase 6 requires a sitemap from live menu/services data. `robots.txt` and the manifest are static files served by the UI. |',
    '| `GET /uploads/:key` | Serves files for the local storage driver. |',
    '| `PublicSettings.features.aiAssistant` | The UI must hide the assistant when AI is disabled without probing the chat endpoint. |',
    '| `AdminCreateOrderBody.skipAvailabilityChecks`, `initialStatus`, `sendEmail` | Phone and walk-in orders legitimately fall inside the lead time or while the shop is "closed". Audited. |',
    '| `Idempotency-Replayed` response header, replay 200 | Lets the client distinguish a replay from a new order. |',
    '| Proposed rate limits (see table) | The original spec only fixed login, agent and the global limit. |', '',
    '## Design decisions that need your eyes', '',
    '1. **Guest token on idempotent replay.** If the first response is lost, a retry must still give the customer their tracking link. A random token stored only as a hash makes that impossible, so the guest token is `HMAC-SHA256(JWT_SECRET, orderId)`: re-derivable on replay, only its hash is stored, and rotating `JWT_SECRET` invalidates all guest links.',
    '2. **Staff cannot mark a dish unavailable.** The spec marks all of Menu `[admin]`, but "we ran out of X" is a mid-service staff task. Recommendation: allow `staff` on `PATCH /api/admin/menu/:id/availability` only. Implemented as `admin` until you decide.',
    '3. **Staff creating phone orders** needs the menu and slots: they use the public `GET /api/menu/items`, `GET /api/fulfillment/slots` and `POST /api/cart/quote`, which is why no staff-level menu read exists.',
    '4. **Swagger UI in production** is served at `/api/docs` as the spec says. It exposes only the public contract, but needs a CSP relaxation on that one path. Say so if you would rather disable it in production.',
    '5. **Order ownership by email.** A guest who later registers with the same email does not automatically see past guest orders (they remain reachable through their tracking links). Linking by verified email is a possible follow-up.', '',
  );
  return out.join('\n');
}
