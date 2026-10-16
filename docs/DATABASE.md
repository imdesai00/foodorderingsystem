# Database design (PostgreSQL)

Gathered Ladle stores everything in PostgreSQL 14+ (developed and tested on 16). The schema is defined in
`server/src/db/schema.ts` (Drizzle) and the committed SQL migrations in `server/drizzle/`. Hand-written SQL (extensions,
triggers, trigram and full-text indexes, the order-number sequence) lives in the same migration folder. This document is the
design: every table, column, constraint, index, relationship and invariant, plus the ER diagram.
The raw diagram source is [`er-diagram.mmd`](./er-diagram.mmd) and a rendered copy is [`er-diagram.svg`](./er-diagram.svg) (open it in a browser and zoom).

Conventions used everywhere:

- Primary keys are `uuid` (`gen_random_uuid()`), exposed through the API as opaque strings.
- Every table has `created_at timestamptz` and (except insert-only tables) `updated_at timestamptz`; a trigger keeps `updated_at` current.
- **Money is integer minor units** in `bigint` columns named `*_cents`, always `CHECK (>= 0)`. **Rates are integer basis points** (`tax_rate_bps`).
- Business calendar values (`pickup_date`, closure `date`, event date) are `date`; `HH:MM` clock times are `text` with a format `CHECK`.
- Enumerations are native PostgreSQL enums built from the `@gl/shared` constants.
- Soft delete (`deleted_at`) exists only on `categories` and `menu_items`; uniqueness there is a partial unique index `WHERE deleted_at IS NULL`.
- Emails are stored lower-cased (`CHECK (email = lower(email))`) and compared exactly.
- Text columns carry `CHECK (char_length(...) <= n)` limits mirroring `LIMITS` in `shared/src/limits.ts`; Zod rejects first, the database is the backstop.

## ER diagram

```mermaid
erDiagram
    users ||--o{ user_addresses : "has saved"
    users ||--o{ orders : "places (optional)"
    users ||--o{ order_status_history : "changed by"
    users ||--o{ media : "uploaded"
    users ||--o{ audit_logs : "acted"
    users ||--o{ catering_replies : "wrote"
    users ||--o{ contact_replies : "wrote"

    categories ||--o{ menu_items : "contains"
    menu_items ||--o{ menu_item_tags : "tagged"
    tags ||--o{ menu_item_tags : "applies to"
    menu_items ||--o{ menu_item_images : "shows"
    media ||--o{ menu_item_images : "used by"
    media ||--o{ media_variants : "has"

    orders ||--|{ order_items : "contains"
    menu_items ||--o{ order_items : "snapshotted from"
    orders ||--|{ order_status_history : "progress"
    orders }o..o| slot_usage : "counts toward (date,start)"

    catering_requests ||--o{ catering_replies : "answered by"
    contact_messages ||--o{ contact_replies : "answered by"

    settings ||--|{ business_hours : "weekly"
    settings ||--o{ closures : "closed on"
    settings ||--o{ delivery_zones : "delivers to"
    delivery_zones ||--|{ delivery_zone_postal_codes : "covers"
    settings ||--o{ settings_social_links : "links"
    media |o--o{ settings : "logo / og image"

    home_content ||--o{ home_trust_items : "trust row"
    home_content ||--o{ home_blocks : "how it works / why us"
    media |o--o{ home_content : "hero / catering image"
    media |o--o{ testimonials : "avatar"
    media |o--o{ services : "image"

    users {
        uuid id PK
        text email UK
        text name
        text phone
        text password_hash
        user_role role
        boolean is_active
        boolean is_vip
        boolean email_verified
        text email_verification_token_hash
        timestamptz email_verification_expires_at
        text password_reset_token_hash
        timestamptz password_reset_expires_at
        integer token_version
        timestamptz notifications_seen_at
        timestamptz last_login_at
    }
    user_addresses {
        uuid id PK
        uuid user_id FK
        text label
        text line1
        text line2
        text city
        text postal_code
        text notes
    }
    categories {
        uuid id PK
        text name
        text slug "unique where not deleted"
        text description
        integer sort_order
        boolean is_active
        timestamptz deleted_at
    }
    tags {
        uuid id PK
        text name
        text slug
        tag_kind kind "unique (kind, slug)"
    }
    media {
        uuid id PK
        text storage_key UK
        text url
        text mime_type
        integer size_bytes
        integer width
        integer height
        text blur_data_url
        text alt
        uuid uploaded_by FK
    }
    media_variants {
        uuid media_id PK,FK
        image_format format PK
        integer width PK
        text url
    }
    menu_items {
        uuid id PK
        text slug "unique where not deleted"
        text name
        text description
        bigint price_cents
        bigint compare_at_price_cents
        uuid category_id FK
        text_array ingredients
        text badge
        integer serves_min
        integer serves_max
        boolean available
        boolean featured
        integer sort_order
        integer order_count
        tsvector search "generated, GIN"
        timestamptz deleted_at
    }
    menu_item_tags {
        uuid menu_item_id PK,FK
        uuid tag_id PK,FK
    }
    menu_item_images {
        uuid menu_item_id PK,FK
        integer position PK
        uuid media_id FK
    }
    orders {
        uuid id PK
        text order_number UK
        uuid user_id FK
        text guest_access_token_hash
        text customer_name
        text customer_email
        text customer_phone
        fulfillment_type fulfillment
        date pickup_date
        text pickup_start
        text pickup_end
        text delivery_line1
        text delivery_line2
        text delivery_city
        text delivery_postal_code
        text delivery_zone_name
        text address_notes
        bigint subtotal_cents
        bigint delivery_fee_cents
        bigint tax_cents
        bigint total_cents
        integer tax_rate_bps
        boolean tax_delivery_fee
        char currency
        order_status status
        text cancel_reason
        text internal_notes
        order_source source
        text idempotency_key UK
        text idempotency_request_hash
    }
    order_items {
        uuid order_id PK,FK
        integer position PK
        uuid dish_id FK
        text name
        integer quantity
        bigint unit_price_cents
        bigint line_total_cents
    }
    order_status_history {
        bigint id PK
        uuid order_id FK
        order_status status
        timestamptz at
        uuid by_user_id FK
        text note
    }
    slot_usage {
        date date PK
        text start PK
        integer count
    }
    catering_requests {
        uuid id PK
        text name
        text phone
        text email
        date event_date
        text event_type
        integer guests
        bigint budget_cents
        text preferences
        text message
        catering_status status
        bigint quoted_amount_cents
        text admin_notes
    }
    catering_replies {
        uuid id PK
        uuid request_id FK
        text body
        timestamptz sent_at
        uuid by_user_id FK
    }
    contact_messages {
        uuid id PK
        text name
        text email
        text phone
        text message
        contact_status status
        timestamptz read_at
    }
    contact_replies {
        uuid id PK
        uuid message_id FK
        text body
        timestamptz sent_at
        uuid by_user_id FK
    }
    settings {
        smallint id PK "always 1"
        text business_name
        uuid logo_media_id FK
        char currency
        text locale
        text timezone
        text phone
        text email
        text address
        bigint pickup_min_order_cents
        integer tax_rate_bps
        boolean tax_delivery_fee
        integer slot_length_minutes
        integer lead_time_minutes
        integer days_ahead
        integer capacity_per_slot
        boolean orders_open
        text closed_message
        text banner_text
        boolean banner_active
        banner_tone banner_tone
        text seo_default_title
        text seo_default_description
        uuid seo_og_image_media_id FK
    }
    business_hours {
        smallint settings_id PK,FK
        smallint day PK "0-6"
        text open_time
        text close_time
        boolean closed
    }
    closures {
        smallint settings_id PK,FK
        date date PK
        text reason
    }
    delivery_zones {
        uuid id PK
        smallint settings_id FK
        text name "unique lower(name)"
        bigint fee_cents
        bigint min_order_cents
        integer position
    }
    delivery_zone_postal_codes {
        text postal_code PK "one zone per code"
        uuid zone_id FK
    }
    settings_social_links {
        uuid id PK
        smallint settings_id FK
        text platform
        text url
        integer position
    }
    home_content {
        smallint id PK "always 1"
        text hero_eyebrow
        text hero_headline
        text hero_subheadline
        uuid hero_image_media_id FK
        text hero_primary_cta_label
        text hero_primary_cta_href
        text hero_secondary_cta_label
        text hero_secondary_cta_href
        boolean catering_active
        text catering_title
        text catering_body
        uuid catering_image_media_id FK
        text final_cta_title
        text final_cta_body
    }
    home_trust_items {
        uuid id PK
        integer position
        text icon
        text label
    }
    home_blocks {
        uuid id PK
        block_kind kind "how_it_works | why_us"
        integer position
        text icon
        text title
        text body
    }
    testimonials {
        uuid id PK
        text quote
        text author_name
        text author_detail
        integer rating
        uuid avatar_media_id FK
        boolean published
        integer sort_order
    }
    faqs {
        uuid id PK
        text question
        text answer
        boolean published
        integer sort_order
    }
    services {
        uuid id PK
        text title
        text slug UK
        text summary
        text body
        uuid image_media_id FK
        boolean published
        integer sort_order
    }
    audit_logs {
        uuid id PK
        uuid actor_id FK
        text actor_email
        text action
        text entity_type
        text entity_id
        text summary
        jsonb changes_before
        jsonb changes_after
        text ip
        text request_id
        timestamptz created_at
    }
```

## Enumerations

| Type | Values | Source |
| --- | --- | --- |
| `user_role` | `customer`, `staff`, `admin` | `ROLES` |
| `order_status` | `pending`, `confirmed`, `ready`, `completed`, `cancelled` | `ORDER_STATUSES` |
| `fulfillment_type` | `pickup`, `delivery` | `FULFILLMENT_TYPES` |
| `order_source` | `web`, `agent`, `admin` | `ORDER_SOURCES` |
| `tag_kind` | `dietary`, `allergen`, `general` | `TAG_KINDS` |
| `catering_status` | `new`, `contacted`, `quoted`, `booked`, `declined` | `CATERING_STATUSES` |
| `contact_status` | `new`, `read`, `replied`, `archived` | `CONTACT_STATUSES` |
| `banner_tone` | `info`, `success`, `warning` | `BANNER_TONES` |
| `image_format` | `avif`, `webp`, `jpeg`, `png` | `IMAGE_FORMATS` |
| `block_kind` | `how_it_works`, `why_us` | new, local to `home_blocks` |

A test compares each enum's values with the `@gl/shared` constant so the two can never drift.

## Extensions, functions, triggers, sequences

| Object | Purpose |
| --- | --- |
| `CREATE EXTENSION pg_trgm` | Trigram indexes for the admin order and customer search (`ILIKE '%q%'` stays index-assisted) |
| `set_updated_at()` + `BEFORE UPDATE` trigger on every table that has `updated_at` | `updated_at = now()` for every writer, including raw SQL |
| `orders_number_immutable()` + `BEFORE UPDATE OF order_number` trigger on `orders` | Raises an exception: an order number never changes |
| `audit_logs_immutable()` + `BEFORE UPDATE OR DELETE` trigger on `audit_logs` | Raises an exception: the audit log is insert-only at the database level |
| `order_number_seq` | `nextval` gives the numeric part of `GL-000001`; formatted in the service (`ORDER_NUMBER_PREFIX`, `ORDER_NUMBER_PAD`) |
| `pg_advisory_xact_lock(hashtextextended(key, 0))` (call, not an object) | Serialises concurrent requests carrying the same Idempotency-Key inside the order transaction |

## Tables

### users
Registered accounts. `email` is unique and lower-case (`CHECK email = lower(email)`), 3 to 254 characters. `password_hash` is a bcrypt
hash, never returned by any query that builds a DTO. `role` defaults to `customer`; registration can only create customers.
`token_version` is incremented on password change, deactivation or role change; a JWT carrying an older value is rejected.
`email_verification_*` and `password_reset_*` hold SHA-256 hashes of single-use 32-byte tokens with an expiry (30 minutes).
Indexes: unique `(email)`, `(role, is_active)` (last-active-admin guard), `(created_at DESC)`.

### user_addresses
Saved delivery addresses, at most `LIMITS.maxSavedAddresses` per user (checked in the service inside a transaction with a row lock on the
user). `ON DELETE CASCADE` from `users`. `postal_code` is stored upper-case. Index `(user_id, created_at)`.

### categories
`slug` unique among non-deleted rows (`UNIQUE INDEX ... WHERE deleted_at IS NULL`) so a deleted slug can be reused. Deleting a category
is blocked while non-deleted dishes reference it (service check, plus `ON DELETE RESTRICT` on `menu_items.category_id`).
Index `(deleted_at, is_active, sort_order)`.

### tags
Dietary, allergen and general labels. Unique `(kind, slug)`. Allergen vs non-allergen is carried by `kind`, which is what lets one join
table (`menu_item_tags`) replace the old `tagIds` and `allergenIds` arrays.

### media
One row per uploaded image. `storage_key` unique (random key, no user-supplied names). `mime_type` in (jpeg, png, webp, avif),
`size_bytes` 1 to 5 MiB, `width`/`height` positive, `blur_data_url` is a tiny base64 placeholder. `uploaded_by` references `users`
(`RESTRICT`). **Every column that points at media (`menu_item_images.media_id`, `settings.logo_media_id`,
`settings.seo_og_image_media_id`, `home_content.*_media_id`, `testimonials.avatar_media_id`, `services.image_media_id`) is
`ON DELETE RESTRICT`**: deleting a referenced image fails with `23503`, which the service maps to `409 MEDIA_IN_USE`, and the
"in use by" text is built from those same references.

### media_variants
Responsive derivatives (`format`, `width`, `url`) produced by sharp. Primary key `(media_id, format, width)`, `ON DELETE CASCADE`.

### menu_items
Dishes. `slug` unique among non-deleted rows. `price_cents >= 0`; `compare_at_price_cents` is null or `> price_cents`;
`serves_max` is null or `>= serves_min`; `serves_min`/`serves_max` between 1 and 100; `cardinality(ingredients) <= LIMITS.maxIngredients`.
`order_count` is incremented once when an order containing the dish becomes `completed` (powers the "popular" sort).
`category_id` is `RESTRICT`. Soft delete through `deleted_at`.
`search` is a generated `tsvector` over `name` (weight A) and `description` (weight B) with a GIN index; queries use
`websearch_to_tsquery('simple', $q)` so user input can never be a tsquery operator.
Indexes: unique `(slug) WHERE deleted_at IS NULL`, `(category_id, sort_order)`, `(available) WHERE deleted_at IS NULL`,
`(featured, sort_order) WHERE deleted_at IS NULL`, GIN `(search)`.

### menu_item_tags
Many-to-many between dishes and tags (allergens included). Primary key `(menu_item_id, tag_id)`, so a tag can appear only once per dish.
`ON DELETE CASCADE` from both sides (deleting a tag removes it from dishes). The service checks that the ids supplied as `tagIds` are
non-allergen tags and the ids supplied as `allergenIds` are allergen tags.

### menu_item_images
Ordered images of a dish; `position 0` is the primary image. Primary key `(menu_item_id, position)`, unique `(menu_item_id, media_id)`,
at most `LIMITS.maxImagesPerDish` rows (service check). `ON DELETE CASCADE` from the dish, `RESTRICT` from media.

### orders
An order with its snapshotted money and customer data. `order_number` unique, immutable, matches `^GL-\d{6,}$`. `user_id` is null for
guests (`ON DELETE SET NULL`). `guest_access_token_hash` stores the SHA-256 of the guest tracking token; the token is `HMAC(JWT_SECRET, orderId)`,
returned once and re-derivable for an idempotent replay.
Fulfilment-specific shape is a table `CHECK`:
`pickup` requires `pickup_date/start/end` and forbids every `delivery_*` column and a non-zero fee; `delivery` requires
`delivery_line1`, `delivery_city`, `delivery_postal_code`, `delivery_zone_name` and forbids pickup columns.
Money `CHECK`s: all `*_cents >= 0`, `total_cents = subtotal_cents + delivery_fee_cents + tax_cents`. `tax_rate_bps` between 0 and 10000
and `tax_delivery_fee` are **snapshots** so historical tax stays explainable after settings change; the exact rounding rule
(`computeTotals` in `@gl/shared`) is verified in the service because it is a rounding function, not a constraint.
`status = 'cancelled'` requires a non-empty `cancel_reason`. `idempotency_key` (SHA-256 of scope + client key) is unique where not null;
`idempotency_request_hash` distinguishes "same key, same body" (replay) from "same key, different body" (409).
Indexes: unique `(order_number)`, unique `(idempotency_key) WHERE idempotency_key IS NOT NULL`, `(user_id, created_at DESC)`,
`(customer_email, created_at DESC)`, `(status, created_at DESC)`, `(pickup_date, pickup_start)`, `(created_at DESC)`, and a trigram GIN index on
`lower(order_number || ' ' || customer_name || ' ' || customer_email || ' ' || customer_phone)` used by the admin search.

### order_items
Snapshot of each line (`name`, `unit_price_cents`) so later menu edits never change history. Primary key `(order_id, position)`,
`ON DELETE CASCADE` from the order, `dish_id` references `menu_items` (`RESTRICT`; dishes are only ever soft-deleted).
`CHECK (quantity BETWEEN 1 AND LIMITS.maxLineQuantity)` and `CHECK (line_total_cents = quantity * unit_price_cents)`.
An order has 1 to `LIMITS.maxOrderLines` lines (service check inside the creating transaction). Index `(dish_id)` for "top dishes".

### order_status_history
One row per status change, written in the same transaction as the status update. `at` is the change time, `by_user_id` is null for
guest actions and system changes (`ON DELETE SET NULL`), `note` is optional. Index `(order_id, at)`. The valid transitions are the single table in `@gl/shared`
(`ORDER_TRANSITIONS`); the service applies a compare-and-set (`UPDATE ... WHERE id = $1 AND status = $current RETURNING`) so two
simultaneous clicks cannot both succeed. The latest history row always equals `orders.status` (asserted by tests).

### slot_usage
`(date, start, count)`, primary key `(date, start)`, `CHECK (count >= 0)`. Capacity is enforced by an atomic conditional upsert in the
order transaction: `INSERT ... ON CONFLICT (date, start) DO UPDATE SET count = slot_usage.count + 1 WHERE slot_usage.count < $capacity RETURNING count`
(no row returned means the slot is full). Cancelling an order decrements it (never below zero). A repair query can rebuild it from `orders`.

### catering_requests / catering_replies
Event enquiries. `event_date` is a `date`; `guests` 1 to 10000; `budget_cents` and `quoted_amount_cents` nullable and non-negative.
Replies are rows (`body`, `sent_at`, `by_user_id` -> `users`), `ON DELETE CASCADE` from the request. Indexes `(status, created_at DESC)`, `(event_date)`.

### contact_messages / contact_replies
Inbox messages with the same reply structure. `read_at` is set when staff first open a message. Index `(status, created_at DESC)`.

### settings
Singleton: `id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1)`, so a second row is impossible. Holds business info, currency (`^[A-Z]{3}$`),
locale, IANA timezone (validated in the service with `Intl`), tax (`tax_rate_bps` 0-10000, `tax_delivery_fee`), pickup minimum, the four
pickup-slot numbers (each with a range `CHECK`), `orders_open` (kill switch; fresh installs start closed), `closed_message`, the announcement
banner (`banner_text`, `banner_active`, `banner_tone`) and SEO defaults. Media columns are `RESTRICT` foreign keys.

### business_hours
Exactly one row per weekday: primary key `(settings_id, day)` with `CHECK (day BETWEEN 0 AND 6)`. `CHECK (closed OR close_time > open_time)`
(overnight hours are not supported). `open_time`/`close_time` match `^([01]\d|2[0-3]):[0-5]\d$`. The seven rows are created together with
`settings` and are only ever updated.

### closures
`(settings_id, date)` primary key, so a date can be closed only once. `reason` optional.

### delivery_zones / delivery_zone_postal_codes
A zone has a name (unique case-insensitively), `fee_cents`, `min_order_cents`, display `position`. Postal codes live in their own table
with **`postal_code` as the primary key**: a code can belong to only one zone, enforced by the database (the Mongo version enforced this in a hook).
`ON DELETE CASCADE` from the zone. A zone with no postal codes is rejected by the service. Codes are normalised (upper-case, no spaces).

### settings_social_links
`platform`, `url` (http or https, `CHECK`), `position`. At most `LIMITS.maxSocialLinks` (service).

### home_content, home_trust_items, home_blocks
Singleton homepage content. Hero fields are columns; the CTA pairs are nullable together (`CHECK` that label and href are both null or both set).
`home_trust_items` holds the trust row; `home_blocks` holds both "how it works" and "why us" lists, distinguished by `kind`, with unique
`(kind, position)`. A storefront section is hidden when its rows or text are empty. Replacing home content (`PUT`) is one transaction that
deletes and re-inserts the list rows.

### testimonials, faqs, services
Editable content lists with `published` and `sort_order`. `faqs.answer` and `services.body` are sanitised markdown. `services.slug` is
unique. `testimonials.rating` is null or 1 to 5. Indexes `(published, sort_order)`.

### audit_logs
Insert-only record of every admin mutation. `actor_id` references `users` (`SET NULL` so history survives; `actor_email` is a snapshot),
`changes_before`/`changes_after` are `jsonb` with secrets and password fields redacted before insert, `ip` and `request_id` for tracing.
A trigger rejects `UPDATE` and `DELETE` (the single exception is the `ON DELETE SET NULL` cascade that clears `actor_id` when a user is deleted); no endpoint modifies or removes entries. Indexes `(created_at DESC)`, `(actor_id, created_at DESC)`,
`(entity_type, entity_id, created_at DESC)`, `(action, created_at DESC)`.

## Cross-table invariants and where they are enforced

| Invariant | Enforced by |
| --- | --- |
| Exactly one settings row and one home-content row | `id = 1` primary key + `CHECK` |
| Exactly seven weekday rows | PK `(settings_id, day)` + `CHECK day 0-6` + created together |
| A postal code belongs to at most one delivery zone | PK on `delivery_zone_postal_codes.postal_code` |
| A dish's tag appears once; allergens vs dietary tags | PK `(menu_item_id, tag_id)` + service kind check |
| Slug unique among non-deleted dishes/categories | partial unique indexes |
| A media file in use cannot be deleted | `ON DELETE RESTRICT` on every media FK |
| Order totals add up; lines add up; fulfilment shape; cancel reason | `CHECK` constraints |
| Order numbers never repeat | `order_number_seq` + unique index |
| Duplicate Idempotency-Key returns the first order | unique `idempotency_key` + advisory lock |
| A pickup slot never exceeds capacity | conditional upsert on `slot_usage` in the order transaction |
| Status changes follow the transition table | service compare-and-set + history row in one transaction |
| Last active admin cannot be demoted or deactivated | service, locking the admin rows (`SELECT ... FOR UPDATE`) in one transaction |
| Audit log is insert-only | trigger |
| `updated_at` is always current | trigger |

## Data lifecycle

- No seed data. A fresh database is empty. The Setup Wizard (`POST /api/setup`, `SETUP_TOKEN`) runs in one transaction that takes an advisory lock,
  verifies there are zero admins, and creates the first admin, the `settings` row, its seven `business_hours` rows and the empty `home_content` row.
- Deleting is soft for dishes and categories, hard for everything else the API can delete (testimonials, FAQs, services, tags, media, addresses,
  zones). Orders, order history and audit entries are never deleted.
- Migrations only ever move forward (`npm run db:migrate`); generated SQL is committed and reviewed.
