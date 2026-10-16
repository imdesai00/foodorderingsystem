import type { RequestHandler } from 'express';
import rateLimit, { ipKeyGenerator, type Store } from 'express-rate-limit';
import { slowDown } from 'express-slow-down';
import { RL } from '@gl/shared';
import { ApiError } from '../../lib/ApiError.js';
import { PgRateLimitStore } from './rateLimitStore.js';

type Keyed = 'ip' | 'ipEmail' | 'user';
interface Rule { windowMs: number; limit: number; key: Keyed }
const MIN = 60_000;

export const RULES: Record<keyof typeof RL, Rule> = {
  // Generous on purpose: a kitchen's staff share one IP and the admin panel polls every 30 s. Abuse-sensitive routes have their own tight rules below.
  global: { windowMs: 15 * MIN, limit: 1200, key: 'ip' },
  login: { windowMs: 15 * MIN, limit: 10, key: 'ipEmail' },
  register: { windowMs: 60 * MIN, limit: 10, key: 'ip' },
  forgot: { windowMs: 15 * MIN, limit: 5, key: 'ipEmail' },
  token: { windowMs: 15 * MIN, limit: 10, key: 'ip' },
  setup: { windowMs: 15 * MIN, limit: 5, key: 'ip' },
  orders: { windowMs: 15 * MIN, limit: 20, key: 'ip' },
  track: { windowMs: 15 * MIN, limit: 60, key: 'ip' },
  inquiry: { windowMs: 60 * MIN, limit: 5, key: 'ip' },
  agent: { windowMs: MIN, limit: 20, key: 'ip' },
  upload: { windowMs: 60 * MIN, limit: 60, key: 'user' },
  export: { windowMs: 15 * MIN, limit: 10, key: 'user' },
};

export interface LimiterOptions { enabled: boolean; slowDownDelayMs?: number; /** Where strict limiters keep counters. The global limiter always stays in memory (it is loose and runs on every request). */ store?: 'memory' | 'postgres' }

const emailOf = (req: { body?: unknown }): string => {
  const e = (req.body as { email?: unknown } | undefined)?.email;
  return typeof e === 'string' ? e.trim().toLowerCase().slice(0, 254) : '';
};

function build(rule: Rule, store?: Store): RequestHandler {
  return rateLimit({
    ...(store ? { store, passOnStoreError: true } : {}),
    windowMs: rule.windowMs, limit: rule.limit, standardHeaders: 'draft-7', legacyHeaders: false,
    keyGenerator: (req) => {
      const ip = ipKeyGenerator(req.ip ?? '0.0.0.0');
      if (rule.key === 'ipEmail') return `${ip}|${emailOf(req)}`;
      if (rule.key === 'user') return req.user ? `u:${req.user.id}` : ip;
      return ip;
    },
    // Health probes and uploaded images are exempt: images are public, immutable and cached, and a menu page alone requests dozens of them.
    skip: (req) => req.path === '/health' || req.path === '/ready' || req.path.startsWith('/uploads/'),
    handler: (req, res, next) => {
      const reset = (req as { rateLimit?: { resetTime?: Date } }).rateLimit?.resetTime;
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil(((reset?.getTime() ?? Date.now() + rule.windowMs) - Date.now()) / 1000))));
      next(ApiError.of('RATE_LIMITED', 'Too many requests, please try again shortly'));
    },
  });
}

const passthrough: RequestHandler = (_req, _res, next) => next();

export interface Limiters {
  /** Limiter for an endpoint's declared rate-limit text (RL value). */
  forEndpoint(text: string): RequestHandler[];
  global: RequestHandler;
}

export function createLimiters(opts: LimiterOptions): Limiters {
  if (!opts.enabled) return { forEndpoint: () => [], global: passthrough };
  const built = new Map<string, RequestHandler>();
  const byText = new Map(Object.entries(RL).map(([k, v]) => [v as string, k as keyof typeof RL]));
  return {
    global: build(RULES.global),
    forEndpoint(text) {
      const key = byText.get(text);
      if (!key || key === 'global') return [];
      if (!built.has(key)) built.set(key, build(RULES[key], opts.store === 'postgres' ? new PgRateLimitStore(key) : undefined));
      const chain = [built.get(key)!];
      // spec order for the assistant: rate limit -> slow-down -> optionalAuth -> controller
      if (key === 'agent') chain.push(slowDown({ windowMs: MIN, delayAfter: 4, delayMs: (used) => (used - 4) * (opts.slowDownDelayMs ?? 400), maxDelayMs: 8_000 }));
      return chain;
    },
  };
}
