import { Schema, model, type HydratedDocument } from 'mongoose';
import { BANNER_TONES, LIMITS, PATTERNS, SINGLETON_IDS, isValidCurrency, isValidDateString, isValidTimezone, normalizePostalCode, toMinutes } from '@gl/shared';
import { baseOptions, dateStringField, emailField, httpUrl, intField, moneyField, objectIdRef, timeField } from './_shared.js';
import { text } from '../lib/sanitize.js';
import type { SettingsAttrs } from './types.js';
export type { SettingsAttrs };

const weeklyHourSchema = new Schema(
  { day: intField({ required: true, min: 0, max: 6 }), open: timeField, close: timeField, closed: { type: Boolean, default: false } },
  { _id: false },
);
const closureSchema = new Schema({ date: dateStringField(), reason: { type: String, trim: true, maxlength: LIMITS.shortText, set: text(LIMITS.shortText) } }, { _id: false });
const zoneSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: LIMITS.name, set: text(LIMITS.name) },
    postalCodes: {
      type: [{ type: String, set: normalizePostalCode, maxlength: 20, minlength: 1 }],
      default: [],
      validate: { validator: (a: string[]) => a.length <= LIMITS.maxPostalCodesPerZone, message: 'too many postal codes' },
    },
    feeCents: moneyField(),
    minOrderCents: { ...moneyField(), default: 0 },
  },
  { _id: false },
);
const socialSchema = new Schema(
  {
    platform: { type: String, required: true, trim: true, maxlength: LIMITS.label, set: text(LIMITS.label) },
    url: { type: String, required: true, maxlength: LIMITS.url, validate: { validator: httpUrl, message: 'url must be http(s)' } },
  },
  { _id: false },
);

const settingsSchema = new Schema<SettingsAttrs>(
  {
    // Fixed _id enforces the singleton: a second document cannot exist.
    _id: { type: String, default: SINGLETON_IDS.settings, immutable: true, validate: { validator: (v: string) => v === SINGLETON_IDS.settings, message: 'Settings is a singleton' } },
    businessName: { type: String, required: true, trim: true, maxlength: LIMITS.name, set: text(LIMITS.name) },
    logoMediaId: objectIdRef('Media'),
    currency: { type: String, required: true, uppercase: true, match: PATTERNS.currency, validate: { validator: isValidCurrency, message: 'unknown ISO 4217 currency' } },
    locale: { type: String, required: true, default: 'en-US', trim: true, maxlength: 20 },
    timezone: { type: String, required: true, validate: { validator: isValidTimezone, message: 'unknown IANA timezone' } },
    phone: { type: String, default: '', trim: true, maxlength: LIMITS.phone },
    email: emailField(false),
    address: { type: String, default: '', trim: true, maxlength: LIMITS.shortText, set: text(LIMITS.shortText) },
    socialLinks: { type: [socialSchema], default: [], validate: { validator: (a: unknown[]) => a.length <= LIMITS.maxSocialLinks, message: 'too many social links' } },
    // Fresh installs start fully closed: nothing is open until the owner says so.
    weeklyHours: {
      type: [weeklyHourSchema],
      default: () => [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '09:00', close: '17:00', closed: true })),
    },
    closures: { type: [closureSchema], default: [], validate: { validator: (a: unknown[]) => a.length <= LIMITS.maxClosures, message: 'too many closures' } },
    deliveryZones: { type: [zoneSchema], default: [], validate: { validator: (a: unknown[]) => a.length <= LIMITS.maxDeliveryZones, message: 'too many zones' } },
    pickupMinOrderCents: { ...moneyField(), default: 0 },
    taxRateBps: { ...intField({ min: 0, max: 10000 }), default: 0, required: true },
    // Spec name kept. Meaning: the delivery fee is part of the taxable base. Tax is always added on top of listed prices.
    taxIncludesDeliveryFee: { type: Boolean, default: false },
    pickupSlots: {
      slotLengthMinutes: { ...intField({ min: 5, max: 240 }), default: 30, required: true },
      leadTimeMinutes: { ...intField({ min: 0, max: 7 * 24 * 60 }), default: 60, required: true },
      daysAhead: { ...intField({ min: 0, max: 90 }), default: 7, required: true },
      capacityPerSlot: { ...intField({ min: 1, max: 1000 }), default: 3, required: true },
    },
    ordersOpen: { type: Boolean, default: false },
    closedMessage: { type: String, default: '', trim: true, maxlength: LIMITS.description, set: text(LIMITS.description) },
    announcementBanner: {
      text: { type: String, default: '', trim: true, maxlength: LIMITS.shortText, set: text(LIMITS.shortText) },
      active: { type: Boolean, default: false },
      tone: { type: String, enum: [...BANNER_TONES], default: 'info' },
    },
    seo: {
      defaultTitle: { type: String, default: '', trim: true, maxlength: 70, set: text(70) },
      defaultDescription: { type: String, default: '', trim: true, maxlength: 320, set: text(320) },
      ogImageMediaId: objectIdRef('Media'),
    },
  },
  baseOptions({ minimize: false }),
);

export type SettingsDoc = HydratedDocument<SettingsAttrs>;

settingsSchema.pre('validate', function (this: SettingsDoc) {
  const days = this.weeklyHours.map((h) => h.day);
  if (this.weeklyHours.length !== 7 || new Set(days).size !== 7) this.invalidate('weeklyHours', 'weeklyHours must contain exactly one entry for each day 0-6');
  for (const [i, h] of this.weeklyHours.entries()) {
    if (!h.closed && toMinutes(h.close) <= toMinutes(h.open)) this.invalidate(`weeklyHours.${i}.close`, 'close must be after open (overnight hours are not supported)');
  }
  const dates = this.closures.map((c) => c.date);
  if (new Set(dates).size !== dates.length) this.invalidate('closures', 'closure dates must be unique');
  if (dates.some((d) => !isValidDateString(d))) this.invalidate('closures', 'invalid closure date');

  const names = this.deliveryZones.map((z) => z.name.toLowerCase());
  if (new Set(names).size !== names.length) this.invalidate('deliveryZones', 'delivery zone names must be unique');
  const seen = new Set<string>();
  for (const z of this.deliveryZones) {
    if (z.postalCodes.length === 0) this.invalidate('deliveryZones', `zone "${z.name}" needs at least one postal code`);
    for (const pc of z.postalCodes) {
      if (seen.has(pc)) this.invalidate('deliveryZones', `postal code ${pc} appears in more than one zone`);
      seen.add(pc);
    }
  }
});

export const Settings = model('Settings', settingsSchema);
export const getSettings = () => Settings.findById(SINGLETON_IDS.settings);
