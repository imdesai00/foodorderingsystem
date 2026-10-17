import type { Server } from 'node:http';
import { createOpenAI } from '@ai-sdk/openai';
import { createApp } from './app.js';
import { ConfigError, loadConfig, type Config } from './config/env.js';
import type { AppContext } from './context.js';
import { connectDb, createDb, disconnectDb, pingDb, runMigrations } from './db/client.js';
import { logger } from './lib/logger.js';
import { createMailer } from './services/mail.js';
import { purgeRateLimits } from './http/middleware/rateLimitStore.js';
import { reconcileSlotUsage } from './services/slots.js';
import { needsSetup } from './services/setup.js';
import { createStorage } from './services/storage.js';

export function buildContext(config: Config): AppContext {
  const openai = config.openaiApiKey ? createOpenAI({ apiKey: config.openaiApiKey }) : undefined;
  return { config, mailer: createMailer(config), storage: createStorage(config), now: () => new Date(), aiModel: () => openai?.(config.aiModel) };
}

/** A production database reached over the network without TLS sends credentials and data in clear text. */
function warnIfInsecureDatabase(config: Config): void {
  if (!config.isProduction || config.dbSsl) return;
  const { hostname, search } = new URL(config.databaseUrl);
  const privateHost = /^(localhost|127\.|::1|\[::1\]|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(hostname) || !hostname.includes('.') ;
  if (!privateHost && !/sslmode=(require|verify)/.test(search)) logger.warn('DATABASE_URL points at a remote host but TLS is off. Set DB_SSL=true (or sslmode=require in the URL) unless the network is private.');
}

async function main(): Promise<void> {
  const config = loadConfig();
  const ctx = buildContext(config);

  const handle = connectDb({ url: config.databaseUrl, max: config.dbPoolMax, ssl: config.dbSsl, statementTimeoutMs: config.dbStatementTimeoutMs, onError: (e) => logger.error('idle database client error', { error: e.message }) });
  await pingDb();
  // Pending migrations are applied before the first request so a deploy can never serve a schema the code does not match.
  // With MIGRATION_DATABASE_URL they run as a separate, schema-owning role and the app itself keeps a low-privilege one.
  if (config.autoMigrate) {
    const migrator = config.migrationDatabaseUrl ? createDb({ url: config.migrationDatabaseUrl, max: 2, ssl: config.dbSsl }) : handle;
    try { await runMigrations(migrator); } finally { if (migrator !== handle) await migrator.close(); }
  }
  warnIfInsecureDatabase(config);
  if ((await needsSetup()) && !config.setupToken) throw new ConfigError(['SETUP_TOKEN is required until the first admin has been created via /setup']);
  if (!config.openaiApiKey) logger.info('OPENAI_API_KEY is not set: the AI ordering assistant is disabled');
  if (config.storage.driver === 'local' && config.isProduction) logger.warn('STORAGE_DRIVER=local: uploads live on this machine\'s disk, which is lost on serverless/ephemeral hosts. Use s3 there.');

  const app = createApp(ctx);
  const server: Server = app.listen(config.port, () => logger.info(`API listening on :${config.port}`, { env: config.env }));
  const reconcile = setInterval(() => { reconcileSlotUsage(ctx.now()).then((n) => n && logger.warn('repaired leaked slot reservations', { count: n })).catch((e: unknown) => logger.error('slot reconcile failed', { error: String(e) })); }, 10 * 60_000);
  reconcile.unref();
  const sweep = setInterval(() => { purgeRateLimits().catch((e: unknown) => logger.error('rate limit cleanup failed', { error: String(e) })); }, 5 * 60_000);
  sweep.unref();

  let closing = false;
  const shutdown = (signal: string) => {
    if (closing) return;
    closing = true;
    logger.info(`${signal} received, shutting down`);
    clearInterval(reconcile);
    clearInterval(sweep);
    const force = setTimeout(() => { logger.error('forced shutdown after timeout'); process.exit(1); }, 10_000);
    force.unref();
    server.close(() => { disconnectDb().finally(() => process.exit(0)); });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

// A bug that escapes every handler must not leave a half-working process serving traffic: log it and let the supervisor restart us.
process.on('unhandledRejection', (reason) => { logger.error('unhandled rejection', { error: reason instanceof Error ? reason.stack : String(reason) }); process.exit(1); });
process.on('uncaughtException', (err) => { logger.error('uncaught exception', { error: err.stack ?? err.message }); process.exit(1); });

main().catch((err: unknown) => {
  console.error(err instanceof ConfigError ? err.message : err);
  process.exit(1);
});
