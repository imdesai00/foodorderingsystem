import type { z } from 'zod';
import type { req } from '@gl/shared';
import { AuditLog, Category, HomeContent, MenuItem } from '../models/index.js';
import type { SettingsDoc } from '../models/index.js';
import { op } from '../models/_shared.js';
import { ApiError } from '../lib/ApiError.js';
import { escapeRegex } from '../lib/text.js';
import { pageOf } from '../lib/pagination.js';
import { zonedInstant, addDays } from '@gl/shared';
import { mediaExistsAll } from './media.js';
import { requireSettings } from './settings.js';

export async function patchSettings(b: z.infer<typeof req.SettingsPatchBody>): Promise<{ before: object; after: SettingsDoc }> {
  const s = await requireSettings();
  const before = s.toObject();
  const media = [b.logoMediaId, b.seo?.ogImageMediaId].filter((x): x is string => !!x);
  if (!(await mediaExistsAll(media))) throw ApiError.of('VALIDATION_ERROR', 'Some images do not exist', [{ path: ['logoMediaId'], message: 'unknown media id' }]);

  const { logoMediaId, seo, pickupSlots, announcementBanner, ...rest } = b;
  s.set(rest);
  if (logoMediaId !== undefined) s.logoMediaId = (logoMediaId ?? undefined) as never;
  if (pickupSlots) s.pickupSlots = pickupSlots;
  if (announcementBanner) s.announcementBanner = announcementBanner;
  if (seo) {
    s.seo.defaultTitle = seo.defaultTitle;
    s.seo.defaultDescription = seo.defaultDescription;
    if (seo.ogImageMediaId !== undefined) s.seo.ogImageMediaId = (seo.ogImageMediaId ?? undefined) as never;
  }
  await s.save();
  return { before, after: s };
}

export async function onboarding() {
  const [categories, dishes, home, s] = await Promise.all([
    Category.exists({ deletedAt: null }), MenuItem.exists({ deletedAt: null }), HomeContent.findById('home'), requireSettings(),
  ]);
  const steps = [
    { key: 'categories' as const, done: !!categories },
    { key: 'dishes' as const, done: !!dishes },
    { key: 'hours' as const, done: s.weeklyHours.some((h) => !h.closed) },
    { key: 'deliveryZones' as const, done: s.deliveryZones.length > 0 },
    { key: 'heroImage' as const, done: !!home?.hero?.imageMediaId },
    { key: 'openOrdering' as const, done: s.ordersOpen },
  ];
  return { steps, complete: steps.every((x) => x.done) };
}

export async function listAudit(q: z.infer<typeof req.AuditQuery>, tz: string) {
  const filter: Record<string, unknown> = {};
  if (q.actor) filter.actorId = q.actor;
  if (q.action) filter.action = q.action;
  if (q.entityType) filter.entityType = q.entityType;
  if (q.q) { const rx = op({ $regex: escapeRegex(q.q), $options: 'i' }); filter.$or = [{ summary: rx }, { actorEmail: rx }, { entityId: rx }]; }
  if (q.from || q.to) {
    const range: Record<string, Date> = {};
    if (q.from) range.$gte = zonedInstant(q.from, 0, tz);
    if (q.to) range.$lt = zonedInstant(addDays(q.to, 1), 0, tz);
    filter.createdAt = op(range);
  }
  const [docs, total] = await Promise.all([AuditLog.find(filter).sort({ createdAt: -1, _id: -1 }).skip((q.page - 1) * q.limit).limit(q.limit), AuditLog.countDocuments(filter)]);
  return pageOf(docs, total, q.page, q.limit);
}
