import type { RequestHandler } from 'express';
import type { z } from 'zod';
import type { Endpoint } from '@gl/shared';
import { ApiError } from '../../lib/ApiError.js';

function parse(schema: z.ZodType | undefined, data: unknown, where: string): Record<string, unknown> {
  if (!schema) return {};
  const r = schema.safeParse(data ?? {});
  if (r.success) return r.data as Record<string, unknown>;
  if (where === 'headers' && r.error.issues.some((i) => i.path[0] === 'idempotency-key')) {
    throw ApiError.of('IDEMPOTENCY_KEY_REQUIRED', 'An Idempotency-Key header (8-128 letters, digits, - or _) is required');
  }
  throw ApiError.of('VALIDATION_ERROR', `Invalid ${where}`, r.error.issues.map((i) => ({ path: i.path.map(String), message: i.message })));
}

/** Parses params/query/headers/body with the endpoint's shared Zod schemas into req.validated. Controllers never read raw input. */
export const validateFor = (e: Endpoint): RequestHandler => (req, _res, next) => {
  try {
    const body = e.bodyType === 'multipart' ? { ...(req.body as object), file: req.file ? 'binary' : undefined } : req.body;
    req.validated = {
      params: parse(e.params, req.params, 'path'),
      query: parse(e.query, req.query, 'query'),
      headers: parse(e.headers, req.headers, 'headers'),
      body: parse(e.body, body, 'body'),
    };
    next();
  } catch (err) { next(err); }
};
