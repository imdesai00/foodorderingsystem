# Demo seed data (opt-in)

Development and demo data for Gathered Ladle, a small family kitchen in Brooklyn. **It never runs automatically.** The first-run Setup Wizard
(`/setup`) stays the one and only production path; nothing in the server, the Docker image or the migrations calls the seed.

## Run it

```bash
# 1. DATABASE_URL (and JWT_SECRET) set in server/.env or the environment; the script loads server/.env itself.
npm run db:seed -w server                        # empty database only
npm run db:seed:reset -w server                  # wipe everything first, then seed
npm run db:seed -w server -- --with-users --with-orders=80
```

Extra flags go after `--`. The script applies pending migrations, seeds, prints the sign-in details **once**, and exits non-zero with a plain
message if it refuses or fails.

| Flag | Effect |
| --- | --- |
| *(none)* | Seeds an **empty** database: first admin, shop settings, menu, storefront content, images. |
| `--reset` | Truncates every table first (the drizzle migration bookkeeping is kept), restarts the `GL-` order-number sequence and deletes the stored image files, then seeds. |
| `--yes-delete-everything` | Required in addition to `--reset` when `NODE_ENV=production`. |
| `--with-users` | Adds a demo **staff** member (`staff@example.test`) and a demo **customer** (`customer@example.test`, email verified). |
| `--with-orders[=N]` | Adds N (default 60) orders spread over the last 30 days, with a believable status mix, plus 5 catering requests and 4 contact messages. |
| `--no-images` | Skips generating and uploading images (faster; the storefront shows its placeholders). |

## Environment

| Variable | Default | Notes |
| --- | --- | --- |
| `DATABASE_URL` | none (required) | The same variable the server uses. |
| `SEED_ADMIN_EMAIL` | `admin@example.test` | The built-in default is **refused** when `NODE_ENV=production`. |
| `SEED_ADMIN_PASSWORD` | generated | 8 to 72 characters. If unset, a strong random one is generated and printed once. A password you supply is never echoed. |
| `SEED_STAFF_EMAIL` / `SEED_STAFF_PASSWORD` | `staff@example.test` / generated | Only with `--with-users`. |
| `SEED_CUSTOMER_EMAIL` / `SEED_CUSTOMER_PASSWORD` | `customer@example.test` / generated | Only with `--with-users`. |
| `STORAGE_DRIVER`, `UPLOAD_DIR`, `S3_*` | as for the server | Images go through the configured storage driver (local disk or S3-compatible). |
| `NODE_ENV` | `development` | `production` switches on the refusals below. |

## What is seeded

All content lives in `server/seeds/data/*.json` and is validated with the same Zod request schemas as the API (`req.SetupBody`,
`req.SettingsPatchBody`, `req.MenuCreateBody`, `req.HomeContentBody`, ...) before the database is touched. Dishes refer to categories, tags and
allergens **by slug**. Everything is written through the real services (`setup`, `settingsAdmin`, `catalog`, `content`, `media`, `orders`,
`inquiries`), so sanitising, invariants, slot reservation and pricing behave exactly as in production.

- **Shop** (`shop.json`): Gathered Ladle, USD, America/New_York, phone, email, address, 3 social links, hours Monday to Saturday (Sunday closed), 15-minute pickup slots (capacity 4, 90-minute lead, 14 days ahead), 3 delivery zones with postal codes, 8.88% tax, minimums, orders open, an announcement banner and SEO defaults. Two **upcoming closures** are generated relative to today, because a static file cannot hold future dates.
- **Menu** (`menu.json`): 5 categories, 17 tags (dietary, allergen and general), 19 dishes with descriptions, ingredients, prices in cents, three compare-at prices, badges, serves ranges and featured flags.
- **Content** (`content.json`): home hero, trust items, how it works, why us, catering banner, final call to action; 5 testimonials; 6 FAQs with Markdown answers; 3 services with Markdown bodies.
- **Images**: nothing binary is committed. Each picture (logo, social image, hero, catering banner, 17 of the 19 dishes, 3 services) is drawn as SVG from the brand palette, rasterised with `sharp` and uploaded through the real pipeline, so media rows, AVIF/WebP variants and blur placeholders are genuine. The same input always draws the same picture. Two dishes deliberately have no image.
- **`--with-orders`**: pickup (about 72%) and delivery orders with money from `computeTotals`, `slot_usage` consistent with the live orders, a status history row for every transition, `menu_items.order_count` incremented for completed orders, a few open orders (pending, confirmed, ready) from the last hour, and cancellations that release their slot. Orders are deterministic apart from "today". `created_at` is back-dated; `updated_at` is set by a database trigger and will show the seed time.
- An audit log entry (`seed.run`) records that the seed ran. Seeding never sends email.

## Safety

- **Seeding refuses** (exit code 1) when the database already has any user or a settings row. Use `--reset` to start over.
- **`--reset` deletes everything** in the `public` schema. Under `NODE_ENV=production` it is refused unless `--yes-delete-everything` is also given.
- Under `NODE_ENV=production` the script also refuses the built-in default admin email, `--with-users` and `--with-orders`.
- The demo credentials (`*@example.test`, generated passwords) are for development and demos only. **Do not run the seed against a production database.** Real deployments use the Setup Wizard.
- Generated passwords are printed once to the terminal and nowhere else (not logged, not written to disk). Copy them when they appear; `--reset` generates new ones.
- The steps commit one by one (each service owns its transaction). If one fails, the script says so and tells you to run `npm run db:seed:reset -w server`.

## Removing the seed data

On a development machine run `npm run db:seed:reset -w server` (re-seeds) or drop and recreate the database and run the migrations. To go
live from a seeded database, create a fresh empty database and use the Setup Wizard; do not try to clean a demo database by hand. Uploaded
images live under `UPLOAD_DIR` (or the S3 bucket); `--reset` removes the files it knows about.

## Tests

`npx vitest run test/seed.test.ts` (from `server/`) calls `runSeed(options)` from `server/seeds/seed.ts` directly against a private test database.
