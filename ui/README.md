# Gathered Ladle: UI

React 19 + TypeScript + Vite + React Router 7 + Tailwind 3. This package holds Part A (customer storefront) and Part B (the role-protected admin panel under `/admin`).

Every piece of business content (name, hours, menu, services, FAQs, announcement, zones, SEO) comes from the API. The only hardcoded text is UI chrome (buttons, labels, error copy). On a fresh database every route redirects to `/setup`.

## Run

```bash
cp server/.env.example server/.env      # set MONGO_URL, JWT_SECRET, SETUP_TOKEN
npm run dev                             # API on :4000, UI on :5173
```

`ui/.env.example` has `VITE_API_URL` (default `http://localhost:4000`). Cookies need the UI and API to be same-site; localhost ports qualify. A deployed setup needs a shared registrable domain.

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

Playwright starts its own API and Vite server (`e2e/stack.mjs`) and creates all fixtures through the public API. Set `MONGOMS_SYSTEM_BINARY` and `MONGOMS_VERSION` if your network blocks the MongoDB download.

## Admin panel

`/admin` is one lazy bundle (`src/admin/AdminApp.tsx`); none of it ships in the storefront chunks. `RequireRole` sends signed-out visitors to `/login` (and back) and shows a 403 page to signed-in users without the role. Staff see Dashboard, Orders, Catering, Inbox and Customers; admins also get Menu, Categories & Tags, Media, Content, Users, Settings and the Audit log. The API enforces the same roles regardless of what the UI shows.

| Path | What |
| --- | --- |
| `src/admin/AdminLayout.tsx` | Sidebar (drawer on small screens), global search, notifications bell, theme toggle, shortcuts (`/`, `g o`, `g m`, `?`) |
| `src/admin/hooks.ts` | `useUrlState` (URL-synced filters), `usePolledQuery` (30 s while the tab is visible), `useShortcuts` |
| `src/admin/screens/` | One file per screen; supporting code in `src/admin/<area>/` |

The first-run Setup Wizard signs the new owner in and lands on `/admin`.
