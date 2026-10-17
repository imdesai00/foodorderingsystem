import { dto } from '@gl/shared';
import type { SettingsData } from '../../db/types.js';
import { type D, iso, opt } from './common.js';
import { loadMedia } from './media.js';

const hoursOf = (s: SettingsData) => s.weeklyHours.map((h) => ({ day: h.day, open: h.open, close: h.close, closed: h.closed }));
const closuresOf = (s: SettingsData) => s.closures.map((c) => ({ date: c.date, reason: opt(c.reason) }));
const pickupOf = (s: SettingsData) => ({ ...s.pickupSlots });
const linksOf = (s: SettingsData) => s.socialLinks.map((l) => ({ platform: l.platform, url: l.url }));

export async function publicSettingsDto(s: SettingsData, aiEnabled: boolean): Promise<D<typeof dto.PublicSettingsDto>> {
  const media = await loadMedia([s.logoMediaId, s.seo.ogImageMediaId]);
  return {
    businessName: s.businessName, logo: s.logoMediaId ? (media.get(s.logoMediaId) ?? null) : null, currency: s.currency, locale: s.locale, timezone: s.timezone,
    phone: s.phone, email: s.email, address: s.address, socialLinks: linksOf(s),
    weeklyHours: hoursOf(s), closures: closuresOf(s),
    deliveryZones: s.deliveryZones.map((z) => ({ name: z.name, feeCents: z.feeCents, minOrderCents: z.minOrderCents })),
    pickupMinOrderCents: s.pickupMinOrderCents, taxRateBps: s.taxRateBps, taxDeliveryFee: s.taxDeliveryFee, pickupSlots: pickupOf(s),
    ordersOpen: s.ordersOpen, closedMessage: s.closedMessage,
    announcementBanner: { ...s.announcementBanner },
    seo: { defaultTitle: s.seo.defaultTitle, defaultDescription: s.seo.defaultDescription, ogImage: s.seo.ogImageMediaId ? (media.get(s.seo.ogImageMediaId) ?? null) : null },
    features: { aiAssistant: aiEnabled },
  };
}

export const adminSettingsDto = (s: SettingsData): D<typeof dto.AdminSettingsDto> => ({
  businessName: s.businessName, logoMediaId: s.logoMediaId, currency: s.currency, locale: s.locale, timezone: s.timezone,
  phone: s.phone, email: s.email, address: s.address, socialLinks: linksOf(s),
  weeklyHours: hoursOf(s), closures: closuresOf(s),
  deliveryZones: s.deliveryZones.map((z) => ({ name: z.name, postalCodes: [...z.postalCodes], feeCents: z.feeCents, minOrderCents: z.minOrderCents })),
  pickupMinOrderCents: s.pickupMinOrderCents, taxRateBps: s.taxRateBps, taxDeliveryFee: s.taxDeliveryFee, pickupSlots: pickupOf(s),
  ordersOpen: s.ordersOpen, closedMessage: s.closedMessage,
  announcementBanner: { ...s.announcementBanner },
  seo: { defaultTitle: s.seo.defaultTitle, defaultDescription: s.seo.defaultDescription, ogImageMediaId: s.seo.ogImageMediaId },
  updatedAt: iso(s.updatedAt),
});
