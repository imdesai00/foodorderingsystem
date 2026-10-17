# PostgreSQL guide

How to run, secure, migrate, back up and troubleshoot the database behind Gathered Ladle. The schema itself (tables, constraints,
indexes, ER diagram) is in [DATABASE.md](./DATABASE.md). Supported: PostgreSQL 14 or newer (developed and tested on 16).

## 1. Get a database

| Where | How |
| --- | --- |
| Docker (any OS) | `docker run -d --name gl-pg -p 5432:5432 -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=gathered_ladle postgres:16-alpine`, then `DATABASE_URL=postgres://postgres:postgres@localhost:5432/gathered_ladle` |
| docker compose | `docker compose up -d --build` starts PostgreSQL, the API and the web server together (see the root README) |
| Installed PostgreSQL | `createdb gathered_ladle`; `DATABASE_URL=postgres://you@localhost:5432/gathered_ladle` |
| Throw-away local cluster (no Docker, no root-owned install steps) | `npm run db:pg:start -w server` uses the PostgreSQL binaries already on the machine; URL `postgres://postgres@127.0.0.1:54329/postgres`; stop with `db:pg:stop`. This is what the tests use |
| Managed (RDS, Cloud SQL, Neon, Supabase, Azure) | create a database and a role, set `DATABASE_URL` and `DB_SSL=true` |

Required extension: **`pg_trgm`** (ships with PostgreSQL's contrib package and every managed service). The first migration creates it
(`CREATE EXTENSION IF NOT EXISTS pg_trgm`), which needs `CREATE` on the database or superuser; on managed services the database owner is
allowed because `pg_trgm` is a trusted extension.

## 2. Connection settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | none, required | `postgres://user:password@host:5432/database` (URL-encode special characters in the password) |
| `MIGRATION_DATABASE_URL` | unset | Optional second URL used **only** to apply migrations (see section 3) |
| `AUTO_MIGRATE` | `true` | Apply pending migrations at startup. Set `false` if your pipeline runs `npm run db:migrate` |
| `DB_POOL_MAX` | `10` | Pool size per API instance. Keep `instances x DB_POOL_MAX` below `max_connections` minus headroom |
| `DB_SSL` | `false` | TLS with certificate verification. **Turn on for any database reached over a network you do not fully control**; the API warns at startup in production when the host is remote and TLS is off |
| `DB_STATEMENT_TIMEOUT_MS` | `15000` | Any single statement running longer is cancelled (`0` disables). Idle-in-transaction sessions are cut after 60 s |
| `RATE_LIMIT_STORE` | `postgres` in production, `memory` otherwise | Where login/register/order/inquiry/assistant limiters keep counters. `postgres` is shared by all API instances (table `rate_limits`, UNLOGGED) |

## 3. Two roles: one owns the schema, one runs the app (recommended for production)

The application only needs to read and write rows. Give it a role that cannot change the schema, drop triggers or truncate tables, and
use a separate owner role for migrations. Then even a compromised application account cannot rewrite the audit log or alter constraints.

```sql
-- as a superuser / admin, once
CREATE ROLE gl_owner LOGIN PASSWORD '<strong>';          -- owns the schema, used for migrations only
CREATE ROLE gl_app   LOGIN PASSWORD '<different strong>'; -- used by the running API
CREATE DATABASE gathered_ladle OWNER gl_owner;

\c gathered_ladle
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO gl_app;
GRANT CONNECT ON DATABASE gathered_ladle TO gl_app;

-- tables and sequences created by FUTURE migrations (run as gl_owner) are readable/writable by the app automatically
ALTER DEFAULT PRIVILEGES FOR ROLE gl_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO gl_app;
ALTER DEFAULT PRIVILEGES FOR ROLE gl_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO gl_app;
```

Then set:

```
DATABASE_URL=postgres://gl_app:...@host:5432/gathered_ladle
MIGRATION_DATABASE_URL=postgres://gl_owner:...@host:5432/gathered_ladle
```

At startup the API connects as `gl_owner` just long enough to apply migrations (a PostgreSQL advisory lock makes several instances starting
together take turns), then serves traffic as `gl_app`. `gl_app` has no `TRUNCATE`, `ALTER`, `DROP` or `TRIGGER` privilege, which is what
makes the insert-only audit log trigger and the order-number immutability trigger meaningful.

Behind **PgBouncer in transaction mode**: run migrations over a direct connection (`MIGRATION_DATABASE_URL` pointing at PostgreSQL itself,
not the pooler), because the migration lock is a session-level advisory lock. Everything the app does at runtime uses transaction-level
locks and works through a transaction pooler.

## 4. Migrations

- SQL files live in `server/drizzle/` and are committed. They only move forward and are applied in order, each once (bookkeeping in the
  `drizzle.__drizzle_migrations` table).
- Apply: automatically at API startup, or explicitly `npm run db:migrate` (uses `MIGRATION_DATABASE_URL` when set, else `DATABASE_URL`).
- Change the schema: edit `server/src/db/schema.ts`, run `npm run db:generate -w server -- --name <what-changed>`, review the generated
  SQL, commit it. For things Drizzle cannot express (extensions, triggers, functions, special indexes) use
  `npm run db:generate -w server -- --custom --name <what>` and write the SQL by hand. Update `docs/DATABASE.md` in the same change; a test
  checks the table list and enums against the code.
- Never edit a migration that has been applied anywhere. Add a new one.
- Zero-downtime changes: add columns nullable or with defaults, deploy code that works with both shapes, then tighten in a later migration.

## 5. Seed data (development and demos only)

The Setup Wizard at `/setup` is the real first-run path. For a populated development database use the opt-in seed:
`npm run db:seed -w server` (see [server/seeds/README.md](../server/seeds/README.md)). It refuses to run on a database that already has users,
and refuses `--reset` in production without an explicit extra flag.

## 6. Backups and restore

- Logical backup: `pg_dump --format=custom --file=gl-$(date +%F).dump "$DATABASE_URL"`. Restore into an empty database:
  `pg_restore --no-owner --dbname=<new database url> gl-....dump`.
- For anything you cannot afford to lose use continuous archiving / point-in-time recovery (managed services provide it; enable it).
- Uploaded images are **not** in the database: with `STORAGE_DRIVER=local` back up `UPLOAD_DIR`; with `s3` rely on the bucket's versioning.
- Test your restore. A backup that has never been restored is a hope, not a backup.
- The `rate_limits` table is UNLOGGED: it is empty after a crash or restore. That only resets the counters.

## 7. Operations notes

- Connection errors reach clients as `503 SERVICE_UNAVAILABLE` (retry later); `/health` is liveness, `/ready` checks the database.
- Slow or stuck statements are cancelled after `DB_STATEMENT_TIMEOUT_MS` and logged by SQLSTATE only (bound parameters are never logged).
- Order numbers come from a sequence and can have gaps after a rolled-back transaction; they never repeat.
- Autovacuum defaults are fine for this workload. Monitor `pg_stat_user_tables` growth on `orders`, `order_items` and `audit_logs`, the only large tables.
- Reconciliation: the API repairs leaked pickup-slot reservations every 10 minutes (`reconcileSlotUsage`).

## 8. Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `extension "pg_trgm" is not available` | install the contrib package (`postgresql-contrib`, or the `-contrib` package of your distribution) |
| `permission denied to create extension "pg_trgm"` | run migrations as a role allowed to create it (the database owner on managed services), see `MIGRATION_DATABASE_URL` |
| `permission denied for table ...` at runtime | the app role lacks the default privileges from section 3, or the migration ran as a different owner than the one in `ALTER DEFAULT PRIVILEGES` |
| `too many connections` | lower `DB_POOL_MAX` or raise `max_connections`; remember each API instance has its own pool |
| `canceling statement due to statement timeout` (SQLSTATE 57014) | a query exceeded `DB_STATEMENT_TIMEOUT_MS`; investigate it, raise the limit only deliberately |
| API exits at startup with a config error | read the message: it lists every missing or invalid variable |
| Tests cannot start PostgreSQL | install PostgreSQL 14+ (binaries `initdb`, `pg_ctl`) or set `TEST_DATABASE_URL` to a superuser URL of a server you can create databases on |
