// PORT: rewrite this file for PostgreSQL (see docs/DATABASE.md). Old Mongoose version below.
import { dto } from '@gl/shared';
import { type D, id, iso, opt } from './common.js';
import { loadMedia } from './media.js';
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

