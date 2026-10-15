# @gl/server

Express 5 + MongoDB API for Gathered Ladle. Contract: [`docs/API.md`](../docs/API.md) / [`docs/openapi.json`](../docs/openapi.json), served live at `/api/docs`.

```
src/config      env validation (fails fast)
src/http        middleware (CSRF, auth, validation, rate limits, errors) and the route registrar
src/routes      controllers: HTTP only
src/services    business logic (pricing, orders, slots, auth, media, stats, agent ...)
src/models      Mongoose models  (docs/DATABASE.md)
```

Every route is mounted **from the shared endpoint registry** (`@gl/shared`), so the path, method, auth level, CSRF rule, validation schema and rate limit that run are exactly the ones documented. Startup throws if an endpoint has no handler.

## Run

```bash
cp .env.example .env        # edit MONGO_URL, JWT_SECRET, SETUP_TOKEN
npm install                 # from the repo root
npm run dev -w server       # tsx watch
npm run build -w server && npm run start -w server
```

Scripts: `dev`, `build`, `start`, `typecheck`, `lint`, `test`, `docs:api` (regenerates `docs/API.md` and `docs/openapi.json`; a test fails when they are stale).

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

Uploads: jpeg/png/webp only, 5 MB max, verified by magic bytes (the declared type is never trusted), re-encoded by sharp (EXIF stripped, max 2000 px, AVIF + WebP variants at 400/800/1600 px, blur placeholder), stored under random keys.

## Email

Set `SMTP_HOST/PORT/USER/PASS/FROM`; they are **required when `NODE_ENV=production`** (the server refuses to start otherwise). Port 465 uses TLS, others use STARTTLS when offered. Outside production with no SMTP configured, emails are logged instead of sent. Mail failures are logged and never fail the request that triggered them.

Sent: order confirmation (with tracking link), every order status change, email verification, password reset / staff invitation, replies to catering and contact messages, and a notice to the business email for new inquiries.

## Deployment notes

- Run behind exactly one proxy (`trust proxy` is `1`); the real client IP drives rate limiting.
- **UI and API must be same-site** (same registrable domain, e.g. `app.example.com` + `api.example.com` with `COOKIE_DOMAIN=.example.com`). The session cookie is `SameSite=Lax`, which browsers will not send on cross-site XHR/fetch.
- `FRONTEND_URL` must exactly equal the UI origin: it is the CORS origin, the CSRF `Origin` check, and the base for email links.
- Indexes are created at startup (`createIndexes`, never dropping). For large deployments build them during deploy and remove the call.
- Give the MongoDB user insert + find only on `auditlogs` if you want insert-only to be enforced by the database rather than by the application.
- `SIGTERM` stops accepting connections, finishes in-flight requests and closes the database (forced exit after 10 s).
- Set `OPENAI_API_KEY` to enable the assistant; without it `/api/agent/chat` returns `503 AI_DISABLED` and settings report `features.aiAssistant: false`.

## Tests

`npm test -w server` runs against a real `mongod` through `mongodb-memory-server` (downloaded on first run). Behind a firewall that blocks the download, point `MONGOMS_SYSTEM_BINARY` at a local `mongod`.
