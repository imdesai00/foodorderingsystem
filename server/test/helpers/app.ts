import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import type { LanguageModel } from 'ai';
import { createApp, type AppOptions } from '../../src/app.js';
import { loadConfig, type Config } from '../../src/config/env.js';
import type { AppContext } from '../../src/context.js';
import { ensureIndexes } from '../../src/models/index.js';
import { createMailer } from '../../src/services/mail.js';
import { createStorage } from '../../src/services/storage.js';

export const FRONTEND = 'http://localhost:5173';
export const SETUP_TOKEN = 'setup-token-0123456789';
/** Wednesday 2026-07-01 10:00 in America/New_York. */
export const T0 = new Date('2026-07-01T14:00:00Z');

export const testEnv = (over: Record<string, string> = {}): Record<string, string> => ({
  NODE_ENV: 'test', MONGO_URL: 'mongodb://unused', JWT_SECRET: 'j'.repeat(40), SETUP_TOKEN, FRONTEND_URL: FRONTEND, ...over,
});

export interface Harness {
  app: Express;
  ctx: AppContext;
  config: Config;
  clock: { now: Date };
  ai: { model?: LanguageModel };
  client(): Client;
  /** A second app instance over the same database/context, e.g. with rate limiting switched on. */
  clientWith(options: AppOptions): Client;
  reset(): Promise<void>;
  stop(): Promise<void>;
}

/** One in-memory mongod per test file. Pass `options` to turn rate limiting on for tests that need it. */
export async function startHarness(opts: { env?: Record<string, string>; app?: AppOptions } = {}): Promise<Harness> {
  const server = await MongoMemoryServer.create();
  await mongoose.connect(server.getUri(), { dbName: 'gl_test' });
  await ensureIndexes();
  const dir = mkdtempSync(join(tmpdir(), 'gl-uploads-'));
  const config = loadConfig(testEnv({ UPLOAD_DIR: dir, ...opts.env }));
  const clock = { now: new Date(T0) };
  const ai: Harness['ai'] = {};
  const ctx: AppContext = { config, mailer: createMailer(config), storage: createStorage(config), now: () => new Date(clock.now), aiModel: () => ai.model };
  const app = createApp(ctx, { enabled: false, ...opts.app });
  return {
    app, ctx, config, clock, ai,
    client: () => new Client(app),
    clientWith: (options) => new Client(createApp(ctx, options)),
    async reset() {
      await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
      ctx.mailer.outbox.length = 0;
      clock.now = new Date(T0);
      ai.model = undefined;
    },
    async stop() {
      await mongoose.disconnect();
      await server.stop();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

type Op = [method: string, args: unknown[]];

/** Chainable like a supertest Test, but fetches the CSRF token before sending (so `.expect()` still works on writes). */
export class PendingWrite implements PromiseLike<request.Response> {
  private readonly ops: Op[] = [];
  constructor(private readonly client: Client, private readonly method: 'post' | 'put' | 'patch' | 'delete', private readonly path: string) {}
  private push(m: string, ...args: unknown[]): this { this.ops.push([m, args]); return this; }
  set(k: string, v: string) { return this.push('set', k, v); }
  send(body: object) { return this.push('send', body); }
  expect(...a: unknown[]) { return this.push('expect', ...a); }
  attach(...a: unknown[]) { return this.push('attach', ...a); }
  field(...a: unknown[]) { return this.push('field', ...a); }
  then<R1 = request.Response, R2 = never>(ok?: ((v: request.Response) => R1 | PromiseLike<R1>) | null, bad?: ((e: unknown) => R2 | PromiseLike<R2>) | null): PromiseLike<R1 | R2> {
    return this.run().then(ok, bad);
  }
  private async run(): Promise<request.Response> {
    const t = await this.client.token();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamically replays the recorded superagent calls
    let r: any = this.client.agent[this.method](this.path).set('X-CSRF-Token', t).set('Origin', FRONTEND);
    for (const [m, args] of this.ops) r = r[m](...args);
    return r;
  }
}

/** A browser-like client: keeps cookies, fetches the CSRF token once, and sends it plus Origin on every write. */
export class Client {
  readonly agent: ReturnType<typeof request.agent>;
  private csrf?: string;
  constructor(app: Express) { this.agent = request.agent(app); }

  async token(): Promise<string> {
    if (!this.csrf) this.csrf = (await this.agent.get('/api/auth/csrf')).body.data.csrfToken as string;
    return this.csrf;
  }
  get(path: string) { return this.agent.get(path); }
  private write(method: 'post' | 'put' | 'patch' | 'delete', path: string, body?: object, headers: Record<string, string> = {}) {
    let r = new PendingWrite(this, method, path);
    for (const [k, v] of Object.entries(headers)) r = r.set(k, v);
    return body === undefined ? r : r.send(body);
  }
  post(path: string, body?: object, headers?: Record<string, string>) { return this.write('post', path, body, headers); }
  put(path: string, body?: object, headers?: Record<string, string>) { return this.write('put', path, body, headers); }
  patch(path: string, body?: object, headers?: Record<string, string>) { return this.write('patch', path, body, headers); }
  delete(path: string, body?: object) { return this.write('delete', path, body); }
  /** Multipart upload. */
  upload(path: string, file: Buffer, filename: string, contentType: string, fields: Record<string, string> = {}) {
    let r = new PendingWrite(this, 'post', path);
    for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
    return r.attach('file', file, { filename, contentType });
  }
}
