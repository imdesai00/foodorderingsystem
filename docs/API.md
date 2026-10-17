# Gathered Ladle: API contract

> **Generated** from `shared/src/api/` by `npm run docs:api`. Do not edit by hand; a test fails if this file is stale.
> Machine-readable: [`docs/openapi.json`](./openapi.json) (OpenAPI 3.1), served live at `/api/docs` (Swagger UI) and `/api/docs.json`.

113 endpoints. Every request schema below is the same Zod object the server validates with in Phase 3 and the UI validates with in Phase 4.

## Conventions

- **Success** `{ "success": true, "data": ..., "message"?: string }`. **Error** `{ "success": false, "code", "message", "details"?, "statusCode" }`. `ApiError(status, message, code, details)` on the server.
- **Money** is always integer minor units (`...Cents`) next to a `currency` field; the UI formats with `Intl.NumberFormat`. **Rates** are integer basis points. **Dates** are ISO 8601; business calendar dates are `YYYY-MM-DD` in the business timezone.
- **Lists**: `?page=&limit=` (limit max 100), `q`, `sort`; response `{ items, page, limit, total, totalPages }`.
- **Session**: httpOnly cookie `gl_session` (Secure in production, SameSite=Lax). Payload `{sub, tokenVersion}`; role and isActive are re-read from the database on every request. The token is never in the body in production.
- **CSRF**: every non-GET needs header `X-CSRF-Token` equal to the readable `gl_csrf` cookie (double submit), and `Origin` must equal `FRONTEND_URL`. Call `GET /api/auth/csrf` first to obtain the cookie.
- **Query strings** are parsed by Zod into `req.validated.query`; controllers never read `req.query`. Query booleans are the strings `true`/`false`.
- **Route order**: `/reorder`, `/export.csv` and other static segments are declared before `/:id` siblings (a test enforces it).

### Auth levels

| Level | Meaning |
|---|---|
| `public` | Public |
| `optional` | Optional session |
| `user` | Signed in |
| `verified` | Signed in + verified email |
| `staff` | Staff or Admin |
| `admin` | Admin only |
| `setup` | SETUP_TOKEN |

`optional` = works anonymously, uses the session if present. `verified` = customer must have `emailVerified` (staff/admin are exempt). Staff may call every `staff` route; `admin` routes are admin-only. Roles are checked from the database, never from the token.

### Rate limits

Limits marked *proposed* are not in the original spec and are for review.

| Name | Limit |
|---|---|
| global | Global: 1200 / 15 min per IP |
| login | 10 / 15 min per IP + email |
| register *(proposed)* | 10 / hour per IP |
| forgot *(proposed)* | 5 / 15 min per IP + email |
| token *(proposed)* | 10 / 15 min per IP |
| setup *(proposed)* | 5 / 15 min per IP |
| orders *(proposed)* | 20 / 15 min per IP |
| track *(proposed)* | 60 / 15 min per IP |
| inquiry *(proposed)* | 5 / hour per IP |
| agent | 20 / min per IP; slow-down after 4 requests (+400 ms each, max 8 s) |
| upload *(proposed)* | 60 / hour per user |
| export *(proposed)* | 10 / 15 min per user |

### Error codes

| Code | HTTP | Meaning |
|---|---|---|
| `VALIDATION_ERROR` | 400 | Body, query or params failed schema validation. `details` holds per-field issues. |
| `BAD_REQUEST` | 400 | Malformed request that is not a schema problem. |
| `IDEMPOTENCY_KEY_REQUIRED` | 400 | POST /orders without a valid Idempotency-Key header. |
| `TOKEN_INVALID` | 400 | Reset / verification / setup token is wrong, expired or already used. |
| `UPLOAD_INVALID` | 400 | Upload is not a real jpeg/png/webp (magic-byte check) or is corrupt. |
| `AUTH_REQUIRED` | 401 | No valid session. |
| `AUTH_INVALID_CREDENTIALS` | 401 | Generic login failure (wrong password, unknown email, inactive account, all identical). |
| `FORBIDDEN` | 403 | Authenticated but not allowed (role too low or not the owner). |
| `CSRF_INVALID` | 403 | Missing/mismatched X-CSRF-Token or Origin not allowed. |
| `EMAIL_NOT_VERIFIED` | 403 | Customer must verify their email before using /orders/me. |
| `SETUP_TOKEN_INVALID` | 403 | SETUP_TOKEN missing or wrong. |
| `NOT_FOUND` | 404 | Resource does not exist (or is not visible to the caller). |
| `CONFLICT` | 409 | Unique constraint, e.g. slug already used. |
| `EMAIL_TAKEN` | 409 | Registration email already exists. |
| `SETUP_ALREADY_DONE` | 409 | An admin already exists; setup is permanently closed. |
| `IDEMPOTENCY_KEY_REUSED` | 409 | Same Idempotency-Key with a different request body. |
| `IDEMPOTENCY_IN_PROGRESS` | 409 | The original request with this key is still being processed after 5 s; retry shortly. |
| `ORDER_NOT_CANCELLABLE` | 409 | Customer/guest cancel is only allowed while pending. |
| `ORDER_INVALID_TRANSITION` | 409 | Status change not allowed by the transition table. |
| `MEDIA_IN_USE` | 409 | Media is referenced by dishes/content/settings. |
| `CATEGORY_IN_USE` | 409 | Category still has dishes. |
| `LAST_ADMIN` | 409 | Would leave zero active admins. |
| `SELF_MODIFICATION_FORBIDDEN` | 409 | Admin cannot demote or deactivate themselves. |
| `PAYLOAD_TOO_LARGE` | 413 | JSON/urlencoded body above 1 MB. |
| `UPLOAD_TOO_LARGE` | 413 | File above 5 MB. |
| `UNSUPPORTED_MEDIA_TYPE` | 415 | Content-Type not allowed. |
| `ORDER_UNKNOWN_DISH` | 422 | A dish id does not exist or was deleted. |
| `ORDER_DISH_UNAVAILABLE` | 422 | A dish is currently unavailable. |
| `ORDERS_CLOSED` | 422 | ordersOpen is false. |
| `ORDER_BELOW_MINIMUM` | 422 | Subtotal below the pickup/zone minimum. |
| `ORDER_SLOT_UNAVAILABLE` | 422 | Slot violates hours/closure/lead time/daysAhead/grid or is full. |
| `ORDER_OUT_OF_DELIVERY_ZONE` | 422 | Postal code is not in any delivery zone. |
| `RATE_LIMITED` | 429 | Too many requests. `Retry-After` header is set. |
| `INTERNAL_ERROR` | 500 | Unexpected error. No stack trace is ever returned in production. |
| `AI_UPSTREAM` | 502 | The AI provider failed. |
| `AI_DISABLED` | 503 | OPENAI_API_KEY is not configured. |
| `SERVICE_UNAVAILABLE` | 503 | /ready: database not reachable. |

`details` for `VALIDATION_ERROR` is `[{ path: string[], message: string }]`. The UI maps `code` to friendly copy and never renders `message`.

---

## Endpoints

- [System](#system)
- [Auth](#auth)
- [Public content](#public-content)
- [Menu](#menu)
- [Fulfillment & cart](#fulfillment--cart)
- [Orders](#orders)
- [Inquiries](#inquiries)
- [AI assistant](#ai-assistant)
- [Admin: Dashboard](#admin-dashboard)
- [Admin: Orders](#admin-orders)
- [Admin: Menu](#admin-menu)
- [Admin: Categories & Tags](#admin-categories--tags)
- [Admin: Media](#admin-media)
- [Admin: Content](#admin-content)
- [Admin: Catering](#admin-catering)
- [Admin: Inbox](#admin-inbox)
- [Admin: Customers](#admin-customers)
- [Admin: Users](#admin-users)
- [Admin: Settings](#admin-settings)
- [Admin: Audit](#admin-audit)

## System

### `GET /health`

**Liveness**

- **Auth:** Public
- **Rate limit:** Exempt from the global limit
- **operationId:** `system_health`
- **Response 200** `data` [`Health`]:
  - `status`: `ok`
- **Errors:** `INTERNAL_ERROR`

### `GET /ready`

**Readiness (pings the database)**

- **Auth:** Public
- **Rate limit:** Exempt from the global limit
- **operationId:** `system_ready`
- **Response 200** `data` [`Health`]:
  - `status`: `ok`
- **Errors:** `INTERNAL_ERROR`, `SERVICE_UNAVAILABLE`

### `GET /api/auth/csrf`

**Issue the CSRF double-submit cookie**

ADDED (not in the original spec). Sets the readable `gl_csrf` cookie and returns the same value; the client sends it back as `X-CSRF-Token` on every non-GET. Required before the first POST (login, setup, guest checkout).

- **Auth:** Public
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `system_csrf`
- **Response 200** `data` [`Csrf`]:
  - `csrfToken`: string
- **Errors:** `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/setup/status`

**Is first-run setup still needed?**

`needsSetup` is true while zero admin users exist.

- **Auth:** Public
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `system_setupStatus`
- **Response 200** `data` [`SetupStatus`]:
  - `needsSetup`: boolean
- **Errors:** `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/setup`

**First-run setup: create first admin and Settings**

Requires `setupToken` equal to SETUP_TOKEN. Works only while zero admins exist (atomic check); afterwards always 409.

- **Auth:** SETUP_TOKEN + CSRF
- **Rate limit:** 5 / 15 min per IP
- **operationId:** `system_setup`
- **Body** (application/json) [`SetupBody`]:
  - `setupToken`: string (len 1..200)
  - `admin`: { name: string (len 1..120); email: string (email, len 0..254); password: string (len 8..72) }
  - `business`: { businessName: string (len 1..120); currency: string; timezone: string; locale?: string (len 2..20); phone?: string (len 5..40); email?: string (email, len 0..254); address?: string (len 0..200) }
- **Response 201** `data` [`AuthSession`]:
  - `user`: [User]
  - `devToken?`: string
- **Errors:** `VALIDATION_ERROR`, `CSRF_INVALID`, `SETUP_TOKEN_INVALID`, `SETUP_ALREADY_DONE`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /sitemap.xml`

**Sitemap from live menu and services**

ADDED (spec Phase 6 requires a generated sitemap).

- **Auth:** Public
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `system_sitemap`
- **Response 200:** application/xml
- **Errors:** `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /robots.txt`

**robots.txt**

ADDED (spec Phase 6). Disallows /admin, /api/ and the private customer pages; points crawlers at the sitemap on FRONTEND_URL. Serve it from the site root (proxy it from the UI host to the API).

- **Auth:** Public
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `system_robots`
- **Response 200:** text/plain
- **Errors:** `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /manifest.webmanifest`

**Web app manifest from Settings**

ADDED (spec Phase 6). Name, short name, description, language and icons come from the live Settings so nothing about the business is hard-coded in the UI. 404 until the shop has been set up.

- **Auth:** Public
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `system_manifest`
- **Response 200:** application/manifest+json
- **Errors:** `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /uploads/:key`

**Serve an uploaded image (local storage driver only)**

ADDED. Not mounted when STORAGE_DRIVER=s3. Immutable cache headers; keys are random.

- **Auth:** Public
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `system_uploads`
- **Path params:** `key`: string (len 1..300)
- **Response 200:** image/*
- **Errors:** `VALIDATION_ERROR`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

## Auth

### `POST /api/auth/register`

**Register a customer**

Always creates role `customer`. Sends a verification email. Sets the session cookie.

- **Auth:** Public + CSRF
- **Rate limit:** 10 / hour per IP
- **operationId:** `auth_register`
- **Body** (application/json) [`RegisterBody`]:
  - `name`: string (len 1..120)
  - `email`: string (email, len 0..254)
  - `password`: string (len 8..72)
  - `phone?`: string (len 5..40)
- **Response 201** `data` [`AuthSession`]:
  - `user`: [User]
  - `devToken?`: string
- **Errors:** `VALIDATION_ERROR`, `CSRF_INVALID`, `EMAIL_TAKEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/auth/login`

**Log in**

Every failure (including inactive accounts) is the same 401 AUTH_INVALID_CREDENTIALS.

- **Auth:** Public + CSRF
- **Rate limit:** 10 / 15 min per IP + email
- **operationId:** `auth_login`
- **Body** (application/json) [`LoginBody`]:
  - `email`: string (email, len 0..254)
  - `password`: string (len 1..72)
- **Response 200** `data` [`AuthSession`]:
  - `user`: [User]
  - `devToken?`: string
- **Errors:** `VALIDATION_ERROR`, `AUTH_INVALID_CREDENTIALS`, `CSRF_INVALID`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/auth/logout`

**Log out (clears cookies)**

- **Auth:** Public + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `auth_logout`
- **Response 200** `data` [`MessageData`]:
  - `message`: string
- **Errors:** `CSRF_INVALID`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/auth/me`

**Current user**

Role and isActive are read from the database on every call. Returns 401 AUTH_REQUIRED for anonymous callers.

- **Auth:** Signed in
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `auth_me`
- **Response 200** `data` [`AuthSession`]:
  - `user`: [User]
  - `devToken?`: string
- **Errors:** `AUTH_REQUIRED`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `PATCH /api/auth/profile`

**Update name / phone**

Email cannot be changed (out of scope).

- **Auth:** Signed in + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `auth_profile`
- **Body** (application/json) [`ProfileBody`]:
  - `name?`: string (len 1..120)
  - `phone?`: string (len 5..40) \| ``
- **Response 200** `data` [`AuthSession`]:
  - `user`: [User]
  - `devToken?`: string
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/auth/change-password`

**Change password**

Bumps tokenVersion (all other sessions die) and re-issues the cookie for this one.

- **Auth:** Signed in + CSRF
- **Rate limit:** 10 / 15 min per IP + email
- **operationId:** `auth_changePassword`
- **Body** (application/json) [`ChangePasswordBody`]:
  - `currentPassword`: string (len 1..72)
  - `newPassword`: string (len 8..72)
- **Response 200** `data` [`AuthSession`]:
  - `user`: [User]
  - `devToken?`: string
- **Errors:** `VALIDATION_ERROR`, `AUTH_INVALID_CREDENTIALS`, `AUTH_REQUIRED`, `CSRF_INVALID`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/auth/forgot-password`

**Request a reset email**

Always the same generic 200 message, whether or not the account exists.

- **Auth:** Public + CSRF
- **Rate limit:** 5 / 15 min per IP + email
- **operationId:** `auth_forgot`
- **Body** (application/json) [`ForgotPasswordBody`]:
  - `email`: string (email, len 0..254)
- **Response 200** `data` [`DevToken`]:
  - `message`: string
  - `devToken?`: string
- **Errors:** `VALIDATION_ERROR`, `CSRF_INVALID`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/auth/reset-password`

**Reset password with token**

Token: 32 random bytes, SHA-256 at rest, 30 min, single use. Bumps tokenVersion. Also used by invited staff to set their first password.

- **Auth:** Public + CSRF
- **Rate limit:** 10 / 15 min per IP
- **operationId:** `auth_reset`
- **Body** (application/json) [`ResetPasswordBody`]:
  - `token`: string (len 20..200)
  - `newPassword`: string (len 8..72)
- **Response 200** `data` [`MessageData`]:
  - `message`: string
- **Errors:** `TOKEN_INVALID`, `VALIDATION_ERROR`, `CSRF_INVALID`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/auth/verify-email`

**Verify email with token**

- **Auth:** Public + CSRF
- **Rate limit:** 10 / 15 min per IP
- **operationId:** `auth_verify`
- **Body** (application/json) [`VerifyEmailBody`]:
  - `token`: string (len 20..200)
- **Response 200** `data` [`MessageData`]:
  - `message`: string
- **Errors:** `TOKEN_INVALID`, `VALIDATION_ERROR`, `CSRF_INVALID`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/auth/resend-verification`

**Resend the verification email**

- **Auth:** Signed in + CSRF
- **Rate limit:** 5 / 15 min per IP + email
- **operationId:** `auth_resend`
- **Response 200** `data` [`DevToken`]:
  - `message`: string
  - `devToken?`: string
- **Errors:** `AUTH_REQUIRED`, `CSRF_INVALID`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/auth/me/addresses`

**List saved addresses**

- **Auth:** Signed in
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `auth_addresses_list`
- **Response 200** `data` [`AddressList`]:
  - _[Address][]_
- **Errors:** `AUTH_REQUIRED`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/auth/me/addresses`

**Add a saved address (max 10)**

- **Auth:** Signed in + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `auth_addresses_create`
- **Body** (application/json) [`AddressBody`]:
  - `line1`: string (len 1..200)
  - `line2?`: string (len 0..200)
  - `city`: string (len 1..120)
  - `postalCode`: string (len 2..20)
  - `label`: string (len 1..60)
  - `notes?`: string (len 0..2000)
- **Response 201** `data` [`Address`]:
  - `line1`: string (len 1..200)
  - `line2?`: string (len 0..200)
  - `city`: string (len 1..120)
  - `postalCode`: string (len 2..20)
  - `id`: string (uuid)
  - `label`: string
  - `notes?`: string
- **Errors:** `BAD_REQUEST`, `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `PATCH /api/auth/me/addresses/:addressId`

**Update a saved address**

- **Auth:** Signed in + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `auth_addresses_update`
- **Path params:** `addressId`: string (uuid)
- **Body** (application/json) [`AddressPatchBody`]:
  - `line1?`: string (len 1..200)
  - `line2?`: string (len 0..200)
  - `city?`: string (len 1..120)
  - `postalCode?`: string (len 2..20)
  - `label?`: string (len 1..60)
  - `notes?`: string (len 0..2000)
- **Response 200** `data` [`Address`]:
  - `line1`: string (len 1..200)
  - `line2?`: string (len 0..200)
  - `city`: string (len 1..120)
  - `postalCode`: string (len 2..20)
  - `id`: string (uuid)
  - `label`: string
  - `notes?`: string
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `DELETE /api/auth/me/addresses/:addressId`

**Delete a saved address**

- **Auth:** Signed in + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `auth_addresses_delete`
- **Path params:** `addressId`: string (uuid)
- **Response 200** `data` [`MessageData`]:
  - `message`: string
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

## Public content

### `GET /api/public/settings`

**Business info, hours, ordersOpen, banner, currency, zone names, minimums, SEO**

404 NOT_FOUND only before setup has run. Includes `features.aiAssistant` (ADDED so the UI can hide the assistant without probing the chat endpoint).

- **Auth:** Public
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `public_settings`
- **Response 200** `data` [`PublicSettings`]:
  - `businessName`: string
  - `logo`: [MediaRef] \| null
  - `currency`: string
  - `locale`: string
  - `timezone`: string
  - `phone`: string
  - `email`: string
  - `address`: string
  - `socialLinks`: { platform: string; url: string }[]
  - `weeklyHours`: { day: integer (0..6); open: string; close: string; closed: boolean }[]
  - `closures`: { date: string (date); reason?: string }[]
  - `deliveryZones`: { name: string; feeCents: integer (0..); minOrderCents: integer (0..) }[]
  - `pickupMinOrderCents`: integer (0..)
  - `taxRateBps`: integer (0..10000)
  - `taxDeliveryFee`: boolean
  - `pickupSlots`: { slotLengthMinutes: integer; leadTimeMinutes: integer; daysAhead: integer; capacityPerSlot: integer }
  - `ordersOpen`: boolean
  - `closedMessage`: string
  - `announcementBanner`: { text: string; active: boolean; tone: `info` \| `success` \| `warning` }
  - `seo`: { defaultTitle: string; defaultDescription: string; ogImage: [MediaRef] \| null }
  - `features`: { aiAssistant: boolean }
- **Errors:** `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/public/home`

**Home page content**

- **Auth:** Public
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `public_home`
- **Response 200** `data` [`HomeContent`]:
  - `hero`: { eyebrow: string; headline: string; subheadline: string; image: [MediaRef] \| null; primaryCta: { label: string; href: string } \| null; secondaryCta: { label: string; href: string } \| null }
  - `trustItems`: { icon: string; label: string }[]
  - `howItWorks`: { icon: string; title: string; body: string }[]
  - `whyUs`: { icon: string; title: string; body: string }[]
  - `cateringBanner`: { active: boolean; title: string; body: string; image: [MediaRef] \| null }
  - `finalCta`: { title: string; body: string }
- **Errors:** `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/public/testimonials`

**Published testimonials (sorted)**

- **Auth:** Public
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `public_testimonials`
- **Response 200** `data` [`TestimonialList`]:
  - _[Testimonial][]_
- **Errors:** `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/public/faqs`

**Published FAQs (sorted)**

- **Auth:** Public
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `public_faqs`
- **Response 200** `data` [`FaqList`]:
  - _[Faq][]_
- **Errors:** `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/public/services`

**Published services (sorted)**

- **Auth:** Public
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `public_services`
- **Response 200** `data` [`ServiceList`]:
  - _[ServiceSummary][]_
- **Errors:** `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/public/services/:slug`

**One published service**

- **Auth:** Public
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `public_service`
- **Path params:** `slug`: string (len 1..120)
- **Response 200** `data` [`Service`]:
  - `id`: string (uuid)
  - `slug`: string
  - `title`: string
  - `summary`: string
  - `image`: [MediaRef] \| null
  - `body`: string
- **Errors:** `VALIDATION_ERROR`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

## Menu

### `GET /api/menu/categories`

**Active categories that contain at least one available dish**

- **Auth:** Public
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `menu_categories`
- **Response 200** `data` [`CategoryList`]:
  - _[Category][]_
- **Errors:** `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/menu/tags`

**Tags in use by available dishes**

- **Auth:** Public
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `menu_tags`
- **Response 200** `data` [`TagList`]:
  - _[Tag][]_
- **Errors:** `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/menu/items`

**List dishes**

Unavailable and deleted dishes are never returned. `sort=popular` orders by orderCount.

- **Auth:** Public
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `menu_items`
- **Query:** `category?`: string (len 1..120); `tag?`: string (len 1..120); `q?`: string (len 0..100); `sort?`: `popular` \| `price_asc` \| `price_desc` \| `newest`; `featured?`: `true` \| `false`; `page?`: integer (1.., default 1); `limit?`: integer (1..100, default 20)
- **Response 200** `data` [`MenuPage`]:
  - `items`: [MenuItem][]
  - `page`: integer
  - `limit`: integer
  - `total`: integer
  - `totalPages`: integer
- **Errors:** `VALIDATION_ERROR`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/menu/items/:slug`

**One dish by slug**

- **Auth:** Public
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `menu_item`
- **Path params:** `slug`: string (len 1..120)
- **Response 200** `data` [`MenuItem`]:
  - `id`: string (uuid)
  - `slug`: string
  - `name`: string
  - `description`: string
  - `priceCents`: integer (0..)
  - `compareAtPriceCents?`: integer (0..)
  - `currency`: string
  - `category`: { id: string (uuid); name: string; slug: string }
  - `tags`: [Tag][]
  - `allergens`: [Tag][]
  - `ingredients`: string[]
  - `images`: [MediaRef][]
  - `badge?`: string
  - `servesMin?`: integer
  - `servesMax?`: integer
  - `available`: boolean
  - `featured`: boolean
- **Errors:** `VALIDATION_ERROR`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

## Fulfillment & cart

### `GET /api/fulfillment/slots`

**Pickup slots for a date with remaining capacity**

Only slots passing every rule (hours, closures, lead time, daysAhead, grid) are listed; full slots appear with `remaining: 0`.

- **Auth:** Public
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `fulfillment_slots`
- **Query:** `date`: string (date)
- **Response 200** `data` [`Slots`]:
  - `date`: string (date)
  - `slots`: [Slot][]
  - `closedReason`: `CLOSED_DAY` \| `OUT_OF_RANGE` \| `ORDERS_CLOSED` \| null
- **Errors:** `VALIDATION_ERROR`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/fulfillment/check-delivery`

**Delivery zone, fee and minimum for a postal code**

- **Auth:** Public + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `fulfillment_checkDelivery`
- **Body** (application/json) [`CheckDeliveryBody`]:
  - `postalCode`: string (len 2..20)
- **Response 200** `data` [`DeliveryCheck`]:
  - `zoneName`: string
  - `feeCents`: integer (0..)
  - `minOrderCents`: integer (0..)
  - `currency`: string
- **Errors:** `VALIDATION_ERROR`, `CSRF_INVALID`, `ORDER_OUT_OF_DELIVERY_ZONE`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/cart/quote`

**Price a cart (the only source of prices)**

Unknown/unavailable/deleted dishes are returned as flagged lines, not errors, so the cart can show them. Also used by checkout and the AI assistant.

- **Auth:** Public + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `cart_quote`
- **Body** (application/json) [`CartQuoteBody`]:
  - `items`: { dishId: string (uuid); quantity: integer (1..99) }[] (items 1..50)
  - `fulfillment`: `pickup` \| `delivery`
  - `postalCode?`: string (len 2..20)
- **Response 200** `data` [`CartQuote`]:
  - `currency`: string
  - `lines`: [QuoteLine][]
  - `subtotalCents`: integer (0..)
  - `deliveryFeeCents`: integer (0..)
  - `taxCents`: integer (0..)
  - `totalCents`: integer (0..)
  - `fulfillment`: `pickup` \| `delivery`
  - `zoneName`: string\|null
  - `minimum`: { requiredCents: integer (0..); met: boolean }
  - `ordersOpen`: boolean
  - `hasProblems`: boolean
- **Errors:** `VALIDATION_ERROR`, `CSRF_INVALID`, `ORDER_OUT_OF_DELIVERY_ZONE`, `RATE_LIMITED`, `INTERNAL_ERROR`

## Orders

### `POST /api/orders`

**Place an order (guest or signed in)**

Requires `Idempotency-Key`. Same key + same body returns the original order (200 + `Idempotency-Replayed: true`); same key + different body is 409. Slot capacity is reserved atomically before the order is written.

- **Auth:** Optional session + CSRF
- **Rate limit:** 20 / 15 min per IP
- **operationId:** `orders_create`
- **Headers:** `Idempotency-Key`: string (len 8..128)
- **Body** (application/json) [`CreateOrderBody`]:
  - `customer`: { name: string (len 1..120); email: string (email, len 0..254); phone: string (len 5..40) }
  - `fulfillment`: `pickup` \| `delivery`
  - `pickupSlot?`: { date: string (date); start: string }
  - `delivery?`: [AddressInput]
  - `addressNotes?`: string (len 0..2000)
  - `items`: { dishId: string (uuid); quantity: integer (1..99) }[] (items 1..50)
  - `source?`: `web` \| `agent`
- **Response 201** `data` [`OrderCreated`]:
  - `order`: [Order]
  - `guestAccessToken?`: string
  - `trackingPath`: string
- **Response 200:** idempotent replay of the original 201 (header `Idempotency-Replayed: true`)
- **Errors:** `IDEMPOTENCY_KEY_REQUIRED`, `VALIDATION_ERROR`, `CSRF_INVALID`, `IDEMPOTENCY_IN_PROGRESS`, `IDEMPOTENCY_KEY_REUSED`, `ORDER_BELOW_MINIMUM`, `ORDER_DISH_UNAVAILABLE`, `ORDER_OUT_OF_DELIVERY_ZONE`, `ORDER_SLOT_UNAVAILABLE`, `ORDER_UNKNOWN_DISH`, `ORDERS_CLOSED`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/orders/me`

**My orders**

- **Auth:** Signed in + verified email
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `orders_mine`
- **Query:** `status?`: `pending` \| `confirmed` \| `ready` \| `completed` \| `cancelled`; `page?`: integer (1.., default 1); `limit?`: integer (1..100, default 20)
- **Response 200** `data` [`OrdersPage`]:
  - `items`: [Order][]
  - `page`: integer
  - `limit`: integer
  - `total`: integer
  - `totalPages`: integer
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `EMAIL_NOT_VERIFIED`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/orders/me/:orderId`

**One of my orders**

- **Auth:** Signed in + verified email
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `orders_mineOne`
- **Path params:** `orderId`: string (uuid)
- **Response 200** `data` [`Order`]:
  - `id`: string (uuid)
  - `orderNumber`: string
  - `customerName`: string
  - `customerEmail`: string (email)
  - `customerPhone`: string
  - `fulfillment`: `pickup` \| `delivery`
  - `pickupSlot?`: { date: string (date); start: string; end: string }
  - `deliveryAddress?`: [AddressInput]
  - `deliveryZoneName?`: string
  - `addressNotes`: string
  - `items`: { dishId: string (uuid); name: string; quantity: integer; unitPriceCents: integer (0..); lineTotalCents: integer (0..) }[]
  - `subtotalCents`: integer (0..)
  - `deliveryFeeCents`: integer (0..)
  - `taxCents`: integer (0..)
  - `totalCents`: integer (0..)
  - `currency`: string
  - `status`: `pending` \| `confirmed` \| `ready` \| `completed` \| `cancelled`
  - `statusHistory`: { status: `pending` \| `confirmed` \| `ready` \| `completed` \| `cancelled`; at: string (date-time); byUserId?: string (uuid); note?: string }[]
  - `cancelReason?`: string
  - `createdAt`: string (date-time)
  - `updatedAt`: string (date-time)
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `EMAIL_NOT_VERIFIED`, `FORBIDDEN`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/orders/me/:orderId/cancel`

**Cancel my order (pending only)**

- **Auth:** Signed in + verified email + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `orders_mineCancel`
- **Path params:** `orderId`: string (uuid)
- **Body** (application/json) [`CancelBody`]:
  - `reason?`: string (len 0..500)
- **Response 200** `data` [`Order`]:
  - `id`: string (uuid)
  - `orderNumber`: string
  - `customerName`: string
  - `customerEmail`: string (email)
  - `customerPhone`: string
  - `fulfillment`: `pickup` \| `delivery`
  - `pickupSlot?`: { date: string (date); start: string; end: string }
  - `deliveryAddress?`: [AddressInput]
  - `deliveryZoneName?`: string
  - `addressNotes`: string
  - `items`: { dishId: string (uuid); name: string; quantity: integer; unitPriceCents: integer (0..); lineTotalCents: integer (0..) }[]
  - `subtotalCents`: integer (0..)
  - `deliveryFeeCents`: integer (0..)
  - `taxCents`: integer (0..)
  - `totalCents`: integer (0..)
  - `currency`: string
  - `status`: `pending` \| `confirmed` \| `ready` \| `completed` \| `cancelled`
  - `statusHistory`: { status: `pending` \| `confirmed` \| `ready` \| `completed` \| `cancelled`; at: string (date-time); byUserId?: string (uuid); note?: string }[]
  - `cancelReason?`: string
  - `createdAt`: string (date-time)
  - `updatedAt`: string (date-time)
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `EMAIL_NOT_VERIFIED`, `FORBIDDEN`, `NOT_FOUND`, `ORDER_NOT_CANCELLABLE`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/orders/me/:orderId/reorder`

**Cart lines for the still-available dishes of a past order**

- **Auth:** Signed in + verified email + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `orders_mineReorder`
- **Path params:** `orderId`: string (uuid)
- **Response 200** `data` [`Reorder`]:
  - `lines`: { dishId: string (uuid); quantity: integer }[]
  - `skipped`: { dishId: string (uuid); name: string; reason: `unavailable` \| `deleted` }[]
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `EMAIL_NOT_VERIFIED`, `FORBIDDEN`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/orders/track/:orderNumber`

**Guest tracking**

Token is compared (constant time) with the stored hash. Wrong order number or token both return the same 404.

- **Auth:** Public
- **Rate limit:** 60 / 15 min per IP
- **operationId:** `orders_track`
- **Path params:** `orderNumber`: string
- **Query:** `token`: string (len 20..200)
- **Response 200** `data` [`Order`]:
  - `id`: string (uuid)
  - `orderNumber`: string
  - `customerName`: string
  - `customerEmail`: string (email)
  - `customerPhone`: string
  - `fulfillment`: `pickup` \| `delivery`
  - `pickupSlot?`: { date: string (date); start: string; end: string }
  - `deliveryAddress?`: [AddressInput]
  - `deliveryZoneName?`: string
  - `addressNotes`: string
  - `items`: { dishId: string (uuid); name: string; quantity: integer; unitPriceCents: integer (0..); lineTotalCents: integer (0..) }[]
  - `subtotalCents`: integer (0..)
  - `deliveryFeeCents`: integer (0..)
  - `taxCents`: integer (0..)
  - `totalCents`: integer (0..)
  - `currency`: string
  - `status`: `pending` \| `confirmed` \| `ready` \| `completed` \| `cancelled`
  - `statusHistory`: { status: `pending` \| `confirmed` \| `ready` \| `completed` \| `cancelled`; at: string (date-time); byUserId?: string (uuid); note?: string }[]
  - `cancelReason?`: string
  - `createdAt`: string (date-time)
  - `updatedAt`: string (date-time)
- **Errors:** `VALIDATION_ERROR`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/orders/track/:orderNumber/cancel`

**Guest cancel (pending only)**

Token travels in the body (not the URL).

- **Auth:** Public + CSRF
- **Rate limit:** 60 / 15 min per IP
- **operationId:** `orders_trackCancel`
- **Path params:** `orderNumber`: string
- **Body** (application/json) [`TrackCancelBody`]:
  - `token`: string (len 20..200)
  - `reason?`: string (len 0..500)
- **Response 200** `data` [`Order`]:
  - `id`: string (uuid)
  - `orderNumber`: string
  - `customerName`: string
  - `customerEmail`: string (email)
  - `customerPhone`: string
  - `fulfillment`: `pickup` \| `delivery`
  - `pickupSlot?`: { date: string (date); start: string; end: string }
  - `deliveryAddress?`: [AddressInput]
  - `deliveryZoneName?`: string
  - `addressNotes`: string
  - `items`: { dishId: string (uuid); name: string; quantity: integer; unitPriceCents: integer (0..); lineTotalCents: integer (0..) }[]
  - `subtotalCents`: integer (0..)
  - `deliveryFeeCents`: integer (0..)
  - `taxCents`: integer (0..)
  - `totalCents`: integer (0..)
  - `currency`: string
  - `status`: `pending` \| `confirmed` \| `ready` \| `completed` \| `cancelled`
  - `statusHistory`: { status: `pending` \| `confirmed` \| `ready` \| `completed` \| `cancelled`; at: string (date-time); byUserId?: string (uuid); note?: string }[]
  - `cancelReason?`: string
  - `createdAt`: string (date-time)
  - `updatedAt`: string (date-time)
- **Errors:** `VALIDATION_ERROR`, `CSRF_INVALID`, `NOT_FOUND`, `ORDER_NOT_CANCELLABLE`, `RATE_LIMITED`, `INTERNAL_ERROR`

## Inquiries

### `POST /api/catering`

**Submit a catering request**

Honeypot field `website`; a filled honeypot returns a normal-looking 201 and stores nothing.

- **Auth:** Public + CSRF
- **Rate limit:** 5 / hour per IP
- **operationId:** `inquiries_catering`
- **Body** (application/json) [`CateringBody`]:
  - `name`: string (len 1..120)
  - `phone`: string (len 5..40)
  - `email`: string (email, len 0..254)
  - `eventDate`: string (date)
  - `eventType?`: string (len 0..120)
  - `guests`: integer (1..10000)
  - `budgetCents?`: integer (0..)
  - `preferences?`: string (len 0..2000)
  - `message`: string (len 1..2000)
  - `website?`: string (len 0..500)
- **Response 201** `data` [`InquiryReceived`]:
  - `message`: string
- **Errors:** `VALIDATION_ERROR`, `CSRF_INVALID`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/contact`

**Send a contact message**

- **Auth:** Public + CSRF
- **Rate limit:** 5 / hour per IP
- **operationId:** `inquiries_contact`
- **Body** (application/json) [`ContactBody`]:
  - `name`: string (len 1..120)
  - `email`: string (email, len 0..254)
  - `phone?`: string (len 5..40)
  - `message`: string (len 1..2000)
  - `website?`: string (len 0..500)
- **Response 201** `data` [`InquiryReceived`]:
  - `message`: string
- **Errors:** `VALIDATION_ERROR`, `CSRF_INVALID`, `RATE_LIMITED`, `INTERNAL_ERROR`

## AI assistant

### `POST /api/agent/chat`

**Chat with the ordering assistant**

Middleware order: rate limit, slow-down, optionalAuth. Tools: get_menu, get_hours_and_slots, check_delivery, build_cart_draft. Cannot place orders; returns a `cartDraft` the UI adds to the cart.

- **Auth:** Optional session + CSRF
- **Rate limit:** 20 / min per IP; slow-down after 4 requests (+400 ms each, max 8 s)
- **operationId:** `agent_chat`
- **Body** (application/json) [`ChatBody`]:
  - `messages`: { role: `user` \| `assistant`; content: string (len 1..4000) }[] (items 1..30)
- **Response 200** `data` [`ChatReply`]:
  - `reply`: string
  - `cartDraft`: [CartDraft] \| null
  - `usage`: { inputTokens?: integer; outputTokens?: integer; totalTokens?: integer }
- **Errors:** `VALIDATION_ERROR`, `CSRF_INVALID`, `RATE_LIMITED`, `INTERNAL_ERROR`, `AI_UPSTREAM`, `AI_DISABLED`

## Admin: Dashboard

### `GET /api/admin/stats`

**Dashboard stats**

Revenue = sum of totalCents of non-cancelled orders in the range, bucketed in the business timezone, with previous-period values.

- **Auth:** Staff or Admin
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_stats`
- **Query:** `range?`: `today` \| `7d` \| `30d` \| `custom`; `from?`: string (date); `to?`: string (date)
- **Response 200** `data` [`Stats`]:
  - `range`: { from: string (date-time); to: string (date-time); previousFrom: string (date-time); previousTo: string (date-time); timezone: string }
  - `currency`: string
  - `kpis`: { revenueCents: { value: number; previous: number }; orders: { value: number; previous: number }; averageOrderValueCents: { value: number; previous: number }; newCustomers: { value: number; previous: number } }
  - `revenueByDay`: { date: string (date); revenueCents: integer (0..); orders: integer }[]
  - `ordersByStatus`: { status: `pending` \| `confirmed` \| `ready` \| `completed` \| `cancelled`; count: integer }[]
  - `fulfillmentSplit`: { fulfillment: `pickup` \| `delivery`; count: integer; revenueCents: integer (0..) }[]
  - `topDishes`: { dishId: string (uuid); name: string; quantity: integer; revenueCents: integer (0..) }[] (items 0..5)
  - `pendingCatering`: integer
  - `unreadContact`: integer
  - `recentOrders`: [OrderAdmin][] (items 0..10)
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/admin/search`

**Global search: orders, customers, dishes**

- **Auth:** Staff or Admin
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_search`
- **Query:** `q`: string (len 2..100)
- **Response 200** `data` [`SearchResults`]:
  - `orders`: { id: string (uuid); orderNumber: string; customerName: string; status: `pending` \| `confirmed` \| `ready` \| `completed` \| `cancelled`; totalCents: integer (0..); currency: string }[]
  - `customers`: { key: string; name: string; email: string (email) }[]
  - `dishes`: { id: string (uuid); name: string; slug: string }[]
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/admin/notifications/summary`

**Counts since notificationsSeenAt**

- **Auth:** Staff or Admin
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_notifications`
- **Response 200** `data` [`NotificationSummary`]:
  - `since`: string (date-time) \| null
  - `newOrders`: integer
  - `newCatering`: integer
  - `newContact`: integer
  - `pendingOrders`: integer
- **Errors:** `AUTH_REQUIRED`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/admin/notifications/seen`

**Mark notifications seen**

- **Auth:** Staff or Admin + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_notificationsSeen`
- **Response 200** `data` [`MessageData`]:
  - `message`: string
- **Errors:** `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/admin/onboarding`

**Onboarding checklist state**

ADDED. The dashboard checklist needs server-side counts that no other endpoint exposes.

- **Auth:** Staff or Admin
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_onboarding`
- **Response 200** `data` [`Onboarding`]:
  - `steps`: { key: `categories` \| `dishes` \| `hours` \| `deliveryZones` \| `heroImage` \| `openOrdering`; done: boolean }[]
  - `complete`: boolean
- **Errors:** `AUTH_REQUIRED`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

## Admin: Orders

### `GET /api/admin/orders`

**List orders**

- **Auth:** Staff or Admin
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_orders_list`
- **Query:** `page?`: integer (1.., default 1); `limit?`: integer (1..100, default 20); `q?`: string (len 0..100); `sort?`: string (len 0..40); `status?`: `pending` \| `confirmed` \| `ready` \| `completed` \| `cancelled`; `fulfillment?`: `pickup` \| `delivery`; `source?`: `web` \| `agent` \| `admin`; `from?`: string (date); `to?`: string (date); `slotDate?`: string (date)
- **Response 200** `data` [`AdminOrdersPage`]:
  - `items`: [OrderAdmin][]
  - `page`: integer
  - `limit`: integer
  - `total`: integer
  - `totalPages`: integer
  - `statusCounts`: { pending: integer; confirmed: integer; ready: integer; completed: integer; cancelled: integer }
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/admin/orders/export.csv`

**Export orders as CSV (streamed)**

Same filters as the list. Cells starting with = + - @ are prefixed to defuse formula injection. Declared before `/orders/:id`.

- **Auth:** Staff or Admin
- **Rate limit:** 10 / 15 min per user
- **operationId:** `admin_orders_export`
- **Query:** `q?`: string (len 0..100); `sort?`: string (len 0..40); `status?`: `pending` \| `confirmed` \| `ready` \| `completed` \| `cancelled`; `fulfillment?`: `pickup` \| `delivery`; `source?`: `web` \| `agent` \| `admin`; `from?`: string (date); `to?`: string (date); `slotDate?`: string (date)
- **Response 200:** text/csv
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/admin/orders/:id`

**Order detail**

- **Auth:** Staff or Admin
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_orders_get`
- **Path params:** `id`: string (uuid)
- **Response 200** `data` [`OrderAdmin`]:
  - `id`: string (uuid)
  - `orderNumber`: string
  - `customerName`: string
  - `customerEmail`: string (email)
  - `customerPhone`: string
  - `fulfillment`: `pickup` \| `delivery`
  - `pickupSlot?`: { date: string (date); start: string; end: string }
  - `deliveryAddress?`: [AddressInput]
  - `deliveryZoneName?`: string
  - `addressNotes`: string
  - `items`: { dishId: string (uuid); name: string; quantity: integer; unitPriceCents: integer (0..); lineTotalCents: integer (0..) }[]
  - `subtotalCents`: integer (0..)
  - `deliveryFeeCents`: integer (0..)
  - `taxCents`: integer (0..)
  - `totalCents`: integer (0..)
  - `currency`: string
  - `status`: `pending` \| `confirmed` \| `ready` \| `completed` \| `cancelled`
  - `statusHistory`: { status: `pending` \| `confirmed` \| `ready` \| `completed` \| `cancelled`; at: string (date-time); byUserId?: string (uuid); note?: string }[]
  - `cancelReason?`: string
  - `createdAt`: string (date-time)
  - `updatedAt`: string (date-time)
  - `userId?`: string (uuid)
  - `internalNotes`: string
  - `source`: `web` \| `agent` \| `admin`
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `FORBIDDEN`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/admin/orders`

**Create a phone / walk-in order**

Uses the same PricingService. `Idempotency-Key` is optional here. `skipAvailabilityChecks` is ADDED: walk-ins routinely fall inside the lead time.

- **Auth:** Staff or Admin + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_orders_create`
- **Body** (application/json) [`AdminCreateOrderBody`]:
  - `customer`: { name: string (len 1..120); email: string (email, len 0..254); phone: string (len 5..40) }
  - `fulfillment`: `pickup` \| `delivery`
  - `pickupSlot?`: { date: string (date); start: string }
  - `delivery?`: [AddressInput]
  - `addressNotes?`: string (len 0..2000)
  - `items`: { dishId: string (uuid); quantity: integer (1..99) }[] (items 1..50)
  - `userId?`: string (uuid)
  - `internalNotes?`: string (len 0..2000)
  - `initialStatus?`: `pending` \| `confirmed`
  - `skipAvailabilityChecks?`: boolean
  - `sendEmail?`: boolean
- **Response 201** `data` [`OrderAdmin`]:
  - `id`: string (uuid)
  - `orderNumber`: string
  - `customerName`: string
  - `customerEmail`: string (email)
  - `customerPhone`: string
  - `fulfillment`: `pickup` \| `delivery`
  - `pickupSlot?`: { date: string (date); start: string; end: string }
  - `deliveryAddress?`: [AddressInput]
  - `deliveryZoneName?`: string
  - `addressNotes`: string
  - `items`: { dishId: string (uuid); name: string; quantity: integer; unitPriceCents: integer (0..); lineTotalCents: integer (0..) }[]
  - `subtotalCents`: integer (0..)
  - `deliveryFeeCents`: integer (0..)
  - `taxCents`: integer (0..)
  - `totalCents`: integer (0..)
  - `currency`: string
  - `status`: `pending` \| `confirmed` \| `ready` \| `completed` \| `cancelled`
  - `statusHistory`: { status: `pending` \| `confirmed` \| `ready` \| `completed` \| `cancelled`; at: string (date-time); byUserId?: string (uuid); note?: string }[]
  - `cancelReason?`: string
  - `createdAt`: string (date-time)
  - `updatedAt`: string (date-time)
  - `userId?`: string (uuid)
  - `internalNotes`: string
  - `source`: `web` \| `agent` \| `admin`
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `ORDER_BELOW_MINIMUM`, `ORDER_DISH_UNAVAILABLE`, `ORDER_OUT_OF_DELIVERY_ZONE`, `ORDER_SLOT_UNAVAILABLE`, `ORDER_UNKNOWN_DISH`, `ORDERS_CLOSED`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `PATCH /api/admin/orders/:id/status`

**Change status**

Validated against the single transition table. Appends statusHistory, emails the customer, releases the slot on cancel, increments dish orderCount on completion.

- **Auth:** Staff or Admin + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_orders_status`
- **Path params:** `id`: string (uuid)
- **Body** (application/json) [`OrderStatusBody`]:
  - `status`: `pending` \| `confirmed` \| `ready` \| `completed` \| `cancelled`
  - `note?`: string (len 0..500)
  - `cancelReason?`: string (len 0..500)
- **Response 200** `data` [`OrderAdmin`]:
  - `id`: string (uuid)
  - `orderNumber`: string
  - `customerName`: string
  - `customerEmail`: string (email)
  - `customerPhone`: string
  - `fulfillment`: `pickup` \| `delivery`
  - `pickupSlot?`: { date: string (date); start: string; end: string }
  - `deliveryAddress?`: [AddressInput]
  - `deliveryZoneName?`: string
  - `addressNotes`: string
  - `items`: { dishId: string (uuid); name: string; quantity: integer; unitPriceCents: integer (0..); lineTotalCents: integer (0..) }[]
  - `subtotalCents`: integer (0..)
  - `deliveryFeeCents`: integer (0..)
  - `taxCents`: integer (0..)
  - `totalCents`: integer (0..)
  - `currency`: string
  - `status`: `pending` \| `confirmed` \| `ready` \| `completed` \| `cancelled`
  - `statusHistory`: { status: `pending` \| `confirmed` \| `ready` \| `completed` \| `cancelled`; at: string (date-time); byUserId?: string (uuid); note?: string }[]
  - `cancelReason?`: string
  - `createdAt`: string (date-time)
  - `updatedAt`: string (date-time)
  - `userId?`: string (uuid)
  - `internalNotes`: string
  - `source`: `web` \| `agent` \| `admin`
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `ORDER_INVALID_TRANSITION`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/admin/orders/bulk-status`

**Bulk status change**

Per-order outcome: invalid transitions are reported in `failed`, not by failing the whole call.

- **Auth:** Staff or Admin + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_orders_bulk`
- **Body** (application/json) [`BulkStatusBody`]:
  - `ids`: (string (uuid))[] (items 1..100)
  - `status`: `pending` \| `confirmed` \| `ready` \| `completed` \| `cancelled`
  - `cancelReason?`: string (len 0..500)
- **Response 200** `data` [`BulkStatusResult`]:
  - `updated`: (string (uuid))[]
  - `failed`: { id: string (uuid); code: string; message: string }[]
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `PATCH /api/admin/orders/:id/notes`

**Set internal notes**

- **Auth:** Staff or Admin + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_orders_notes`
- **Path params:** `id`: string (uuid)
- **Body** (application/json) [`OrderNotesBody`]:
  - `internalNotes`: string (len 0..2000)
- **Response 200** `data` [`OrderAdmin`]:
  - `id`: string (uuid)
  - `orderNumber`: string
  - `customerName`: string
  - `customerEmail`: string (email)
  - `customerPhone`: string
  - `fulfillment`: `pickup` \| `delivery`
  - `pickupSlot?`: { date: string (date); start: string; end: string }
  - `deliveryAddress?`: [AddressInput]
  - `deliveryZoneName?`: string
  - `addressNotes`: string
  - `items`: { dishId: string (uuid); name: string; quantity: integer; unitPriceCents: integer (0..); lineTotalCents: integer (0..) }[]
  - `subtotalCents`: integer (0..)
  - `deliveryFeeCents`: integer (0..)
  - `taxCents`: integer (0..)
  - `totalCents`: integer (0..)
  - `currency`: string
  - `status`: `pending` \| `confirmed` \| `ready` \| `completed` \| `cancelled`
  - `statusHistory`: { status: `pending` \| `confirmed` \| `ready` \| `completed` \| `cancelled`; at: string (date-time); byUserId?: string (uuid); note?: string }[]
  - `cancelReason?`: string
  - `createdAt`: string (date-time)
  - `updatedAt`: string (date-time)
  - `userId?`: string (uuid)
  - `internalNotes`: string
  - `source`: `web` \| `agent` \| `admin`
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

## Admin: Menu

### `GET /api/admin/menu`

**List dishes (optionally deleted)**

Read-only for staff so they can find a dish and mark it unavailable mid-service.

- **Auth:** Staff or Admin
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_menu_list`
- **Query:** `page?`: integer (1.., default 1); `limit?`: integer (1..100, default 20); `q?`: string (len 0..100); `sort?`: string (len 0..40); `category?`: string (uuid); `available?`: `true` \| `false`; `deleted?`: `true` \| `false`
- **Response 200** `data` [`AdminMenuPage`]:
  - `items`: [MenuItemAdmin][]
  - `page`: integer
  - `limit`: integer
  - `total`: integer
  - `totalPages`: integer
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/admin/menu`

**Create dish**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_menu_create`
- **Body** (application/json) [`MenuCreateBody`]:
  - `slug?`: string (len 1..120)
  - `name`: string (len 1..120)
  - `description?`: string (len 0..2000)
  - `priceCents`: integer (0..)
  - `compareAtPriceCents?`: integer (0..)
  - `categoryId`: string (uuid)
  - `tagIds?`: (string (uuid))[] (items 0..30)
  - `allergenIds?`: (string (uuid))[] (items 0..30)
  - `ingredients?`: (string (len 1..60))[] (items 0..60)
  - `imageIds?`: (string (uuid))[] (items 0..10)
  - `badge?`: string (len 0..30)
  - `servesMin?`: integer (1..100)
  - `servesMax?`: integer (1..100)
  - `available?`: boolean
  - `featured?`: boolean
- **Response 201** `data` [`MenuItemAdmin`]:
  - `id`: string (uuid)
  - `slug`: string
  - `name`: string
  - `description`: string
  - `priceCents`: integer (0..)
  - `compareAtPriceCents?`: integer (0..)
  - `currency`: string
  - `category`: { id: string (uuid); name: string; slug: string }
  - `tags`: [Tag][]
  - `allergens`: [Tag][]
  - `ingredients`: string[]
  - `images`: [MediaRef][]
  - `badge?`: string
  - `servesMin?`: integer
  - `servesMax?`: integer
  - `available`: boolean
  - `featured`: boolean
  - `sortOrder`: integer
  - `orderCount`: integer
  - `deletedAt`: string (date-time) \| null
  - `createdAt`: string (date-time)
  - `updatedAt`: string (date-time)
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `PATCH /api/admin/menu/reorder`

**Reorder dishes**

Declared before `/:id`.

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_menu_reorder`
- **Body** (application/json) [`ReorderBody`]:
  - `ids`: (string (uuid))[] (items 1..500)
- **Response 200** `data` [`MessageData`]:
  - `message`: string
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/admin/menu/:id`

**Get dish**

- **Auth:** Admin only
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_menu_get`
- **Path params:** `id`: string (uuid)
- **Response 200** `data` [`MenuItemAdmin`]:
  - `id`: string (uuid)
  - `slug`: string
  - `name`: string
  - `description`: string
  - `priceCents`: integer (0..)
  - `compareAtPriceCents?`: integer (0..)
  - `currency`: string
  - `category`: { id: string (uuid); name: string; slug: string }
  - `tags`: [Tag][]
  - `allergens`: [Tag][]
  - `ingredients`: string[]
  - `images`: [MediaRef][]
  - `badge?`: string
  - `servesMin?`: integer
  - `servesMax?`: integer
  - `available`: boolean
  - `featured`: boolean
  - `sortOrder`: integer
  - `orderCount`: integer
  - `deletedAt`: string (date-time) \| null
  - `createdAt`: string (date-time)
  - `updatedAt`: string (date-time)
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `FORBIDDEN`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `PATCH /api/admin/menu/:id`

**Update dish**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_menu_update`
- **Path params:** `id`: string (uuid)
- **Body** (application/json) [`MenuPatchBody`]:
  - `slug?`: string (len 1..120)
  - `name?`: string (len 1..120)
  - `description?`: string (len 0..2000)
  - `priceCents?`: integer (0..)
  - `compareAtPriceCents?`: integer (0..) \| null
  - `categoryId?`: string (uuid)
  - `tagIds?`: (string (uuid))[] (items 0..30)
  - `allergenIds?`: (string (uuid))[] (items 0..30)
  - `ingredients?`: (string (len 1..60))[] (items 0..60)
  - `imageIds?`: (string (uuid))[] (items 0..10)
  - `badge?`: string (len 0..30) \| null
  - `servesMin?`: integer (1..100) \| null
  - `servesMax?`: integer (1..100) \| null
  - `available?`: boolean
  - `featured?`: boolean
- **Response 200** `data` [`MenuItemAdmin`]:
  - `id`: string (uuid)
  - `slug`: string
  - `name`: string
  - `description`: string
  - `priceCents`: integer (0..)
  - `compareAtPriceCents?`: integer (0..)
  - `currency`: string
  - `category`: { id: string (uuid); name: string; slug: string }
  - `tags`: [Tag][]
  - `allergens`: [Tag][]
  - `ingredients`: string[]
  - `images`: [MediaRef][]
  - `badge?`: string
  - `servesMin?`: integer
  - `servesMax?`: integer
  - `available`: boolean
  - `featured`: boolean
  - `sortOrder`: integer
  - `orderCount`: integer
  - `deletedAt`: string (date-time) \| null
  - `createdAt`: string (date-time)
  - `updatedAt`: string (date-time)
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `DELETE /api/admin/menu/:id`

**Soft-delete dish**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_menu_delete`
- **Path params:** `id`: string (uuid)
- **Response 200** `data` [`MessageData`]:
  - `message`: string
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/admin/menu/:id/restore`

**Restore a soft-deleted dish**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_menu_restore`
- **Path params:** `id`: string (uuid)
- **Response 200** `data` [`MenuItemAdmin`]:
  - `id`: string (uuid)
  - `slug`: string
  - `name`: string
  - `description`: string
  - `priceCents`: integer (0..)
  - `compareAtPriceCents?`: integer (0..)
  - `currency`: string
  - `category`: { id: string (uuid); name: string; slug: string }
  - `tags`: [Tag][]
  - `allergens`: [Tag][]
  - `ingredients`: string[]
  - `images`: [MediaRef][]
  - `badge?`: string
  - `servesMin?`: integer
  - `servesMax?`: integer
  - `available`: boolean
  - `featured`: boolean
  - `sortOrder`: integer
  - `orderCount`: integer
  - `deletedAt`: string (date-time) \| null
  - `createdAt`: string (date-time)
  - `updatedAt`: string (date-time)
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `PATCH /api/admin/menu/:id/availability`

**Toggle availability**

Staff may use this one write on the menu ("we ran out of X"); everything else on the menu is admin only.

- **Auth:** Staff or Admin + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_menu_availability`
- **Path params:** `id`: string (uuid)
- **Body** (application/json) [`AvailabilityBody`]:
  - `available`: boolean
- **Response 200** `data` [`MenuItemAdmin`]:
  - `id`: string (uuid)
  - `slug`: string
  - `name`: string
  - `description`: string
  - `priceCents`: integer (0..)
  - `compareAtPriceCents?`: integer (0..)
  - `currency`: string
  - `category`: { id: string (uuid); name: string; slug: string }
  - `tags`: [Tag][]
  - `allergens`: [Tag][]
  - `ingredients`: string[]
  - `images`: [MediaRef][]
  - `badge?`: string
  - `servesMin?`: integer
  - `servesMax?`: integer
  - `available`: boolean
  - `featured`: boolean
  - `sortOrder`: integer
  - `orderCount`: integer
  - `deletedAt`: string (date-time) \| null
  - `createdAt`: string (date-time)
  - `updatedAt`: string (date-time)
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `PATCH /api/admin/menu/:id/featured`

**Toggle featured**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_menu_featured`
- **Path params:** `id`: string (uuid)
- **Body** (application/json) [`FeaturedBody`]:
  - `featured`: boolean
- **Response 200** `data` [`MenuItemAdmin`]:
  - `id`: string (uuid)
  - `slug`: string
  - `name`: string
  - `description`: string
  - `priceCents`: integer (0..)
  - `compareAtPriceCents?`: integer (0..)
  - `currency`: string
  - `category`: { id: string (uuid); name: string; slug: string }
  - `tags`: [Tag][]
  - `allergens`: [Tag][]
  - `ingredients`: string[]
  - `images`: [MediaRef][]
  - `badge?`: string
  - `servesMin?`: integer
  - `servesMax?`: integer
  - `available`: boolean
  - `featured`: boolean
  - `sortOrder`: integer
  - `orderCount`: integer
  - `deletedAt`: string (date-time) \| null
  - `createdAt`: string (date-time)
  - `updatedAt`: string (date-time)
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

## Admin: Categories & Tags

### `GET /api/admin/categories`

**List categories with dish counts**

- **Auth:** Admin only
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_categories_list`
- **Response 200** `data` [`AdminCategoryList`]:
  - _[CategoryAdmin][]_
- **Errors:** `AUTH_REQUIRED`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/admin/categories`

**Create category**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_categories_create`
- **Body** (application/json) [`CategoryBody`]:
  - `name`: string (len 1..120)
  - `slug?`: string (len 1..120)
  - `description?`: string (len 0..2000)
  - `isActive?`: boolean
- **Response 201** `data` [`CategoryAdmin`]:
  - `id`: string (uuid)
  - `name`: string
  - `slug`: string
  - `description?`: string
  - `sortOrder`: integer
  - `isActive`: boolean
  - `dishCount`: integer
  - `deletedAt`: string (date-time) \| null
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `CONFLICT`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `PATCH /api/admin/categories/reorder`

**Reorder categories**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_categories_reorder`
- **Body** (application/json) [`ReorderBody`]:
  - `ids`: (string (uuid))[] (items 1..500)
- **Response 200** `data` [`MessageData`]:
  - `message`: string
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `PATCH /api/admin/categories/:id`

**Update category**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_categories_update`
- **Path params:** `id`: string (uuid)
- **Body** (application/json) [`CategoryPatchBody`]:
  - `name?`: string (len 1..120)
  - `slug?`: string (len 1..120)
  - `description?`: string (len 0..2000)
  - `isActive?`: boolean
- **Response 200** `data` [`CategoryAdmin`]:
  - `id`: string (uuid)
  - `name`: string
  - `slug`: string
  - `description?`: string
  - `sortOrder`: integer
  - `isActive`: boolean
  - `dishCount`: integer
  - `deletedAt`: string (date-time) \| null
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `DELETE /api/admin/categories/:id`

**Delete category (blocked while dishes reference it)**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_categories_delete`
- **Path params:** `id`: string (uuid)
- **Response 200** `data` [`MessageData`]:
  - `message`: string
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `CATEGORY_IN_USE`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/admin/tags`

**List tags**

- **Auth:** Admin only
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_tags_list`
- **Query:** `kind?`: `dietary` \| `allergen` \| `general`
- **Response 200** `data` [`AdminTagList`]:
  - _[Tag][]_
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/admin/tags`

**Create tag**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_tags_create`
- **Body** (application/json) [`TagBody`]:
  - `name`: string (len 1..60)
  - `slug?`: string (len 1..120)
  - `kind`: `dietary` \| `allergen` \| `general`
- **Response 201** `data` [`Tag`]:
  - `id`: string (uuid)
  - `name`: string
  - `slug`: string
  - `kind`: `dietary` \| `allergen` \| `general`
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `CONFLICT`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `PATCH /api/admin/tags/:id`

**Update tag**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_tags_update`
- **Path params:** `id`: string (uuid)
- **Body** (application/json) [`TagPatchBody`]:
  - `name?`: string (len 1..60)
  - `slug?`: string (len 1..120)
  - `kind?`: `dietary` \| `allergen` \| `general`
- **Response 200** `data` [`Tag`]:
  - `id`: string (uuid)
  - `name`: string
  - `slug`: string
  - `kind`: `dietary` \| `allergen` \| `general`
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `DELETE /api/admin/tags/:id`

**Delete tag (removed from dishes)**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_tags_delete`
- **Path params:** `id`: string (uuid)
- **Response 200** `data` [`MessageData`]:
  - `message`: string
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

## Admin: Media

### `POST /api/admin/media`

**Upload an image**

multipart/form-data. jpeg/png/webp, max 5 MB, magic-byte check, random storage key, sharp resize + WebP/AVIF variants + blur placeholder.

- **Auth:** Admin only + CSRF
- **Rate limit:** 60 / hour per user
- **operationId:** `admin_media_upload`
- **Body** (multipart/form-data) [`MediaUploadForm`]:
  - `file`: string (binary)
  - `alt?`: string (len 0..200)
- **Response 201** `data` [`Media`]:
  - `id`: string (uuid)
  - `url`: string
  - `alt`: string
  - `width`: integer
  - `height`: integer
  - `blurDataUrl`: string
  - `variants`: { format: `avif` \| `webp` \| `jpeg` \| `png`; width: integer; url: string }[]
  - `mimeType`: string
  - `sizeBytes`: integer
  - `uploadedBy`: string (uuid)
  - `createdAt`: string (date-time)
- **Errors:** `UPLOAD_INVALID`, `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `UPLOAD_TOO_LARGE`, `UNSUPPORTED_MEDIA_TYPE`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/admin/media`

**List media**

- **Auth:** Admin only
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_media_list`
- **Query:** `page?`: integer (1.., default 1); `limit?`: integer (1..100, default 20); `q?`: string (len 0..100)
- **Response 200** `data` [`MediaPage`]:
  - `items`: [Media][]
  - `page`: integer
  - `limit`: integer
  - `total`: integer
  - `totalPages`: integer
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `PATCH /api/admin/media/:id`

**Edit alt text**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_media_update`
- **Path params:** `id`: string (uuid)
- **Body** (application/json) [`MediaPatchBody`]:
  - `alt`: string (len 0..200)
- **Response 200** `data` [`Media`]:
  - `id`: string (uuid)
  - `url`: string
  - `alt`: string
  - `width`: integer
  - `height`: integer
  - `blurDataUrl`: string
  - `variants`: { format: `avif` \| `webp` \| `jpeg` \| `png`; width: integer; url: string }[]
  - `mimeType`: string
  - `sizeBytes`: integer
  - `uploadedBy`: string (uuid)
  - `createdAt`: string (date-time)
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `DELETE /api/admin/media/:id`

**Delete media (409 when referenced)**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_media_delete`
- **Path params:** `id`: string (uuid)
- **Response 200** `data` [`MessageData`]:
  - `message`: string
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `MEDIA_IN_USE`, `RATE_LIMITED`, `INTERNAL_ERROR`

## Admin: Content

### `GET /api/admin/content/home`

**Get home content (editable form)**

- **Auth:** Admin only
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_content_homeGet`
- **Response 200** `data` [`HomeContentAdmin`]:
  - `hero`: { eyebrow: string; headline: string; subheadline: string; imageMediaId: string (uuid) \| null; primaryCta: { label: string; href: string } \| null; secondaryCta: { label: string; href: string } \| null }
  - `trustItems`: { icon: string; label: string }[]
  - `howItWorks`: { icon: string; title: string; body: string }[]
  - `whyUs`: { icon: string; title: string; body: string }[]
  - `cateringBanner`: { active: boolean; title: string; body: string; imageMediaId: string (uuid) \| null }
  - `finalCta`: { title: string; body: string }
  - `updatedAt`: string (date-time) \| null
- **Errors:** `AUTH_REQUIRED`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `PUT /api/admin/content/home`

**Replace home content**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_content_homePut`
- **Body** (application/json) [`HomeContentBody`]:
  - `hero`: { eyebrow: string (len 0..200); headline: string (len 0..200); subheadline: string (len 0..2000); imageMediaId: string (uuid) \| null; primaryCta: { label: string (len 1..60); href: string (len 0..2048) } \| null; secondaryCta: { label: string (len 1..60); href: string (len 0..2048) } \| null }
  - `trustItems`: { icon: string (len 0..40); label: string (len 1..200) }[] (items 0..8)
  - `howItWorks`: { icon: string (len 0..40); title: string (len 1..120); body: string (len 1..2000) }[] (items 0..6)
  - `whyUs`: { icon: string (len 0..40); title: string (len 1..120); body: string (len 1..2000) }[] (items 0..8)
  - `cateringBanner`: { active: boolean; title: string (len 0..200); body: string (len 0..2000); imageMediaId: string (uuid) \| null }
  - `finalCta`: { title: string (len 0..200); body: string (len 0..2000) }
- **Response 200** `data` [`HomeContentAdmin`]:
  - `hero`: { eyebrow: string; headline: string; subheadline: string; imageMediaId: string (uuid) \| null; primaryCta: { label: string; href: string } \| null; secondaryCta: { label: string; href: string } \| null }
  - `trustItems`: { icon: string; label: string }[]
  - `howItWorks`: { icon: string; title: string; body: string }[]
  - `whyUs`: { icon: string; title: string; body: string }[]
  - `cateringBanner`: { active: boolean; title: string; body: string; imageMediaId: string (uuid) \| null }
  - `finalCta`: { title: string; body: string }
  - `updatedAt`: string (date-time) \| null
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/admin/testimonials`

**List testimonials (including unpublished)**

- **Auth:** Admin only
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_testimonials_list`
- **Response 200** `data` [`testimonialsList`]:
  - _[TestimonialAdmin][]_
- **Errors:** `AUTH_REQUIRED`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/admin/testimonials`

**Create testimonial**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_testimonials_create`
- **Body** (application/json) [`TestimonialBody`]:
  - `quote`: string (len 1..2000)
  - `authorName`: string (len 1..120)
  - `authorDetail?`: string (len 0..200)
  - `rating?`: integer (1..5)
  - `avatarMediaId?`: string (uuid) \| null
  - `published?`: boolean
- **Response 201** `data` [`TestimonialAdmin`]:
  - `id`: string (uuid)
  - `quote`: string
  - `authorName`: string
  - `authorDetail?`: string
  - `rating?`: integer
  - `avatarMediaId`: string (uuid) \| null
  - `published`: boolean
  - `sortOrder`: integer
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `CONFLICT`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `PATCH /api/admin/testimonials/reorder`

**Reorder testimonials**

Declared before `/:id` so "reorder" is never parsed as an id.

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_testimonials_reorder`
- **Body** (application/json) [`ReorderBody`]:
  - `ids`: (string (uuid))[] (items 1..500)
- **Response 200** `data` [`MessageData`]:
  - `message`: string
- **Errors:** `BAD_REQUEST`, `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `PATCH /api/admin/testimonials/:id`

**Update testimonial (including publish toggle)**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_testimonials_update`
- **Path params:** `id`: string (uuid)
- **Body** (application/json) [`TestimonialPatchBody`]:
  - `quote?`: string (len 1..2000)
  - `authorName?`: string (len 1..120)
  - `authorDetail?`: string (len 0..200)
  - `rating?`: integer (1..5) \| null
  - `avatarMediaId?`: string (uuid) \| null
  - `published?`: boolean
- **Response 200** `data` [`TestimonialAdmin`]:
  - `id`: string (uuid)
  - `quote`: string
  - `authorName`: string
  - `authorDetail?`: string
  - `rating?`: integer
  - `avatarMediaId`: string (uuid) \| null
  - `published`: boolean
  - `sortOrder`: integer
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `DELETE /api/admin/testimonials/:id`

**Delete testimonial**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_testimonials_delete`
- **Path params:** `id`: string (uuid)
- **Response 200** `data` [`MessageData`]:
  - `message`: string
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/admin/faqs`

**List FAQs (including unpublished)**

- **Auth:** Admin only
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_faqs_list`
- **Response 200** `data` [`faqsList`]:
  - _[FaqAdmin][]_
- **Errors:** `AUTH_REQUIRED`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/admin/faqs`

**Create FAQ**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_faqs_create`
- **Body** (application/json) [`FaqBody`]:
  - `question`: string (len 1..200)
  - `answer`: string (len 1..20000)
  - `published?`: boolean
- **Response 201** `data` [`FaqAdmin`]:
  - `id`: string (uuid)
  - `question`: string
  - `answer`: string
  - `published`: boolean
  - `sortOrder`: integer
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `CONFLICT`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `PATCH /api/admin/faqs/reorder`

**Reorder FAQs**

Declared before `/:id` so "reorder" is never parsed as an id.

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_faqs_reorder`
- **Body** (application/json) [`ReorderBody`]:
  - `ids`: (string (uuid))[] (items 1..500)
- **Response 200** `data` [`MessageData`]:
  - `message`: string
- **Errors:** `BAD_REQUEST`, `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `PATCH /api/admin/faqs/:id`

**Update FAQ (including publish toggle)**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_faqs_update`
- **Path params:** `id`: string (uuid)
- **Body** (application/json) [`FaqPatchBody`]:
  - `question?`: string (len 1..200)
  - `answer?`: string (len 1..20000)
  - `published?`: boolean
- **Response 200** `data` [`FaqAdmin`]:
  - `id`: string (uuid)
  - `question`: string
  - `answer`: string
  - `published`: boolean
  - `sortOrder`: integer
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `DELETE /api/admin/faqs/:id`

**Delete FAQ**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_faqs_delete`
- **Path params:** `id`: string (uuid)
- **Response 200** `data` [`MessageData`]:
  - `message`: string
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/admin/services`

**List services (including unpublished)**

- **Auth:** Admin only
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_services_list`
- **Response 200** `data` [`servicesList`]:
  - _[ServiceAdmin][]_
- **Errors:** `AUTH_REQUIRED`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/admin/services`

**Create service**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_services_create`
- **Body** (application/json) [`ServiceBody`]:
  - `title`: string (len 1..120)
  - `slug?`: string (len 1..120)
  - `summary`: string (len 1..2000)
  - `body?`: string (len 0..20000)
  - `imageMediaId?`: string (uuid) \| null
  - `published?`: boolean
- **Response 201** `data` [`ServiceAdmin`]:
  - `id`: string (uuid)
  - `slug`: string
  - `title`: string
  - `summary`: string
  - `body`: string
  - `imageMediaId`: string (uuid) \| null
  - `published`: boolean
  - `sortOrder`: integer
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `CONFLICT`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `PATCH /api/admin/services/reorder`

**Reorder services**

Declared before `/:id` so "reorder" is never parsed as an id.

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_services_reorder`
- **Body** (application/json) [`ReorderBody`]:
  - `ids`: (string (uuid))[] (items 1..500)
- **Response 200** `data` [`MessageData`]:
  - `message`: string
- **Errors:** `BAD_REQUEST`, `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `PATCH /api/admin/services/:id`

**Update service (including publish toggle)**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_services_update`
- **Path params:** `id`: string (uuid)
- **Body** (application/json) [`ServicePatchBody`]:
  - `title?`: string (len 1..120)
  - `slug?`: string (len 1..120)
  - `summary?`: string (len 1..2000)
  - `body?`: string (len 0..20000)
  - `imageMediaId?`: string (uuid) \| null
  - `published?`: boolean
- **Response 200** `data` [`ServiceAdmin`]:
  - `id`: string (uuid)
  - `slug`: string
  - `title`: string
  - `summary`: string
  - `body`: string
  - `imageMediaId`: string (uuid) \| null
  - `published`: boolean
  - `sortOrder`: integer
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `DELETE /api/admin/services/:id`

**Delete service**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_services_delete`
- **Path params:** `id`: string (uuid)
- **Response 200** `data` [`MessageData`]:
  - `message`: string
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

## Admin: Catering

### `GET /api/admin/catering`

**List catering requests**

- **Auth:** Staff or Admin
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_catering_list`
- **Query:** `page?`: integer (1.., default 1); `limit?`: integer (1..100, default 20); `q?`: string (len 0..100); `sort?`: string (len 0..40); `status?`: `new` \| `contacted` \| `quoted` \| `booked` \| `declined` \| `read` \| `replied` \| `archived`
- **Response 200** `data` [`CateringPage`]:
  - `items`: [CateringRequest][]
  - `page`: integer
  - `limit`: integer
  - `total`: integer
  - `totalPages`: integer
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/admin/catering/:id`

**Catering request detail**

- **Auth:** Staff or Admin
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_catering_get`
- **Path params:** `id`: string (uuid)
- **Response 200** `data` [`CateringRequest`]:
  - `id`: string (uuid)
  - `name`: string
  - `phone`: string
  - `email`: string (email)
  - `eventDate`: string (date-time)
  - `eventType?`: string
  - `guests`: integer
  - `budgetCents?`: integer (0..)
  - `preferences`: string
  - `message`: string
  - `status`: `new` \| `contacted` \| `quoted` \| `booked` \| `declined`
  - `quotedAmountCents?`: integer (0..)
  - `adminNotes`: string
  - `replies`: { id: string (uuid); body: string; sentAt: string (date-time); byUserId: string (uuid) }[]
  - `createdAt`: string (date-time)
  - `updatedAt`: string (date-time)
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `FORBIDDEN`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `PATCH /api/admin/catering/:id`

**Update status / quote / notes**

- **Auth:** Staff or Admin + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_catering_update`
- **Path params:** `id`: string (uuid)
- **Body** (application/json) [`CateringPatchBody`]:
  - `status?`: `new` \| `contacted` \| `quoted` \| `booked` \| `declined`
  - `quotedAmountCents?`: integer (0..) \| null
  - `adminNotes?`: string (len 0..2000)
- **Response 200** `data` [`CateringRequest`]:
  - `id`: string (uuid)
  - `name`: string
  - `phone`: string
  - `email`: string (email)
  - `eventDate`: string (date-time)
  - `eventType?`: string
  - `guests`: integer
  - `budgetCents?`: integer (0..)
  - `preferences`: string
  - `message`: string
  - `status`: `new` \| `contacted` \| `quoted` \| `booked` \| `declined`
  - `quotedAmountCents?`: integer (0..)
  - `adminNotes`: string
  - `replies`: { id: string (uuid); body: string; sentAt: string (date-time); byUserId: string (uuid) }[]
  - `createdAt`: string (date-time)
  - `updatedAt`: string (date-time)
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/admin/catering/:id/reply`

**Reply by email (stored in replies)**

- **Auth:** Staff or Admin + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_catering_reply`
- **Path params:** `id`: string (uuid)
- **Body** (application/json) [`ReplyBody`]:
  - `body`: string (len 1..2000)
  - `subject?`: string (len 0..150)
- **Response 201** `data` [`CateringRequest`]:
  - `id`: string (uuid)
  - `name`: string
  - `phone`: string
  - `email`: string (email)
  - `eventDate`: string (date-time)
  - `eventType?`: string
  - `guests`: integer
  - `budgetCents?`: integer (0..)
  - `preferences`: string
  - `message`: string
  - `status`: `new` \| `contacted` \| `quoted` \| `booked` \| `declined`
  - `quotedAmountCents?`: integer (0..)
  - `adminNotes`: string
  - `replies`: { id: string (uuid); body: string; sentAt: string (date-time); byUserId: string (uuid) }[]
  - `createdAt`: string (date-time)
  - `updatedAt`: string (date-time)
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

## Admin: Inbox

### `GET /api/admin/contact`

**List contact messages**

- **Auth:** Staff or Admin
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_contact_list`
- **Query:** `page?`: integer (1.., default 1); `limit?`: integer (1..100, default 20); `q?`: string (len 0..100); `sort?`: string (len 0..40); `status?`: `new` \| `contacted` \| `quoted` \| `booked` \| `declined` \| `read` \| `replied` \| `archived`
- **Response 200** `data` [`ContactPage`]:
  - `items`: [ContactMessage][]
  - `page`: integer
  - `limit`: integer
  - `total`: integer
  - `totalPages`: integer
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/admin/contact/:id`

**Message detail (marks as read)**

- **Auth:** Staff or Admin
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_contact_get`
- **Path params:** `id`: string (uuid)
- **Response 200** `data` [`ContactMessage`]:
  - `id`: string (uuid)
  - `name`: string
  - `email`: string (email)
  - `phone?`: string
  - `message`: string
  - `status`: `new` \| `read` \| `replied` \| `archived`
  - `readAt?`: string (date-time)
  - `replies`: { id: string (uuid); body: string; sentAt: string (date-time); byUserId: string (uuid) }[]
  - `createdAt`: string (date-time)
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `FORBIDDEN`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `PATCH /api/admin/contact/:id`

**Change status**

- **Auth:** Staff or Admin + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_contact_update`
- **Path params:** `id`: string (uuid)
- **Body** (application/json) [`ContactPatchBody`]:
  - `status`: `new` \| `read` \| `replied` \| `archived`
- **Response 200** `data` [`ContactMessage`]:
  - `id`: string (uuid)
  - `name`: string
  - `email`: string (email)
  - `phone?`: string
  - `message`: string
  - `status`: `new` \| `read` \| `replied` \| `archived`
  - `readAt?`: string (date-time)
  - `replies`: { id: string (uuid); body: string; sentAt: string (date-time); byUserId: string (uuid) }[]
  - `createdAt`: string (date-time)
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/admin/contact/:id/reply`

**Reply by email**

- **Auth:** Staff or Admin + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_contact_reply`
- **Path params:** `id`: string (uuid)
- **Body** (application/json) [`ReplyBody`]:
  - `body`: string (len 1..2000)
  - `subject?`: string (len 0..150)
- **Response 201** `data` [`ContactMessage`]:
  - `id`: string (uuid)
  - `name`: string
  - `email`: string (email)
  - `phone?`: string
  - `message`: string
  - `status`: `new` \| `read` \| `replied` \| `archived`
  - `readAt?`: string (date-time)
  - `replies`: { id: string (uuid); body: string; sentAt: string (date-time); byUserId: string (uuid) }[]
  - `createdAt`: string (date-time)
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

## Admin: Customers

### `GET /api/admin/customers`

**Customers (registered + guests grouped by email)**

- **Auth:** Staff or Admin
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_customers_list`
- **Query:** `page?`: integer (1.., default 1); `limit?`: integer (1..100, default 20); `q?`: string (len 0..100); `sort?`: string (len 0..40); `registered?`: `true` \| `false`; `vip?`: `true` \| `false`
- **Response 200** `data` [`CustomersPage`]:
  - `items`: [Customer][]
  - `page`: integer
  - `limit`: integer
  - `total`: integer
  - `totalPages`: integer
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `GET /api/admin/customers/:key`

**Customer detail with order history**

- **Auth:** Staff or Admin
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_customers_get`
- **Path params:** `key`: string (len 3..300)
- **Response 200** `data` [`CustomerDetail`]:
  - `customer`: [Customer]
  - `orders`: [OrderAdmin][]
  - `savedAddresses`: [Address][]
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `FORBIDDEN`, `NOT_FOUND`, `RATE_LIMITED`, `INTERNAL_ERROR`

## Admin: Users

### `GET /api/admin/users`

**List users**

- **Auth:** Admin only
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_users_list`
- **Query:** `page?`: integer (1.., default 1); `limit?`: integer (1..100, default 20); `q?`: string (len 0..100); `sort?`: string (len 0..40); `role?`: `customer` \| `staff` \| `admin`; `active?`: `true` \| `false`
- **Response 200** `data` [`UsersPage`]:
  - `items`: [AdminUser][]
  - `page`: integer
  - `limit`: integer
  - `total`: integer
  - `totalPages`: integer
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `POST /api/admin/users`

**Create a staff/admin user (emails a set-password link)**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_users_create`
- **Body** (application/json) [`CreateStaffBody`]:
  - `name`: string (len 1..120)
  - `email`: string (email, len 0..254)
  - `role?`: `staff` \| `admin`
- **Response 201** `data` [`AdminUser`]:
  - `id`: string (uuid)
  - `email`: string (email)
  - `name`: string
  - `phone?`: string
  - `role`: `customer` \| `staff` \| `admin`
  - `emailVerified`: boolean
  - `isVip`: boolean
  - `savedAddresses`: [Address][]
  - `createdAt`: string (date-time)
  - `isActive`: boolean
  - `lastLoginAt`: string (date-time) \| null
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `EMAIL_TAKEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `PATCH /api/admin/users/:id`

**Change role / active / VIP**

Bumps tokenVersion when role or isActive changes.

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_users_update`
- **Path params:** `id`: string (uuid)
- **Body** (application/json) [`UserPatchBody`]:
  - `role?`: `customer` \| `staff` \| `admin`
  - `isActive?`: boolean
  - `isVip?`: boolean
- **Response 200** `data` [`AdminUser`]:
  - `id`: string (uuid)
  - `email`: string (email)
  - `name`: string
  - `phone?`: string
  - `role`: `customer` \| `staff` \| `admin`
  - `emailVerified`: boolean
  - `isVip`: boolean
  - `savedAddresses`: [Address][]
  - `createdAt`: string (date-time)
  - `isActive`: boolean
  - `lastLoginAt`: string (date-time) \| null
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `NOT_FOUND`, `LAST_ADMIN`, `SELF_MODIFICATION_FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

## Admin: Settings

### `GET /api/admin/settings`

**Get full settings**

- **Auth:** Admin only
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_settings_get`
- **Response 200** `data` [`AdminSettings`]:
  - `businessName`: string
  - `logoMediaId`: string (uuid) \| null
  - `currency`: string
  - `locale`: string
  - `timezone`: string
  - `phone`: string
  - `email`: string
  - `address`: string
  - `socialLinks`: { platform: string; url: string }[]
  - `weeklyHours`: { day: integer (0..6); open: string; close: string; closed: boolean }[]
  - `closures`: { date: string (date); reason?: string }[]
  - `deliveryZones`: { name: string; postalCodes: string[]; feeCents: integer (0..); minOrderCents: integer (0..) }[]
  - `pickupMinOrderCents`: integer (0..)
  - `taxRateBps`: integer (0..10000)
  - `taxDeliveryFee`: boolean
  - `pickupSlots`: { slotLengthMinutes: integer; leadTimeMinutes: integer; daysAhead: integer; capacityPerSlot: integer }
  - `ordersOpen`: boolean
  - `closedMessage`: string
  - `announcementBanner`: { text: string; active: boolean; tone: `info` \| `success` \| `warning` }
  - `seo`: { defaultTitle: string; defaultDescription: string; ogImageMediaId: string (uuid) \| null }
  - `updatedAt`: string (date-time)
- **Errors:** `AUTH_REQUIRED`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

### `PATCH /api/admin/settings`

**Update settings**

- **Auth:** Admin only + CSRF
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_settings_patch`
- **Body** (application/json) [`SettingsPatchBody`]:
  - `businessName?`: string (len 1..120)
  - `logoMediaId?`: string (uuid) \| null
  - `currency?`: string
  - `locale?`: string (len 2..20)
  - `timezone?`: string
  - `phone?`: string (len 5..40) \| ``
  - `email?`: string (email, len 0..254) \| ``
  - `address?`: string (len 0..200)
  - `socialLinks?`: { platform: string (len 1..60); url: string (uri, len 0..2048) }[] (items 0..12)
  - `weeklyHours?`: { day: integer (0..6); open: string; close: string; closed: boolean }[] (items 7..7)
  - `closures?`: { date: string (date); reason?: string (len 0..200) }[] (items 0..400)
  - `deliveryZones?`: { name: string (len 1..120); postalCodes: (string (len 2..20))[] (items 1..500); feeCents: integer (0..); minOrderCents: integer (0..) }[] (items 0..50)
  - `pickupMinOrderCents?`: integer (0..)
  - `taxRateBps?`: integer (0..10000)
  - `taxDeliveryFee?`: boolean
  - `pickupSlots?`: { slotLengthMinutes: integer (5..240); leadTimeMinutes: integer (0..10080); daysAhead: integer (0..90); capacityPerSlot: integer (1..1000) }
  - `ordersOpen?`: boolean
  - `closedMessage?`: string (len 0..2000)
  - `announcementBanner?`: { text: string (len 0..200); active: boolean; tone: `info` \| `success` \| `warning` }
  - `seo?`: { defaultTitle: string (len 0..70); defaultDescription: string (len 0..320); ogImageMediaId?: string (uuid) \| null }
- **Response 200** `data` [`AdminSettings`]:
  - `businessName`: string
  - `logoMediaId`: string (uuid) \| null
  - `currency`: string
  - `locale`: string
  - `timezone`: string
  - `phone`: string
  - `email`: string
  - `address`: string
  - `socialLinks`: { platform: string; url: string }[]
  - `weeklyHours`: { day: integer (0..6); open: string; close: string; closed: boolean }[]
  - `closures`: { date: string (date); reason?: string }[]
  - `deliveryZones`: { name: string; postalCodes: string[]; feeCents: integer (0..); minOrderCents: integer (0..) }[]
  - `pickupMinOrderCents`: integer (0..)
  - `taxRateBps`: integer (0..10000)
  - `taxDeliveryFee`: boolean
  - `pickupSlots`: { slotLengthMinutes: integer; leadTimeMinutes: integer; daysAhead: integer; capacityPerSlot: integer }
  - `ordersOpen`: boolean
  - `closedMessage`: string
  - `announcementBanner`: { text: string; active: boolean; tone: `info` \| `success` \| `warning` }
  - `seo`: { defaultTitle: string; defaultDescription: string; ogImageMediaId: string (uuid) \| null }
  - `updatedAt`: string (date-time)
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `CSRF_INVALID`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

## Admin: Audit

### `GET /api/admin/audit`

**Audit log (read-only)**

- **Auth:** Admin only
- **Rate limit:** Global: 1200 / 15 min per IP
- **operationId:** `admin_audit`
- **Query:** `page?`: integer (1.., default 1); `limit?`: integer (1..100, default 20); `q?`: string (len 0..100); `sort?`: string (len 0..40); `actor?`: string (uuid); `action?`: string (len 0..80); `entityType?`: string (len 0..60); `from?`: string (date); `to?`: string (date)
- **Response 200** `data` [`AuditPage`]:
  - `items`: [AuditEntry][]
  - `page`: integer
  - `limit`: integer
  - `total`: integer
  - `totalPages`: integer
- **Errors:** `VALIDATION_ERROR`, `AUTH_REQUIRED`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL_ERROR`

---

## Additions to the original spec (flagged, not silently invented)

| Endpoint / field | Why |
|---|---|
| `GET /api/auth/csrf` | Double-submit CSRF needs a way to obtain the cookie before the first POST (login, setup, guest checkout). |
| `GET /api/admin/onboarding` | The dashboard checklist needs counts no other endpoint exposes. |
| `GET /sitemap.xml` | Phase 6 requires a sitemap from live menu/services data. `robots.txt` and the manifest are static files served by the UI. |
| `GET /uploads/:key` | Serves files for the local storage driver. |
| `PublicSettings.features.aiAssistant` | The UI must hide the assistant when AI is disabled without probing the chat endpoint. |
| `AdminCreateOrderBody.skipAvailabilityChecks`, `initialStatus`, `sendEmail` | Phone and walk-in orders legitimately fall inside the lead time or while the shop is "closed". Audited. |
| `Idempotency-Replayed` response header, replay 200 | Lets the client distinguish a replay from a new order. |
| Proposed rate limits (see table) | The original spec only fixed login, agent and the global limit. |

## Design decisions (resolved)

1. **Guest token on idempotent replay.** If the first response is lost, a retry must still give the customer their tracking link. A random token stored only as a hash makes that impossible, so the guest token is `HMAC-SHA256(JWT_SECRET, orderId)`: re-derivable on replay, only its hash is stored, and rotating `JWT_SECRET` invalidates all guest links.
2. **Staff and the menu.** Staff may list dishes (`GET /api/admin/menu`) and toggle availability, so they can mark a dish unavailable mid-service. Every other menu write is admin only.
3. **Staff creating phone orders** uses the public `GET /api/menu/items`, `GET /api/fulfillment/slots` and `POST /api/cart/quote`.
4. **Swagger UI** is served at `/api/docs` in every environment (decision: keep). It exposes only the public contract and has its own relaxed CSP; every other route sends a deny-all CSP.
5. **Customers list** is computed in memory (decision: acceptable for a single kitchen).
6. **Order ownership by email.** A guest who later registers with the same email does not automatically see past guest orders (they stay reachable through their tracking links).
