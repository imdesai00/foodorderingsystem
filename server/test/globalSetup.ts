import { createRequire } from 'node:module';
import pg from 'pg';
import { createDb, runMigrations } from '../src/db/client.js';
import { dbUrl } from './helpers/pg.js';

/**
 * Once per `vitest run`: make sure a PostgreSQL server is available, then build ONE migrated template database.
 * Every test file clones it (CREATE DATABASE ... TEMPLATE), which takes milliseconds and gives real isolation.
 *
 * Server: TEST_DATABASE_URL (a superuser URL; any database name) if set, otherwise a throw-away local cluster
 * started from the PostgreSQL binaries installed on this machine (scripts/pg-cluster.mjs).
 */
export default async function setup(): Promise<() => Promise<void>> {
  const require = createRequire(import.meta.url);
  void require;
  let adminUrl = process.env.TEST_DATABASE_URL;
  let started = false;
  if (!adminUrl) {
    const cluster = (await import('../scripts/pg-cluster.mjs')) as { start(): string };
    adminUrl = cluster.start();
    started = true;
  }
  process.env.GL_TEST_PG_URL = adminUrl;

  const admin = new pg.Client({ connectionString: dbUrl(adminUrl, 'postgres') });
  await admin.connect();
  // One template per run (named by pid) so several vitest runs can share a server without dropping each other's template.
  const template = `gl_template_${process.pid}`;
  process.env.GL_TEST_TEMPLATE = template;
  await admin.query(`DROP DATABASE IF EXISTS ${template} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${template}`);
  const handle = createDb({ url: dbUrl(adminUrl, template), max: 2 });
  await runMigrations(handle);
  await handle.close();
  await admin.end();

  return async () => {
    // The throw-away cluster is left running so the next run starts instantly (`node scripts/pg-cluster.mjs stop` ends it).
    void started;
    const a = new pg.Client({ connectionString: dbUrl(adminUrl!, 'postgres') });
    await a.connect();
    try { await a.query(`DROP DATABASE IF EXISTS ${template} WITH (FORCE)`); } finally { await a.end(); }
  };
}
