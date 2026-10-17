/**
 * Composed shapes shared between domains. Table row types come straight from the schema (`typeof users.$inferSelect`);
 * these are the few "aggregate" shapes several services need, so they are defined once, here.
 */
import type { BannerTone } from '@gl/shared';
import type { users, settings } from './schema.js';

export type UserRow = typeof users.$inferSelect;
/** The signed-in user attached to `req.user` and passed to handlers as `user`. Secrets and token hashes are never loaded into it. */
export type AuthUser = Omit<UserRow, 'passwordHash' | 'emailVerificationTokenHash' | 'passwordResetTokenHash'>;

export type SettingsRow = typeof settings.$inferSelect;

/**
 * Settings as the business logic uses them: the singleton row plus its child tables, in the same nested shape the old
 * document had (so pricing, slots, emails and the assistant keep reading `settings.pickupSlots.capacityPerSlot` etc.).
 * Built by `getSettings()` / `requireSettings()` in services/settings.ts.
 */
export interface SettingsData {
  id: number;
  businessName: string;
  logoMediaId: string | null;
  currency: string;
  locale: string;
  timezone: string;
  phone: string;
  email: string;
  address: string;
  socialLinks: { platform: string; url: string }[];
  /** Always exactly seven entries, day 0 (Sunday) to 6. */
  weeklyHours: { day: number; open: string; close: string; closed: boolean }[];
  closures: { date: string; reason?: string }[];
  deliveryZones: { id: string; name: string; postalCodes: string[]; feeCents: number; minOrderCents: number }[];
  pickupMinOrderCents: number;
  taxRateBps: number;
  taxDeliveryFee: boolean;
  pickupSlots: { slotLengthMinutes: number; leadTimeMinutes: number; daysAhead: number; capacityPerSlot: number };
  ordersOpen: boolean;
  closedMessage: string;
  announcementBanner: { text: string; active: boolean; tone: BannerTone };
  seo: { defaultTitle: string; defaultDescription: string; ogImageMediaId: string | null };
  createdAt: Date;
  updatedAt: Date;
}
