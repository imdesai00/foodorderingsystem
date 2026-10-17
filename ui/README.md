# Gathered Ladle: UI

React 19 + TypeScript + Vite + React Router 7 + Tailwind 3. This package holds Part A (customer storefront) and Part B (the role-protected admin panel under `/admin`).

Every piece of business content (name, hours, menu, services, FAQs, announcement, zones, SEO) comes from the API. The only hardcoded text is UI chrome (buttons, labels, error copy). On a fresh database every route redirects to `/setup`.

## Run

```bash
cp server/.env.example server/.env      # set DATABASE_URL, JWT_SECRET, SETUP_TOKEN
npm run dev                             # API on :4000, UI on :5173
```

`ui/.env.example` has the only UI variable, `VITE_API_URL` (default `http://localhost:4000`, no trailing slash). It is read at **build time** (`src/lib/api.ts`); changing it needs a rebuild. Cookies need the UI and API to be same-site; localhost ports qualify. A deployed setup needs a shared registrable domain.

## Setup Wizard and SETUP_TOKEN

On a fresh database `GET /api/setup/status` returns `{needsSetup: true}`, public settings answer 404, and the UI (`SettingsContext`, `App.tsx`) redirects every route to `/setup`. The wizard asks for the `SETUP_TOKEN` from `server/.env` (the API refuses to start without one while no admin exists), the owner's account (password 8-72 characters) and the business basics (name, currency, timezone, contact). It signs the owner in and opens `/admin`, whose dashboard shows an onboarding checklist (categories, dishes, hours, delivery zones, hero image, open ordering) until complete. Afterwards `/setup` redirects away and the API answers `409` to any further attempt.

## Storage and email (server concerns the UI depends on)

- Media URLs from the local storage driver are API-relative (`/uploads/<key>`); `assetUrl()` in `src/lib/api.ts` resolves them against `VITE_API_URL`. S3 URLs are absolute and used as is. Local disk is not valid on serverless/ephemeral hosts; configure the `S3_*` variables described in `server/README.md`.
- Email (order confirmations, tracking links, verification, password reset) is sent by the API; configure `SMTP_*` there. In development emails are only logged, so use `EXPOSE_AUTH_TOKENS_IN_API=true` on the server to get verification/reset tokens in responses.
- Customers must verify their email before they can see order history; the Orders page says so and offers to resend. Guest tracking links keep working without it.

## Design: "Kitchen Ticket"

The visual language is a working kitchen: printed bills of fare, order tickets, rubber stamps, a chalkboard pass. The signature
elements are functional, not decoration: the cart is an order ticket that prints out of the drawer, order status is a pass rail,
the menu is a bill of fare with leader dots, the admin order board holds paper tickets on rails.

| Token / primitive | Where |
| --- | --- |
| Palettes: paper (light) and chalkboard (dark), designed separately | `src/styles/tokens.css`, checked at WCAG AA by `tokens.test.ts` |
| `.scheme-paper` / `.scheme-ink` / `.scheme-invert` (re-declare the tokens on an element; invert = opposite of the page) | `tokens.css` |
| Type: Instrument Serif (display, one weight, never faux-bold), JetBrains Mono (prices, labels, order numbers), Inter (body); metric-matched fallbacks so the font swap moves nothing | `src/styles/index.css`, `tailwind.config.ts` |
| Scale: `text-5xl` to `text-mega` for oversized display type | `tailwind.config.ts` |
| Motion: `--dur-*`, `--ease-*` (out, snap, stamp), `--stagger`; mirrored for GSAP | `tokens.css`, `src/motion/tokens.ts` |
| Layers `z-raised` to `z-toast`; radii stay small (paper is cut, not moulded) | `tailwind.config.ts` |
| `.ticket` + `.ticket-edge-t/b/y` (zig-zag torn edges, CSS mask), `.ticket-lift` (shadow on a wrapper), `.perforation`, `.leader`, `.stamp`, `.pinned`, `.label-mono`, `.rule-double` | `index.css` components layer; shown on `/styleguide` |

Motion uses transform and opacity only; everything is off under `prefers-reduced-motion`. The first page load is never animated
(it is the LCP); later route changes slide in. The kitchen status line (`src/lib/kitchenStatus.ts`) is computed from the owner's
hours, closures and time zone. `node scripts/audit-stack.mjs --dev` serves the seeded stack with the Vite dev server for design work.

## Layout

| Path | What |
| --- | --- |
| `src/styles/tokens.css` | Light and dark tokens (RGB channels), designed separately, contrast-tested in `tokens.test.ts` |
| `src/components/ui/` | Shared components. Pages import only from here. `/styleguide` (dev only) shows every one |
| `src/cart/` | Cart reducer + provider. Stores dish ids and quantities only; prices come from `/api/cart/quote` |
| `src/lib/` | API client (CSRF retry, friendly errors), checkout validation, formatting |
| `src/pages/` | Route components, lazy-loaded |
| `e2e/` | Playwright specs against the real API and a throw-away PostgreSQL database |

## Test

```bash
npx vitest run --root ui                # unit and component tests
cd ui && npx playwright test            # e2e (uses the pre-installed Chromium; never run `playwright install`)
```

Playwright starts its own API and Vite server (`e2e/stack.mjs`, which also creates an empty throw-away PostgreSQL database per run on a local cluster, or on `E2E_DATABASE_URL`'s server) and creates all fixtures through the public API. `npx tsx e2e/dev-seed.ts` fills a running stack with realistic demo data for manual audits.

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
- Service worker (`public/sw.js`, registered in `src/main.tsx` in production only): caches **only** same-origin GET requests for hashed `/assets/*` and icons. Menu data, prices, `/api/*`, `/uploads/*`, page navigations and anything under `/admin` are never touched. Unit-tested in `src/sw.test.ts`. `robots.txt`, `sitemap.xml` and `manifest.webmanifest` are served by the API and proxied by Vite (`SEO_PROXY`, target `VITE_PROXY_TARGET`, default `http://localhost:4000`) and nginx.
- Audits: `node scripts/audit-stack.mjs` then `node scripts/lighthouse.mjs` / `node scripts/axe.mjs`; stop the audit stack before running Playwright (same ports).
- Security checklist: [`docs/SECURITY.md`](../docs/SECURITY.md).
