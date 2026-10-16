#!/usr/bin/env node
// A production-like stack for audits (Lighthouse, axe, screenshots): a seeded PostgreSQL database, the API, and the PRODUCTION build of the UI
// served by `vite preview`. Usage: node scripts/audit-stack.mjs [--keep] [--dev]
// --dev serves the Vite dev server (hot reload) on the same port instead of a production build: for design work, not for audits.   (Ctrl-C or SIGTERM stops everything and drops the database)
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { start as startPostgres } from '../../server/scripts/pg-cluster.mjs';

export const AUDIT = { api: 'http://localhost:4000', ui: 'http://localhost:4173', admin: { email: 'admin@example.test', password: 'audit-admin-passphrase-1' } };
const server = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../server');
const ui = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');

const adminUrl = process.env.E2E_DATABASE_URL ?? startPostgres();
const dbName = `gl_audit_${process.pid}`;
const withDb = (name) => { const u = new URL(adminUrl); u.pathname = `/${name}`; return u.toString(); };
const admin = new pg.Client({ connectionString: withDb('postgres') });
await admin.connect();
await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
await admin.query(`CREATE DATABASE ${dbName}`);
await admin.end();

const uploads = mkdtempSync(join(tmpdir(), 'gl-audit-'));
const env = {
  ...process.env, NODE_ENV: 'development', PORT: '4000', DATABASE_URL: withDb(dbName), FRONTEND_URL: AUDIT.ui, UPLOAD_DIR: uploads,
  JWT_SECRET: 'audit-jwt-secret-that-is-at-least-32-chars-long', SETUP_TOKEN: 'audit-setup-token-123456', RATE_LIMIT_DISABLED: 'true', SEED_ADMIN_EMAIL: AUDIT.admin.email, SEED_ADMIN_PASSWORD: AUDIT.admin.password,
};

console.log('seeding (about a minute: images are generated and processed)...');
const seed = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/seed.ts', '--with-users', '--with-orders=40'], { cwd: server, env, stdio: 'inherit' });
if (seed.status !== 0) { console.error('seed failed'); process.exit(1); }

const dev = process.argv.includes('--dev');
if (!dev) {
  console.log('building the UI for production...');
  const build = spawnSync('npx', ['vite', 'build'], { cwd: ui, env: { ...process.env, VITE_API_URL: AUDIT.api }, stdio: 'inherit' });
  if (build.status !== 0) process.exit(1);
}

const api = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], { cwd: server, env, stdio: 'inherit' });
const web = dev
  ? spawn('npx', ['vite', '--port', '4173', '--strictPort'], { cwd: ui, env: { ...process.env, VITE_API_URL: AUDIT.api }, stdio: 'inherit' })
  : spawn('npx', ['vite', 'preview', '--port', '4173', '--strictPort'], { cwd: ui, stdio: 'inherit' });

let closing = false;
async function stop() {
  if (closing) return;
  closing = true;
  api.kill('SIGTERM'); web.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 1500));
  if (!process.argv.includes('--keep')) {
    const a = new pg.Client({ connectionString: withDb('postgres') });
    await a.connect();
    try { await a.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`); } finally { await a.end(); }
  }
  rmSync(uploads, { recursive: true, force: true });
  process.exit(0);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
for (const p of [api, web]) p.on('exit', () => { if (!closing) { console.error('a process exited'); stop(); } });
console.log(`audit stack ready: ${AUDIT.ui} (API ${AUDIT.api}), admin ${AUDIT.admin.email}`);
