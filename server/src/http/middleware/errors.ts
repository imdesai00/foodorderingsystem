import type { ErrorRequestHandler, RequestHandler } from 'express';
import { Error as MongooseError } from 'mongoose';
import multer from 'multer';
import { ERROR_CODES } from '@gl/shared';
import { ApiError } from '../../lib/ApiError.js';
import { logger } from '../../lib/logger.js';
import type { AppContext } from '../../context.js';

export const notFoundHandler: RequestHandler = (_req, _res, next) => next(ApiError.of('NOT_FOUND', 'Route not found'));

export const errorHandler = (ctx: AppContext): ErrorRequestHandler => (err, req, res, _next) => {
  let e: ApiError;
  const anyErr = err as { type?: string; code?: unknown; status?: number; statusCode?: number };

  if (err instanceof ApiError) e = err;
  else if (err instanceof multer.MulterError) e = err.code === 'LIMIT_FILE_SIZE' ? ApiError.of('UPLOAD_TOO_LARGE', 'File is larger than 5 MB') : ApiError.of('UPLOAD_INVALID', 'Upload was not accepted');
  else if (anyErr.type === 'entity.too.large') e = ApiError.of('PAYLOAD_TOO_LARGE', 'Request body is too large');
  else if (anyErr.type === 'entity.parse.failed' || anyErr.type === 'encoding.unsupported' || anyErr.type === 'charset.unsupported') e = ApiError.of('BAD_REQUEST', 'Malformed request body');
  else if (err instanceof MongooseError.ValidationError) e = ApiError.of('VALIDATION_ERROR', 'Validation failed', Object.entries(err.errors).map(([path, v]) => ({ path: path.split('.'), message: v.message })));
  else if (err instanceof MongooseError.CastError) e = ApiError.of('VALIDATION_ERROR', 'Invalid value', [{ path: [err.path], message: 'Invalid value' }]);
  else if (anyErr.code === 11000) e = ApiError.of('CONFLICT', 'That value is already in use');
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
