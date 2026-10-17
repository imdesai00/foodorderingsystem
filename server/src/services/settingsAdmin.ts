import { and, count, desc, eq, gte, inArray, lt, or, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { LIMITS, addDays, isValidCurrency, isValidDateString, isValidTimezone, normalizePostalCode, toMinutes, zonedInstant, type req } from '@gl/shared';
import { db, type Tx } from '../db/client.js';
import * as t from '../db/schema.js';
import { containsLike } from '../db/search.js';
import type { SettingsData } from '../db/types.js';
import { ApiError } from '../lib/ApiError.js';
import { pageOf } from '../lib/pagination.js';
import { isUniqueViolation } from '../lib/pgError.js';
import { requiredText, sanitizeText } from '../lib/sanitize.js';
import { getSettings, requireSettings } from './settings.js';

type Patch = z.infer<typeof req.SettingsPatchBody>;
type Issue = { path: string[]; message: string };

const invalid = (issues: Issue[]) => ApiError.of('VALIDATION_ERROR', 'Validation failed', issues);

/** The business rules for the settings lists (hours, closures, zones), applied to the lists that were sent. */
function checkPatch(b: Patch): Issue[] {
  const issues: Issue[] = [];
  if (b.currency !== undefined && !isValidCurrency(b.currency)) issues.push({ path: ['currency'], message: 'unknown ISO 4217 currency' });
  if (b.timezone !== undefined && !isValidTimezone(b.timezone)) issues.push({ path: ['timezone'], message: 'unknown IANA timezone' });
  if (b.weeklyHours) {
    const days = b.weeklyHours.map((h) => h.day);
    if (b.weeklyHours.length !== 7 || new Set(days).size !== 7) issues.push({ path: ['weeklyHours'], message: 'weeklyHours must contain exactly one entry for each day 0-6' });
    for (const [i, h] of b.weeklyHours.entries()) {
      if (!h.closed && toMinutes(h.close) <= toMinutes(h.open)) issues.push({ path: ['weeklyHours', String(i), 'close'], message: 'close must be after open (overnight hours are not supported)' });
    }
  }
  if (b.closures) {
    const dates = b.closures.map((c) => c.date);
    if (new Set(dates).size !== dates.length) issues.push({ path: ['closures'], message: 'closure dates must be unique' });
    if (dates.some((d) => !isValidDateString(d))) issues.push({ path: ['closures'], message: 'invalid closure date' });
    if (dates.length > LIMITS.maxClosures) issues.push({ path: ['closures'], message: 'too many closures' });
  }
  if (b.socialLinks && b.socialLinks.length > LIMITS.maxSocialLinks) issues.push({ path: ['socialLinks'], message: 'too many social links' });
  if (b.deliveryZones) {
    const zones = b.deliveryZones;
    if (zones.length > LIMITS.maxDeliveryZones) issues.push({ path: ['deliveryZones'], message: 'too many zones' });
    const names = zones.map((z) => z.name.toLowerCase());
    if (new Set(names).size !== names.length) issues.push({ path: ['deliveryZones'], message: 'delivery zone names must be unique' });
    const seen = new Set<string>();
    for (const z of zones) {
      const codes = z.postalCodes.map(normalizePostalCode).filter(Boolean);
      if (codes.length === 0) issues.push({ path: ['deliveryZones'], message: `zone "${z.name}" needs at least one postal code` });
      if (codes.length > LIMITS.maxPostalCodesPerZone) issues.push({ path: ['deliveryZones'], message: 'too many postal codes' });
      for (const pc of new Set(codes)) {
        if (seen.has(pc)) issues.push({ path: ['deliveryZones'], message: `postal code ${pc} appears in more than one zone` });
        seen.add(pc);
      }
    }
  }
  return issues;
}

/** Same responses the document validation gave when a race slips past the checks above and the database refuses. */
export function fromConstraint(e: unknown): never {
  if (isUniqueViolation(e, 'delivery_zone_postal_codes_pkey')) throw invalid([{ path: ['deliveryZones'], message: 'a postal code appears in more than one zone' }]);
  if (isUniqueViolation(e, 'delivery_zones_name_key')) throw invalid([{ path: ['deliveryZones'], message: 'delivery zone names must be unique' }]);
  throw e;
}

async function replaceLists(tx: Tx, b: Patch): Promise<void> {
  if (b.weeklyHours) {
    await tx.insert(t.businessHours).values(b.weeklyHours.map((h) => ({ day: h.day, openTime: h.open, closeTime: h.close, closed: h.closed })))
      .onConflictDoUpdate({ target: [t.businessHours.settingsId, t.businessHours.day], set: { openTime: sql`excluded.open_time`, closeTime: sql`excluded.close_time`, closed: sql`excluded.closed` } });
  }
  if (b.closures) {
    await tx.delete(t.closures);
    if (b.closures.length) await tx.insert(t.closures).values(b.closures.map((c) => ({ date: c.date, reason: c.reason ? sanitizeText(c.reason, LIMITS.shortText) || null : null })));
  }
  if (b.socialLinks) {
    await tx.delete(t.settingsSocialLinks);
    if (b.socialLinks.length) await tx.insert(t.settingsSocialLinks).values(b.socialLinks.map((l, position) => ({ platform: requiredText(l.platform, LIMITS.label, 'socialLinks.platform'), url: l.url, position })));
  }
  if (b.deliveryZones) {
    await tx.delete(t.deliveryZones); // postal codes go with their zone (ON DELETE CASCADE)
    for (const [position, z] of b.deliveryZones.entries()) {
      const [row] = await tx.insert(t.deliveryZones).values({ name: requiredText(z.name, LIMITS.name, 'deliveryZones.name'), feeCents: z.feeCents, minOrderCents: z.minOrderCents, position }).returning({ id: t.deliveryZones.id });
      await tx.insert(t.deliveryZonePostalCodes).values([...new Set(z.postalCodes.map(normalizePostalCode).filter(Boolean))].map((postalCode) => ({ postalCode, zoneId: row!.id })));
    }
  }
}

/** Partial update in one transaction; the lists that are sent replace the stored ones wholesale. */
export async function patchSettings(b: Patch): Promise<{ before: SettingsData; after: SettingsData }> {
  const issues = checkPatch(b);
  if (issues.length) throw invalid(issues);
  const mediaIds = [b.logoMediaId, b.seo?.ogImageMediaId].filter((x): x is string => !!x);
  if (mediaIds.length) {
    const found = await db.select({ id: t.media.id }).from(t.media).where(inArray(t.media.id, mediaIds));
    if (found.length !== new Set(mediaIds).size) throw ApiError.of('VALIDATION_ERROR', 'Some images do not exist', [{ path: ['logoMediaId'], message: 'unknown media id' }]);
  }

  try {
    return await db.transaction(async (tx) => {
      // Serialises concurrent patches: the child lists are replaced wholesale, so two writers must not interleave.
      const [lock] = await tx.select({ id: t.settings.id }).from(t.settings).where(eq(t.settings.id, 1)).for('update');
      if (!lock) throw ApiError.of('NOT_FOUND', 'The shop has not been set up yet');
      const before = await requireSettings(tx);

      const set: Partial<typeof t.settings.$inferInsert> = { updatedAt: new Date() };
      if (b.businessName !== undefined) set.businessName = requiredText(b.businessName, LIMITS.name, 'businessName');
      if (b.logoMediaId !== undefined) set.logoMediaId = b.logoMediaId;
      if (b.currency !== undefined) set.currency = b.currency;
      if (b.locale !== undefined) set.locale = b.locale;
      if (b.timezone !== undefined) set.timezone = b.timezone;
      if (b.phone !== undefined) set.phone = b.phone;
      if (b.email !== undefined) set.email = b.email;
      if (b.address !== undefined) set.address = sanitizeText(b.address, LIMITS.shortText);
      if (b.pickupMinOrderCents !== undefined) set.pickupMinOrderCents = b.pickupMinOrderCents;
      if (b.taxRateBps !== undefined) set.taxRateBps = b.taxRateBps;
      if (b.taxDeliveryFee !== undefined) set.taxDeliveryFee = b.taxDeliveryFee;
      if (b.pickupSlots) Object.assign(set, b.pickupSlots);
      if (b.ordersOpen !== undefined) set.ordersOpen = b.ordersOpen;
      if (b.closedMessage !== undefined) set.closedMessage = sanitizeText(b.closedMessage, LIMITS.description);
      if (b.announcementBanner) Object.assign(set, { bannerText: sanitizeText(b.announcementBanner.text, LIMITS.shortText), bannerActive: b.announcementBanner.active, bannerTone: b.announcementBanner.tone });
      if (b.seo) {
        set.seoDefaultTitle = sanitizeText(b.seo.defaultTitle, 70);
        set.seoDefaultDescription = sanitizeText(b.seo.defaultDescription, 320);
        if (b.seo.ogImageMediaId !== undefined) set.seoOgImageMediaId = b.seo.ogImageMediaId;
      }
      await tx.update(t.settings).set(set).where(eq(t.settings.id, 1));
      await replaceLists(tx, b);
      return { before, after: (await getSettings(tx))! };
    });
  } catch (e) {
    return fromConstraint(e);
  }
}

export async function onboarding() {
  const exists = async (table: typeof t.categories | typeof t.menuItems) => (await db.select({ n: count() }).from(table).where(sql`${table.deletedAt} is null`))[0]!.n > 0;
  const [categories, dishes, [hours], [zones], [home], [shop]] = await Promise.all([
    exists(t.categories), exists(t.menuItems),
    db.select({ n: count() }).from(t.businessHours).where(eq(t.businessHours.closed, false)),
    db.select({ n: count() }).from(t.deliveryZones),
    db.select({ img: t.homeContent.heroImageMediaId }).from(t.homeContent).where(eq(t.homeContent.id, 1)),
    db.select({ open: t.settings.ordersOpen }).from(t.settings).where(eq(t.settings.id, 1)),
  ]);
  if (!shop) throw ApiError.of('NOT_FOUND', 'The shop has not been set up yet');
  const steps = [
    { key: 'categories' as const, done: categories },
    { key: 'dishes' as const, done: dishes },
    { key: 'hours' as const, done: hours!.n > 0 },
    { key: 'deliveryZones' as const, done: zones!.n > 0 },
    { key: 'heroImage' as const, done: !!home?.img },
    { key: 'openOrdering' as const, done: shop.open },
  ];
  return { steps, complete: steps.every((x) => x.done) };
}

export async function listAudit(q: z.infer<typeof req.AuditQuery>, tz: string) {
  const where = and(
    q.actor ? eq(t.auditLogs.actorId, q.actor) : undefined,
    q.action ? eq(t.auditLogs.action, q.action) : undefined,
    q.entityType ? eq(t.auditLogs.entityType, q.entityType) : undefined,
    q.q ? or(containsLike(sql`${t.auditLogs.summary}`, q.q), containsLike(sql`${t.auditLogs.actorEmail}`, q.q), containsLike(sql`${t.auditLogs.entityId}`, q.q)) : undefined,
    q.from ? gte(t.auditLogs.createdAt, zonedInstant(q.from, 0, tz)) : undefined,
    q.to ? lt(t.auditLogs.createdAt, zonedInstant(addDays(q.to, 1), 0, tz)) : undefined,
  );
  const [rows, [total]] = await Promise.all([
    db.select().from(t.auditLogs).where(where).orderBy(desc(t.auditLogs.createdAt), desc(t.auditLogs.id)).limit(q.limit).offset((q.page - 1) * q.limit),
    db.select({ n: count() }).from(t.auditLogs).where(where),
  ]);
  return pageOf(rows, total!.n, q.page, q.limit);
}
