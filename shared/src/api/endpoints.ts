import { z } from 'zod';
import type { ErrorCode } from './errors.js';
import { idParam, okMessage, pageOf, reorderBody } from './common.js';
import * as D from './dto.js';
import * as R from './requests.js';
import { named } from './registry.js';

export type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
export type AuthLevel = 'public' | 'optional' | 'user' | 'verified' | 'staff' | 'admin' | 'setup';
export type ResponseKind = 'json' | 'csv' | 'xml' | 'text' | 'image' | 'manifest';

export interface Endpoint {
  id: string;
  method: Method;
  /** Express-style path including the /api prefix. */
  path: string;
  tag: string;
  summary: string;
  description?: string;
  auth: AuthLevel;
  params?: z.ZodType;
  query?: z.ZodType;
  headers?: z.ZodType;
  body?: z.ZodType;
  bodyType?: 'json' | 'multipart';
  /** Schema of the envelope's `data`. Omit for non-JSON responses. */
  response?: z.ZodType;
  responseKind?: ResponseKind;
  status?: 200 | 201;
  errors?: ErrorCode[];
  rateLimit: string;
  /** Also documents a 200 response (idempotent replay of an earlier 201). */
  replay200?: boolean;
  /** Exempt from the CSRF double-submit check (only pre-session bootstrap routes). */
  csrfExempt?: boolean;
}

export const RL = {
  global: 'Global: 1200 / 15 min per IP',
  login: '10 / 15 min per IP + email',
  register: '10 / hour per IP',
  forgot: '5 / 15 min per IP + email',
  token: '10 / 15 min per IP',
  setup: '5 / 15 min per IP',
  orders: '20 / 15 min per IP',
  track: '60 / 15 min per IP',
  inquiry: '5 / hour per IP',
  agent: '20 / min per IP; slow-down after 4 requests (+400 ms each, max 8 s)',
  upload: '60 / hour per user',
  export: '10 / 15 min per user',
} as const;

const ep = (e: Endpoint): Endpoint => e;
const list = <T extends z.ZodType>(name: string, item: T) => named(name, pageOf(item));
const arr = <T extends z.ZodType>(name: string, item: T) => named(name, z.array(item));

const OrdersPage = list('OrdersPage', D.OrderDto);
const AdminOrdersPage = named('AdminOrdersPage', pageOf(D.OrderAdminDto).extend({
  statusCounts: z.object({ pending: z.number().int(), confirmed: z.number().int(), ready: z.number().int(), completed: z.number().int(), cancelled: z.number().int() })
    .meta({ description: 'Orders per status under every filter EXCEPT status, so tabs can show counts from one request.' }),
}));
const MenuPage = list('MenuPage', D.MenuItemDto);
const AdminMenuPage = list('AdminMenuPage', D.MenuItemAdminDto);
const CustomersPage = list('CustomersPage', D.CustomerDto);
const UsersPage = list('UsersPage', D.AdminUserDto);
const AuditPage = list('AuditPage', D.AuditEntryDto);
const CateringPage = list('CateringPage', D.CateringAdminDto);
const ContactPage = list('ContactPage', D.ContactAdminDto);
const MediaPage = list('MediaPage', D.MediaDto);

const T = {
  system: 'System', auth: 'Auth', pub: 'Public content', menu: 'Menu', ful: 'Fulfillment & cart', orders: 'Orders', inq: 'Inquiries', agent: 'AI assistant',
  aDash: 'Admin: Dashboard', aOrders: 'Admin: Orders', aMenu: 'Admin: Menu', aTax: 'Admin: Categories & Tags', aMedia: 'Admin: Media',
  aContent: 'Admin: Content', aCat: 'Admin: Catering', aInbox: 'Admin: Inbox', aCust: 'Admin: Customers', aUsers: 'Admin: Users', aSet: 'Admin: Settings', aAudit: 'Admin: Audit',
};

/** CRUD + reorder for a reorderable, publishable content collection. */
function contentCrud(base: string, tag: string, noun: string, dto: z.ZodType, create: z.ZodType, patch: z.ZodType): Endpoint[] {
  const k = base.replace(/\W/g, '');
  return [
    ep({ id: `admin.${k}.list`, method: 'get', path: `/api/admin/${base}`, tag, summary: `List ${noun}s (including unpublished)`, auth: 'admin', response: arr(`${k}List`, dto), rateLimit: RL.global }),
    ep({ id: `admin.${k}.create`, method: 'post', path: `/api/admin/${base}`, tag, summary: `Create ${noun}`, auth: 'admin', body: create, response: dto, status: 201, errors: ['CONFLICT'], rateLimit: RL.global }),
    ep({ id: `admin.${k}.reorder`, method: 'patch', path: `/api/admin/${base}/reorder`, tag, summary: `Reorder ${noun}s`, description: 'Declared before `/:id` so "reorder" is never parsed as an id.', auth: 'admin', body: reorderBody, response: okMessage, errors: ['BAD_REQUEST'], rateLimit: RL.global }),
    ep({ id: `admin.${k}.update`, method: 'patch', path: `/api/admin/${base}/:id`, tag, summary: `Update ${noun} (including publish toggle)`, auth: 'admin', params: idParam, body: patch, response: dto, errors: ['NOT_FOUND', 'CONFLICT'], rateLimit: RL.global }),
    ep({ id: `admin.${k}.delete`, method: 'delete', path: `/api/admin/${base}/:id`, tag, summary: `Delete ${noun}`, auth: 'admin', params: idParam, response: okMessage, errors: ['NOT_FOUND'], rateLimit: RL.global }),
  ];
}

export const ENDPOINTS: Endpoint[] = [
  // ---------------- System ----------------
  ep({ id: 'system.health', method: 'get', path: '/health', tag: T.system, summary: 'Liveness', auth: 'public', response: D.HealthDto, rateLimit: 'Exempt from the global limit' }),
  ep({ id: 'system.ready', method: 'get', path: '/ready', tag: T.system, summary: 'Readiness (pings the database)', auth: 'public', response: D.HealthDto, errors: ['SERVICE_UNAVAILABLE'], rateLimit: 'Exempt from the global limit' }),
  ep({ id: 'system.csrf', method: 'get', path: '/api/auth/csrf', tag: T.system, summary: 'Issue the CSRF double-submit cookie', description: 'ADDED (not in the original spec). Sets the readable `gl_csrf` cookie and returns the same value; the client sends it back as `X-CSRF-Token` on every non-GET. Required before the first POST (login, setup, guest checkout).', auth: 'public', response: D.CsrfDto, rateLimit: RL.global }),
  ep({ id: 'system.setupStatus', method: 'get', path: '/api/setup/status', tag: T.system, summary: 'Is first-run setup still needed?', description: '`needsSetup` is true while zero admin users exist.', auth: 'public', response: D.SetupStatusDto, rateLimit: RL.global }),
  ep({ id: 'system.setup', method: 'post', path: '/api/setup', tag: T.system, summary: 'First-run setup: create first admin and Settings', description: 'Requires `setupToken` equal to SETUP_TOKEN. Works only while zero admins exist (atomic check); afterwards always 409.', auth: 'setup', body: R.SetupBody, response: D.AuthSessionDto, status: 201, errors: ['SETUP_TOKEN_INVALID', 'SETUP_ALREADY_DONE'], rateLimit: RL.setup }),
  ep({ id: 'system.sitemap', method: 'get', path: '/sitemap.xml', tag: T.system, summary: 'Sitemap from live menu and services', description: 'ADDED (spec Phase 6 requires a generated sitemap).', auth: 'public', responseKind: 'xml', rateLimit: RL.global }),
  ep({ id: 'system.robots', method: 'get', path: '/robots.txt', tag: T.system, summary: 'robots.txt', description: 'ADDED (spec Phase 6). Disallows /admin, /api/ and the private customer pages; points crawlers at the sitemap on FRONTEND_URL. Serve it from the site root (proxy it from the UI host to the API).', auth: 'public', responseKind: 'text', rateLimit: RL.global }),
  ep({ id: 'system.manifest', method: 'get', path: '/manifest.webmanifest', tag: T.system, summary: 'Web app manifest from Settings', description: 'ADDED (spec Phase 6). Name, short name, description, language and icons come from the live Settings so nothing about the business is hard-coded in the UI. 404 until the shop has been set up.', auth: 'public', responseKind: 'manifest', errors: ['NOT_FOUND'], rateLimit: RL.global }),
  ep({ id: 'system.uploads', method: 'get', path: '/uploads/:key', tag: T.system, summary: 'Serve an uploaded image (local storage driver only)', description: 'ADDED. Not mounted when STORAGE_DRIVER=s3. Immutable cache headers; keys are random.', auth: 'public', params: named('UploadKeyParams', z.object({ key: z.string().min(1).max(300) })), responseKind: 'image', errors: ['NOT_FOUND'], rateLimit: RL.global }),

  // ---------------- Auth ----------------
  ep({ id: 'auth.register', method: 'post', path: '/api/auth/register', tag: T.auth, summary: 'Register a customer', description: 'Always creates role `customer`. Sends a verification email. Sets the session cookie.', auth: 'public', body: R.RegisterBody, response: D.AuthSessionDto, status: 201, errors: ['EMAIL_TAKEN'], rateLimit: RL.register }),
  ep({ id: 'auth.login', method: 'post', path: '/api/auth/login', tag: T.auth, summary: 'Log in', description: 'Every failure (including inactive accounts) is the same 401 AUTH_INVALID_CREDENTIALS.', auth: 'public', body: R.LoginBody, response: D.AuthSessionDto, errors: ['AUTH_INVALID_CREDENTIALS'], rateLimit: RL.login }),
  ep({ id: 'auth.logout', method: 'post', path: '/api/auth/logout', tag: T.auth, summary: 'Log out (clears cookies)', auth: 'public', response: okMessage, rateLimit: RL.global }),
  ep({ id: 'auth.me', method: 'get', path: '/api/auth/me', tag: T.auth, summary: 'Current user', description: 'Role and isActive are read from the database on every call. Returns 401 AUTH_REQUIRED for anonymous callers.', auth: 'user', response: D.AuthSessionDto, rateLimit: RL.global }),
  ep({ id: 'auth.profile', method: 'patch', path: '/api/auth/profile', tag: T.auth, summary: 'Update name / phone', description: 'Email cannot be changed (out of scope).', auth: 'user', body: R.ProfileBody, response: D.AuthSessionDto, rateLimit: RL.global }),
  ep({ id: 'auth.changePassword', method: 'post', path: '/api/auth/change-password', tag: T.auth, summary: 'Change password', description: 'Bumps tokenVersion (all other sessions die) and re-issues the cookie for this one.', auth: 'user', body: R.ChangePasswordBody, response: D.AuthSessionDto, errors: ['AUTH_INVALID_CREDENTIALS'], rateLimit: RL.login }),
  ep({ id: 'auth.forgot', method: 'post', path: '/api/auth/forgot-password', tag: T.auth, summary: 'Request a reset email', description: 'Always the same generic 200 message, whether or not the account exists.', auth: 'public', body: R.ForgotPasswordBody, response: D.DevTokenDto, rateLimit: RL.forgot }),
  ep({ id: 'auth.reset', method: 'post', path: '/api/auth/reset-password', tag: T.auth, summary: 'Reset password with token', description: 'Token: 32 random bytes, SHA-256 at rest, 30 min, single use. Bumps tokenVersion. Also used by invited staff to set their first password.', auth: 'public', body: R.ResetPasswordBody, response: okMessage, errors: ['TOKEN_INVALID'], rateLimit: RL.token }),
  ep({ id: 'auth.verify', method: 'post', path: '/api/auth/verify-email', tag: T.auth, summary: 'Verify email with token', auth: 'public', body: R.VerifyEmailBody, response: okMessage, errors: ['TOKEN_INVALID'], rateLimit: RL.token }),
  ep({ id: 'auth.resend', method: 'post', path: '/api/auth/resend-verification', tag: T.auth, summary: 'Resend the verification email', auth: 'user', response: D.DevTokenDto, rateLimit: RL.forgot }),
  ep({ id: 'auth.addresses.list', method: 'get', path: '/api/auth/me/addresses', tag: T.auth, summary: 'List saved addresses', auth: 'user', response: arr('AddressList', D.AddressDto), rateLimit: RL.global }),
  ep({ id: 'auth.addresses.create', method: 'post', path: '/api/auth/me/addresses', tag: T.auth, summary: 'Add a saved address (max 10)', auth: 'user', body: R.AddressBody, response: D.AddressDto, status: 201, errors: ['BAD_REQUEST'], rateLimit: RL.global }),
  ep({ id: 'auth.addresses.update', method: 'patch', path: '/api/auth/me/addresses/:addressId', tag: T.auth, summary: 'Update a saved address', auth: 'user', params: R.AddressParams, body: R.AddressPatchBody, response: D.AddressDto, errors: ['NOT_FOUND'], rateLimit: RL.global }),
  ep({ id: 'auth.addresses.delete', method: 'delete', path: '/api/auth/me/addresses/:addressId', tag: T.auth, summary: 'Delete a saved address', auth: 'user', params: R.AddressParams, response: okMessage, errors: ['NOT_FOUND'], rateLimit: RL.global }),

  // ---------------- Public content ----------------
  ep({ id: 'public.settings', method: 'get', path: '/api/public/settings', tag: T.pub, summary: 'Business info, hours, ordersOpen, banner, currency, zone names, minimums, SEO', auth: 'public', response: D.PublicSettingsDto, errors: ['NOT_FOUND'], rateLimit: RL.global, description: '404 NOT_FOUND only before setup has run. Includes `features.aiAssistant` (ADDED so the UI can hide the assistant without probing the chat endpoint).' }),
  ep({ id: 'public.home', method: 'get', path: '/api/public/home', tag: T.pub, summary: 'Home page content', auth: 'public', response: D.HomeContentDto, rateLimit: RL.global }),
  ep({ id: 'public.testimonials', method: 'get', path: '/api/public/testimonials', tag: T.pub, summary: 'Published testimonials (sorted)', auth: 'public', response: arr('TestimonialList', D.TestimonialDto), rateLimit: RL.global }),
  ep({ id: 'public.faqs', method: 'get', path: '/api/public/faqs', tag: T.pub, summary: 'Published FAQs (sorted)', auth: 'public', response: arr('FaqList', D.FaqDto), rateLimit: RL.global }),
  ep({ id: 'public.services', method: 'get', path: '/api/public/services', tag: T.pub, summary: 'Published services (sorted)', auth: 'public', response: arr('ServiceList', D.ServiceSummaryDto), rateLimit: RL.global }),
  ep({ id: 'public.service', method: 'get', path: '/api/public/services/:slug', tag: T.pub, summary: 'One published service', auth: 'public', params: R.SlugParams, response: D.ServiceDto, errors: ['NOT_FOUND'], rateLimit: RL.global }),

  // ---------------- Menu ----------------
  ep({ id: 'menu.categories', method: 'get', path: '/api/menu/categories', tag: T.menu, summary: 'Active categories that contain at least one available dish', auth: 'public', response: arr('CategoryList', D.CategoryDto), rateLimit: RL.global }),
  ep({ id: 'menu.tags', method: 'get', path: '/api/menu/tags', tag: T.menu, summary: 'Tags in use by available dishes', auth: 'public', response: arr('TagList', D.TagDto), rateLimit: RL.global }),
  ep({ id: 'menu.items', method: 'get', path: '/api/menu/items', tag: T.menu, summary: 'List dishes', description: 'Unavailable and deleted dishes are never returned. `sort=popular` orders by orderCount.', auth: 'public', query: R.MenuItemsQuery, response: MenuPage, rateLimit: RL.global }),
  ep({ id: 'menu.item', method: 'get', path: '/api/menu/items/:slug', tag: T.menu, summary: 'One dish by slug', auth: 'public', params: R.SlugParams, response: D.MenuItemDto, errors: ['NOT_FOUND'], rateLimit: RL.global }),

  // ---------------- Fulfillment & cart ----------------
  ep({ id: 'fulfillment.slots', method: 'get', path: '/api/fulfillment/slots', tag: T.ful, summary: 'Pickup slots for a date with remaining capacity', description: 'Only slots passing every rule (hours, closures, lead time, daysAhead, grid) are listed; full slots appear with `remaining: 0`.', auth: 'public', query: R.SlotsQuery, response: D.SlotsDto, rateLimit: RL.global }),
  ep({ id: 'fulfillment.checkDelivery', method: 'post', path: '/api/fulfillment/check-delivery', tag: T.ful, summary: 'Delivery zone, fee and minimum for a postal code', auth: 'public', body: R.CheckDeliveryBody, response: D.DeliveryCheckDto, errors: ['ORDER_OUT_OF_DELIVERY_ZONE'], rateLimit: RL.global }),
  ep({ id: 'cart.quote', method: 'post', path: '/api/cart/quote', tag: T.ful, summary: 'Price a cart (the only source of prices)', description: 'Unknown/unavailable/deleted dishes are returned as flagged lines, not errors, so the cart can show them. Also used by checkout and the AI assistant.', auth: 'public', body: R.CartQuoteBody, response: D.CartQuoteDto, errors: ['ORDER_OUT_OF_DELIVERY_ZONE'], rateLimit: RL.global }),

  // ---------------- Orders ----------------
  ep({ id: 'orders.create', method: 'post', path: '/api/orders', tag: T.orders, summary: 'Place an order (guest or signed in)', description: 'Requires `Idempotency-Key`. Same key + same body returns the original order (200 + `Idempotency-Replayed: true`); same key + different body is 409. Slot capacity is reserved atomically before the order is written.', auth: 'optional', headers: R.IdempotencyHeader, body: R.CreateOrderBody, response: D.OrderCreatedDto, status: 201, replay200: true, errors: ['IDEMPOTENCY_KEY_REQUIRED', 'IDEMPOTENCY_KEY_REUSED', 'IDEMPOTENCY_IN_PROGRESS', 'ORDERS_CLOSED', 'ORDER_UNKNOWN_DISH', 'ORDER_DISH_UNAVAILABLE', 'ORDER_BELOW_MINIMUM', 'ORDER_SLOT_UNAVAILABLE', 'ORDER_OUT_OF_DELIVERY_ZONE'], rateLimit: RL.orders }),
  ep({ id: 'orders.mine', method: 'get', path: '/api/orders/me', tag: T.orders, summary: 'My orders', auth: 'verified', query: R.MyOrdersQuery, response: OrdersPage, errors: ['EMAIL_NOT_VERIFIED'], rateLimit: RL.global }),
  ep({ id: 'orders.mineOne', method: 'get', path: '/api/orders/me/:orderId', tag: T.orders, summary: 'One of my orders', auth: 'verified', params: R.OrderIdParams, response: D.OrderDto, errors: ['EMAIL_NOT_VERIFIED', 'NOT_FOUND'], rateLimit: RL.global }),
  ep({ id: 'orders.mineCancel', method: 'post', path: '/api/orders/me/:orderId/cancel', tag: T.orders, summary: 'Cancel my order (pending only)', auth: 'verified', params: R.OrderIdParams, body: R.CancelBody, response: D.OrderDto, errors: ['EMAIL_NOT_VERIFIED', 'NOT_FOUND', 'ORDER_NOT_CANCELLABLE'], rateLimit: RL.global }),
  ep({ id: 'orders.mineReorder', method: 'post', path: '/api/orders/me/:orderId/reorder', tag: T.orders, summary: 'Cart lines for the still-available dishes of a past order', auth: 'verified', params: R.OrderIdParams, response: D.ReorderDto, errors: ['EMAIL_NOT_VERIFIED', 'NOT_FOUND'], rateLimit: RL.global }),
  ep({ id: 'orders.track', method: 'get', path: '/api/orders/track/:orderNumber', tag: T.orders, summary: 'Guest tracking', description: 'Token is compared (constant time) with the stored hash. Wrong order number or token both return the same 404.', auth: 'public', params: R.TrackParams, query: R.TrackQuery, response: D.OrderDto, errors: ['NOT_FOUND'], rateLimit: RL.track }),
  ep({ id: 'orders.trackCancel', method: 'post', path: '/api/orders/track/:orderNumber/cancel', tag: T.orders, summary: 'Guest cancel (pending only)', description: 'Token travels in the body (not the URL).', auth: 'public', params: R.TrackParams, body: R.TrackCancelBody, response: D.OrderDto, errors: ['NOT_FOUND', 'ORDER_NOT_CANCELLABLE'], rateLimit: RL.track }),

  // ---------------- Inquiries ----------------
  ep({ id: 'inquiries.catering', method: 'post', path: '/api/catering', tag: T.inq, summary: 'Submit a catering request', description: 'Honeypot field `website`; a filled honeypot returns a normal-looking 201 and stores nothing.', auth: 'public', body: R.CateringBody, response: D.InquiryReceivedDto, status: 201, rateLimit: RL.inquiry }),
  ep({ id: 'inquiries.contact', method: 'post', path: '/api/contact', tag: T.inq, summary: 'Send a contact message', auth: 'public', body: R.ContactBody, response: D.InquiryReceivedDto, status: 201, rateLimit: RL.inquiry }),

  // ---------------- Agent ----------------
  ep({ id: 'agent.chat', method: 'post', path: '/api/agent/chat', tag: T.agent, summary: 'Chat with the ordering assistant', description: 'Middleware order: rate limit, slow-down, optionalAuth. Tools: get_menu, get_hours_and_slots, check_delivery, build_cart_draft. Cannot place orders; returns a `cartDraft` the UI adds to the cart.', auth: 'optional', body: R.ChatBody, response: D.ChatDto, errors: ['AI_DISABLED', 'AI_UPSTREAM'], rateLimit: RL.agent }),

  // ---------------- Admin: dashboard ----------------
  ep({ id: 'admin.stats', method: 'get', path: '/api/admin/stats', tag: T.aDash, summary: 'Dashboard stats', description: 'Revenue = sum of totalCents of non-cancelled orders in the range, bucketed in the business timezone, with previous-period values.', auth: 'staff', query: R.StatsQuery, response: D.StatsDto, rateLimit: RL.global }),
  ep({ id: 'admin.search', method: 'get', path: '/api/admin/search', tag: T.aDash, summary: 'Global search: orders, customers, dishes', auth: 'staff', query: R.SearchQuery, response: D.SearchDto, rateLimit: RL.global }),
  ep({ id: 'admin.notifications', method: 'get', path: '/api/admin/notifications/summary', tag: T.aDash, summary: 'Counts since notificationsSeenAt', auth: 'staff', response: D.NotificationSummaryDto, rateLimit: RL.global }),
  ep({ id: 'admin.notificationsSeen', method: 'post', path: '/api/admin/notifications/seen', tag: T.aDash, summary: 'Mark notifications seen', auth: 'staff', response: okMessage, rateLimit: RL.global }),
  ep({ id: 'admin.onboarding', method: 'get', path: '/api/admin/onboarding', tag: T.aDash, summary: 'Onboarding checklist state', description: 'ADDED. The dashboard checklist needs server-side counts that no other endpoint exposes.', auth: 'staff', response: D.OnboardingDto, rateLimit: RL.global }),

  // ---------------- Admin: orders ----------------
  ep({ id: 'admin.orders.list', method: 'get', path: '/api/admin/orders', tag: T.aOrders, summary: 'List orders', auth: 'staff', query: R.AdminOrdersQuery, response: AdminOrdersPage, rateLimit: RL.global }),
  ep({ id: 'admin.orders.export', method: 'get', path: '/api/admin/orders/export.csv', tag: T.aOrders, summary: 'Export orders as CSV (streamed)', description: 'Same filters as the list. Cells starting with = + - @ are prefixed to defuse formula injection. Declared before `/orders/:id`.', auth: 'staff', query: R.AdminOrdersExportQuery, responseKind: 'csv', rateLimit: RL.export }),
  ep({ id: 'admin.orders.get', method: 'get', path: '/api/admin/orders/:id', tag: T.aOrders, summary: 'Order detail', auth: 'staff', params: idParam, response: D.OrderAdminDto, errors: ['NOT_FOUND'], rateLimit: RL.global }),
  ep({ id: 'admin.orders.create', method: 'post', path: '/api/admin/orders', tag: T.aOrders, summary: 'Create a phone / walk-in order', description: 'Uses the same PricingService. `Idempotency-Key` is optional here. `skipAvailabilityChecks` is ADDED: walk-ins routinely fall inside the lead time.', auth: 'staff', body: R.AdminCreateOrderBody, response: D.OrderAdminDto, status: 201, errors: ['ORDER_UNKNOWN_DISH', 'ORDER_DISH_UNAVAILABLE', 'ORDER_BELOW_MINIMUM', 'ORDER_SLOT_UNAVAILABLE', 'ORDER_OUT_OF_DELIVERY_ZONE', 'ORDERS_CLOSED'], rateLimit: RL.global }),
  ep({ id: 'admin.orders.status', method: 'patch', path: '/api/admin/orders/:id/status', tag: T.aOrders, summary: 'Change status', description: 'Validated against the single transition table. Appends statusHistory, emails the customer, releases the slot on cancel, increments dish orderCount on completion.', auth: 'staff', params: idParam, body: R.OrderStatusBody, response: D.OrderAdminDto, errors: ['NOT_FOUND', 'ORDER_INVALID_TRANSITION'], rateLimit: RL.global }),
  ep({ id: 'admin.orders.bulk', method: 'post', path: '/api/admin/orders/bulk-status', tag: T.aOrders, summary: 'Bulk status change', description: 'Per-order outcome: invalid transitions are reported in `failed`, not by failing the whole call.', auth: 'staff', body: R.BulkStatusBody, response: R.BulkStatusResult, rateLimit: RL.global }),
  ep({ id: 'admin.orders.notes', method: 'patch', path: '/api/admin/orders/:id/notes', tag: T.aOrders, summary: 'Set internal notes', auth: 'staff', params: idParam, body: R.OrderNotesBody, response: D.OrderAdminDto, errors: ['NOT_FOUND'], rateLimit: RL.global }),

  // ---------------- Admin: menu ----------------
  ep({ id: 'admin.menu.list', method: 'get', path: '/api/admin/menu', tag: T.aMenu, summary: 'List dishes (optionally deleted)', description: 'Read-only for staff so they can find a dish and mark it unavailable mid-service.', auth: 'staff', query: R.AdminMenuQuery, response: AdminMenuPage, rateLimit: RL.global }),
  ep({ id: 'admin.menu.create', method: 'post', path: '/api/admin/menu', tag: T.aMenu, summary: 'Create dish', auth: 'admin', body: R.MenuCreateBody, response: D.MenuItemAdminDto, status: 201, errors: ['CONFLICT', 'NOT_FOUND'], rateLimit: RL.global }),
  ep({ id: 'admin.menu.reorder', method: 'patch', path: '/api/admin/menu/reorder', tag: T.aMenu, summary: 'Reorder dishes', description: 'Declared before `/:id`.', auth: 'admin', body: reorderBody, response: okMessage, rateLimit: RL.global }),
  ep({ id: 'admin.menu.get', method: 'get', path: '/api/admin/menu/:id', tag: T.aMenu, summary: 'Get dish', auth: 'admin', params: idParam, response: D.MenuItemAdminDto, errors: ['NOT_FOUND'], rateLimit: RL.global }),
  ep({ id: 'admin.menu.update', method: 'patch', path: '/api/admin/menu/:id', tag: T.aMenu, summary: 'Update dish', auth: 'admin', params: idParam, body: R.MenuPatchBody, response: D.MenuItemAdminDto, errors: ['NOT_FOUND', 'CONFLICT'], rateLimit: RL.global }),
  ep({ id: 'admin.menu.delete', method: 'delete', path: '/api/admin/menu/:id', tag: T.aMenu, summary: 'Soft-delete dish', auth: 'admin', params: idParam, response: okMessage, errors: ['NOT_FOUND'], rateLimit: RL.global }),
  ep({ id: 'admin.menu.restore', method: 'post', path: '/api/admin/menu/:id/restore', tag: T.aMenu, summary: 'Restore a soft-deleted dish', auth: 'admin', params: idParam, response: D.MenuItemAdminDto, errors: ['NOT_FOUND', 'CONFLICT'], rateLimit: RL.global }),
  ep({ id: 'admin.menu.availability', method: 'patch', path: '/api/admin/menu/:id/availability', tag: T.aMenu, summary: 'Toggle availability', description: 'Staff may use this one write on the menu ("we ran out of X"); everything else on the menu is admin only.', auth: 'staff', params: idParam, body: R.AvailabilityBody, response: D.MenuItemAdminDto, errors: ['NOT_FOUND'], rateLimit: RL.global }),
  ep({ id: 'admin.menu.featured', method: 'patch', path: '/api/admin/menu/:id/featured', tag: T.aMenu, summary: 'Toggle featured', auth: 'admin', params: idParam, body: R.FeaturedBody, response: D.MenuItemAdminDto, errors: ['NOT_FOUND'], rateLimit: RL.global }),

  // ---------------- Admin: categories & tags ----------------
  ep({ id: 'admin.categories.list', method: 'get', path: '/api/admin/categories', tag: T.aTax, summary: 'List categories with dish counts', auth: 'admin', response: arr('AdminCategoryList', D.CategoryAdminDto), rateLimit: RL.global }),
  ep({ id: 'admin.categories.create', method: 'post', path: '/api/admin/categories', tag: T.aTax, summary: 'Create category', auth: 'admin', body: R.CategoryBody, response: D.CategoryAdminDto, status: 201, errors: ['CONFLICT'], rateLimit: RL.global }),
  ep({ id: 'admin.categories.reorder', method: 'patch', path: '/api/admin/categories/reorder', tag: T.aTax, summary: 'Reorder categories', auth: 'admin', body: reorderBody, response: okMessage, rateLimit: RL.global }),
  ep({ id: 'admin.categories.update', method: 'patch', path: '/api/admin/categories/:id', tag: T.aTax, summary: 'Update category', auth: 'admin', params: idParam, body: R.CategoryPatchBody, response: D.CategoryAdminDto, errors: ['NOT_FOUND', 'CONFLICT'], rateLimit: RL.global }),
  ep({ id: 'admin.categories.delete', method: 'delete', path: '/api/admin/categories/:id', tag: T.aTax, summary: 'Delete category (blocked while dishes reference it)', auth: 'admin', params: idParam, response: okMessage, errors: ['NOT_FOUND', 'CATEGORY_IN_USE'], rateLimit: RL.global }),
  ep({ id: 'admin.tags.list', method: 'get', path: '/api/admin/tags', tag: T.aTax, summary: 'List tags', auth: 'admin', query: R.TagsQuery, response: arr('AdminTagList', D.TagDto), rateLimit: RL.global }),
  ep({ id: 'admin.tags.create', method: 'post', path: '/api/admin/tags', tag: T.aTax, summary: 'Create tag', auth: 'admin', body: R.TagBody, response: D.TagDto, status: 201, errors: ['CONFLICT'], rateLimit: RL.global }),
  ep({ id: 'admin.tags.update', method: 'patch', path: '/api/admin/tags/:id', tag: T.aTax, summary: 'Update tag', auth: 'admin', params: idParam, body: R.TagPatchBody, response: D.TagDto, errors: ['NOT_FOUND', 'CONFLICT'], rateLimit: RL.global }),
  ep({ id: 'admin.tags.delete', method: 'delete', path: '/api/admin/tags/:id', tag: T.aTax, summary: 'Delete tag (removed from dishes)', auth: 'admin', params: idParam, response: okMessage, errors: ['NOT_FOUND'], rateLimit: RL.global }),

  // ---------------- Admin: media ----------------
  ep({ id: 'admin.media.upload', method: 'post', path: '/api/admin/media', tag: T.aMedia, summary: 'Upload an image', description: 'multipart/form-data. jpeg/png/webp, max 5 MB, magic-byte check, random storage key, sharp resize + WebP/AVIF variants + blur placeholder.', auth: 'admin', body: R.MediaUploadForm, bodyType: 'multipart', response: D.MediaDto, status: 201, errors: ['UPLOAD_INVALID', 'UPLOAD_TOO_LARGE', 'UNSUPPORTED_MEDIA_TYPE'], rateLimit: RL.upload }),
  ep({ id: 'admin.media.list', method: 'get', path: '/api/admin/media', tag: T.aMedia, summary: 'List media', auth: 'admin', query: R.MediaListQuery, response: MediaPage, rateLimit: RL.global }),
  ep({ id: 'admin.media.update', method: 'patch', path: '/api/admin/media/:id', tag: T.aMedia, summary: 'Edit alt text', auth: 'admin', params: idParam, body: R.MediaPatchBody, response: D.MediaDto, errors: ['NOT_FOUND'], rateLimit: RL.global }),
  ep({ id: 'admin.media.delete', method: 'delete', path: '/api/admin/media/:id', tag: T.aMedia, summary: 'Delete media (409 when referenced)', auth: 'admin', params: idParam, response: okMessage, errors: ['NOT_FOUND', 'MEDIA_IN_USE'], rateLimit: RL.global }),

  // ---------------- Admin: content ----------------
  ep({ id: 'admin.content.homeGet', method: 'get', path: '/api/admin/content/home', tag: T.aContent, summary: 'Get home content (editable form)', auth: 'admin', response: D.HomeContentAdminDto, rateLimit: RL.global }),
  ep({ id: 'admin.content.homePut', method: 'put', path: '/api/admin/content/home', tag: T.aContent, summary: 'Replace home content', auth: 'admin', body: R.HomeContentBody, response: D.HomeContentAdminDto, rateLimit: RL.global }),
  ...contentCrud('testimonials', T.aContent, 'testimonial', D.TestimonialAdminDto, R.TestimonialBody, R.TestimonialPatchBody),
  ...contentCrud('faqs', T.aContent, 'FAQ', D.FaqAdminDto, R.FaqBody, R.FaqPatchBody),
  ...contentCrud('services', T.aContent, 'service', D.ServiceAdminDto, R.ServiceBody, R.ServicePatchBody),

  // ---------------- Admin: catering / inbox ----------------
  ep({ id: 'admin.catering.list', method: 'get', path: '/api/admin/catering', tag: T.aCat, summary: 'List catering requests', auth: 'staff', query: R.InquiryListQuery, response: CateringPage, rateLimit: RL.global }),
  ep({ id: 'admin.catering.get', method: 'get', path: '/api/admin/catering/:id', tag: T.aCat, summary: 'Catering request detail', auth: 'staff', params: idParam, response: D.CateringAdminDto, errors: ['NOT_FOUND'], rateLimit: RL.global }),
  ep({ id: 'admin.catering.update', method: 'patch', path: '/api/admin/catering/:id', tag: T.aCat, summary: 'Update status / quote / notes', auth: 'staff', params: idParam, body: R.CateringPatchBody, response: D.CateringAdminDto, errors: ['NOT_FOUND'], rateLimit: RL.global }),
  ep({ id: 'admin.catering.reply', method: 'post', path: '/api/admin/catering/:id/reply', tag: T.aCat, summary: 'Reply by email (stored in replies)', auth: 'staff', params: idParam, body: R.ReplyBody, response: D.CateringAdminDto, status: 201, errors: ['NOT_FOUND'], rateLimit: RL.global }),
  ep({ id: 'admin.contact.list', method: 'get', path: '/api/admin/contact', tag: T.aInbox, summary: 'List contact messages', auth: 'staff', query: R.InquiryListQuery, response: ContactPage, rateLimit: RL.global }),
  ep({ id: 'admin.contact.get', method: 'get', path: '/api/admin/contact/:id', tag: T.aInbox, summary: 'Message detail (marks as read)', auth: 'staff', params: idParam, response: D.ContactAdminDto, errors: ['NOT_FOUND'], rateLimit: RL.global }),
  ep({ id: 'admin.contact.update', method: 'patch', path: '/api/admin/contact/:id', tag: T.aInbox, summary: 'Change status', auth: 'staff', params: idParam, body: R.ContactPatchBody, response: D.ContactAdminDto, errors: ['NOT_FOUND'], rateLimit: RL.global }),
  ep({ id: 'admin.contact.reply', method: 'post', path: '/api/admin/contact/:id/reply', tag: T.aInbox, summary: 'Reply by email', auth: 'staff', params: idParam, body: R.ReplyBody, response: D.ContactAdminDto, status: 201, errors: ['NOT_FOUND'], rateLimit: RL.global }),

  // ---------------- Admin: customers / users ----------------
  ep({ id: 'admin.customers.list', method: 'get', path: '/api/admin/customers', tag: T.aCust, summary: 'Customers (registered + guests grouped by email)', auth: 'staff', query: R.CustomersQuery, response: CustomersPage, rateLimit: RL.global }),
  ep({ id: 'admin.customers.get', method: 'get', path: '/api/admin/customers/:key', tag: T.aCust, summary: 'Customer detail with order history', auth: 'staff', params: R.CustomerKeyParams, response: D.CustomerDetailDto, errors: ['NOT_FOUND'], rateLimit: RL.global }),
  ep({ id: 'admin.users.list', method: 'get', path: '/api/admin/users', tag: T.aUsers, summary: 'List users', auth: 'admin', query: R.UsersQuery, response: UsersPage, rateLimit: RL.global }),
  ep({ id: 'admin.users.create', method: 'post', path: '/api/admin/users', tag: T.aUsers, summary: 'Create a staff/admin user (emails a set-password link)', auth: 'admin', body: R.CreateStaffBody, response: D.AdminUserDto, status: 201, errors: ['EMAIL_TAKEN'], rateLimit: RL.global }),
  ep({ id: 'admin.users.update', method: 'patch', path: '/api/admin/users/:id', tag: T.aUsers, summary: 'Change role / active / VIP', description: 'Bumps tokenVersion when role or isActive changes.', auth: 'admin', params: idParam, body: R.UserPatchBody, response: D.AdminUserDto, errors: ['NOT_FOUND', 'LAST_ADMIN', 'SELF_MODIFICATION_FORBIDDEN'], rateLimit: RL.global }),

  // ---------------- Admin: settings / audit ----------------
  ep({ id: 'admin.settings.get', method: 'get', path: '/api/admin/settings', tag: T.aSet, summary: 'Get full settings', auth: 'admin', response: D.AdminSettingsDto, rateLimit: RL.global }),
  ep({ id: 'admin.settings.patch', method: 'patch', path: '/api/admin/settings', tag: T.aSet, summary: 'Update settings', auth: 'admin', body: R.SettingsPatchBody, response: D.AdminSettingsDto, rateLimit: RL.global }),
  ep({ id: 'admin.audit', method: 'get', path: '/api/admin/audit', tag: T.aAudit, summary: 'Audit log (read-only)', auth: 'admin', query: R.AuditQuery, response: AuditPage, rateLimit: RL.global }),
];

// The CSRF bootstrap itself and the pre-session setup status are the only exempt routes (both are GETs anyway).
export const csrfRequired = (e: Endpoint): boolean => e.method !== 'get' && !e.csrfExempt;
