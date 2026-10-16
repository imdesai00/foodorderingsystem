import { z } from 'zod';
import {
  BANNER_TONES, CATERING_STATUSES, CONTACT_STATUSES, FULFILLMENT_TYPES, ORDER_STATUSES, ROLES, TAG_KINDS,
} from '../enums.js';
import { LIMITS, PATTERNS } from '../limits.js';
import { isValidCurrency, isValidTimezone } from '../time.js';
import {
  addressInput, bps, cents, dateString, emailSchema, freeText, nameSchema, objectId, pageQuery, passwordSchema, phoneSchema, queryBool, slugSchema, timeString, token,
} from './common.js';
import { named } from './registry.js';

const opt = <T extends z.ZodType>(s: T) => s.optional();

// ---------- setup / auth ----------
export const SetupBody = named('SetupBody', z.object({
  setupToken: z.string().min(1).max(200),
  admin: z.object({ name: nameSchema, email: emailSchema, password: passwordSchema }),
  business: z.object({
    businessName: freeText(LIMITS.name).min(1),
    currency: z.string().regex(PATTERNS.currency).refine(isValidCurrency, 'Unknown currency'),
    timezone: z.string().refine(isValidTimezone, 'Unknown timezone'),
    locale: freeText(20).min(2).optional(),
    phone: opt(phoneSchema), email: opt(emailSchema), address: opt(freeText(LIMITS.shortText)),
  }),
}));
export const RegisterBody = named('RegisterBody', z.object({ name: nameSchema, email: emailSchema, password: passwordSchema, phone: opt(phoneSchema) }));
export const LoginBody = named('LoginBody', z.object({ email: emailSchema, password: z.string().min(1).max(LIMITS.passwordMax) }));
export const ProfileBody = named('ProfileBody', z.object({ name: opt(nameSchema), phone: z.union([phoneSchema, z.literal('')]).optional() }).refine((v) => Object.keys(v).length > 0, 'Nothing to update'));
export const ChangePasswordBody = named('ChangePasswordBody', z.object({ currentPassword: z.string().min(1).max(LIMITS.passwordMax), newPassword: passwordSchema }));
export const ForgotPasswordBody = named('ForgotPasswordBody', z.object({ email: emailSchema }));
export const ResetPasswordBody = named('ResetPasswordBody', z.object({ token, newPassword: passwordSchema }));
export const VerifyEmailBody = named('VerifyEmailBody', z.object({ token }));
export const AddressBody = named('AddressBody', addressInput.extend({ label: freeText(LIMITS.label).min(1), notes: opt(freeText()) }));
export const AddressPatchBody = named('AddressPatchBody', AddressBody.partial().refine((v) => Object.keys(v).length > 0, 'Nothing to update'));
export const AddressParams = named('AddressParams', z.object({ addressId: objectId }));

// ---------- public / menu ----------
export const SlugParams = named('SlugParams', z.object({ slug: slugSchema }));
export const MenuItemsQuery = named('MenuItemsQuery', z.object({
  category: opt(slugSchema), tag: opt(slugSchema), q: opt(z.string().trim().max(100)),
  sort: opt(z.enum(['popular', 'price_asc', 'price_desc', 'newest'])), featured: opt(queryBool),
  page: pageQuery.shape.page, limit: pageQuery.shape.limit,
}));

// ---------- fulfillment / cart ----------
export const SlotsQuery = named('SlotsQuery', z.object({ date: dateString }));
export const CheckDeliveryBody = named('CheckDeliveryBody', z.object({ postalCode: z.string().trim().min(2).max(20) }));
export const cartLine = z.object({ dishId: objectId, quantity: z.number().int().min(1).max(LIMITS.maxLineQuantity) });
const cartLines = z.array(cartLine).min(1).max(LIMITS.maxOrderLines);
export const CartQuoteBody = named('CartQuoteBody', z.object({
  items: cartLines, fulfillment: z.enum(FULFILLMENT_TYPES), postalCode: opt(z.string().trim().min(2).max(20)),
}).refine((v) => v.fulfillment !== 'delivery' || !!v.postalCode, { message: 'postalCode is required for delivery', path: ['postalCode'] }));

// ---------- orders ----------
export const IdempotencyHeader = named('IdempotencyHeader', z.object({
  'idempotency-key': z.string().min(8).max(128).regex(/^[A-Za-z0-9_-]+$/),
}));
const customerInfo = z.object({ name: nameSchema, email: emailSchema, phone: phoneSchema });
const orderCore = {
  customer: customerInfo, fulfillment: z.enum(FULFILLMENT_TYPES),
  pickupSlot: opt(z.object({ date: dateString, start: timeString })),
  delivery: opt(addressInput), addressNotes: opt(freeText()), items: cartLines,
};
const fulfillmentRule = (v: { fulfillment: string; pickupSlot?: unknown; delivery?: unknown }) =>
  v.fulfillment === 'pickup' ? !!v.pickupSlot && !v.delivery : !!v.delivery && !v.pickupSlot;
const fulfillmentMsg = { message: 'pickup needs pickupSlot only; delivery needs delivery address only', path: ['fulfillment'] };
export const CreateOrderBody = named('CreateOrderBody', z.object({ ...orderCore, source: opt(z.enum(['web', 'agent'])) }).refine(fulfillmentRule, fulfillmentMsg));
export const AdminCreateOrderBody = named('AdminCreateOrderBody', z.object({
  ...orderCore, userId: opt(objectId), internalNotes: opt(freeText()), initialStatus: opt(z.enum(['pending', 'confirmed'])),
  skipAvailabilityChecks: opt(z.boolean()).meta({ description: 'Bypass ordersOpen, lead time and slot capacity for phone/walk-in orders. Still audited.' }),
  sendEmail: opt(z.boolean()),
}).refine(fulfillmentRule, fulfillmentMsg));
export const MyOrdersQuery = named('MyOrdersQuery', z.object({ status: opt(z.enum(ORDER_STATUSES)), page: pageQuery.shape.page, limit: pageQuery.shape.limit }));
export const OrderIdParams = named('OrderIdParams', z.object({ orderId: objectId }));
export const CancelBody = named('CancelBody', z.object({ reason: opt(freeText(500)) }));
export const TrackParams = named('TrackParams', z.object({ orderNumber: z.string().regex(PATTERNS.orderNumber) }));
export const TrackQuery = named('TrackQuery', z.object({ token }));
export const TrackCancelBody = named('TrackCancelBody', z.object({ token, reason: opt(freeText(500)) }));

// ---------- inquiries / agent ----------
const honeypot = z.string().max(500).optional().meta({ description: 'Honeypot: humans leave it empty. A non-empty value gets a normal-looking 201 and nothing is stored, so bots learn nothing.' });
export const CateringBody = named('CateringBody', z.object({
  name: nameSchema, phone: phoneSchema, email: emailSchema, eventDate: dateString, eventType: opt(freeText(LIMITS.name)),
  guests: z.number().int().min(1).max(10_000), budgetCents: opt(cents), preferences: opt(freeText()), message: freeText().min(1), website: honeypot,
}));
export const ContactBody = named('ContactBody', z.object({ name: nameSchema, email: emailSchema, phone: opt(phoneSchema), message: freeText().min(1), website: honeypot }));
export const ChatBody = named('ChatBody', z.object({
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().min(1).max(4000) })).min(1).max(30),
}).refine((v) => v.messages.reduce((n, m) => n + new TextEncoder().encode(m.content).length, 0) <= 40_000, { message: 'Total message size must be <= 40 KB', path: ['messages'] }).meta({ description: 'Whole history is untrusted input. "system" role is rejected. Total payload <= 40 KB.' }));

// ---------- admin ----------
export const StatsQuery = named('StatsQuery', z.object({
  range: z.enum(['today', '7d', '30d', 'custom']).default('7d'), from: opt(dateString), to: opt(dateString),
}).refine((v) => v.range !== 'custom' || (v.from && v.to && v.from <= v.to), { message: 'custom range needs from <= to', path: ['range'] }));
export const SearchQuery = named('SearchQuery', z.object({ q: z.string().trim().min(2).max(100) }));

const orderFilters = {
  status: opt(z.enum(ORDER_STATUSES)), fulfillment: opt(z.enum(FULFILLMENT_TYPES)), source: opt(z.enum(['web', 'agent', 'admin'])),
  from: opt(dateString), to: opt(dateString), slotDate: opt(dateString),
};
export const AdminOrdersQuery = named('AdminOrdersQuery', pageQuery.extend(orderFilters));
export const AdminOrdersExportQuery = named('AdminOrdersExportQuery', z.object({ q: pageQuery.shape.q, sort: pageQuery.shape.sort, ...orderFilters }));
export const OrderStatusBody = named('OrderStatusBody', z.object({ status: z.enum(ORDER_STATUSES), note: opt(freeText(500)), cancelReason: opt(freeText(500)) })
  .refine((v) => v.status !== 'cancelled' || !!v.cancelReason, { message: 'cancelReason is required when cancelling', path: ['cancelReason'] }));
export const BulkStatusBody = named('BulkStatusBody', z.object({ ids: z.array(objectId).min(1).max(100), status: z.enum(ORDER_STATUSES), cancelReason: opt(freeText(500)) })
  .refine((v) => v.status !== 'cancelled' || !!v.cancelReason, { message: 'cancelReason is required when cancelling', path: ['cancelReason'] }));
export const BulkStatusResult = named('BulkStatusResult', z.object({
  updated: z.array(objectId), failed: z.array(z.object({ id: objectId, code: z.string(), message: z.string() })),
}));
export const OrderNotesBody = named('OrderNotesBody', z.object({ internalNotes: freeText() }));

const dishFields = {
  slug: opt(slugSchema).meta({ description: 'Generated from name when omitted' }), name: freeText(LIMITS.name).min(1), description: opt(freeText(LIMITS.description)),
  priceCents: cents, compareAtPriceCents: opt(cents), categoryId: objectId, tagIds: opt(z.array(objectId).max(30)), allergenIds: opt(z.array(objectId).max(30)),
  ingredients: opt(z.array(freeText(LIMITS.label).min(1)).max(LIMITS.maxIngredients)), imageIds: opt(z.array(objectId).max(LIMITS.maxImagesPerDish)),
  badge: opt(freeText(30)), servesMin: opt(z.number().int().min(1).max(100)), servesMax: opt(z.number().int().min(1).max(100)),
  available: opt(z.boolean()), featured: opt(z.boolean()),
};
export const MenuCreateBody = named('MenuCreateBody', z.object(dishFields));
/** In a PATCH these four can be cleared by sending null (JSON has no way to send "undefined"). */
const dishPatchFields = { ...dishFields, compareAtPriceCents: cents.nullable().optional(), badge: freeText(30).nullable().optional(),
  servesMin: z.number().int().min(1).max(100).nullable().optional(), servesMax: z.number().int().min(1).max(100).nullable().optional() };
export const MenuPatchBody = named('MenuPatchBody', z.object(dishPatchFields).partial().refine((v) => Object.keys(v).length > 0, 'Nothing to update'));
export const AdminMenuQuery = named('AdminMenuQuery', pageQuery.extend({ category: opt(objectId), available: opt(queryBool), deleted: opt(queryBool) }));
export const AvailabilityBody = named('AvailabilityBody', z.object({ available: z.boolean() }));
export const FeaturedBody = named('FeaturedBody', z.object({ featured: z.boolean() }));

export const CategoryBody = named('CategoryBody', z.object({ name: freeText(LIMITS.name).min(1), slug: opt(slugSchema), description: opt(freeText()), isActive: opt(z.boolean()) }));
export const CategoryPatchBody = named('CategoryPatchBody', CategoryBody.partial().refine((v) => Object.keys(v).length > 0, 'Nothing to update'));
export const TagBody = named('TagBody', z.object({ name: freeText(LIMITS.label).min(1), slug: opt(slugSchema), kind: z.enum(TAG_KINDS) }));
export const TagPatchBody = named('TagPatchBody', TagBody.partial().refine((v) => Object.keys(v).length > 0, 'Nothing to update'));
export const TagsQuery = named('TagsQuery', z.object({ kind: opt(z.enum(TAG_KINDS)) }));

export const MediaUploadForm = named('MediaUploadForm', z.object({ file: z.string().meta({ format: 'binary', description: 'jpeg/png/webp, max 5 MB, verified by magic bytes' }), alt: opt(freeText(LIMITS.shortText)) }));
export const MediaPatchBody = named('MediaPatchBody', z.object({ alt: freeText(LIMITS.shortText) }));
export const MediaListQuery = named('MediaListQuery', z.object({ page: pageQuery.shape.page, limit: pageQuery.shape.limit, q: pageQuery.shape.q }));

const ctaIn = z.object({ label: freeText(LIMITS.label).min(1), href: z.string().max(LIMITS.url).regex(/^(\/(?!\/)|https?:\/\/)\S*$/) });
const iconKey = z.string().regex(PATTERNS.iconKey).max(40);
export const HomeContentBody = named('HomeContentBody', z.object({
  hero: z.object({ eyebrow: freeText(LIMITS.shortText), headline: freeText(LIMITS.shortText), subheadline: freeText(LIMITS.description), imageMediaId: z.union([objectId, z.null()]), primaryCta: z.union([ctaIn, z.null()]), secondaryCta: z.union([ctaIn, z.null()]) }),
  trustItems: z.array(z.object({ icon: iconKey, label: freeText(LIMITS.shortText).min(1) })).max(LIMITS.maxTrustItems),
  howItWorks: z.array(z.object({ icon: iconKey, title: freeText(LIMITS.name).min(1), body: freeText(LIMITS.description).min(1) })).max(LIMITS.maxHowItWorks),
  whyUs: z.array(z.object({ icon: iconKey, title: freeText(LIMITS.name).min(1), body: freeText(LIMITS.description).min(1) })).max(LIMITS.maxWhyUs),
  cateringBanner: z.object({ active: z.boolean(), title: freeText(LIMITS.shortText), body: freeText(LIMITS.description), imageMediaId: z.union([objectId, z.null()]) }),
  finalCta: z.object({ title: freeText(LIMITS.shortText), body: freeText(LIMITS.description) }),
}).meta({ description: 'Full replacement (PUT).' }));
export const TestimonialBody = named('TestimonialBody', z.object({
  quote: freeText(LIMITS.description).min(1), authorName: freeText(LIMITS.name).min(1), authorDetail: opt(freeText(LIMITS.shortText)),
  rating: opt(z.number().int().min(1).max(5)), avatarMediaId: z.union([objectId, z.null()]).optional(), published: opt(z.boolean()),
}));
export const TestimonialPatchBody = named('TestimonialPatchBody', TestimonialBody.partial().extend({ rating: z.number().int().min(1).max(5).nullable().optional() }).refine((v) => Object.keys(v).length > 0, 'Nothing to update'));
export const FaqBody = named('FaqBody', z.object({ question: freeText(LIMITS.shortText).min(1), answer: freeText(LIMITS.markdown).min(1), published: opt(z.boolean()) }));
export const FaqPatchBody = named('FaqPatchBody', FaqBody.partial().refine((v) => Object.keys(v).length > 0, 'Nothing to update'));
export const ServiceBody = named('ServiceBody', z.object({
  title: freeText(LIMITS.name).min(1), slug: opt(slugSchema), summary: freeText(LIMITS.description).min(1), body: opt(freeText(LIMITS.markdown)),
  imageMediaId: z.union([objectId, z.null()]).optional(), published: opt(z.boolean()),
}));
export const ServicePatchBody = named('ServicePatchBody', ServiceBody.partial().refine((v) => Object.keys(v).length > 0, 'Nothing to update'));

export const InquiryListQuery = named('InquiryListQuery', pageQuery.extend({ status: opt(z.enum([...CATERING_STATUSES, ...CONTACT_STATUSES] as [string, ...string[]])) }));
export const CateringPatchBody = named('CateringPatchBody', z.object({ status: opt(z.enum(CATERING_STATUSES)), quotedAmountCents: z.union([cents, z.null()]).optional(), adminNotes: opt(freeText()) }).refine((v) => Object.keys(v).length > 0, 'Nothing to update'));
export const ContactPatchBody = named('ContactPatchBody', z.object({ status: z.enum(CONTACT_STATUSES) }));
export const ReplyBody = named('ReplyBody', z.object({ body: freeText().min(1), subject: opt(freeText(150)) }));

export const CustomersQuery = named('CustomersQuery', pageQuery.extend({ registered: opt(queryBool), vip: opt(queryBool) }));
export const CustomerKeyParams = named('CustomerKeyParams', z.object({ key: z.string().min(3).max(300) }));
export const UsersQuery = named('UsersQuery', pageQuery.extend({ role: opt(z.enum(ROLES)), active: opt(queryBool) }));
export const CreateStaffBody = named('CreateStaffBody', z.object({ name: nameSchema, email: emailSchema, role: z.enum(['staff', 'admin']).default('staff') }));
export const UserPatchBody = named('UserPatchBody', z.object({ role: opt(z.enum(ROLES)), isActive: opt(z.boolean()), isVip: opt(z.boolean()) }).refine((v) => Object.keys(v).length > 0, 'Nothing to update'));

const hours = z.object({ day: z.number().int().min(0).max(6), open: timeString, close: timeString, closed: z.boolean() });
export const SettingsPatchBody = named('SettingsPatchBody', z.object({
  businessName: opt(freeText(LIMITS.name).min(1)), logoMediaId: z.union([objectId, z.null()]).optional(),
  currency: opt(z.string().regex(PATTERNS.currency).refine(isValidCurrency, 'Unknown currency')), locale: opt(freeText(20).min(2)),
  timezone: opt(z.string().refine(isValidTimezone, 'Unknown timezone')), phone: opt(z.union([phoneSchema, z.literal('')])),
  email: opt(z.union([emailSchema, z.literal('')])), address: opt(freeText(LIMITS.shortText)),
  socialLinks: opt(z.array(z.object({ platform: freeText(LIMITS.label).min(1), url: z.url({ protocol: /^https?$/ }).max(LIMITS.url) })).max(LIMITS.maxSocialLinks)),
  weeklyHours: opt(z.array(hours).length(7)),
  closures: opt(z.array(z.object({ date: dateString, reason: opt(freeText(LIMITS.shortText)) })).max(LIMITS.maxClosures)),
  deliveryZones: opt(z.array(z.object({ name: freeText(LIMITS.name).min(1), postalCodes: z.array(z.string().trim().min(2).max(20)).min(1).max(LIMITS.maxPostalCodesPerZone), feeCents: cents, minOrderCents: cents })).max(LIMITS.maxDeliveryZones)),
  pickupMinOrderCents: opt(cents), taxRateBps: opt(bps), taxDeliveryFee: opt(z.boolean()),
  pickupSlots: opt(z.object({
    slotLengthMinutes: z.number().int().min(5).max(240), leadTimeMinutes: z.number().int().min(0).max(10_080),
    daysAhead: z.number().int().min(0).max(90), capacityPerSlot: z.number().int().min(1).max(1000),
  })),
  ordersOpen: opt(z.boolean()), closedMessage: opt(freeText(LIMITS.description)),
  announcementBanner: opt(z.object({ text: freeText(LIMITS.shortText), active: z.boolean(), tone: z.enum(BANNER_TONES) })),
  seo: opt(z.object({ defaultTitle: freeText(70), defaultDescription: freeText(320), ogImageMediaId: z.union([objectId, z.null()]).optional() })),
}).refine((v) => Object.keys(v).length > 0, 'Nothing to update'));

export const AuditQuery = named('AuditQuery', pageQuery.extend({ actor: opt(objectId), action: opt(z.string().max(80)), entityType: opt(z.string().max(60)), from: opt(dateString), to: opt(dateString) }));
export const PublicListQuery = named('PublicListQuery', z.object({}));
export { pageQuery };
