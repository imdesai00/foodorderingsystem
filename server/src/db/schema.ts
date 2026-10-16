/**
 * The PostgreSQL schema. docs/DATABASE.md is the design this file implements; the SQL in server/drizzle/ is generated from it
 * (plus hand-written extensions, triggers and trigram indexes in the custom migration).
 *
 * Conventions: uuid primary keys, snake_case, timestamptz, money in bigint minor units, enums built from @gl/shared.
 */
import { sql } from 'drizzle-orm';
import {
  bigint, boolean, char, check, customType, date, index, integer, jsonb, pgEnum, pgTable, primaryKey, smallint, text, timestamp, uniqueIndex, uuid,
} from 'drizzle-orm/pg-core';
import {
  BANNER_TONES, CATERING_STATUSES, CONTACT_STATUSES, FULFILLMENT_TYPES, IMAGE_FORMATS, LIMITS, ORDER_SOURCES, ORDER_STATUSES, ROLES, TAG_KINDS,
} from '@gl/shared';

// ---------------------------------------------------------------- enums
export const userRole = pgEnum('user_role', ROLES);
export const orderStatus = pgEnum('order_status', ORDER_STATUSES);
export const fulfillmentType = pgEnum('fulfillment_type', FULFILLMENT_TYPES);
export const orderSource = pgEnum('order_source', ORDER_SOURCES);
export const tagKind = pgEnum('tag_kind', TAG_KINDS);
export const cateringStatus = pgEnum('catering_status', CATERING_STATUSES);
export const contactStatus = pgEnum('contact_status', CONTACT_STATUSES);
export const bannerTone = pgEnum('banner_tone', BANNER_TONES);
export const imageFormat = pgEnum('image_format', IMAGE_FORMATS);
export const BLOCK_KINDS = ['how_it_works', 'why_us'] as const;
export const blockKind = pgEnum('block_kind', BLOCK_KINDS);

// ---------------------------------------------------------------- column helpers
const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const stamps = () => ({ createdAt: tstz('created_at').notNull().defaultNow(), updatedAt: tstz('updated_at').notNull().defaultNow() });
/** Integer minor units. bigint so lifetime sums cannot overflow; mapped to a JS number (values stay far below 2^53). */
const cents = (name: string) => bigint(name, { mode: 'number' });
const uuidPk = () => uuid('id').primaryKey().defaultRandom();
const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });

const TIME_RE = '^([01][0-9]|2[0-3]):[0-5][0-9]$';

// ---------------------------------------------------------------- users
export const users = pgTable('users', {
  id: uuidPk(),
  email: text('email').notNull(),
  name: text('name').notNull(),
  phone: text('phone'),
  passwordHash: text('password_hash').notNull(),
  role: userRole('role').notNull().default('customer'),
  isActive: boolean('is_active').notNull().default(true),
  isVip: boolean('is_vip').notNull().default(false),
  emailVerified: boolean('email_verified').notNull().default(false),
  emailVerificationTokenHash: text('email_verification_token_hash'),
  emailVerificationExpiresAt: tstz('email_verification_expires_at'),
  passwordResetTokenHash: text('password_reset_token_hash'),
  passwordResetExpiresAt: tstz('password_reset_expires_at'),
  tokenVersion: integer('token_version').notNull().default(0),
  notificationsSeenAt: tstz('notifications_seen_at'),
  lastLoginAt: tstz('last_login_at'),
  ...stamps(),
}, (t) => [
  uniqueIndex('users_email_key').on(t.email),
  index('users_role_active_idx').on(t.role, t.isActive),
  index('users_created_idx').on(t.createdAt.desc()),
  check('users_email_lower', sql`${t.email} = lower(${t.email})`),
  check('users_email_len', sql`char_length(${t.email}) between 3 and ${sql.raw(String(LIMITS.email))}`),
  check('users_name_len', sql`char_length(${t.name}) between 1 and ${sql.raw(String(LIMITS.name))}`),
  check('users_phone_len', sql`${t.phone} is null or char_length(${t.phone}) <= ${sql.raw(String(LIMITS.phone))}`),
  check('users_token_version', sql`${t.tokenVersion} >= 0`),
]);

export const userAddresses = pgTable('user_addresses', {
  id: uuidPk(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  line1: text('line1').notNull(),
  line2: text('line2'),
  city: text('city').notNull(),
  postalCode: text('postal_code').notNull(),
  notes: text('notes'),
  ...stamps(),
}, (t) => [
  index('user_addresses_user_idx').on(t.userId, t.createdAt),
  check('user_addresses_len', sql`char_length(${t.label}) <= ${sql.raw(String(LIMITS.label))} and char_length(${t.line1}) <= ${sql.raw(String(LIMITS.shortText))} and char_length(${t.city}) <= ${sql.raw(String(LIMITS.name))} and char_length(${t.postalCode}) <= 20`),
]);

// ---------------------------------------------------------------- catalogue
export const categories = pgTable('categories', {
  id: uuidPk(),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  description: text('description'),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  deletedAt: tstz('deleted_at'),
  ...stamps(),
}, (t) => [
  uniqueIndex('categories_slug_live_key').on(t.slug).where(sql`${t.deletedAt} is null`),
  index('categories_list_idx').on(t.deletedAt, t.isActive, t.sortOrder),
  check('categories_slug_fmt', sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(${t.slug}) <= ${sql.raw(String(LIMITS.slug))}`),
  check('categories_name_len', sql`char_length(${t.name}) between 1 and ${sql.raw(String(LIMITS.name))}`),
]);

export const tags = pgTable('tags', {
  id: uuidPk(),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  kind: tagKind('kind').notNull(),
  ...stamps(),
}, (t) => [
  uniqueIndex('tags_kind_slug_key').on(t.kind, t.slug),
  check('tags_slug_fmt', sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(${t.slug}) <= ${sql.raw(String(LIMITS.slug))}`),
  check('tags_name_len', sql`char_length(${t.name}) between 1 and ${sql.raw(String(LIMITS.label))}`),
]);

export const media = pgTable('media', {
  id: uuidPk(),
  storageKey: text('storage_key').notNull(),
  url: text('url').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  width: integer('width').notNull(),
  height: integer('height').notNull(),
  blurDataUrl: text('blur_data_url').notNull().default(''),
  alt: text('alt').notNull().default(''),
  uploadedBy: uuid('uploaded_by').notNull().references(() => users.id, { onDelete: 'restrict' }),
  ...stamps(),
}, (t) => [
  uniqueIndex('media_storage_key_key').on(t.storageKey),
  index('media_created_idx').on(t.createdAt.desc()),
  check('media_mime', sql`${t.mimeType} in ('image/jpeg','image/png','image/webp','image/avif')`),
  check('media_size', sql`${t.sizeBytes} between 1 and ${sql.raw(String(5 * 1024 * 1024))}`),
  check('media_dims', sql`${t.width} > 0 and ${t.height} > 0`),
  check('media_alt_len', sql`char_length(${t.alt}) <= ${sql.raw(String(LIMITS.shortText))} and char_length(${t.blurDataUrl}) <= 4000`),
]);

export const mediaVariants = pgTable('media_variants', {
  mediaId: uuid('media_id').notNull().references(() => media.id, { onDelete: 'cascade' }),
  format: imageFormat('format').notNull(),
  width: integer('width').notNull(),
  url: text('url').notNull(),
}, (t) => [
  primaryKey({ columns: [t.mediaId, t.format, t.width] }),
  check('media_variants_width', sql`${t.width} > 0`),
]);

export const menuItems = pgTable('menu_items', {
  id: uuidPk(),
  slug: text('slug').notNull(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  priceCents: cents('price_cents').notNull(),
  compareAtPriceCents: cents('compare_at_price_cents'),
  categoryId: uuid('category_id').notNull().references(() => categories.id, { onDelete: 'restrict' }),
  ingredients: text('ingredients').array().notNull().default(sql`'{}'::text[]`),
  badge: text('badge'),
  servesMin: integer('serves_min'),
  servesMax: integer('serves_max'),
  available: boolean('available').notNull().default(true),
  featured: boolean('featured').notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
  orderCount: integer('order_count').notNull().default(0),
  search: tsvector('search').generatedAlwaysAs(sql`setweight(to_tsvector('simple', coalesce(name, '')), 'A') || setweight(to_tsvector('simple', coalesce(description, '')), 'B')`),
  deletedAt: tstz('deleted_at'),
  ...stamps(),
}, (t) => [
  uniqueIndex('menu_items_slug_live_key').on(t.slug).where(sql`${t.deletedAt} is null`),
  index('menu_items_category_sort_idx').on(t.categoryId, t.sortOrder),
  index('menu_items_available_idx').on(t.available).where(sql`${t.deletedAt} is null`),
  index('menu_items_featured_idx').on(t.featured, t.sortOrder).where(sql`${t.deletedAt} is null`),
  index('menu_items_search_idx').using('gin', t.search),
  check('menu_items_slug_fmt', sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(${t.slug}) <= ${sql.raw(String(LIMITS.slug))}`),
  check('menu_items_name_len', sql`char_length(${t.name}) between 1 and ${sql.raw(String(LIMITS.name))} and char_length(${t.description}) <= ${sql.raw(String(LIMITS.description))}`),
  check('menu_items_price', sql`${t.priceCents} >= 0`),
  check('menu_items_compare', sql`${t.compareAtPriceCents} is null or ${t.compareAtPriceCents} > ${t.priceCents}`),
  check('menu_items_serves', sql`(${t.servesMin} is null or ${t.servesMin} between 1 and 100) and (${t.servesMax} is null or ${t.servesMax} between 1 and 100) and (${t.servesMin} is null or ${t.servesMax} is null or ${t.servesMax} >= ${t.servesMin})`),
  check('menu_items_ingredients', sql`cardinality(${t.ingredients}) <= ${sql.raw(String(LIMITS.maxIngredients))}`),
  check('menu_items_badge_len', sql`${t.badge} is null or char_length(${t.badge}) <= 30`),
  check('menu_items_order_count', sql`${t.orderCount} >= 0`),
]);

export const menuItemTags = pgTable('menu_item_tags', {
  menuItemId: uuid('menu_item_id').notNull().references(() => menuItems.id, { onDelete: 'cascade' }),
  tagId: uuid('tag_id').notNull().references(() => tags.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.menuItemId, t.tagId] }), index('menu_item_tags_tag_idx').on(t.tagId)]);

export const menuItemImages = pgTable('menu_item_images', {
  menuItemId: uuid('menu_item_id').notNull().references(() => menuItems.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  mediaId: uuid('media_id').notNull().references(() => media.id, { onDelete: 'restrict' }),
}, (t) => [
  primaryKey({ columns: [t.menuItemId, t.position] }),
  uniqueIndex('menu_item_images_media_key').on(t.menuItemId, t.mediaId),
  index('menu_item_images_media_idx').on(t.mediaId),
  check('menu_item_images_pos', sql`${t.position} >= 0 and ${t.position} < ${sql.raw(String(LIMITS.maxImagesPerDish))}`),
]);

// ---------------------------------------------------------------- orders
export const orders = pgTable('orders', {
  id: uuidPk(),
  orderNumber: text('order_number').notNull(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  guestAccessTokenHash: text('guest_access_token_hash'),
  customerName: text('customer_name').notNull(),
  customerEmail: text('customer_email').notNull(),
  customerPhone: text('customer_phone').notNull(),
  fulfillment: fulfillmentType('fulfillment').notNull(),
  pickupDate: date('pickup_date', { mode: 'string' }),
  pickupStart: text('pickup_start'),
  pickupEnd: text('pickup_end'),
  deliveryLine1: text('delivery_line1'),
  deliveryLine2: text('delivery_line2'),
  deliveryCity: text('delivery_city'),
  deliveryPostalCode: text('delivery_postal_code'),
  deliveryZoneName: text('delivery_zone_name'),
  addressNotes: text('address_notes').notNull().default(''),
  subtotalCents: cents('subtotal_cents').notNull(),
  deliveryFeeCents: cents('delivery_fee_cents').notNull().default(0),
  taxCents: cents('tax_cents').notNull().default(0),
  totalCents: cents('total_cents').notNull(),
  taxRateBps: integer('tax_rate_bps').notNull().default(0),
  taxDeliveryFee: boolean('tax_delivery_fee').notNull().default(false),
  currency: char('currency', { length: 3 }).notNull(),
  status: orderStatus('status').notNull().default('pending'),
  cancelReason: text('cancel_reason'),
  internalNotes: text('internal_notes').notNull().default(''),
  source: orderSource('source').notNull().default('web'),
  idempotencyKey: text('idempotency_key'),
  idempotencyRequestHash: text('idempotency_request_hash'),
  ...stamps(),
}, (t) => [
  uniqueIndex('orders_number_key').on(t.orderNumber),
  uniqueIndex('orders_idempotency_key').on(t.idempotencyKey).where(sql`${t.idempotencyKey} is not null`),
  index('orders_user_idx').on(t.userId, t.createdAt.desc()),
  index('orders_email_idx').on(t.customerEmail, t.createdAt.desc()),
  index('orders_status_idx').on(t.status, t.createdAt.desc()),
  index('orders_slot_idx').on(t.pickupDate, t.pickupStart),
  index('orders_created_idx').on(t.createdAt.desc()),
  check('orders_number_fmt', sql`${t.orderNumber} ~ '^GL-[0-9]{6,}$'`),
  check('orders_email_lower', sql`${t.customerEmail} = lower(${t.customerEmail})`),
  check('orders_money', sql`${t.subtotalCents} >= 0 and ${t.deliveryFeeCents} >= 0 and ${t.taxCents} >= 0 and ${t.totalCents} >= 0`),
  check('orders_total_adds_up', sql`${t.totalCents} = ${t.subtotalCents} + ${t.deliveryFeeCents} + ${t.taxCents}`),
  check('orders_tax_rate', sql`${t.taxRateBps} between 0 and 10000`),
  check('orders_currency', sql`${t.currency} ~ '^[A-Z]{3}$'`),
  check('orders_pickup_shape', sql`${t.fulfillment} <> 'pickup' or (${t.pickupDate} is not null and ${t.pickupStart} ~ ${sql.raw(`'${TIME_RE}'`)} and ${t.pickupEnd} ~ ${sql.raw(`'${TIME_RE}'`)} and ${t.deliveryLine1} is null and ${t.deliveryLine2} is null and ${t.deliveryCity} is null and ${t.deliveryPostalCode} is null and ${t.deliveryZoneName} is null and ${t.deliveryFeeCents} = 0)`),
  check('orders_delivery_shape', sql`${t.fulfillment} <> 'delivery' or (${t.pickupDate} is null and ${t.pickupStart} is null and ${t.pickupEnd} is null and ${t.deliveryLine1} is not null and ${t.deliveryCity} is not null and ${t.deliveryPostalCode} is not null and ${t.deliveryZoneName} is not null)`),
  check('orders_cancel_reason', sql`${t.status} <> 'cancelled' or char_length(coalesce(${t.cancelReason}, '')) > 0`),
  check('orders_text_len', sql`char_length(${t.customerName}) between 1 and ${sql.raw(String(LIMITS.name))} and char_length(${t.customerPhone}) between 1 and ${sql.raw(String(LIMITS.phone))} and char_length(${t.addressNotes}) <= ${sql.raw(String(LIMITS.freeText))} and char_length(${t.internalNotes}) <= ${sql.raw(String(LIMITS.freeText))}`),
]);

export const orderItems = pgTable('order_items', {
  orderId: uuid('order_id').notNull().references(() => orders.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  dishId: uuid('dish_id').notNull().references(() => menuItems.id, { onDelete: 'restrict' }),
  name: text('name').notNull(),
  quantity: integer('quantity').notNull(),
  unitPriceCents: cents('unit_price_cents').notNull(),
  lineTotalCents: cents('line_total_cents').notNull(),
}, (t) => [
  primaryKey({ columns: [t.orderId, t.position] }),
  index('order_items_dish_idx').on(t.dishId),
  check('order_items_qty', sql`${t.quantity} between 1 and ${sql.raw(String(LIMITS.maxLineQuantity))}`),
  check('order_items_money', sql`${t.unitPriceCents} >= 0 and ${t.lineTotalCents} = ${t.quantity} * ${t.unitPriceCents}`),
  check('order_items_position', sql`${t.position} >= 0 and ${t.position} < ${sql.raw(String(LIMITS.maxOrderLines))}`),
]);

export const orderStatusHistory = pgTable('order_status_history', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  orderId: uuid('order_id').notNull().references(() => orders.id, { onDelete: 'cascade' }),
  status: orderStatus('status').notNull(),
  at: tstz('at').notNull().defaultNow(),
  byUserId: uuid('by_user_id').references(() => users.id, { onDelete: 'set null' }),
  note: text('note'),
}, (t) => [index('order_status_history_order_idx').on(t.orderId, t.at, t.id)]);

export const slotUsage = pgTable('slot_usage', {
  date: date('date', { mode: 'string' }).notNull(),
  start: text('start').notNull(),
  count: integer('count').notNull().default(0),
  ...stamps(),
}, (t) => [
  primaryKey({ columns: [t.date, t.start] }),
  check('slot_usage_count', sql`${t.count} >= 0`),
  check('slot_usage_start', sql`${t.start} ~ ${sql.raw(`'${TIME_RE}'`)}`),
]);

// ---------------------------------------------------------------- inquiries
export const cateringRequests = pgTable('catering_requests', {
  id: uuidPk(),
  name: text('name').notNull(),
  phone: text('phone').notNull(),
  email: text('email').notNull(),
  eventDate: date('event_date', { mode: 'string' }).notNull(),
  eventType: text('event_type'),
  guests: integer('guests').notNull(),
  budgetCents: cents('budget_cents'),
  preferences: text('preferences').notNull().default(''),
  message: text('message').notNull().default(''),
  status: cateringStatus('status').notNull().default('new'),
  quotedAmountCents: cents('quoted_amount_cents'),
  adminNotes: text('admin_notes').notNull().default(''),
  ...stamps(),
}, (t) => [
  index('catering_status_idx').on(t.status, t.createdAt.desc()),
  index('catering_event_idx').on(t.eventDate),
  check('catering_email_lower', sql`${t.email} = lower(${t.email})`),
  check('catering_guests', sql`${t.guests} between 1 and 10000`),
  check('catering_money', sql`(${t.budgetCents} is null or ${t.budgetCents} >= 0) and (${t.quotedAmountCents} is null or ${t.quotedAmountCents} >= 0)`),
]);

export const cateringReplies = pgTable('catering_replies', {
  id: uuidPk(),
  requestId: uuid('request_id').notNull().references(() => cateringRequests.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  sentAt: tstz('sent_at').notNull().defaultNow(),
  byUserId: uuid('by_user_id').references(() => users.id, { onDelete: 'set null' }),
}, (t) => [index('catering_replies_request_idx').on(t.requestId, t.sentAt), check('catering_replies_body', sql`char_length(${t.body}) between 1 and ${sql.raw(String(LIMITS.freeText))}`)]);

export const contactMessages = pgTable('contact_messages', {
  id: uuidPk(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  phone: text('phone'),
  message: text('message').notNull(),
  status: contactStatus('status').notNull().default('new'),
  readAt: tstz('read_at'),
  ...stamps(),
}, (t) => [
  index('contact_status_idx').on(t.status, t.createdAt.desc()),
  check('contact_email_lower', sql`${t.email} = lower(${t.email})`),
  check('contact_message_len', sql`char_length(${t.message}) between 1 and ${sql.raw(String(LIMITS.freeText))}`),
]);

export const contactReplies = pgTable('contact_replies', {
  id: uuidPk(),
  messageId: uuid('message_id').notNull().references(() => contactMessages.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  sentAt: tstz('sent_at').notNull().defaultNow(),
  byUserId: uuid('by_user_id').references(() => users.id, { onDelete: 'set null' }),
}, (t) => [index('contact_replies_message_idx').on(t.messageId, t.sentAt), check('contact_replies_body', sql`char_length(${t.body}) between 1 and ${sql.raw(String(LIMITS.freeText))}`)]);

// ---------------------------------------------------------------- settings (singleton + children)
export const settings = pgTable('settings', {
  id: smallint('id').primaryKey().default(1),
  businessName: text('business_name').notNull(),
  logoMediaId: uuid('logo_media_id').references(() => media.id, { onDelete: 'restrict' }),
  currency: char('currency', { length: 3 }).notNull(),
  locale: text('locale').notNull().default('en-US'),
  timezone: text('timezone').notNull(),
  phone: text('phone').notNull().default(''),
  email: text('email').notNull().default(''),
  address: text('address').notNull().default(''),
  pickupMinOrderCents: cents('pickup_min_order_cents').notNull().default(0),
  taxRateBps: integer('tax_rate_bps').notNull().default(0),
  taxDeliveryFee: boolean('tax_delivery_fee').notNull().default(false),
  slotLengthMinutes: integer('slot_length_minutes').notNull().default(30),
  leadTimeMinutes: integer('lead_time_minutes').notNull().default(60),
  daysAhead: integer('days_ahead').notNull().default(7),
  capacityPerSlot: integer('capacity_per_slot').notNull().default(3),
  ordersOpen: boolean('orders_open').notNull().default(false),
  closedMessage: text('closed_message').notNull().default(''),
  bannerText: text('banner_text').notNull().default(''),
  bannerActive: boolean('banner_active').notNull().default(false),
  bannerTone: bannerTone('banner_tone').notNull().default('info'),
  seoDefaultTitle: text('seo_default_title').notNull().default(''),
  seoDefaultDescription: text('seo_default_description').notNull().default(''),
  seoOgImageMediaId: uuid('seo_og_image_media_id').references(() => media.id, { onDelete: 'restrict' }),
  ...stamps(),
}, (t) => [
  check('settings_singleton', sql`${t.id} = 1`),
  check('settings_name_len', sql`char_length(${t.businessName}) between 1 and ${sql.raw(String(LIMITS.name))}`),
  check('settings_currency', sql`${t.currency} ~ '^[A-Z]{3}$'`),
  check('settings_email_lower', sql`${t.email} = lower(${t.email})`),
  check('settings_money', sql`${t.pickupMinOrderCents} >= 0`),
  check('settings_tax', sql`${t.taxRateBps} between 0 and 10000`),
  check('settings_slots', sql`${t.slotLengthMinutes} between 5 and 240 and ${t.leadTimeMinutes} between 0 and ${sql.raw(String(7 * 24 * 60))} and ${t.daysAhead} between 0 and 90 and ${t.capacityPerSlot} between 1 and 1000`),
  check('settings_text_len', sql`char_length(${t.phone}) <= ${sql.raw(String(LIMITS.phone))} and char_length(${t.address}) <= ${sql.raw(String(LIMITS.shortText))} and char_length(${t.closedMessage}) <= ${sql.raw(String(LIMITS.description))} and char_length(${t.bannerText}) <= ${sql.raw(String(LIMITS.shortText))} and char_length(${t.seoDefaultTitle}) <= 70 and char_length(${t.seoDefaultDescription}) <= 320`),
]);

export const businessHours = pgTable('business_hours', {
  settingsId: smallint('settings_id').notNull().default(1).references(() => settings.id, { onDelete: 'cascade' }),
  day: smallint('day').notNull(),
  openTime: text('open_time').notNull(),
  closeTime: text('close_time').notNull(),
  closed: boolean('closed').notNull().default(false),
}, (t) => [
  primaryKey({ columns: [t.settingsId, t.day] }),
  check('business_hours_day', sql`${t.day} between 0 and 6`),
  check('business_hours_times', sql`${t.openTime} ~ ${sql.raw(`'${TIME_RE}'`)} and ${t.closeTime} ~ ${sql.raw(`'${TIME_RE}'`)}`),
  check('business_hours_order', sql`${t.closed} or ${t.closeTime} > ${t.openTime}`),
]);

export const closures = pgTable('closures', {
  settingsId: smallint('settings_id').notNull().default(1).references(() => settings.id, { onDelete: 'cascade' }),
  date: date('date', { mode: 'string' }).notNull(),
  reason: text('reason'),
}, (t) => [primaryKey({ columns: [t.settingsId, t.date] }), check('closures_reason_len', sql`${t.reason} is null or char_length(${t.reason}) <= ${sql.raw(String(LIMITS.shortText))}`)]);

export const deliveryZones = pgTable('delivery_zones', {
  id: uuidPk(),
  settingsId: smallint('settings_id').notNull().default(1).references(() => settings.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  feeCents: cents('fee_cents').notNull(),
  minOrderCents: cents('min_order_cents').notNull().default(0),
  position: integer('position').notNull().default(0),
}, (t) => [
  uniqueIndex('delivery_zones_name_key').on(sql`lower(${t.name})`),
  check('delivery_zones_money', sql`${t.feeCents} >= 0 and ${t.minOrderCents} >= 0`),
  check('delivery_zones_name_len', sql`char_length(${t.name}) between 1 and ${sql.raw(String(LIMITS.name))}`),
]);

export const deliveryZonePostalCodes = pgTable('delivery_zone_postal_codes', {
  postalCode: text('postal_code').primaryKey(),
  zoneId: uuid('zone_id').notNull().references(() => deliveryZones.id, { onDelete: 'cascade' }),
}, (t) => [index('delivery_zone_codes_zone_idx').on(t.zoneId), check('delivery_zone_codes_len', sql`char_length(${t.postalCode}) between 1 and 20`)]);

export const settingsSocialLinks = pgTable('settings_social_links', {
  id: uuidPk(),
  settingsId: smallint('settings_id').notNull().default(1).references(() => settings.id, { onDelete: 'cascade' }),
  platform: text('platform').notNull(),
  url: text('url').notNull(),
  position: integer('position').notNull().default(0),
}, (t) => [
  check('settings_social_url', sql`${t.url} ~* '^https?://' and char_length(${t.url}) <= ${sql.raw(String(LIMITS.url))}`),
  check('settings_social_platform', sql`char_length(${t.platform}) between 1 and ${sql.raw(String(LIMITS.label))}`),
]);

// ---------------------------------------------------------------- home content (singleton + lists)
export const homeContent = pgTable('home_content', {
  id: smallint('id').primaryKey().default(1),
  heroEyebrow: text('hero_eyebrow').notNull().default(''),
  heroHeadline: text('hero_headline').notNull().default(''),
  heroSubheadline: text('hero_subheadline').notNull().default(''),
  heroImageMediaId: uuid('hero_image_media_id').references(() => media.id, { onDelete: 'restrict' }),
  heroPrimaryCtaLabel: text('hero_primary_cta_label'),
  heroPrimaryCtaHref: text('hero_primary_cta_href'),
  heroSecondaryCtaLabel: text('hero_secondary_cta_label'),
  heroSecondaryCtaHref: text('hero_secondary_cta_href'),
  cateringActive: boolean('catering_active').notNull().default(false),
  cateringTitle: text('catering_title').notNull().default(''),
  cateringBody: text('catering_body').notNull().default(''),
  cateringImageMediaId: uuid('catering_image_media_id').references(() => media.id, { onDelete: 'restrict' }),
  finalCtaTitle: text('final_cta_title').notNull().default(''),
  finalCtaBody: text('final_cta_body').notNull().default(''),
  ...stamps(),
}, (t) => [
  check('home_content_singleton', sql`${t.id} = 1`),
  check('home_primary_cta_pair', sql`(${t.heroPrimaryCtaLabel} is null) = (${t.heroPrimaryCtaHref} is null)`),
  check('home_secondary_cta_pair', sql`(${t.heroSecondaryCtaLabel} is null) = (${t.heroSecondaryCtaHref} is null)`),
]);

export const homeTrustItems = pgTable('home_trust_items', {
  id: uuidPk(),
  position: integer('position').notNull(),
  icon: text('icon').notNull(),
  label: text('label').notNull(),
}, (t) => [uniqueIndex('home_trust_position_key').on(t.position), check('home_trust_icon', sql`${t.icon} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(${t.icon}) <= 40`), check('home_trust_label', sql`char_length(${t.label}) between 1 and ${sql.raw(String(LIMITS.shortText))}`)]);

export const homeBlocks = pgTable('home_blocks', {
  id: uuidPk(),
  kind: blockKind('kind').notNull(),
  position: integer('position').notNull(),
  icon: text('icon').notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
}, (t) => [
  uniqueIndex('home_blocks_kind_position_key').on(t.kind, t.position),
  check('home_blocks_icon', sql`${t.icon} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(${t.icon}) <= 40`),
  check('home_blocks_len', sql`char_length(${t.title}) between 1 and ${sql.raw(String(LIMITS.name))} and char_length(${t.body}) between 1 and ${sql.raw(String(LIMITS.description))}`),
]);

// ---------------------------------------------------------------- editorial content
export const testimonials = pgTable('testimonials', {
  id: uuidPk(),
  quote: text('quote').notNull(),
  authorName: text('author_name').notNull(),
  authorDetail: text('author_detail'),
  rating: integer('rating'),
  avatarMediaId: uuid('avatar_media_id').references(() => media.id, { onDelete: 'restrict' }),
  published: boolean('published').notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
  ...stamps(),
}, (t) => [
  index('testimonials_published_idx').on(t.published, t.sortOrder),
  check('testimonials_rating', sql`${t.rating} is null or ${t.rating} between 1 and 5`),
  check('testimonials_len', sql`char_length(${t.quote}) between 1 and ${sql.raw(String(LIMITS.description))} and char_length(${t.authorName}) between 1 and ${sql.raw(String(LIMITS.name))}`),
]);

export const faqs = pgTable('faqs', {
  id: uuidPk(),
  question: text('question').notNull(),
  answer: text('answer').notNull(),
  published: boolean('published').notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
  ...stamps(),
}, (t) => [
  index('faqs_published_idx').on(t.published, t.sortOrder),
  check('faqs_len', sql`char_length(${t.question}) between 1 and ${sql.raw(String(LIMITS.shortText))} and char_length(${t.answer}) between 1 and ${sql.raw(String(LIMITS.markdown))}`),
]);

export const services = pgTable('services', {
  id: uuidPk(),
  title: text('title').notNull(),
  slug: text('slug').notNull(),
  summary: text('summary').notNull(),
  body: text('body').notNull().default(''),
  imageMediaId: uuid('image_media_id').references(() => media.id, { onDelete: 'restrict' }),
  published: boolean('published').notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
  ...stamps(),
}, (t) => [
  uniqueIndex('services_slug_key').on(t.slug),
  index('services_published_idx').on(t.published, t.sortOrder),
  check('services_slug_fmt', sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(${t.slug}) <= ${sql.raw(String(LIMITS.slug))}`),
  check('services_len', sql`char_length(${t.title}) between 1 and ${sql.raw(String(LIMITS.name))} and char_length(${t.summary}) between 1 and ${sql.raw(String(LIMITS.description))} and char_length(${t.body}) <= ${sql.raw(String(LIMITS.markdown))}`),
]);

// ---------------------------------------------------------------- audit
export const auditLogs = pgTable('audit_logs', {
  id: uuidPk(),
  actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
  actorEmail: text('actor_email').notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  summary: text('summary').notNull().default(''),
  changesBefore: jsonb('changes_before'),
  changesAfter: jsonb('changes_after'),
  ip: text('ip'),
  requestId: text('request_id'),
  createdAt: tstz('created_at').notNull().defaultNow(),
}, (t) => [
  index('audit_created_idx').on(t.createdAt.desc()),
  index('audit_actor_idx').on(t.actorId, t.createdAt.desc()),
  index('audit_entity_idx').on(t.entityType, t.entityId, t.createdAt.desc()),
  index('audit_action_idx').on(t.action, t.createdAt.desc()),
  check('audit_len', sql`char_length(${t.action}) <= 80 and char_length(${t.entityType}) <= 60 and char_length(${t.entityId}) <= 80 and char_length(${t.summary}) <= 500`),
]);

// Tables whose rows carry updated_at (used by the migration that installs the trigger and by the schema test).
export const UPDATED_AT_TABLES = [
  'users', 'user_addresses', 'categories', 'tags', 'media', 'menu_items', 'orders', 'slot_usage', 'catering_requests', 'contact_messages',
  'settings', 'home_content', 'testimonials', 'faqs', 'services',
] as const;
