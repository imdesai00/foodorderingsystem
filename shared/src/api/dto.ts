import { z } from 'zod';
import {
  BANNER_TONES, CATERING_STATUSES, CONTACT_STATUSES, FULFILLMENT_TYPES, IMAGE_FORMATS, ORDER_SOURCES, ORDER_STATUSES, ROLES, TAG_KINDS,
} from '../enums.js';
import { addressInput, bps, cents, currencyCode, dateString, emailSchema, isoDate, objectId, timeString } from './common.js';
import { named } from './registry.js';

const str = z.string();
const cta = z.object({ label: str, href: str });

// ---------- media / taxonomy ----------
export const MediaRef = named('MediaRef', z.object({
  id: objectId, url: str, alt: str, width: z.number().int(), height: z.number().int(), blurDataUrl: str,
  variants: z.array(z.object({ format: z.enum(IMAGE_FORMATS), width: z.number().int(), url: str })),
}));
export const MediaDto = named('Media', MediaRef.extend({ mimeType: str, sizeBytes: z.number().int(), uploadedBy: objectId, createdAt: isoDate }));
export const CategoryDto = named('Category', z.object({ id: objectId, name: str, slug: str, description: str.optional(), sortOrder: z.number().int(), isActive: z.boolean() }));
export const CategoryAdminDto = named('CategoryAdmin', CategoryDto.extend({ dishCount: z.number().int(), deletedAt: isoDate.nullable() }));
export const TagDto = named('Tag', z.object({ id: objectId, name: str, slug: str, kind: z.enum(TAG_KINDS) }));

// ---------- menu ----------
export const MenuItemDto = named('MenuItem', z.object({
  id: objectId, slug: str, name: str, description: str,
  priceCents: cents, compareAtPriceCents: cents.optional(), currency: currencyCode,
  category: z.object({ id: objectId, name: str, slug: str }),
  tags: z.array(TagDto), allergens: z.array(TagDto), ingredients: z.array(str), images: z.array(MediaRef),
  badge: str.optional(), servesMin: z.number().int().optional(), servesMax: z.number().int().optional(),
  available: z.boolean(), featured: z.boolean(),
}));
export const MenuItemAdminDto = named('MenuItemAdmin', MenuItemDto.extend({
  sortOrder: z.number().int(), orderCount: z.number().int(), deletedAt: isoDate.nullable(), createdAt: isoDate, updatedAt: isoDate,
}));

// ---------- settings / content ----------
const weeklyHour = z.object({ day: z.number().int().min(0).max(6), open: timeString, close: timeString, closed: z.boolean() });
const pickupSlotsCfg = z.object({ slotLengthMinutes: z.number().int(), leadTimeMinutes: z.number().int(), daysAhead: z.number().int(), capacityPerSlot: z.number().int() });
const banner = z.object({ text: str, active: z.boolean(), tone: z.enum(BANNER_TONES) });
const seo = z.object({ defaultTitle: str, defaultDescription: str, ogImage: MediaRef.nullable() });
const social = z.object({ platform: str, url: str });

export const PublicSettingsDto = named('PublicSettings', z.object({
  businessName: str, logo: MediaRef.nullable(), currency: currencyCode, locale: str, timezone: str,
  phone: str, email: str, address: str, socialLinks: z.array(social),
  weeklyHours: z.array(weeklyHour), closures: z.array(z.object({ date: dateString, reason: str.optional() })),
  deliveryZones: z.array(z.object({ name: str, feeCents: cents, minOrderCents: cents })).meta({ description: 'Names, fees and minimums only. Postal codes are never published.' }),
  pickupMinOrderCents: cents, taxRateBps: bps, taxDeliveryFee: z.boolean(), pickupSlots: pickupSlotsCfg,
  ordersOpen: z.boolean(), closedMessage: str, announcementBanner: banner, seo,
  features: z.object({ aiAssistant: z.boolean() }).meta({ description: 'Lets the UI hide the assistant without probing /agent/chat.' }),
}));
export const AdminSettingsDto = named('AdminSettings', z.object({
  businessName: str, logoMediaId: objectId.nullable(), currency: currencyCode, locale: str, timezone: str, phone: str, email: str, address: str,
  socialLinks: z.array(social), weeklyHours: z.array(weeklyHour), closures: z.array(z.object({ date: dateString, reason: str.optional() })),
  deliveryZones: z.array(z.object({ name: str, postalCodes: z.array(str), feeCents: cents, minOrderCents: cents })),
  pickupMinOrderCents: cents, taxRateBps: bps, taxDeliveryFee: z.boolean(), pickupSlots: pickupSlotsCfg,
  ordersOpen: z.boolean(), closedMessage: str, announcementBanner: banner,
  seo: z.object({ defaultTitle: str, defaultDescription: str, ogImageMediaId: objectId.nullable() }), updatedAt: isoDate,
}));

const icon = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const HomeContentDto = named('HomeContent', z.object({
  hero: z.object({ eyebrow: str, headline: str, subheadline: str, image: MediaRef.nullable(), primaryCta: cta.nullable(), secondaryCta: cta.nullable() }),
  trustItems: z.array(z.object({ icon, label: str })),
  howItWorks: z.array(z.object({ icon, title: str, body: str })),
  whyUs: z.array(z.object({ icon, title: str, body: str })),
  cateringBanner: z.object({ active: z.boolean(), title: str, body: str, image: MediaRef.nullable() }),
  finalCta: z.object({ title: str, body: str }),
}).meta({ description: 'Empty strings/arrays mean "hide this section". Returns all-empty content (never 404) before the first save.' }));
export const HomeContentAdminDto = named('HomeContentAdmin', z.object({
  hero: z.object({ eyebrow: str, headline: str, subheadline: str, imageMediaId: objectId.nullable(), primaryCta: cta.nullable(), secondaryCta: cta.nullable() }),
  trustItems: z.array(z.object({ icon, label: str })), howItWorks: z.array(z.object({ icon, title: str, body: str })),
  whyUs: z.array(z.object({ icon, title: str, body: str })),
  cateringBanner: z.object({ active: z.boolean(), title: str, body: str, imageMediaId: objectId.nullable() }),
  finalCta: z.object({ title: str, body: str }), updatedAt: isoDate.nullable(),
}));
export const TestimonialDto = named('Testimonial', z.object({ id: objectId, quote: str, authorName: str, authorDetail: str.optional(), rating: z.number().int().optional(), avatar: MediaRef.nullable() }));
export const TestimonialAdminDto = named('TestimonialAdmin', z.object({ id: objectId, quote: str, authorName: str, authorDetail: str.optional(), rating: z.number().int().optional(), avatarMediaId: objectId.nullable(), published: z.boolean(), sortOrder: z.number().int() }));
export const FaqDto = named('Faq', z.object({ id: objectId, question: str, answer: str.meta({ description: 'Markdown (raw HTML stripped)' }) }));
export const FaqAdminDto = named('FaqAdmin', FaqDto.extend({ published: z.boolean(), sortOrder: z.number().int() }));
export const ServiceSummaryDto = named('ServiceSummary', z.object({ id: objectId, slug: str, title: str, summary: str, image: MediaRef.nullable() }));
export const ServiceDto = named('Service', ServiceSummaryDto.extend({ body: str.meta({ description: 'Markdown' }) }));
export const ServiceAdminDto = named('ServiceAdmin', z.object({ id: objectId, slug: str, title: str, summary: str, body: str, imageMediaId: objectId.nullable(), published: z.boolean(), sortOrder: z.number().int() }));

// ---------- auth / users ----------
export const AddressDto = named('Address', addressInput.extend({ id: objectId, label: str, notes: str.optional() }));
export const UserDto = named('User', z.object({
  id: objectId, email: emailSchema, name: str, phone: str.optional(), role: z.enum(ROLES), emailVerified: z.boolean(),
  isVip: z.boolean(), savedAddresses: z.array(AddressDto), createdAt: isoDate,
}));
export const AuthSessionDto = named('AuthSession', z.object({
  user: UserDto, devToken: str.optional().meta({ description: 'Only when EXPOSE_AUTH_TOKENS_IN_API=true outside production. Never in production.' }),
}));
export const DevTokenDto = named('DevToken', z.object({ message: str, devToken: str.optional().meta({ description: 'Dev only (EXPOSE_AUTH_TOKENS_IN_API).' }) }));
export const CsrfDto = named('Csrf', z.object({ csrfToken: str }));
export const AdminUserDto = named('AdminUser', UserDto.extend({ isActive: z.boolean(), lastLoginAt: isoDate.nullable() }));

// ---------- fulfillment / cart / orders ----------
export const SlotDto = named('Slot', z.object({ date: dateString, start: timeString, end: timeString, remaining: z.number().int().min(0) }));
export const SlotsDto = named('Slots', z.object({ date: dateString, slots: z.array(SlotDto), closedReason: z.enum(['CLOSED_DAY', 'OUT_OF_RANGE', 'ORDERS_CLOSED']).nullable() }));
export const DeliveryCheckDto = named('DeliveryCheck', z.object({ zoneName: str, feeCents: cents, minOrderCents: cents, currency: currencyCode }));
export const QuoteLineDto = named('QuoteLine', z.object({
  dishId: objectId, quantity: z.number().int(), name: str.optional(), unitPriceCents: cents.optional(), lineTotalCents: cents.optional(),
  image: MediaRef.nullable().optional(), status: z.enum(['ok', 'unknown', 'unavailable', 'deleted']),
}));
export const CartQuoteDto = named('CartQuote', z.object({
  currency: currencyCode, lines: z.array(QuoteLineDto), subtotalCents: cents, deliveryFeeCents: cents, taxCents: cents, totalCents: cents,
  fulfillment: z.enum(FULFILLMENT_TYPES), zoneName: str.nullable(),
  minimum: z.object({ requiredCents: cents, met: z.boolean() }),
  ordersOpen: z.boolean(), hasProblems: z.boolean().meta({ description: 'True if any line is not "ok"; checkout must be blocked.' }),
}));
const orderLine = z.object({ dishId: objectId, name: str, quantity: z.number().int(), unitPriceCents: cents, lineTotalCents: cents });
const historyEntry = z.object({ status: z.enum(ORDER_STATUSES), at: isoDate, byUserId: objectId.optional(), note: str.optional() });
const orderBase = {
  id: objectId, orderNumber: str, customerName: str, customerEmail: emailSchema, customerPhone: str,
  fulfillment: z.enum(FULFILLMENT_TYPES), pickupSlot: z.object({ date: dateString, start: timeString, end: timeString }).optional(),
  deliveryAddress: addressInput.optional(), deliveryZoneName: str.optional(), addressNotes: str,
  items: z.array(orderLine), subtotalCents: cents, deliveryFeeCents: cents, taxCents: cents, totalCents: cents, currency: currencyCode,
  status: z.enum(ORDER_STATUSES), statusHistory: z.array(historyEntry), cancelReason: str.optional(), createdAt: isoDate, updatedAt: isoDate,
};
export const OrderDto = named('Order', z.object(orderBase));
export const OrderAdminDto = named('OrderAdmin', z.object({ ...orderBase, userId: objectId.optional(), internalNotes: str, source: z.enum(ORDER_SOURCES) }));
export const OrderCreatedDto = named('OrderCreated', z.object({
  order: OrderDto,
  guestAccessToken: str.optional().meta({ description: 'Present only for guest orders. Derived from the order (HMAC), so an idempotent replay returns the same value.' }),
  trackingPath: str.meta({ description: '/track/{orderNumber}?token=... for guests, /orders/{id} for signed-in customers' }),
}));
export const ReorderDto = named('Reorder', z.object({ lines: z.array(z.object({ dishId: objectId, quantity: z.number().int() })), skipped: z.array(z.object({ dishId: objectId, name: str, reason: z.enum(['unavailable', 'deleted']) })) }));

// ---------- agent ----------
export const CartDraftDto = named('CartDraft', z.object({
  lines: z.array(z.object({ dishId: objectId, quantity: z.number().int() })), quote: CartQuoteDto,
}).meta({ description: 'Nothing is persisted. The UI adds these lines to the cart; the customer completes normal checkout.' }));
export const ChatDto = named('ChatReply', z.object({
  reply: z.string(), cartDraft: CartDraftDto.nullable(),
  usage: z.object({ inputTokens: z.number().int().optional(), outputTokens: z.number().int().optional(), totalTokens: z.number().int().optional() }),
}));

// ---------- inquiries ----------
const reply = z.object({ id: objectId, body: str, sentAt: isoDate, byUserId: objectId });
export const CateringAdminDto = named('CateringRequest', z.object({
  id: objectId, name: str, phone: str, email: emailSchema, eventDate: isoDate, eventType: str.optional(), guests: z.number().int(),
  budgetCents: cents.optional(), preferences: str, message: str, status: z.enum(CATERING_STATUSES), quotedAmountCents: cents.optional(),
  adminNotes: str, replies: z.array(reply), createdAt: isoDate, updatedAt: isoDate,
}));
export const ContactAdminDto = named('ContactMessage', z.object({
  id: objectId, name: str, email: emailSchema, phone: str.optional(), message: str, status: z.enum(CONTACT_STATUSES),
  readAt: isoDate.optional(), replies: z.array(reply), createdAt: isoDate,
}));
export const InquiryReceivedDto = named('InquiryReceived', z.object({ message: str }));

// ---------- admin: customers, stats, search, notifications, audit, onboarding ----------
export const CustomerDto = named('Customer', z.object({
  key: str.meta({ description: 'Opaque. "user:<id>" or "guest:<email>", URL-encoded when used in a path.' }),
  userId: objectId.optional(), name: str, email: emailSchema, phone: str.optional(), isVip: z.boolean(), isActive: z.boolean().optional(),
  registered: z.boolean(), orderCount: z.number().int(), lifetimeSpendCents: cents, currency: currencyCode, lastOrderAt: isoDate.nullable(), createdAt: isoDate.nullable(),
}));
export const CustomerDetailDto = named('CustomerDetail', z.object({ customer: CustomerDto, orders: z.array(OrderAdminDto), savedAddresses: z.array(AddressDto) }));

const kpi = z.object({ value: z.number(), previous: z.number() });
export const StatsDto = named('Stats', z.object({
  range: z.object({ from: isoDate, to: isoDate, previousFrom: isoDate, previousTo: isoDate, timezone: str }), currency: currencyCode,
  kpis: z.object({ revenueCents: kpi, orders: kpi, averageOrderValueCents: kpi, newCustomers: kpi }),
  revenueByDay: z.array(z.object({ date: dateString, revenueCents: cents, orders: z.number().int() })),
  ordersByStatus: z.array(z.object({ status: z.enum(ORDER_STATUSES), count: z.number().int() })),
  fulfillmentSplit: z.array(z.object({ fulfillment: z.enum(FULFILLMENT_TYPES), count: z.number().int(), revenueCents: cents })),
  topDishes: z.array(z.object({ dishId: objectId, name: str, quantity: z.number().int(), revenueCents: cents })).max(5),
  pendingCatering: z.number().int(), unreadContact: z.number().int(), recentOrders: z.array(OrderAdminDto).max(10),
}));
export const SearchDto = named('SearchResults', z.object({
  orders: z.array(z.object({ id: objectId, orderNumber: str, customerName: str, status: z.enum(ORDER_STATUSES), totalCents: cents, currency: currencyCode })),
  customers: z.array(z.object({ key: str, name: str, email: emailSchema })),
  dishes: z.array(z.object({ id: objectId, name: str, slug: str })),
}));
export const NotificationSummaryDto = named('NotificationSummary', z.object({
  since: isoDate.nullable(), newOrders: z.number().int(), newCatering: z.number().int(), newContact: z.number().int(), pendingOrders: z.number().int(),
}));
export const OnboardingDto = named('Onboarding', z.object({
  steps: z.array(z.object({ key: z.enum(['categories', 'dishes', 'hours', 'deliveryZones', 'heroImage', 'openOrdering']), done: z.boolean() })),
  complete: z.boolean(),
}));
export const AuditEntryDto = named('AuditEntry', z.object({
  id: objectId, actorId: objectId, actorEmail: emailSchema, action: str, entityType: str, entityId: str, summary: str,
  changes: z.object({ before: z.unknown().optional(), after: z.unknown().optional() }), ip: str.optional(), requestId: str.optional(), createdAt: isoDate,
}));
export const SetupStatusDto = named('SetupStatus', z.object({ needsSetup: z.boolean() }));
export const HealthDto = named('Health', z.object({ status: z.literal('ok') }));

// ---------- envelope ----------
export const ErrorEnvelope = named('Error', z.object({
  success: z.literal(false), code: z.string(), message: z.string(), details: z.unknown().optional(), statusCode: z.number().int(),
}));
