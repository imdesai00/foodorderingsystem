import { asc, eq } from 'drizzle-orm';
import { db, type DbOrTx } from '../db/client.js';
import * as t from '../db/schema.js';
import type { SettingsData } from '../db/types.js';
import { ApiError } from '../lib/ApiError.js';

const DEFAULT_HOURS = { open: '09:00', close: '17:00', closed: true } as const;

/** Assembles the nested settings shape from the singleton row and its child tables (seven weekday rows, zones with codes, closures, links). */
export async function getSettings(dbx: DbOrTx = db): Promise<SettingsData | null> {
  const [row] = await dbx.select().from(t.settings).where(eq(t.settings.id, 1));
  if (!row) return null;
  // Parallel on the pool; inside a transaction everything shares one connection, so the queries run one after another.
  const q = [
    () => dbx.select().from(t.businessHours).orderBy(asc(t.businessHours.day)),
    () => dbx.select().from(t.closures).orderBy(asc(t.closures.date)),
    () => dbx.select().from(t.deliveryZones).orderBy(asc(t.deliveryZones.position), asc(t.deliveryZones.name)),
    () => dbx.select().from(t.deliveryZonePostalCodes).orderBy(asc(t.deliveryZonePostalCodes.postalCode)),
    () => dbx.select().from(t.settingsSocialLinks).orderBy(asc(t.settingsSocialLinks.position), asc(t.settingsSocialLinks.id)),
  ] as const;
  const [hours, closures, zones, codes, links] = dbx === db
    ? await Promise.all([q[0](), q[1](), q[2](), q[3](), q[4]()])
    : [await q[0](), await q[1](), await q[2](), await q[3](), await q[4]()] as const;
  const byDay = new Map(hours.map((h) => [h.day, h]));
  const codesByZone = new Map<string, string[]>();
  for (const c of codes) codesByZone.set(c.zoneId, [...(codesByZone.get(c.zoneId) ?? []), c.postalCode]);
  return {
    id: row.id,
    businessName: row.businessName,
    logoMediaId: row.logoMediaId,
    currency: row.currency,
    locale: row.locale,
    timezone: row.timezone,
    phone: row.phone,
    email: row.email,
    address: row.address,
    socialLinks: links.map((l) => ({ platform: l.platform, url: l.url })),
    weeklyHours: [0, 1, 2, 3, 4, 5, 6].map((day) => {
      const h = byDay.get(day);
      return h ? { day, open: h.openTime, close: h.closeTime, closed: h.closed } : { day, ...DEFAULT_HOURS };
    }),
    closures: closures.map((c) => ({ date: c.date, ...(c.reason ? { reason: c.reason } : {}) })),
    deliveryZones: zones.map((z) => ({ id: z.id, name: z.name, postalCodes: codesByZone.get(z.id) ?? [], feeCents: z.feeCents, minOrderCents: z.minOrderCents })),
    pickupMinOrderCents: row.pickupMinOrderCents,
    taxRateBps: row.taxRateBps,
    taxDeliveryFee: row.taxDeliveryFee,
    pickupSlots: { slotLengthMinutes: row.slotLengthMinutes, leadTimeMinutes: row.leadTimeMinutes, daysAhead: row.daysAhead, capacityPerSlot: row.capacityPerSlot },
    ordersOpen: row.ordersOpen,
    closedMessage: row.closedMessage,
    announcementBanner: { text: row.bannerText, active: row.bannerActive, tone: row.bannerTone },
    seo: { defaultTitle: row.seoDefaultTitle, defaultDescription: row.seoDefaultDescription, ogImageMediaId: row.seoOgImageMediaId },
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export const getSettingsOrNull = (): Promise<SettingsData | null> => getSettings();

/** Settings exist once /setup has run. Anything business-related before that is a 404. */
export async function requireSettings(dbx: DbOrTx = db): Promise<SettingsData> {
  const s = await getSettings(dbx);
  if (!s) throw ApiError.of('NOT_FOUND', 'The shop has not been set up yet');
  return s;
}

/** Cheap lookup for mail subjects: one row, no child tables. */
export async function businessNameOrDefault(): Promise<string> {
  const [row] = await db.select({ name: t.settings.businessName }).from(t.settings).where(eq(t.settings.id, 1));
  return row?.name ?? 'Gathered Ladle';
}
