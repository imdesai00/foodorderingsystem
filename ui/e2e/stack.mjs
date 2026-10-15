// Starts the real API against a throwaway in-memory MongoDB. Used by Playwright's webServer and by manual runs.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server';

export const E2E = { api: 'http://localhost:4000', ui: 'http://localhost:5173', setupToken: 'e2e-setup-token-123456' };
const server = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../server');

const mongo = await MongoMemoryServer.create();
const uploads = mkdtempSync(join(tmpdir(), 'gl-e2e-'));
const api = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
  cwd: server,
  stdio: 'inherit',
  env: {
    ...process.env, NODE_ENV: 'development', PORT: '4000', MONGO_URL: mongo.getUri(), DB_NAME: 'e2e', FRONTEND_URL: E2E.ui, UPLOAD_DIR: uploads,
    JWT_SECRET: 'e2e-jwt-secret-that-is-at-least-32-chars-long', SETUP_TOKEN: E2E.setupToken, EXPOSE_AUTH_TOKENS_IN_API: 'true',
  },
});

let closing = false;
async function stop() {
  if (closing) return;
  closing = true;
  api.kill('SIGTERM');
  await new Promise((r) => { api.once('exit', r); setTimeout(r, 4000); });
  await mongo.stop();
  rmSync(uploads, { recursive: true, force: true });
  process.exit(0);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
api.on('exit', (code) => { if (!closing) { console.error('API exited', code); process.exit(1); } });
