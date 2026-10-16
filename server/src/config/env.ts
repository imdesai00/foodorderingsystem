import { z } from 'zod';

/** Obvious example values from .env.example / tutorials: these must never reach production. */
const PLACEHOLDER = /change-?me|replace-?me|0123456789|^(secret|password|token)$/i;

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');
const optional = z.string().trim().min(1).optional();

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().trim().min(1, 'DATABASE_URL is required').refine((v) => /^postgres(ql)?:\/\//.test(v), 'DATABASE_URL must be a postgres:// or postgresql:// URL'),
  /** Optional second connection string used ONLY to apply migrations (a role that owns the schema), so the running app can use a role that cannot alter it. */
  MIGRATION_DATABASE_URL: z.string().trim().min(1).refine((v) => /^postgres(ql)?:\/\//.test(v), 'MIGRATION_DATABASE_URL must be a postgres:// or postgresql:// URL').optional(),
  /** Apply pending migrations at startup (default true). Turn off when your deploy pipeline runs `npm run db:migrate` itself. */
  AUTO_MIGRATE: bool.default(true),
  /** Serve Swagger UI and /api/docs.json. Default: on in development and test, OFF in production (the contract is committed in docs/openapi.json). */
  API_DOCS_ENABLED: bool.optional(),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(200).default(10),
  DB_SSL: bool.default(false),
  /** Aborts any single statement running longer than this (0 disables). A runaway query must not hold a pooled connection forever. */
  DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(0).max(600_000).default(15_000),
  /** Where the strict rate limiters (login, register, orders...) keep their counters. `postgres` is shared by every API instance; `memory` is per process. */
  /** Turns every rate limiter off. For load tests and end-to-end runs only; refused in production. */
  RATE_LIMIT_DISABLED: bool.default(false),
  RATE_LIMIT_STORE: z.enum(['memory', 'postgres']).optional(),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  SETUP_TOKEN: z.string().min(16, 'SETUP_TOKEN must be at least 16 characters').optional(),
  FRONTEND_URL: z.url({ protocol: /^https?$/ }).default('http://localhost:5173'),
  COOKIE_DOMAIN: optional,
  EXPOSE_AUTH_TOKENS_IN_API: bool.default(false),
  OPENAI_API_KEY: optional,
  AI_MODEL: z.string().trim().min(1).default('gpt-4o-mini'),
  SMTP_HOST: optional,
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  SMTP_USER: optional,
  SMTP_PASS: optional,
  SMTP_FROM: optional,
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  UPLOAD_DIR: z.string().trim().min(1).default('./uploads'),
  S3_ENDPOINT: optional,
  S3_REGION: optional,
  S3_BUCKET: optional,
  S3_ACCESS_KEY_ID: optional,
  S3_SECRET_ACCESS_KEY: optional,
  S3_PUBLIC_URL: optional,
  S3_FORCE_PATH_STYLE: bool.default(false),
});

export interface Config {
  env: 'development' | 'test' | 'production';
  isProduction: boolean;
  isTest: boolean;
  port: number;
  databaseUrl: string;
  migrationDatabaseUrl?: string;
  autoMigrate: boolean;
  apiDocsEnabled: boolean;
  dbPoolMax: number;
  dbSsl: boolean;
  dbStatementTimeoutMs: number;
  rateLimitStore: 'memory' | 'postgres';
  rateLimitEnabled: boolean;
  jwtSecret: string;
  setupToken?: string;
  frontendUrl: string;
  cookieDomain?: string;
  exposeAuthTokens: boolean;
  openaiApiKey?: string;
  aiModel: string;
  smtp?: { host: string; port: number; user?: string; pass?: string; from: string };
  storage:
    | { driver: 'local'; uploadDir: string }
    | { driver: 's3'; endpoint?: string; region: string; bucket: string; accessKeyId: string; secretAccessKey: string; publicUrl: string; forcePathStyle: boolean };
  /** bcrypt cost: 12 everywhere except tests, where it is lowered purely for speed. */
  bcryptCost: number;
}

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid configuration:\n - ${problems.join('\n - ')}`);
    this.name = 'ConfigError';
  }
}

/** Parses and validates the environment. Throws ConfigError listing every problem (the process then refuses to start). */
export function loadConfig(source: Record<string, string | undefined> = process.env): Config {
  const parsed = schema.safeParse(Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v !== '')));
  if (!parsed.success) throw new ConfigError(parsed.error.issues.map((i) => `${i.path.join('.') || 'env'}: ${i.message}`));
  const e = parsed.data;
  const prod = e.NODE_ENV === 'production';
  const problems: string[] = [];

  if (prod && e.RATE_LIMIT_DISABLED) problems.push('RATE_LIMIT_DISABLED must not be set in production');
  if (prod) {
    const host = new URL(e.FRONTEND_URL).hostname;
    const local = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
    if (!e.FRONTEND_URL.startsWith('https://') && !local) problems.push('FRONTEND_URL must be an https:// URL in production (session cookies are Secure)');
    if (PLACEHOLDER.test(e.JWT_SECRET)) problems.push('JWT_SECRET looks like a placeholder; generate a random one (openssl rand -base64 48)');
    if (e.SETUP_TOKEN && PLACEHOLDER.test(e.SETUP_TOKEN)) problems.push('SETUP_TOKEN looks like a placeholder; generate a random one');
  }

  const smtpComplete = e.SMTP_HOST && e.SMTP_PORT && e.SMTP_FROM;
  if (prod && !(smtpComplete && e.SMTP_USER && e.SMTP_PASS)) problems.push('SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and SMTP_FROM are required in production');
  if ((e.SMTP_USER && !e.SMTP_PASS) || (!e.SMTP_USER && e.SMTP_PASS)) problems.push('SMTP_USER and SMTP_PASS must be set together');

  let storage: Config['storage'] = { driver: 'local', uploadDir: e.UPLOAD_DIR };
  if (e.STORAGE_DRIVER === 's3') {
    const missing = (['S3_REGION', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'S3_PUBLIC_URL'] as const).filter((k) => !e[k]);
    if (missing.length) problems.push(`STORAGE_DRIVER=s3 requires ${missing.join(', ')}`);
    else storage = { driver: 's3', endpoint: e.S3_ENDPOINT, region: e.S3_REGION!, bucket: e.S3_BUCKET!, accessKeyId: e.S3_ACCESS_KEY_ID!, secretAccessKey: e.S3_SECRET_ACCESS_KEY!, publicUrl: e.S3_PUBLIC_URL!.replace(/\/$/, ''), forcePathStyle: e.S3_FORCE_PATH_STYLE };
  }
  if (problems.length) throw new ConfigError(problems);

  return {
    env: e.NODE_ENV,
    isProduction: prod,
    isTest: e.NODE_ENV === 'test',
    port: e.PORT,
    databaseUrl: e.DATABASE_URL,
    migrationDatabaseUrl: e.MIGRATION_DATABASE_URL,
    autoMigrate: e.AUTO_MIGRATE,
    apiDocsEnabled: e.API_DOCS_ENABLED ?? !prod,
    dbPoolMax: e.DB_POOL_MAX,
    dbSsl: e.DB_SSL,
    dbStatementTimeoutMs: e.DB_STATEMENT_TIMEOUT_MS,
    rateLimitEnabled: !e.RATE_LIMIT_DISABLED,
    rateLimitStore: e.RATE_LIMIT_STORE ?? (prod ? 'postgres' : 'memory'),
    jwtSecret: e.JWT_SECRET,
    setupToken: e.SETUP_TOKEN,
    frontendUrl: e.FRONTEND_URL.replace(/\/$/, ''),
    cookieDomain: e.COOKIE_DOMAIN,
    exposeAuthTokens: prod ? false : e.EXPOSE_AUTH_TOKENS_IN_API,
    openaiApiKey: e.OPENAI_API_KEY,
    aiModel: e.AI_MODEL,
    smtp: smtpComplete ? { host: e.SMTP_HOST!, port: e.SMTP_PORT!, user: e.SMTP_USER, pass: e.SMTP_PASS, from: e.SMTP_FROM! } : undefined,
    storage,
    bcryptCost: e.NODE_ENV === 'test' ? 4 : 12,
  };
}
