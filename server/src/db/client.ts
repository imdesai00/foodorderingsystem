import { fileURLToPath } from 'node:url';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import * as schema from './schema.js';

// Calendar dates stay 'YYYY-MM-DD' strings (never shifted through a JS Date), and bigint columns/aggregates arrive as numbers.
// Money and counts are far below 2^53; anything larger is a bug, so fail loudly instead of rounding.
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(20, (v) => {
  const n = Number(v);
  if (!Number.isSafeInteger(n)) throw new Error(`bigint ${v} does not fit a safe JS integer`);
  return n;
});

export type Db = NodePgDatabase<typeof schema>;
/** The handle inside `db.transaction(async (tx) => ...)`. Accepts anywhere a `Db` is enough, so helpers work in and out of a transaction. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type DbOrTx = Db | Tx;

export interface DbOptions { url: string; max?: number; ssl?: boolean }
export interface DbHandle { db: Db; pool: pg.Pool; close(): Promise<void> }

export function createDb(opts: DbOptions): DbHandle {
  const pool = new pg.Pool({ connectionString: opts.url, max: opts.max ?? 10, ssl: opts.ssl ? { rejectUnauthorized: true } : undefined, idleTimeoutMillis: 30_000 });
  // An idle client dropped by the server must not crash the process; the pool replaces it on the next checkout.
  pool.on('error', () => undefined);
  return { db: drizzle(pool, { schema }), pool, close: () => pool.end() };
}

let current: DbHandle | undefined;

export function connectDb(opts: DbOptions): DbHandle {
  if (current) throw new Error('connectDb() was called twice without disconnectDb()');
  current = createDb(opts);
  return current;
}

export async function disconnectDb(): Promise<void> {
  const c = current;
  current = undefined;
  await c?.close();
}

const active = (): DbHandle => {
  if (!current) throw new Error('The database is not connected. Call connectDb() first (server.ts and the test harness do).');
  return current;
};

/**
 * The application database. A thin proxy so services can `import { db }` at module level while the real pool is created
 * at startup (or per test file). Use `db.transaction(async (tx) => ...)` for anything that must be atomic.
 */
export const db: Db = new Proxy({} as Db, {
  get(_t, prop) {
    const target = active().db as unknown as Record<string | symbol, unknown>;
    const v = target[prop];
    return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
  },
});

export const pool = (): pg.Pool => active().pool;

export const MIGRATIONS_DIR = fileURLToPath(new URL('../../drizzle', import.meta.url));

/** Applies every pending migration in server/drizzle. Idempotent. */
export async function runMigrations(handle: DbHandle = active()): Promise<void> {
  await migrate(handle.db, { migrationsFolder: MIGRATIONS_DIR });
}

export async function pingDb(): Promise<void> {
  await active().pool.query('select 1');
}
