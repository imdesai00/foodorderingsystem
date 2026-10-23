# Gathered Ladle

A web app for a small family kitchen that sells home-cooked meals for pickup and local delivery.

- **Storefront (Part A):** browse the menu, cart, checkout (pickup slots or delivery zones), guest order tracking, customer accounts, catering and contact forms, and an AI ordering assistant that drafts a cart but can never place an order.
- **Admin panel (Part B, `/admin`):** role-protected (staff and admin). Orders board and table, menu, categories and tags, media library, homepage and content, catering and contact inbox, customers, users, settings and an audit log.

All business data and storefront content comes from PostgreSQL and is edited in the admin panel. There is no static content in the UI: a fresh install starts at a first-run Setup Wizard (seed data exists but is opt-in, see below).

**Demo data (optional, development only).** The Setup Wizard is the real first-run path. For a populated shop run `npm run db:seed -w server` (add `-- --with-users --with-orders=60` for demo accounts and 30 days of order history). It refuses a database that already has users and never runs automatically. See [`server/seeds/README.md`](server/seeds/README.md).

**Docker.** `cp .env.example .env`, fill the secrets, `docker compose up -d --build`, open http://localhost:8080 (PostgreSQL, API and nginx on one origin). See [`docs/POSTGRES.md`](docs/POSTGRES.md) for the database guide.

## Architecture

npm workspaces monorepo:

| Workspace | Package | What |
| --- | --- | --- |
| `shared/` | `@gl/shared` | Zod schemas, the endpoint registry, enums (roles, order statuses, fulfillment), money / tax / slot / zone rules and the OpenAPI builder. Imported by both server and UI, so no validation rule is duplicated. Server consumes the compiled `dist/`; the UI aliases the source. |
| `server/` | `@gl/server` | Express 5 + PostgreSQL API (Drizzle ORM). Layering: routes (HTTP only) -> services (business logic) -> `db/schema.ts` + SQL migrations. Every route is mounted from the shared endpoint registry, so documented = enforced. See [`server/README.md`](server/README.md). |
| `ui/` | `@gl/ui` | React 19 + Vite + React Router 7 + Tailwind 3 single-page app (storefront and a lazy-loaded admin bundle). See [`ui/README.md`](ui/README.md). |
| `docs/` | | `DATABASE.md` (schema + ER diagram), `POSTGRES.md` (operations guide), `API.md`, `openapi.json`, `SECURITY.md`. |

## Quick start

Requirements: Node 20+ and PostgreSQL 14+ you can reach (local install, Docker, or a managed service such as RDS, Neon or Supabase). The `pg_trgm` extension must be available (it ships with PostgreSQL's contrib package and with every managed service).

```bash
npm install                          # installs all workspaces
cp server/.env.example server/.env  # then edit it (see below)
cp ui/.env.example ui/.env           # optional: only VITE_API_URL
npm run build:shared                 # the server imports shared/dist; run again after editing shared/
npm run dev                          # API on :4000, UI on :5173
```

Minimum `server/.env` values:

| Variable | Notes |
| --- | --- |
| `DATABASE_URL` | e.g. `postgres://postgres:postgres@localhost:5432/gathered_ladle` (create the empty database first: `createdb gathered_ladle`). Migrations run automatically at startup |
| `JWT_SECRET` | at least 32 random characters, e.g. `openssl rand -base64 48` |
| `SETUP_TOKEN` | at least 16 characters; needed until the first admin exists |

A local PostgreSQL in Docker: `docker run -d -p 5432:5432 -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=gathered_ladle --name gl-pg postgres:16`. No Docker? `npm run db:pg:start -w server` starts a throw-away cluster from the PostgreSQL binaries already installed on the machine (`postgres://postgres@127.0.0.1:54329/postgres`; `db:pg:stop` ends it).

### First run: the Setup Wizard

1. Open <http://localhost:5173>. With zero admin users every route redirects to `/setup`.
2. Enter the `SETUP_TOKEN` from `server/.env`, the owner's name, email and password (8-72 characters), and the business basics (name, currency, timezone, contact info).
3. The wizard creates the first admin and the Settings document, signs you in and lands on `/admin`. The shop starts **closed**. Follow the dashboard onboarding checklist: add categories and dishes, set opening hours, delivery zones and pickup slots, upload a hero image, then switch on **Orders open**.
4. `POST /api/setup` now returns `409` forever, even with the token. You may remove `SETUP_TOKEN` from the environment afterwards.

In development, emails are logged instead of sent. Set `EXPOSE_AUTH_TOKENS_IN_API=true` (never honoured in production) to have verification and reset tokens returned in API responses for local testing.

## Scripts

| Where | Script | What |
| --- | --- | --- |
| root | `npm run dev` | API and UI together (`concurrently`) |
| root | `npm run dev:server` / `dev:ui` | one side only |
| root | `npm run build:shared` | compile `shared/` (required before the server runs) |
| root | `npm run typecheck` | shared, server and ui |
| root | `npm run lint` | ESLint over the whole repo |
| root | `npm test` | unit and integration tests of shared, server and ui (not Playwright) |
| `server` | `dev`, `build`, `start`, `typecheck`, `lint`, `test` | `tsx watch`, `tsc` to `dist/`, `node dist/server.js`, ... |
| `server` | `docs:api` | regenerate `docs/API.md` and `docs/openapi.json` (a test fails when they are stale) |
| `ui` | `dev`, `build`, `preview`, `lint`, `typecheck`, `test` | Vite dev server, production build to `ui/dist`, preview, ... |
| `ui` | `test:e2e` | Playwright against the real API and a throw-away PostgreSQL database |

Run a workspace script from the root with `npm run <script> -w server` (or `-w ui`).

## Testing

- **Vitest:** `npm test`. Shared: schemas and money rules. Server: supertest integration tests against real PostgreSQL (one migrated template database is cloned per test file; factories create the data; there is no seed data). UI: React Testing Library component and logic tests.
- **Playwright:** `npm run test:e2e -w ui`. `ui/e2e/stack.mjs` starts its own API (port 4000) and Vite (port 5173), so stop any dev servers first. Tests create their own data through the API. Uses the pre-installed Chromium (`PW_CHROMIUM` overrides the path); never run `playwright install`.
- **Test database:** the server tests and Playwright need a PostgreSQL server. By default they start a throw-away local cluster from the installed PostgreSQL binaries (`server/scripts/pg-cluster.mjs`, port 54329, data in `/var/tmp/gl-pg`; running as root is handled). To use your own server instead set `TEST_DATABASE_URL` (a superuser URL; the tests create and drop their own `gl_test_*` databases) and `E2E_DATABASE_URL` for Playwright. Nothing is downloaded.

## Documentation

| File | Contents |
| --- | --- |
| [`docs/DATABASE.md`](docs/DATABASE.md) | Every collection, field, validation, index, relationship and invariant, with an ER diagram |
| [`docs/API.md`](docs/API.md) | Every endpoint: auth level, schemas, errors, rate limit |
| [`docs/openapi.json`](docs/openapi.json) | OpenAPI 3.1, generated from the Zod schemas; live at `/api/docs` (Swagger UI) and `/api/docs.json` |
| [`docs/SECURITY.md`](docs/SECURITY.md) | Security review checklist: each requirement, status, implementing file and proving test, plus known gaps |

## Deployment notes

**Domains and cookies.** The session cookie is `SameSite=Lax`, which browsers do not send on cross-site fetches. The UI and API **must share a registrable domain** (for example `shop.example.com` and `api.example.com`, or `example.com/` with `/api` proxied). Set:

- `FRONTEND_URL` to the exact UI origin (scheme + host + port, no trailing slash). It is the only allowed CORS origin, the CSRF `Origin` check and the base of every link in emails.
- `COOKIE_DOMAIN` to the shared parent (for example `.example.com`) when UI and API are on different subdomains; leave empty when they share a host.
- `VITE_API_URL` (build time) to the API's public URL.
- `NODE_ENV=production`, which turns on `Secure` cookies (so serve both sites over **HTTPS**), disables `EXPOSE_AUTH_TOKENS_IN_API` and hides error details.

**Proxy.** The API sets `trust proxy` to `1`: run it behind exactly one reverse proxy / load balancer that sets `X-Forwarded-For`, or rate limiting will key on the proxy's IP. Rate-limit counters are held in process memory, so run one API instance (or add a shared store) until you scale out; see `docs/SECURITY.md` Gaps.

**Email.** In production `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and `SMTP_FROM` are all required; the server refuses to start without them. Order confirmations, status changes, verification and password-reset mails depend on it.

**Storage.** `STORAGE_DRIVER=local` writes uploads to `UPLOAD_DIR` on the API machine's disk. That is **not valid on serverless or ephemeral hosts** (Vercel, Lambda, most container platforms without a volume): files vanish on redeploy or scale-out. Use `STORAGE_DRIVER=s3` with any S3-compatible bucket (AWS S3, Cloudflare R2, MinIO, DigitalOcean Spaces); the S3 variables are listed in [`server/README.md`](server/README.md).

**Static hosting of the UI.** `npm run build -w ui` produces `ui/dist`. Serve it from any static host or CDN with an **SPA fallback**: every path that is not a file must return `index.html` with a 200 (for example nginx `try_files $uri /index.html;`, Netlify `/* /index.html 200`). Cache `/assets/*` (content-hashed) for a year and `index.html` not at all.

**Crawlers, manifest and service worker.** `/admin` and the private customer pages set `noindex, nofollow` at runtime. The API serves `/robots.txt` (disallows `/admin`, points at the sitemap), `/sitemap.xml` (live from available dishes and published services) and `/manifest.webmanifest` (name/colours from settings); the Vite dev/preview servers and the nginx config proxy these three paths to the API. `ui/public/sw.js` is registered in production only and caches **only** hashed `/assets/*` and icons; navigations, `/api/*`, `/uploads/*` and everything under `/admin` always go to the network. Meta/Open Graph tags are set at runtime by the SPA (no SSR), so crawlers that do not run JavaScript will not see them. Audits: `node ui/scripts/audit-stack.mjs` (prod build + seeded API), then `node ui/scripts/lighthouse.mjs` and `node ui/scripts/axe.mjs`; Playwright specs `04-responsive`, `05-a11y`, `06-seo` run in `npm run e2e --workspace ui`. Details in [`docs/SECURITY.md`](docs/SECURITY.md) (9.4-9.8).

**Database.** Migrations (`server/drizzle/*.sql`) are applied at startup, or explicitly with `npm run db:migrate -w server`. The audit log is insert-only at the database level (a trigger rejects `UPDATE` and `DELETE`), so a compromised application account cannot rewrite history. Use a role that owns the schema only for migrations if you want to go further, and set `DB_SSL=true` for managed databases that require TLS. Back up with `pg_dump`; there is no other state except uploaded images (see storage).

**Process.** `SIGTERM` stops accepting connections, finishes in-flight requests and closes the connection pool (forced exit after 10 s). `GET /health` is liveness; `GET /ready` pings the database.
