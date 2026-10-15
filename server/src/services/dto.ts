import type { Types } from 'mongoose';
import type { z } from 'zod';
import { dto } from '@gl/shared';
import { Category, Media, Tag } from '../models/index.js';
import type { CategoryAttrs, MediaAttrs, MenuItemAttrs, OrderAttrs, SettingsAttrs, HomeContentAttrs, UserAttrs, TagAttrs } from '../models/types.js';
import { op } from '../models/_shared.js';

type D<T extends z.ZodType> = z.infer<T>;
type Doc<T> = T & { _id: Types.ObjectId | string };

const id = (v: unknown): string => String(v);
const iso = (d: Date | undefined | null): string => (d ?? new Date(0)).toISOString();
const opt = <T>(v: T | null | undefined): T | undefined => (v === null || v === undefined ? undefined : v);

// ---------------- media ----------------
export const mediaRef = (m: Doc<MediaAttrs>): D<typeof dto.MediaRef> => ({
  id: id(m._id), url: m.url, alt: m.alt ?? '', width: m.width, height: m.height, blurDataUrl: m.blurDataUrl ?? '',
  variants: m.variants.map((v) => ({ format: v.format, width: v.width, url: v.url })),
});
export const mediaDto = (m: Doc<MediaAttrs>): D<typeof dto.MediaDto> => ({ ...mediaRef(m), mimeType: m.mimeType, sizeBytes: m.sizeBytes, uploadedBy: id(m.uploadedBy), createdAt: iso(m.createdAt) });

export async function loadMedia(ids: (Types.ObjectId | string | undefined | null)[]): Promise<Map<string, D<typeof dto.MediaRef>>> {
  const wanted = [...new Set(ids.filter(Boolean).map(String))];
  if (!wanted.length) return new Map();
  const docs = await Media.find({ _id: op({ $in: wanted }) });
  return new Map(docs.map((m) => [id(m._id), mediaRef(m)]));
}

// ---------------- taxonomy ----------------
export const categoryDto = (c: Doc<CategoryAttrs>): D<typeof dto.CategoryDto> => ({ id: id(c._id), name: c.name, slug: c.slug, description: opt(c.description), sortOrder: c.sortOrder, isActive: c.isActive });
export const categoryAdminDto = (c: Doc<CategoryAttrs>, dishCount: number): D<typeof dto.CategoryAdminDto> => ({ ...categoryDto(c), dishCount, deletedAt: c.deletedAt ? iso(c.deletedAt) : null });
export const tagDto = (t: Doc<TagAttrs>): D<typeof dto.TagDto> => ({ id: id(t._id), name: t.name, slug: t.slug, kind: t.kind });

// ---------------- menu ----------------
export async function menuItemDtos(items: Doc<MenuItemAttrs>[], currency: string): Promise<D<typeof dto.MenuItemAdminDto>[]> {
  const catIds = [...new Set(items.map((i) => id(i.categoryId)))];
  const tagIds = [...new Set(items.flatMap((i) => [...i.tagIds, ...i.allergenIds].map(id)))];
  const [cats, tags, media] = await Promise.all([
    catIds.length ? Category.find({ _id: op({ $in: catIds }) }) : [],
    tagIds.length ? Tag.find({ _id: op({ $in: tagIds }) }) : [],
    loadMedia(items.flatMap((i) => i.imageIds)),
  ]);
  const catMap = new Map(cats.map((c) => [id(c._id), c]));
  const tagMap = new Map(tags.map((t) => [id(t._id), tagDto(t)]));
  return items.map((i) => {
    const c = catMap.get(id(i.categoryId));
    return {
      id: id(i._id), slug: i.slug, name: i.name, description: i.description ?? '', priceCents: i.priceCents,
      compareAtPriceCents: opt(i.compareAtPriceCents), currency,
      category: { id: id(i.categoryId), name: c?.name ?? '', slug: c?.slug ?? '' },
      tags: i.tagIds.map((t) => tagMap.get(id(t))).filter((t): t is NonNullable<typeof t> => !!t),
      allergens: i.allergenIds.map((t) => tagMap.get(id(t))).filter((t): t is NonNullable<typeof t> => !!t),
      ingredients: i.ingredients, images: i.imageIds.map((m) => media.get(id(m))).filter((m): m is NonNullable<typeof m> => !!m),
      badge: opt(i.badge), servesMin: opt(i.servesMin), servesMax: opt(i.servesMax), available: i.available, featured: i.featured,
      sortOrder: i.sortOrder, orderCount: i.orderCount, deletedAt: i.deletedAt ? iso(i.deletedAt) : null, createdAt: iso(i.createdAt), updatedAt: iso(i.updatedAt),
    };
  });
}
/** Public shape: drops admin-only fields. */
export const toPublicItem = (a: D<typeof dto.MenuItemAdminDto>): D<typeof dto.MenuItemDto> => {
  const { sortOrder: _s, orderCount: _o, deletedAt: _d, createdAt: _c, updatedAt: _u, ...rest } = a;
  return rest;
};

// ---------------- users ----------------
export const addressDto = (a: UserAttrs['savedAddresses'][number]): D<typeof dto.AddressDto> => ({
  id: id(a._id), label: a.label, line1: a.line1, line2: opt(a.line2), city: a.city, postalCode: a.postalCode, notes: opt(a.notes),
});
export const userDto = (u: Doc<UserAttrs>): D<typeof dto.UserDto> => ({
  id: id(u._id), email: u.email, name: u.name, phone: opt(u.phone), role: u.role, emailVerified: u.emailVerified, isVip: u.isVip,
  savedAddresses: u.savedAddresses.map(addressDto), createdAt: iso(u.createdAt),
});
export const adminUserDto = (u: Doc<UserAttrs>): D<typeof dto.AdminUserDto> => ({ ...userDto(u), isActive: u.isActive, lastLoginAt: u.lastLoginAt ? iso(u.lastLoginAt) : null });

// ---------------- orders ----------------
export const orderDto = (o: Doc<OrderAttrs>): D<typeof dto.OrderDto> => ({
  id: id(o._id), orderNumber: o.orderNumber, customerName: o.customerName, customerEmail: o.customerEmail, customerPhone: o.customerPhone,
  fulfillment: o.fulfillment,
  pickupSlot: o.pickupSlot ? { date: o.pickupSlot.date, start: o.pickupSlot.start, end: o.pickupSlot.end } : undefined,
  deliveryAddress: o.deliveryAddress ? { line1: o.deliveryAddress.line1, line2: opt(o.deliveryAddress.line2), city: o.deliveryAddress.city, postalCode: o.deliveryAddress.postalCode } : undefined,
  deliveryZoneName: opt(o.deliveryZoneName), addressNotes: o.addressNotes ?? '',
  items: o.items.map((l) => ({ dishId: id(l.dishId), name: l.name, quantity: l.quantity, unitPriceCents: l.unitPriceCents, lineTotalCents: l.lineTotalCents })),
  subtotalCents: o.subtotalCents, deliveryFeeCents: o.deliveryFeeCents, taxCents: o.taxCents, totalCents: o.totalCents, currency: o.currency,
  status: o.status,
  statusHistory: o.statusHistory.map((h) => ({ status: h.status, at: iso(h.at), byUserId: h.byUserId ? id(h.byUserId) : undefined, note: opt(h.note) })),
  cancelReason: opt(o.cancelReason), createdAt: iso(o.createdAt), updatedAt: iso(o.updatedAt),
});
export const orderAdminDto = (o: Doc<OrderAttrs>): D<typeof dto.OrderAdminDto> => ({ ...orderDto(o), userId: o.userId ? id(o.userId) : undefined, internalNotes: o.internalNotes ?? '', source: o.source });

// ---------------- settings / home ----------------
const hoursOf = (s: SettingsAttrs) => s.weeklyHours.map((h) => ({ day: h.day, open: h.open, close: h.close, closed: h.closed }));
const closuresOf = (s: SettingsAttrs) => s.closures.map((c) => ({ date: c.date, reason: opt(c.reason) }));
const pickupOf = (s: SettingsAttrs) => ({ slotLengthMinutes: s.pickupSlots.slotLengthMinutes, leadTimeMinutes: s.pickupSlots.leadTimeMinutes, daysAhead: s.pickupSlots.daysAhead, capacityPerSlot: s.pickupSlots.capacityPerSlot });

export async function publicSettingsDto(s: Doc<SettingsAttrs>, aiEnabled: boolean): Promise<D<typeof dto.PublicSettingsDto>> {
  const media = await loadMedia([s.logoMediaId, s.seo?.ogImageMediaId]);
  return {
    businessName: s.businessName, logo: s.logoMediaId ? (media.get(id(s.logoMediaId)) ?? null) : null, currency: s.currency, locale: s.locale, timezone: s.timezone,
    phone: s.phone ?? '', email: s.email ?? '', address: s.address ?? '', socialLinks: s.socialLinks.map((l) => ({ platform: l.platform, url: l.url })),
    weeklyHours: hoursOf(s), closures: closuresOf(s),
    deliveryZones: s.deliveryZones.map((z) => ({ name: z.name, feeCents: z.feeCents, minOrderCents: z.minOrderCents })),
    pickupMinOrderCents: s.pickupMinOrderCents, taxRateBps: s.taxRateBps, taxDeliveryFee: s.taxDeliveryFee, pickupSlots: pickupOf(s),
    ordersOpen: s.ordersOpen, closedMessage: s.closedMessage ?? '',
    announcementBanner: { text: s.announcementBanner.text ?? '', active: s.announcementBanner.active, tone: s.announcementBanner.tone },
    seo: { defaultTitle: s.seo.defaultTitle ?? '', defaultDescription: s.seo.defaultDescription ?? '', ogImage: s.seo.ogImageMediaId ? (media.get(id(s.seo.ogImageMediaId)) ?? null) : null },
    features: { aiAssistant: aiEnabled },
  };
}
export const adminSettingsDto = (s: Doc<SettingsAttrs>): D<typeof dto.AdminSettingsDto> => ({
  businessName: s.businessName, logoMediaId: s.logoMediaId ? id(s.logoMediaId) : null, currency: s.currency, locale: s.locale, timezone: s.timezone,
  phone: s.phone ?? '', email: s.email ?? '', address: s.address ?? '', socialLinks: s.socialLinks.map((l) => ({ platform: l.platform, url: l.url })),
  weeklyHours: hoursOf(s), closures: closuresOf(s),
  deliveryZones: s.deliveryZones.map((z) => ({ name: z.name, postalCodes: [...z.postalCodes], feeCents: z.feeCents, minOrderCents: z.minOrderCents })),
  pickupMinOrderCents: s.pickupMinOrderCents, taxRateBps: s.taxRateBps, taxDeliveryFee: s.taxDeliveryFee, pickupSlots: pickupOf(s),
  ordersOpen: s.ordersOpen, closedMessage: s.closedMessage ?? '',
  announcementBanner: { text: s.announcementBanner.text ?? '', active: s.announcementBanner.active, tone: s.announcementBanner.tone },
  seo: { defaultTitle: s.seo.defaultTitle ?? '', defaultDescription: s.seo.defaultDescription ?? '', ogImageMediaId: s.seo.ogImageMediaId ? id(s.seo.ogImageMediaId) : null },
  updatedAt: iso(s.updatedAt),
});

const EMPTY_HOME = { hero: { eyebrow: '', headline: '', subheadline: '', imageMediaId: null, primaryCta: null, secondaryCta: null }, trustItems: [], howItWorks: [], whyUs: [], cateringBanner: { active: false, title: '', body: '', imageMediaId: null }, finalCta: { title: '', body: '' }, updatedAt: null } as const;

export function homeAdminDto(h: Doc<HomeContentAttrs> | null): D<typeof dto.HomeContentAdminDto> {
  if (!h) return structuredClone(EMPTY_HOME) as unknown as D<typeof dto.HomeContentAdminDto>;
  const cta = (c?: { label: string; href: string }) => (c?.label && c.href ? { label: c.label, href: c.href } : null);
  return {
    hero: { eyebrow: h.hero.eyebrow ?? '', headline: h.hero.headline ?? '', subheadline: h.hero.subheadline ?? '', imageMediaId: h.hero.imageMediaId ? id(h.hero.imageMediaId) : null, primaryCta: cta(h.hero.primaryCta), secondaryCta: cta(h.hero.secondaryCta) },
    trustItems: h.trustItems.map((t) => ({ icon: t.icon, label: t.label })),
    howItWorks: h.howItWorks.map((t) => ({ icon: t.icon, title: t.title, body: t.body })),
    whyUs: h.whyUs.map((t) => ({ icon: t.icon, title: t.title, body: t.body })),
    cateringBanner: { active: h.cateringBanner.active, title: h.cateringBanner.title ?? '', body: h.cateringBanner.body ?? '', imageMediaId: h.cateringBanner.imageMediaId ? id(h.cateringBanner.imageMediaId) : null },
    finalCta: { title: h.finalCta.title ?? '', body: h.finalCta.body ?? '' }, updatedAt: iso(h.updatedAt),
  };
}
export async function homePublicDto(h: Doc<HomeContentAttrs> | null): Promise<D<typeof dto.HomeContentDto>> {
  const a = homeAdminDto(h);
  const media = await loadMedia([a.hero.imageMediaId, a.cateringBanner.imageMediaId]);
  const { imageMediaId: heroImg, ...hero } = a.hero;
  const { imageMediaId: banImg, ...banner } = a.cateringBanner;
  return { hero: { ...hero, image: heroImg ? (media.get(heroImg) ?? null) : null }, trustItems: a.trustItems, howItWorks: a.howItWorks, whyUs: a.whyUs, cateringBanner: { ...banner, image: banImg ? (media.get(banImg) ?? null) : null }, finalCta: a.finalCta };
}
