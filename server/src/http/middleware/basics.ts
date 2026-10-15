import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

const VALID_ID = /^[A-Za-z0-9_-]{8,64}$/;

/** x-request-id on request and response; a sane incoming id is honoured so traces can span a proxy. */
export const requestId: RequestHandler = (req, res, next) => {
  const incoming = req.get('x-request-id');
  req.requestId = incoming && VALID_ID.test(incoming) ? incoming : randomUUID();
  res.setHeader('x-request-id', req.requestId);
  next();
};

const dangerous = (k: string): boolean => k.startsWith('$') || k.includes('.');

/** Strips keys beginning with "$" or containing "." from a value, in place (Express 5: req.query is read-only, so it is Zod-parsed instead). */
export function stripMongoKeys(value: unknown, depth = 0): void {
  if (!value || typeof value !== 'object' || depth > 20) return;
  if (Array.isArray(value)) { for (const v of value) stripMongoKeys(v, depth + 1); return; }
  const obj = value as Record<string, unknown>;
  for (const k of Object.keys(obj)) {
    if (dangerous(k)) delete obj[k];
    else stripMongoKeys(obj[k], depth + 1);
  }
}

export const sanitizeInput: RequestHandler = (req: Request, _res: Response, next: NextFunction) => {
  stripMongoKeys(req.body);
  stripMongoKeys(req.params);
  next();
};
