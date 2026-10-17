import { randomBytes } from 'node:crypto';
import type { RequestHandler, Response } from 'express';
import { CSRF_COOKIE, CSRF_HEADER } from '@gl/shared';
import { ApiError } from '../../lib/ApiError.js';
import { hmac, safeEqual } from '../../lib/crypto.js';
import type { AppContext } from '../../context.js';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Signed double-submit token: `<nonce>.<hmac(secret, nonce)>`. A cookie planted by a sibling subdomain cannot forge the signature. */
const mint = (ctx: AppContext): string => {
  const nonce = randomBytes(24).toString('base64url');
  return `${nonce}.${hmac(ctx.config.jwtSecret, `csrf:${nonce}`)}`;
};
const valid = (ctx: AppContext, token: unknown): token is string => {
  if (typeof token !== 'string') return false;
  const [nonce, sig] = token.split('.');
  return !!nonce && !!sig && safeEqual(sig, hmac(ctx.config.jwtSecret, `csrf:${nonce}`));
};

export function issueCsrf(ctx: AppContext, existing: unknown, res: Response): string {
  const token = valid(ctx, existing) ? existing : mint(ctx);
  res.cookie(CSRF_COOKIE, token, { httpOnly: false, secure: ctx.config.isProduction, sameSite: 'lax', domain: ctx.config.cookieDomain, maxAge: 7 * 24 * 3600 * 1000, path: '/' });
  return token;
}

export const csrfProtection = (ctx: AppContext): RequestHandler => (req, _res, next) => {
  if (SAFE.has(req.method)) return next();
  // Browsers always send Origin on unsafe cross- and same-origin requests, so a missing one is not a browser and gets no benefit of the doubt.
  const origin = req.get('origin');
  if (origin !== ctx.config.frontendUrl) return next(ApiError.of('CSRF_INVALID', origin === undefined ? 'Origin header is required' : 'Origin not allowed'));
  const header = req.get(CSRF_HEADER);
  const cookie = req.cookies?.[CSRF_COOKIE] as unknown;
  if (!header || typeof cookie !== 'string' || !safeEqual(header, cookie) || !valid(ctx, header)) return next(ApiError.of('CSRF_INVALID', 'Missing or invalid CSRF token'));
  next();
};
