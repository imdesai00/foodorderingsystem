# Gathered Ladle: UI

React 19 + TypeScript + Vite + React Router 7 + Tailwind 3. This package is Part A (customer storefront). The admin panel arrives in Phase 5.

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
