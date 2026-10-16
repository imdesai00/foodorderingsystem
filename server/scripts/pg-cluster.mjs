#!/usr/bin/env node
// Starts/stops a throw-away local PostgreSQL cluster for tests and e2e runs, using the PostgreSQL binaries already installed on this
// machine (no Docker, no downloads). Usage: node scripts/pg-cluster.mjs start|stop|status|url
// Env: PG_CLUSTER_DIR (default /var/tmp/gl-pg), PG_CLUSTER_PORT (default 54329), PG_BIN (directory with initdb/pg_ctl).
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const DIR = process.env.PG_CLUSTER_DIR ?? '/var/tmp/gl-pg';
const PORT = process.env.PG_CLUSTER_PORT ?? '54329';
export const URL_ADMIN = `postgres://postgres@127.0.0.1:${PORT}/postgres`;

function binDir() {
  if (process.env.PG_BIN) return process.env.PG_BIN;
  const r = spawnSync('pg_config', ['--bindir'], { encoding: 'utf8' });
  if (r.status === 0 && existsSync(join(r.stdout.trim(), 'initdb'))) return r.stdout.trim();
  for (const base of ['/usr/lib/postgresql', '/opt/homebrew/opt/postgresql@16/bin', '/usr/local/opt/postgresql@16/bin']) {
    if (existsSync(join(base, 'initdb'))) return base;
    if (existsSync(base)) {
      const v = readdirSync(base).filter((d) => /^\d+$/.test(d)).sort((a, b) => Number(b) - Number(a))[0];
      if (v && existsSync(join(base, v, 'bin', 'initdb'))) return join(base, v, 'bin');
    }
  }
  throw new Error('PostgreSQL binaries (initdb, pg_ctl) not found. Install PostgreSQL 14+, or set TEST_DATABASE_URL / PG_BIN.');
}

/** PostgreSQL refuses to run as root, so when we are root run every command as the "postgres" OS user. */
const asRoot = typeof process.getuid === 'function' && process.getuid() === 0;
function run(bin, args, opts = {}) {
  const cmd = asRoot ? 'runuser' : bin;
  const argv = asRoot ? ['-u', 'postgres', '--', bin, ...args] : args;
  return spawnSync(cmd, argv, { encoding: 'utf8', cwd: '/tmp', ...opts });
}

const running = () => run(join(binDir(), 'pg_ctl'), ['-D', DIR, 'status']).status === 0;

export function start() {
  if (running()) return URL_ADMIN;
  const bin = binDir();
  if (!existsSync(join(DIR, 'PG_VERSION'))) {
    mkdirSync(DIR, { recursive: true });
    if (asRoot) execFileSync('chown', ['postgres', DIR]);
    const r = run(join(bin, 'initdb'), ['-D', DIR, '-A', 'trust', '-U', 'postgres', '-E', 'UTF8']);
    if (r.status !== 0) throw new Error(`initdb failed: ${r.stderr}`);
  }
  const opts = `-p ${PORT} -k /tmp -c listen_addresses=127.0.0.1 -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c max_connections=200`;
  const r = run(join(bin, 'pg_ctl'), ['-D', DIR, '-o', opts, '-l', join(DIR, 'server.log'), '-w', 'start']);
  if (r.status !== 0) throw new Error(`pg_ctl start failed: ${r.stderr || r.stdout}`);
  return URL_ADMIN;
}

export function stop() {
  if (running()) run(join(binDir(), 'pg_ctl'), ['-D', DIR, '-m', 'fast', '-w', 'stop']);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const cmd = process.argv[2];
  if (cmd === 'start') console.log(start());
  else if (cmd === 'stop') stop();
  else if (cmd === 'status') console.log(running() ? 'running' : 'stopped');
  else if (cmd === 'url') console.log(URL_ADMIN);
  else { console.error('usage: pg-cluster.mjs start|stop|status|url'); process.exit(2); }
}
