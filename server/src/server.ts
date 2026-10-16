import type { Server } from 'node:http';
import { createOpenAI } from '@ai-sdk/openai';
import { createApp } from './app.js';
import { ConfigError, loadConfig, type Config } from './config/env.js';
import type { AppContext } from './context.js';
import { connectDb, disconnectDb, pingDb, runMigrations } from './db/client.js';
import { logger } from './lib/logger.js';
import { createMailer } from './services/mail.js';
import { reconcileSlotUsage } from './services/slots.js';
import { needsSetup } from './services/setup.js';
import { createStorage } from './services/storage.js';

export function buildContext(config: Config): AppContext {
  const openai = config.openaiApiKey ? createOpenAI({ apiKey: config.openaiApiKey }) : undefined;
  return { config, mailer: createMailer(config), storage: createStorage(config), now: () => new Date(), aiModel: () => openai?.(config.aiModel) };
}

async function main(): Promise<void> {
  const config = loadConfig();
  const ctx = buildContext(config);

  const handle = connectDb({ url: config.databaseUrl, max: config.dbPoolMax, ssl: config.dbSsl });
  await pingDb();
  // Pending migrations are applied before the first request so a deploy can never serve a schema the code does not match.
  await runMigrations(handle);
  if ((await needsSetup()) && !config.setupToken) throw new ConfigError(['SETUP_TOKEN is required until the first admin has been created via /setup']);
  if (!config.openaiApiKey) logger.info('OPENAI_API_KEY is not set: the AI ordering assistant is disabled');
  if (config.storage.driver === 'local' && config.isProduction) logger.warn('STORAGE_DRIVER=local: uploads live on this machine\'s disk, which is lost on serverless/ephemeral hosts. Use s3 there.');

  const app = createApp(ctx);
  const server: Server = app.listen(config.port, () => logger.info(`API listening on :${config.port}`, { env: config.env }));
  const reconcile = setInterval(() => { reconcileSlotUsage(ctx.now()).then((n) => n && logger.warn('repaired leaked slot reservations', { count: n })).catch((e: unknown) => logger.error('slot reconcile failed', { error: String(e) })); }, 10 * 60_000);
  reconcile.unref();

  let closing = false;
  const shutdown = (signal: string) => {
    if (closing) return;
    closing = true;
    logger.info(`${signal} received, shutting down`);
    clearInterval(reconcile);
    const force = setTimeout(() => { logger.error('forced shutdown after timeout'); process.exit(1); }, 10_000);
    force.unref();
    server.close(() => { disconnectDb().finally(() => process.exit(0)); });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err: unknown) => {
  console.error(err instanceof ConfigError ? err.message : err);
  process.exit(1);
});
