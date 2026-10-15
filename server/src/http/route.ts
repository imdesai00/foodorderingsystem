/* eslint-disable @typescript-eslint/no-explicit-any -- validated inputs are typed by the endpoint's Zod schema at the call site */
import type { Request, RequestHandler, Response, Router } from 'express';
import { ENDPOINTS, csrfRequired, type Endpoint } from '@gl/shared';
import type { UserDoc } from '../models/index.js';
import { logger } from '../lib/logger.js';
import type { AppContext } from '../context.js';
import { recordAudit, type AuditEntry } from '../services/audit.js';
import { guardsFor } from './middleware/auth.js';
import { csrfProtection } from './middleware/csrf.js';
import type { Limiters } from './middleware/rateLimit.js';
import { singleImage } from './middleware/upload.js';
import { validateFor } from './middleware/validate.js';

/** Returned by a handler that has already written the response itself (CSV stream, XML, image bytes, cookies+redirect). */
export const SENT = Symbol('response-sent');
/** Lets a handler override the status or headers of the standard JSON envelope. */
export class Reply {
  constructor(readonly data: unknown, readonly status?: number, readonly headers: Record<string, string> = {}) {}
}

export interface HandlerArgs {
  req: Request;
  res: Response;
  ctx: AppContext;
  user: UserDoc | undefined;
  params: any;
  query: any;
  body: any;
  headers: any;
  audit(entry: AuditEntry): Promise<void>;
}
export type Handler = (args: HandlerArgs) => Promise<unknown>;

/** Admin mutations that are not business changes and so write no audit row. */
const AUDIT_EXEMPT = new Set(['admin.notificationsSeen']);
const isAdminMutation = (e: Endpoint): boolean => e.path.startsWith('/api/admin/') && e.method !== 'get' && !AUDIT_EXEMPT.has(e.id);

export class Handlers {
  private readonly map = new Map<string, Handler>();
  add(id: string, handler: Handler): void {
    if (!ENDPOINTS.some((e) => e.id === id)) throw new Error(`Handler registered for unknown endpoint "${id}"`);
    if (this.map.has(id)) throw new Error(`Endpoint "${id}" has two handlers`);
    this.map.set(id, handler);
  }

  /** Mounts handlers in registry order, so static segments (/reorder, /export.csv) always precede their /:id siblings. */
  mount(router: Router, ctx: AppContext, limiters: Limiters): void {
    const missing = ENDPOINTS.filter((e) => !this.map.has(e.id)).map((e) => e.id);
    if (missing.length) throw new Error(`No handler for: ${missing.join(', ')}`);
    for (const e of ENDPOINTS) {
      const chain: RequestHandler[] = [...limiters.forEndpoint(e.rateLimit)];
      if (csrfRequired(e)) chain.push(csrfProtection(ctx));
      chain.push(...guardsFor(ctx, e.auth));
      if (e.bodyType === 'multipart') chain.push(singleImage);
      chain.push(validateFor(e), wrap(ctx, e, this.map.get(e.id)!));
      router[e.method](e.path, ...chain);
    }
  }
}

function wrap(ctx: AppContext, e: Endpoint, handler: Handler): RequestHandler {
  return async (req, res, next) => {
    try {
      const v = req.validated;
      const out = await handler({ req, res, ctx, user: req.user, params: v.params, query: v.query, body: v.body, headers: v.headers, audit: async (entry) => { await recordAudit(req, entry); req.auditWritten = true; } });
      if (out === SENT) return;
      if (isAdminMutation(e) && !req.auditWritten) {
        const msg = `Admin mutation ${e.id} wrote no audit log entry`;
        if (ctx.config.isProduction) logger.error(msg); else throw new Error(msg);
      }
      const reply = out instanceof Reply ? out : new Reply(out);
      if (ctx.config.isTest && e.response) {
        const r = e.response.safeParse(reply.data);
        if (!r.success) throw new Error(`Response of ${e.id} violates its schema: ${JSON.stringify(r.error.issues.slice(0, 5))}`);
      }
      for (const [k, val] of Object.entries(reply.headers)) res.setHeader(k, val);
      res.status(reply.status ?? e.status ?? 200).json({ success: true, data: reply.data });
    } catch (err) {
      next(err);
    }
  };
}
