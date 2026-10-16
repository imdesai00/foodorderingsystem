# Gathered Ladle: UI

React 19 + TypeScript + Vite + React Router 7 + Tailwind 3. This package holds Part A (customer storefront) and Part B (the role-protected admin panel under `/admin`).

Every piece of business content (name, hours, menu, services, FAQs, announcement, zones, SEO) comes from the API. The only hardcoded text is UI chrome (buttons, labels, error copy). On a fresh database every route redirects to `/setup`.

## Run

```bash
cp server/.env.example server/.env      # set MONGO_URL, JWT_SECRET, SETUP_TOKEN
npm run dev                             # API on :4000, UI on :5173
```

`ui/.env.example` has the only UI variable, `VITE_API_URL` (default `http://localhost:4000`, no trailing slash). It is read at **build time** (`src/lib/api.ts`); changing it needs a rebuild. Cookies need the UI and API to be same-site; localhost ports qualify. A deployed setup needs a shared registrable domain.

## Setup Wizard and SETUP_TOKEN

On a fresh database `GET /api/setup/status` returns `{needsSetup: true}`, public settings answer 404, and the UI (`SettingsContext`, `App.tsx`) redirects every route to `/setup`. The wizard asks for the `SETUP_TOKEN` from `server/.env` (the API refuses to start without one while no admin exists), the owner's account (password 8-72 characters) and the business basics (name, currency, timezone, contact). It signs the owner in and opens `/admin`, whose dashboard shows an onboarding checklist (categories, dishes, hours, delivery zones, hero image, open ordering) until complete. Afterwards `/setup` redirects away and the API answers `409` to any further attempt.

## Storage and email (server concerns the UI depends on)

- Media URLs from the local storage driver are API-relative (`/uploads/<key>`); `assetUrl()` in `src/lib/api.ts` resolves them against `VITE_API_URL`. S3 URLs are absolute and used as is. Local disk is not valid on serverless/ephemeral hosts; configure the `S3_*` variables described in `server/README.md`.
- Email (order confirmations, tracking links, verification, password reset) is sent by the API; configure `SMTP_*` there. In development emails are only logged, so use `EXPOSE_AUTH_TOKENS_IN_API=true` on the server to get verification/reset tokens in responses.
- Customers must verify their email before they can see order history; the Orders page says so and offers to resend. Guest tracking links keep working without it.

## Layout

| Path | What |
| --- | --- |
| `src/styles/tokens.css` | Light and dark tokens (RGB channels), designed separately, contrast-tested in `tokens.test.ts` |
| `src/components/ui/` | Shared components. Pages import only from here. `/styleguide` (dev only) shows every one |
| `src/cart/` | Cart reducer + provider. Stores dish ids and quantities only; prices come from `/api/cart/quote` |
| `src/lib/` | API client (CSRF retry, friendly errors), checkout validation, formatting |
| `src/pages/` | Route components, lazy-loaded |
| `e2e/` | Playwright specs against the real API and an in-memory MongoDB |

## Test

```bash
npx vitest run --root ui                # unit and component tests
cd ui && npx playwright test            # e2e (uses the pre-installed Chromium; never run `playwright install`)
```

Playwright starts its own API and Vite server (`e2e/stack.mjs`) and creates all fixtures through the public API. Set `MONGOMS_SYSTEM_BINARY` (path to a local `mongod`) and `MONGOMS_VERSION` (its version) if your network blocks the MongoDB download. `PW_CHROMIUM` overrides the Chromium path. Ports 4000 and 5173 must be free: the e2e stack starts its own API and Vite.

## Admin panel

`/admin` is one lazy bundle (`src/admin/AdminApp.tsx`); none of it ships in the storefront chunks. `RequireRole` sends signed-out visitors to `/login` (and back) and shows a 403 page to signed-in users without the role. Staff see Dashboard, Orders, Catering, Inbox and Customers; admins also get Menu, Categories & Tags, Media, Content, Users, Settings and the Audit log. The API enforces the same roles regardless of what the UI shows.

| Path | What |
| --- | --- |
| `src/admin/AdminLayout.tsx` | Sidebar (drawer on small screens), global search, notifications bell, theme toggle, shortcuts (`/`, `g o`, `g m`, `?`) |
| `src/admin/hooks.ts` | `useUrlState` (URL-synced filters), `usePolledQuery` (30 s while the tab is visible), `useShortcuts` |
| `src/admin/screens/` | One file per screen; supporting code in `src/admin/<area>/` |

The first-run Setup Wizard signs the new owner in and lands on `/admin`.

## Build and deployment

```bash
VITE_API_URL=https://api.example.com npm run build -w ui     # type-checks, then writes ui/dist
npm run preview -w ui                                         # serve the build locally
```

- Serve `ui/dist` from any static host or CDN with an **SPA fallback**: unknown paths must return `index.html` with status 200 (nginx `try_files $uri /index.html;`, Netlify `/* /index.html 200`). Cache `/assets/*` (content-hashed) for a year, never `index.html`.
- The UI and API must share a registrable domain and be served over HTTPS in production; the API's `FRONTEND_URL` must equal this site's exact origin and `COOKIE_DOMAIN` its shared parent (see the root README).
- `/admin` and private customer pages (checkout, orders, tracking, profile, auth, setup) set `<meta name="robots" content="noindex, nofollow">` at runtime (`src/hooks/usePageMeta.ts`). Titles, descriptions and Open Graph tags come from the SEO settings. The sitemap is served by the API at `/sitemap.xml`.
- Service worker policy (spec): a service worker may cache **only static assets**; menu data, prices, any `/api/*` response and anything under `/admin` must never be served from cache. As of this writing the UI ships **no service worker, no `robots.txt` and no web manifest** (only `favicon.svg` in `public/`), so nothing is cached by a worker; adding them is tracked in `docs/SECURITY.md` (Gaps). `public/robots.txt` should contain `Disallow: /admin`.
- Security checklist: [`docs/SECURITY.md`](../docs/SECURITY.md).
