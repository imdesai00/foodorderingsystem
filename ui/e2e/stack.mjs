// Starts the real API against a throwaway PostgreSQL database (a fresh database on a local cluster, or on E2E_DATABASE_URL's server). Used by Playwright's webServer and by manual runs.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { start as startPostgres } from '../../server/scripts/pg-cluster.mjs';

export const E2E = { api: 'http://localhost:4000', ui: 'http://localhost:5173', setupToken: 'e2e-setup-token-123456' };
const server = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../server');

// A private, empty database per run; the API applies the migrations itself at startup.
const adminUrl = process.env.E2E_DATABASE_URL ?? startPostgres();
const dbName = `gl_e2e_${process.pid}`;
const withDb = (name) => { const u = new URL(adminUrl); u.pathname = `/${name}`; return u.toString(); };
const admin = new pg.Client({ connectionString: withDb('postgres') });
await admin.connect();
await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
await admin.query(`CREATE DATABASE ${dbName}`);
await admin.end();
const uploads = mkdtempSync(join(tmpdir(), 'gl-e2e-'));
const api = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
  cwd: server,
  stdio: 'inherit',
  env: {
    ...process.env, NODE_ENV: 'development', PORT: '4000', DATABASE_URL: withDb(dbName), FRONTEND_URL: E2E.ui, UPLOAD_DIR: uploads,
    JWT_SECRET: 'e2e-jwt-secret-that-is-at-least-32-chars-long', SETUP_TOKEN: E2E.setupToken, EXPOSE_AUTH_TOKENS_IN_API: 'true', RATE_LIMIT_DISABLED: 'true',
  },
});

let closing = false;
async function stop() {
  if (closing) return;
  closing = true;
  api.kill('SIGTERM');
  await new Promise((r) => { api.once('exit', r); setTimeout(r, 4000); });
  const a = new pg.Client({ connectionString: withDb('postgres') });
  await a.connect();
  try { await a.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`); } finally { await a.end(); }
  rmSync(uploads, { recursive: true, force: true });
  process.exit(0);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
api.on('exit', (code) => { if (!closing) { console.error('API exited', code); process.exit(1); } });
