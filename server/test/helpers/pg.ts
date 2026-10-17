import { randomBytes } from 'node:crypto';
import pg from 'pg';

/** Same server and credentials as `adminUrl`, different database. */
export function dbUrl(adminUrl: string, database: string): string {
  const u = new URL(adminUrl);
  u.pathname = `/${database}`;
  return u.toString();
}

const adminUrl = (): string => {
  const u = process.env.GL_TEST_PG_URL;
  if (!u) throw new Error('GL_TEST_PG_URL is not set: test/globalSetup.ts did not run (use `npm test` / vitest from the server package)');
  return u;
};

export interface TestDatabase { url: string; name: string; drop(): Promise<void> }

/** A private, fully migrated database cloned from the template. */
export async function createTestDatabase(): Promise<TestDatabase> {
  const name = `gl_test_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: dbUrl(adminUrl(), 'postgres') });
  await admin.connect();
  try {
    // Concurrent clones of one template briefly conflict ("source database is being accessed"); retry.
    for (let i = 0; ; i++) {
      try { await admin.query(`CREATE DATABASE ${name} TEMPLATE ${process.env.GL_TEST_TEMPLATE}`); break; }
      catch (e) { if (i >= 20 || (e as { code?: string }).code !== '55006') throw e; await new Promise((r) => setTimeout(r, 100)); }
    }
  } finally { await admin.end(); }
  return {
    name,
    url: dbUrl(adminUrl(), name),
    async drop() {
      const a = new pg.Client({ connectionString: dbUrl(adminUrl(), 'postgres') });
      await a.connect();
      try { await a.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); } finally { await a.end(); }
    },
  };
}

/** Empties every table and restarts the order-number sequence. Cheaper than recreating the database between tests. */
export async function truncateAll(pool: pg.Pool): Promise<void> {
  await pool.query(`
    DO $$
    DECLARE tables text;
    BEGIN
      SELECT string_agg(format('%I.%I', schemaname, tablename), ', ') INTO tables FROM pg_tables WHERE schemaname = 'public';
      EXECUTE 'TRUNCATE ' || tables || ' RESTART IDENTITY CASCADE';
    END $$;
    ALTER SEQUENCE order_number_seq RESTART WITH 1;
  `);
}
