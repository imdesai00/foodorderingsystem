import type { ErrorRequestHandler, RequestHandler } from 'express';
import multer from 'multer';
import { ERROR_CODES } from '@gl/shared';
import { ApiError } from '../../lib/ApiError.js';
import { logger } from '../../lib/logger.js';
import type { AppContext } from '../../context.js';

/** Drizzle wraps driver errors in DrizzleQueryError (`cause` = the pg DatabaseError); plain pg errors carry the code themselves. */
const pgError = (err: unknown): { code?: string; constraint?: string; detail?: string } => {
  const cause = (err as { cause?: unknown } | null)?.cause;
  return (cause && typeof cause === 'object' ? cause : err) as { code?: string; constraint?: string; detail?: string };
};
const pgCode = (err: unknown): string | undefined => {
  const c = pgError(err).code;
  return typeof c === 'string' && /^[0-9A-Z]{5}$/.test(c) ? c : undefined;
};

/**
 * Last line of defence for database errors the services did not translate themselves. Services that know the business meaning
 * (a duplicate slug, media still in use) catch these first and throw a specific ApiError.
 */
function fromPostgres(code: string, err: { constraint?: string }): ApiError {
  switch (code) {
    case '23505': return ApiError.of('CONFLICT', 'That value is already in use');
    case '23503': return ApiError.of('CONFLICT', 'This item is still in use or refers to something that does not exist');
    case '23502': case '23514': case '22001': case '22003': case '22007': case '22008': case '22P02': case '23P01':
      return ApiError.of('VALIDATION_ERROR', 'Validation failed', err.constraint ? [{ path: [], message: `Rejected by the database (${err.constraint})` }] : undefined);
    case '40001': case '40P01': return ApiError.of('SERVICE_UNAVAILABLE', 'The server was busy, please try again');
    case '57014': return ApiError.of('SERVICE_UNAVAILABLE', 'The request took too long, please try again');
    default: return ApiError.of('INTERNAL_ERROR', 'Something went wrong');
  }
}

export const notFoundHandler: RequestHandler = (_req, _res, next) => next(ApiError.of('NOT_FOUND', 'Route not found'));

export const errorHandler = (ctx: AppContext): ErrorRequestHandler => (err, req, res, _next) => {
  let e: ApiError;
  const anyErr = err as { type?: string; code?: unknown; status?: number; statusCode?: number };

  if (err instanceof ApiError) e = err;
  else if (err instanceof multer.MulterError) e = err.code === 'LIMIT_FILE_SIZE' ? ApiError.of('UPLOAD_TOO_LARGE', 'File is larger than 5 MB') : ApiError.of('UPLOAD_INVALID', 'Upload was not accepted');
  else if (anyErr.type === 'entity.too.large') e = ApiError.of('PAYLOAD_TOO_LARGE', 'Request body is too large');
  else if (anyErr.type === 'entity.parse.failed' || anyErr.type === 'encoding.unsupported' || anyErr.type === 'charset.unsupported') e = ApiError.of('BAD_REQUEST', 'Malformed request body');
  else if (pgCode(err)) e = fromPostgres(pgCode(err)!, pgError(err));
  else {
    e = ApiError.of('INTERNAL_ERROR', 'Something went wrong');
    logger.error('unhandled error', { requestId: req.requestId, path: req.path, error: err instanceof Error ? (ctx.config.isProduction ? err.message : err.stack) : String(err) });
  }

  if (e.status >= 500 && e.code !== 'INTERNAL_ERROR') logger.error('server error', { requestId: req.requestId, code: e.code });
  if (res.headersSent) return res.end();
  // 5xx details can leak internals; only 4xx carry details in production.
  const details = e.status >= 500 && ctx.config.isProduction ? undefined : e.details;
  res.status(ERROR_CODES[e.code].status).json({ success: false, code: e.code, message: e.message, ...(details !== undefined ? { details } : {}), statusCode: ERROR_CODES[e.code].status });
};
