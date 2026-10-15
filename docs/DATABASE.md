# Gathered Ladle: Database Design

MongoDB via Mongoose 8. Models live in `server/src/models/`, attribute types in `server/src/models/types.ts`,
shared enums/limits/pure rules in `shared/src/`. This document and the models must agree; where the spec was
changed or extended, the change is listed in [Deviations](#deviations-from-the-spec).

## Conventions

| Topic | Rule |
|---|---|
| Money | Integer **minor units** (`...Cents`). Validated as safe integers, `>= 0`. Zero-decimal currencies (JPY) work because formatting uses `Intl` minor-unit digits (`formatMoney`), not a hardcoded `/100`. |
| Rates | Integer **basis points** (`taxRateBps`, 0..10000). |
| Timestamps | `createdAt`/`updatedAt` on every collection. Exception: `AuditLog` has `createdAt` only (rows never change). |
| IDs | ObjectId, except singletons (fixed string `_id`) and `Counter` (`_id` = counter name). JSON output exposes `id`, drops `_id`/`__v`. |
| Secrets | `passwordHash`, `*TokenHash`, `guestAccessTokenHash`, `idempotencyRequestHash` are `select: false` **and** stripped in `toJSON`. |
| Free text | Sanitised by Mongoose **setters** (`sanitize-html`, no tags), trimmed, capped (default 2000). Markdown fields (`Faq.answer`, `ServiceOffering.body`) have raw HTML removed; the UI renderer must also keep raw HTML disabled. Enforced at the model, so no code path can skip it. |
| Soft delete | `deletedAt: Date \| null`. **Always stored as an explicit `null`** (schema default). The partial indexes depend on this (see below). |
| Dates | Instants are `Date`. Business calendar dates are `YYYY-MM-DD` strings in the business timezone; times are `HH:mm` 24h. |
| Filter injection | `mongoose.set('sanitizeFilter', true)` is set in `models/index.ts`. It rewrites **every** operator in a query filter into a literal `$eq`, so server-authored operators must opt in with `op({ $in: ids })` (`mongoose.trusted`). Never pass request-derived values through `op()`. `$text` also needs `op()`. |
| Indexes | Declared in schemas. Use `syncAllIndexes()` in tests/deploys. Production should run with `autoIndex: false` and build indexes during deploy. |

## ER diagram

```mermaid
erDiagram
    User ||--o{ Order : "places (userId, optional)"
    User ||--o{ Media : "uploadedBy"
    User ||--o{ AuditLog : "actorId"
    User ||--o{ CateringRequest : "replies.byUserId"
    User ||--o{ ContactMessage : "replies.byUserId"
    Category ||--o{ MenuItem : "categoryId"
    Tag ||--o{ MenuItem : "tagIds (non-allergen)"
    Tag ||--o{ MenuItem : "allergenIds (kind=allergen)"
    Media ||--o{ MenuItem : "imageIds"
    MenuItem ||--o{ Order : "items.dishId (snapshotted)"
    Media o|--o| Settings : "logoMediaId, seo.ogImageMediaId"
    Media o|--o{ HomeContent : "hero / cateringBanner image"
    Media o|--o{ Testimonial : "avatarMediaId"
    Media o|--o{ ServiceOffering : "imageMediaId"
    Counter ||--o{ Order : "orderNumber sequence"
    Settings ||--|| HomeContent : "both singletons"

    User { ObjectId _id PK
      string email UK
      string role "customer|staff|admin"
      int tokenVersion }
    Category { string slug "unique where deletedAt null"
      date deletedAt }
    Tag { string kind "dietary|allergen|general"
      string slug "unique per kind" }
    Media { string storageKey UK
      int width
      int height }
    MenuItem { string slug "unique where deletedAt null"
      int priceCents
      ObjectId categoryId FK
      int orderCount }
    Order { string orderNumber UK
      string fulfillment
      string status
      int totalCents
      string idempotencyKey "unique sparse" }
    Counter { string _id PK
      int seq }
    Settings { string _id "settings (singleton)" }
    HomeContent { string _id "home (singleton)" }
    AuditLog { ObjectId actorId FK
      string action
      date createdAt "insert-only" }
```

Embedded (not collections): `User.savedAddresses`, `Order.items/statusHistory/pickupSlot/deliveryAddress`,
`CateringRequest.replies`, `ContactMessage.replies`, all of `Settings` and `HomeContent`.
`SlotUsage` is a derived counter, not a source of truth: orders are.
`Order.items` are **snapshots** (name and prices copied), so editing or deleting a dish never alters history.

---

## Collections

### User (`users`)
| Field | Type / validation | Default |
|---|---|---|
| email | string, lowercased, trimmed, valid email, <=254, **unique** | |
| name | string 1-120, sanitised | |
| phone | string <=40 | |
| passwordHash | string, required, `select:false` (bcrypt) | |
| role | `customer\|staff\|admin` | `customer` |
| isActive, isVip, emailVerified | boolean | `true`, `false`, `false` |
| emailVerificationTokenHash / ExpiresAt, passwordResetTokenHash / ExpiresAt | SHA-256 hex / Date, `select:false` | |
| tokenVersion | integer >= 0 | `0` |
| savedAddresses[] | `{_id, label<=60, line1, line2?, city, postalCode (uppercased), notes?}`, **max 10** | `[]` |
| notificationsSeenAt, lastLoginAt | Date | |

Indexes: `{email:1}` unique · `{role:1,isActive:1}` · `{createdAt:-1}`.
Invariants (service layer, Phase 3): `tokenVersion` increments on password change, deactivation and role change;
registration always creates `customer`; the last active admin can never be demoted or deactivated.

### Category (`categories`)
`name` (1-120), `slug` (kebab-case), `description?` (<=2000), `sortOrder` int (0), `isActive` (true), `deletedAt` (null).
Indexes: `{slug:1}` **unique, partial** `{deletedAt: {$type:'null'}}` · `{deletedAt:1,isActive:1,sortOrder:1}`.
Invariant (service): a category with live dishes cannot be deleted.

### Tag (`tags`)
`name` (<=60), `slug`, `kind` `dietary|allergen|general` (default `general`).
Index: `{kind:1,slug:1}` unique. The same slug may exist in different kinds.

### Media (`media`)
`storageKey` (**unique**), `url`, `mimeType` (jpeg/png/webp/avif), `sizeBytes` (1..5 MiB), `width`, `height` (>=1),
`blurDataUrl` (<=4000 chars), `alt` (<=200, default empty), `variants[{format,width,url}]`, `uploadedBy -> User` (required).
Index: `{createdAt:-1}`. Invariant (service): cannot delete while referenced (409).

### MenuItem (`menuitems`)
| Field | Rule |
|---|---|
| slug | kebab-case; unique among live dishes |
| name 1-120, description <=2000 | sanitised |
| priceCents | int >= 0 |
| compareAtPriceCents? | int, **must be > priceCents** |
| categoryId | ObjectId -> Category, **must reference a non-deleted category** (checked on create/change) |
| tagIds[] | **must be non-allergen Tags** |
| allergenIds[] | **must be Tags of kind `allergen`**; no tag may appear twice across both arrays |
| ingredients[] | strings <=60, max 60 |
| imageIds[] | Media refs, max 10, first is primary |
| badge? <=30, servesMin?/servesMax? | ints 1..100, `servesMax >= servesMin` |
| available, featured | booleans (true, false) |
| sortOrder | int (0) |
| orderCount | int >= 0, incremented once when an order containing the dish reaches `completed` |
| deletedAt | null |

Indexes: `{slug:1}` unique partial (live) · `{categoryId:1,sortOrder:1}` · `{available:1,deletedAt:1}` ·
`{featured:1,deletedAt:1,sortOrder:1}` (home carousel; added) · text `{name,description}` (default English stemming; stop-words dropped).

### Counter (`counters`)
`_id` (name), `seq`. `nextSequence(name)` is a single `findOneAndUpdate({$inc}, {upsert})`, so it is atomic.
`nextOrderNumber()` returns `GL-` + zero-padded 6 digits (`GL-000001`). Numbers are **never reused**, and gaps are possible if an order fails after the number was issued.

### SlotUsage (`slotusages`)
`date` (YYYY-MM-DD), `start` (HH:mm), `count` (int >= 0). Unique `{date:1,start:1}`.
Replaces count-then-insert capacity checks. `reserveSlot(date,start,capacity)` is one `findOneAndUpdate({count:{$lt:capacity}},{$inc:1},{upsert})`;
a duplicate-key error from the upsert means the row exists at capacity, so the reservation is refused. `releaseSlot` decrements (floor 0).
Service contract (Phase 3): reserve **before** inserting the order, release if the insert fails, release on cancel. Delivery orders never touch it.

### IdempotencyLock (`idempotencylocks`)
`_id` (SHA-256 of scope + Idempotency-Key), `requestHash`, `createdAt` with a **60 s TTL**. Held only while one request is creating an order, so a duplicate (double click, retry) waits for the original and then replays its stored result instead of racing it for slot capacity. Disposable by design: completed orders are replayed from `Order.idempotencyKey`.

### Order (`orders`)
| Field | Rule |
|---|---|
| orderNumber | `GL-\d{6,}`, unique, immutable |
| userId? | ref User |
| guestAccessTokenHash | SHA-256 of the guest tracking token, `select:false` |
| customerName, customerEmail (lowercased), customerPhone | required |
| fulfillment | `pickup\|delivery` |
| pickupSlot | `{date YYYY-MM-DD (calendar-valid), start HH:mm, end HH:mm}` |
| deliveryAddress | `{line1, line2?, city, postalCode}` |
| deliveryZoneName | string |
| addressNotes | <=2000 |
| items[] | `{dishId, name, quantity 1..99, unitPriceCents, lineTotalCents}`, 1..50 lines |
| subtotalCents, deliveryFeeCents, taxCents, totalCents | integer money |
| taxRateBps, taxDeliveryFee | snapshot of the rule used (spec addition) |
| currency | uppercase ISO code |
| status | `pending\|confirmed\|ready\|completed\|cancelled` (default `pending`) |
| statusHistory[] | `{status, at, byUserId?, note?}` <=20 |
| cancelReason?, internalNotes | <=2000 |
| source | `web\|agent\|admin` (analytics only; never used for authorisation) |
| idempotencyKey | string <=128; unique **sparse** |
| idempotencyRequestHash | `select:false` (spec addition) |

Indexes: `{orderNumber:1}` unique · `{idempotencyKey:1}` unique sparse · `{userId:1,createdAt:-1}` · `{customerEmail:1,createdAt:-1}` ·
`{status:1,createdAt:-1}` · `{pickupSlot.date:1,pickupSlot.start:1}` · `{createdAt:-1}` (admin list/export, added).

**Invariants enforced by the model on every validate** (a hand-built or buggy order cannot be saved):
1. `pickup` => `pickupSlot` present, no `deliveryAddress`, `deliveryFeeCents == 0`.
2. `delivery` => `deliveryAddress` and `deliveryZoneName` present, no `pickupSlot`.
3. `lineTotalCents == quantity * unitPriceCents` per line; `subtotalCents == sum(lineTotalCents)`.
4. `taxCents == round_half_up((subtotal [+ fee if taxDeliveryFee]) * taxRateBps / 10000)`, **once per order**.
5. `totalCents == subtotal + deliveryFee + tax`.
6. `statusHistory` is non-empty (seeded with the initial status on create), its last entry equals `status`, and every consecutive pair is allowed by `ORDER_TRANSITIONS`.
7. `status == cancelled` => `cancelReason` present.

### CateringRequest (`cateringrequests`)
`name`, `phone`, `email`, `eventDate` (Date), `eventType?`, `guests` int 1..10000, `budgetCents?`, `preferences`, `message`,
`status` `new|contacted|quoted|booked|declined` (new), `quotedAmountCents?`, `adminNotes`, `replies[{_id, body, sentAt, byUserId}]`.
Indexes: `{status:1,createdAt:-1}` · `{eventDate:1}`.

### ContactMessage (`contactmessages`)
`name`, `email`, `phone?`, `message` (1-2000), `status` `new|read|replied|archived` (new), `readAt?`, `replies[]` (as above).
Index: `{status:1,createdAt:-1}`.

### Settings (`settings`, singleton `_id: "settings"`)
`_id` is fixed, validated and immutable, so a second document can neither be created (validator) nor inserted (duplicate key).

| Group | Fields and rules |
|---|---|
| Business | `businessName` (required), `logoMediaId?`, `currency` (must be in `Intl.supportedValuesOf('currency')`), `locale` (`en-US`), `timezone` (valid IANA zone), `phone`, `email` (valid or empty), `address`, `socialLinks[{platform,url(http/https only)}]` max 12 |
| Hours | `weeklyHours[{day 0-6, open, close, closed}]`: **exactly 7 entries, one per day**; open day needs `close > open` (no overnight). Default: all 7 days closed |
| Closures | `closures[{date, reason?}]`, calendar-valid, **unique dates**, max 400 |
| Delivery | `deliveryZones[{name, postalCodes[], feeCents, minOrderCents}]`: unique names (case-insensitive), >=1 code each, codes normalised to UPPERCASE without whitespace, **a postal code may be in only one zone**, max 50 zones |
| Orders | `pickupMinOrderCents` (0), `taxRateBps` (0), `taxDeliveryFee` (false) |
| Pickup | `pickupSlots{slotLengthMinutes 5..240 (30), leadTimeMinutes 0..10080 (60), daysAhead 0..90 (7), capacityPerSlot 1..1000 (3)}` |
| Storefront | `ordersOpen` (**false** until the owner opens the shop), `closedMessage`, `announcementBanner{text, active, tone info\|success\|warning}`, `seo{defaultTitle<=70, defaultDescription<=320, ogImageMediaId?}` |

`getSettings()` returns the document or `null`. `null` means setup has not completed.

### HomeContent (`homecontents`, singleton `_id: "home"`)
`hero{eyebrow, headline, subheadline, imageMediaId?, primaryCta?{label,href}, secondaryCta?}`, `trustItems[{icon,label}]` (<=8),
`howItWorks[{icon,title,body}]` (<=6), `whyUs[{icon,title,body}]` (<=8), `cateringBanner{active,title,body,imageMediaId?}`, `finalCta{title,body}`.
**Every field is optional** and an empty value hides that section. CTA `href` must be a site-relative path (`/menu`, never `//host`) or `http(s)://`. `javascript:` is rejected. `icon` is a kebab-case key.

### Testimonial / Faq / ServiceOffering
- **Testimonial**: `quote`, `authorName`, `authorDetail?`, `rating?` int 1-5, `avatarMediaId?`, `published` (false), `sortOrder`. Index `{published:1,sortOrder:1}`.
- **Faq**: `question`, `answer` (markdown, HTML stripped), `published` (false), `sortOrder`. Index `{published:1,sortOrder:1}`.
- **ServiceOffering**: `title`, `slug` (**unique**), `summary`, `body` (markdown), `imageMediaId?`, `published` (false), `sortOrder`. Indexes `{slug:1}` unique, `{published:1,sortOrder:1}`.

### AuditLog (`auditlogs`)
`actorId` (-> User), `actorEmail` (snapshot), `action`, `entityType`, `entityId`, `summary`, `changes{before,after}`, `ip`, `requestId`, `createdAt`.
- Every field is `immutable`.
- `changes` is passed through `redactSecrets` (keys matching password/secret/token/hash/authorization/cookie/api-key become `[REDACTED]`, recursively).
- Mongoose middleware rejects `updateOne/updateMany/replaceOne/findOneAndUpdate/findOneAndReplace/findOneAndDelete/deleteOne/deleteMany`, document `deleteOne`, and `save()` on an existing document.
- **Limit:** this is application-level protection. Anything using the raw driver (`Model.collection`) or a DB shell bypasses it. In production, give the app's MongoDB user `insert` + `find` only on this collection (a custom role) so insert-only is enforced by the database.
- Indexes: `{createdAt:-1}` · `{actorId:1,createdAt:-1}` · `{entityType:1,entityId:1,createdAt:-1}` · `{action:1,createdAt:-1}`.

---

## Business rules (implemented as pure functions in `/shared`, tested)

1. **Tax**: `computeTotals` / `applyBps`. Round half-up, integer math, once per order. Base = subtotal (+ delivery fee when `taxDeliveryFee`). Tax is **added on top** of listed prices (tax-exclusive pricing).
2. **Pickup slot validity** (`checkPickupSlot` / `generateSlots`): valid only if the date is a real calendar date, within `daysAhead` and not in the past, not a closure date, on an open weekday, inside `open..close`, **aligned to the slot grid** (`open + k*slotLength`, exact length), at least `leadTimeMinutes` after "now" (compared in the business timezone), and below `capacityPerSlot` (the caller supplies the non-cancelled count).
3. **Delivery** (`findDeliveryZone`): the normalised postal code must be in exactly one zone; fee and minimum come from that zone.

## Known limitations and open decisions (flagged, not silently decided)

1. **Slot capacity** is enforced atomically by `SlotUsage` (approved). Residual risk: if the process dies between reserve and order insert, a place leaks until a reconciliation job recomputes counts from non-cancelled orders. Phase 3 will ship that job.
2. **DST.** Lead-time arithmetic uses wall-clock minutes in the business timezone, so across a DST change a lead time can be off by up to one hour on that single day. Acceptable for pickup slots; stated so nobody is surprised.
3. **Overnight hours** (close after midnight) are unsupported: `close` must be after `open`. A late-night kitchen needs a split-day model.
4. **Partial index on `deletedAt: null`.** Implemented as `{deletedAt: {$type:'null'}}` with `deletedAt` defaulting to an explicit `null`. This matches only documents where the field exists and is null. Documents inserted outside Mongoose without the field would escape the uniqueness rule. `db.test.ts` asserts both the index definition and the stored null. **These tests could not be executed in the build sandbox (see Phase 1 report).**
5. **Text search** uses the default English analyzer (stemming, stop-words). Dish names in other languages will search poorly. Switching to `default_language: 'none'` trades that for no stemming.
6. **`orderCount`** is a denormalised counter. If an order is un-completed it is not decremented (statuses are terminal, so this cannot happen under the current transition table).

## Deviations from the spec

| # | Change | Reason |
|---|---|---|
| 1 | `Order.idempotencyRequestHash` (new) | The spec says "same key + same body returns the original", which implies different body must be detected. Without a body hash that is impossible. |
| 2 | `Order.taxRateBps`, `Order.taxDeliveryFee` (new snapshots) | Without them, historical tax cannot be verified after Settings change, and invariant 4 cannot be enforced. |
| 3 | `Order.idempotencyKey` stores a **SHA-256 of (scope + client key)**, not the raw header | The index is global; two customers sending the same key string must not collide or read each other's orders. Scope = user id or email. |
| 4 | Quantity capped at 99, lines at 50, `statusHistory` at 20 | Spec only says `>= 1`. Unbounded arrays are a document-size and abuse risk. |
| 5 | `socialLinks[]` shape `{platform,url}`; banner `tone` enum `info\|success\|warning`; `Media.mimeType` also allows `avif` | Spec named the fields without defining them. |
| 6 | Settings defaults: `ordersOpen=false`, all days closed, no zones | A fresh install must not accept orders by accident. |
| 7 | `Settings.taxIncludesDeliveryFee` renamed to `taxDeliveryFee` (also the `Order` snapshot) | The old name suggested tax-inclusive pricing; it means "the delivery fee is taxable". Renamed with your approval before the API contract froze. |
| 8 | Extra indexes: `Order {createdAt:-1}`, `MenuItem {featured,deletedAt,sortOrder}`, `User {role,isActive}` | Admin list/export, home carousel and last-admin guard queries. |
| 9 | `/shared` holds enums, limits, patterns and pure rules now; Zod request schemas arrive with the API contract in Phase 2 | Phase 1 has no request payloads. Limits are already centralised in `shared/src/limits.ts` so models and Zod cannot drift. |
| 10 | The `ui` workspace is added in Phase 4 | Nothing to put in it yet. |
