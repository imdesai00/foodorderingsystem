import type { RequestHandler } from 'express';
import { SESSION_COOKIE, hasRole, type AuthLevel } from '@gl/shared';
import { ApiError } from '../../lib/ApiError.js';
import type { AppContext } from '../../context.js';
import { userFromToken } from '../../services/auth.js';

/** Attaches req.user when a valid session exists; never fails. */
export const optionalAuth = (ctx: AppContext): RequestHandler => async (req, _res, next) => {
  try {
    const user = await userFromToken(ctx, req.cookies?.[SESSION_COOKIE] as string | undefined);
    if (user) req.user = user;
    next();
  } catch (e) { next(e); }
};

export const requireAuth = (ctx: AppContext): RequestHandler => async (req, _res, next) => {
  try {
    const user = await userFromToken(ctx, req.cookies?.[SESSION_COOKIE] as string | undefined);
    if (!user) throw ApiError.of('AUTH_REQUIRED', 'Please sign in');
    req.user = user;
    next();
  } catch (e) { next(e); }
};

export const requireRole = (min: 'staff' | 'admin'): RequestHandler => (req, _res, next) => {
  if (!req.user || !hasRole(req.user.role, min)) return next(ApiError.of('FORBIDDEN', 'You do not have access to this'));
  next();
};

/** Customers must verify their email before viewing order history; staff and admins are exempt. */
export const requireVerified: RequestHandler = (req, _res, next) => {
  if (req.user && req.user.role === 'customer' && !req.user.emailVerified) return next(ApiError.of('EMAIL_NOT_VERIFIED', 'Please verify your email to view your orders'));
  next();
};

/** The auth middleware chain for an endpoint's declared level. */
export function guardsFor(ctx: AppContext, level: AuthLevel): RequestHandler[] {
  switch (level) {
    case 'public': case 'setup': return [optionalAuth(ctx)];
    case 'optional': return [optionalAuth(ctx)];
    case 'user': return [requireAuth(ctx)];
    case 'verified': return [requireAuth(ctx), requireVerified];
    case 'staff': return [requireAuth(ctx), requireRole('staff')];
    case 'admin': return [requireAuth(ctx), requireRole('admin')];
  }
}
