import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import type { AppContext } from './context.js';
import { docsRouter } from './docs/router.js';
import { requestId } from './http/middleware/basics.js';
import { errorHandler, notFoundHandler } from './http/middleware/errors.js';
import { createLimiters, type LimiterOptions } from './http/middleware/rateLimit.js';
import { Handlers } from './http/route.js';
import { registerAdminCatalog } from './routes/adminCatalog.js';
import { registerAdminContent } from './routes/adminContent.js';
import { registerAdminInquiries } from './routes/adminInquiries.js';
import { registerAdminOps } from './routes/adminOps.js';
import { registerAdminPeople } from './routes/adminPeople.js';
import { registerAuth } from './routes/auth.js';
import { registerOrders } from './routes/orders.js';
import { registerPublic } from './routes/public.js';
import { registerSystem } from './routes/system.js';

export type AppOptions = Partial<LimiterOptions>;

export function createApp(ctx: AppContext, options: AppOptions = {}): Express {
  const { config } = ctx;
  const app = express();
  app.set('trust proxy', 1);

  app.use(requestId);
  if (!config.isTest) {
    morgan.token('id', (req) => (req as express.Request).requestId);
    // Path only: query strings carry secrets (guest tracking tokens, reset tokens) and must never reach the logs.
    morgan.token('path', (req) => ((req as express.Request).originalUrl ?? req.url ?? '').split('?')[0]);
    app.use(morgan(':id :remote-addr :method :path :status :res[content-length] - :response-time ms'));
  }

  // The API serves JSON and images, never HTML, so everything is forbidden by default. Swagger UI (/api/docs) is the one
  // exception and needs inline scripts/styles.
  const strict = helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' }, contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] } } });
  const docsHelmet = helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'", "'unsafe-inline'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:'] } },
  });
  app.use((req, res, next) => (req.path.startsWith('/api/docs') ? docsHelmet : strict)(req, res, next));

  app.use(cors({
    origin: config.frontendUrl, credentials: true, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'Idempotency-Key', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id', 'Idempotency-Replayed', 'Retry-After'], maxAge: 600,
  }));
  app.use(compression());
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  const limiters = createLimiters({ enabled: options.enabled ?? config.rateLimitEnabled, slowDownDelayMs: options.slowDownDelayMs, store: options.store ?? config.rateLimitStore });
  app.use(limiters.global);

  if (config.apiDocsEnabled) app.use(docsRouter());

  const handlers = new Handlers();
  registerSystem(handlers);
  registerAuth(handlers);
  registerPublic(handlers);
  registerOrders(handlers);
  registerAdminOps(handlers);
  registerAdminPeople(handlers);
  registerAdminInquiries(handlers);
  registerAdminCatalog(handlers);
  registerAdminContent(handlers);
  const router = express.Router();
  handlers.mount(router, ctx, limiters);
  app.use(router);

  app.use(notFoundHandler);
  app.use(errorHandler(ctx));
  return app;
}
