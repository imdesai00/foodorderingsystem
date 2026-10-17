# @gl/server

Express 5 + PostgreSQL (Drizzle ORM) API for Gathered Ladle. Contract: [`docs/API.md`](../docs/API.md) / [`docs/openapi.json`](../docs/openapi.json), served live at `/api/docs`.

```
src/config      env validation (fails fast)
src/http        middleware (CSRF, auth, validation, rate limits, errors) and the route registrar
src/routes      controllers: HTTP only
src/services    business logic (pricing, orders, slots, auth, media, stats, agent ...)
src/db          Drizzle schema, client, SQL migrations in ../drizzle  (docs/DATABASE.md)
```

Every route is mounted **from the shared endpoint registry** (`@gl/shared`), so the path, method, auth level, CSRF rule, validation schema and rate limit that run are exactly the ones documented. Startup throws if an endpoint has no handler.

## Run

```bash
cp .env.example .env        # edit DATABASE_URL, JWT_SECRET, SETUP_TOKEN
npm install                 # from the repo root
npm run dev -w server       # tsx watch
npm run build -w server && npm run start -w server
```

Scripts: `dev`, `build`, `start`, `typecheck`, `lint`, `test`, `docs:api` (regenerates `docs/API.md` and `docs/openapi.json`; a test fails when they are stale).

## Environment variables

All variables are read in one place, `src/config/env.ts` (validated with Zod; the process exits with a list of every problem). Copy `.env.example` to `.env`; `npm run dev` and `npm start` load it with `--env-file-if-exists`.

| Variable | Default | Notes |
|---|---|---|
| `DATABASE_URL` | none, **required** | PostgreSQL connection string (`postgres://user:pass@host:5432/db`). Migrations are applied automatically at startup |
| `DB_POOL_MAX` | `10` | Maximum pooled connections |
| `DB_SSL` | `false` | Use TLS (with certificate verification) to the database |
| `JWT_SECRET` | none, **required** | min 32 chars, in every environment. Also signs CSRF tokens and derives guest tracking links; changing it logs everyone out and invalidates guest links |
| `SETUP_TOKEN` | none | min 16 chars; required to start while no admin exists |
| `NODE_ENV` | `development` | `production` enables Secure cookies, requires SMTP, forces `EXPOSE_AUTH_TOKENS_IN_API` off, hides error details |
| `PORT` | `4000` | |
| `FRONTEND_URL` | `http://localhost:5173` | CORS origin, CSRF `Origin` check, base of email links |
| `COOKIE_DOMAIN` | unset | e.g. `.example.com` when UI and API are on sibling subdomains |
| `EXPOSE_AUTH_TOKENS_IN_API` | `false` | dev only; ignored (forced false) in production |
| `OPENAI_API_KEY` | unset | optional; without it the assistant answers `503 AI_DISABLED` |
| `AI_MODEL` | `gpt-4o-mini` | |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | unset | all five required in production; `SMTP_USER` and `SMTP_PASS` must be set together; port 465 uses implicit TLS |
| `STORAGE_DRIVER` | `local` | `local` or `s3` |
| `UPLOAD_DIR` | `./uploads` | local driver only |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PUBLIC_URL`, `S3_FORCE_PATH_STYLE` | see Storage drivers | s3 driver only |

Test and tooling only (not part of the app config): `LOG_LEVEL=debug` re-enables logging under `NODE_ENV=test`; `TEST_DATABASE_URL` points the server tests at your own PostgreSQL (see Tests); `PG_CLUSTER_DIR` / `PG_CLUSTER_PORT` / `PG_BIN` tune the throw-away local cluster.

## Setup wizard and SETUP_TOKEN

A fresh database has no users and no settings, and **nothing is seeded**. The server refuses to start without `SETUP_TOKEN` while no admin exists.

1. `GET /api/setup/status` returns `{ needsSetup: true }`.
2. `POST /api/setup` with `{ setupToken, admin: {name,email,password}, business: {businessName,currency,timezone,...} }` creates the first admin and the Settings document, and signs the admin in. The shop starts **closed** (`ordersOpen: false`, all days closed).
3. From then on it always returns `409 SETUP_ALREADY_DONE`. The "zero admins" rule is claimed atomically, so two simultaneous requests cannot both succeed.

`SETUP_TOKEN` can be removed from the environment afterwards.

## Storage drivers

| `STORAGE_DRIVER` | Behaviour |
|---|---|
| `local` (default) | Files in `UPLOAD_DIR`, served by `GET /uploads/:key`. Media URLs are API-relative (`/uploads/<key>`); the UI resolves them against `VITE_API_URL`. **Not valid on serverless or ephemeral hosts**: the disk is wiped on redeploy or scale-out. |
| `s3` | Any S3-compatible bucket (AWS, R2, MinIO, Spaces). Objects get `immutable` cache headers; URLs are `S3_PUBLIC_URL/<key>`. |

### S3 variables

With `STORAGE_DRIVER=s3` the server refuses to start unless the five required ones are set.

| Variable | Required | Meaning |
|---|---|---|
| `S3_REGION` | yes | bucket region (use `auto` for Cloudflare R2) |
| `S3_BUCKET` | yes | bucket name |
| `S3_ACCESS_KEY_ID` | yes | access key |
| `S3_SECRET_ACCESS_KEY` | yes | secret key |
| `S3_PUBLIC_URL` | yes | public base URL the objects are served from (CDN or bucket website), no trailing slash needed; stored media URLs are `S3_PUBLIC_URL/<key>` |
| `S3_ENDPOINT` | no | custom endpoint for non-AWS providers (R2, MinIO, Spaces); omit for AWS |
| `S3_FORCE_PATH_STYLE` | no (`false`) | set `true` for MinIO and other path-style providers |

The bucket must allow public reads on the keys (or sit behind a CDN at `S3_PUBLIC_URL`); the API only needs `PutObject` and `DeleteObject`.

Uploads: jpeg/png/webp only, 5 MB max, verified by magic bytes (the declared type is never trusted), re-encoded by sharp (EXIF stripped, max 2000 px, AVIF + WebP variants at 400/800/1600 px, blur placeholder), stored under random keys.

## Email

Set `SMTP_HOST/PORT/USER/PASS/FROM`; they are **required when `NODE_ENV=production`** (the server refuses to start otherwise). Port 465 uses TLS, others use STARTTLS when offered. Outside production with no SMTP configured, emails are logged instead of sent. Mail failures are logged and never fail the request that triggered them.

Sent: order confirmation (with tracking link), every order status change, email verification, password reset / staff invitation, replies to catering and contact messages, and a notice to the business email for new inquiries.

## Deployment notes

- Set `NODE_ENV=production`, HTTPS in front, and all SMTP variables. In production with `STORAGE_DRIVER=local` the server logs a warning at start-up: use `s3` on serverless/ephemeral hosts.
- Build then run: `npm run build -w server` compiles `shared/` and then the server to `server/dist`; `npm run start -w server` runs it.

- Run behind exactly one proxy (`trust proxy` is `1`); the real client IP drives rate limiting.
- **UI and API must be same-site** (same registrable domain, e.g. `app.example.com` + `api.example.com` with `COOKIE_DOMAIN=.example.com`). The session cookie is `SameSite=Lax`, which browsers will not send on cross-site XHR/fetch.
- `FRONTEND_URL` must exactly equal the UI origin: it is the CORS origin, the CSRF `Origin` check, and the base for email links.
- Migrations in `server/drizzle/` are applied at startup (`runMigrations`), or ahead of time with `npm run db:migrate`. They only move forward; the generated SQL is committed. Change the schema by editing `src/db/schema.ts`, then `npm run db:generate -w server -- --name <what>` and commit the new SQL (hand-written SQL such as extensions and triggers goes in a `--custom` migration).
- The audit log is insert-only at the database level (trigger), independent of the application's database role.
- Use `DB_SSL=true` for managed PostgreSQL that requires TLS; size `DB_POOL_MAX` below the database's connection limit divided by the number of API instances.
- `SIGTERM` stops accepting connections, finishes in-flight requests and closes the database (forced exit after 10 s).
- Set `OPENAI_API_KEY` to enable the assistant; without it `/api/agent/chat` returns `503 AI_DISABLED` and settings report `features.aiAssistant: false`.

## Tests

`npm test -w server` (builds `shared/` first) runs against real PostgreSQL. `test/globalSetup.ts` makes sure a server is available (your `TEST_DATABASE_URL`, a superuser URL, or else a throw-away local cluster started from the installed PostgreSQL binaries by `scripts/pg-cluster.mjs`, port 54329, which also works when you are root), builds one migrated template database per run, and every test file clones it (`CREATE DATABASE ... TEMPLATE`), so files are isolated and the real constraints, triggers and locks are exercised. Nothing is downloaded. `npm run db:pg:start -w server` / `db:pg:stop` control the local cluster by hand.

The security checklist, with the test that proves each item, is in [`docs/SECURITY.md`](../docs/SECURITY.md).
