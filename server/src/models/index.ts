export { User } from './User.js';
export { Category } from './Category.js';
export { Tag } from './Tag.js';
export { Media } from './Media.js';
export { MenuItem } from './MenuItem.js';
export { Counter, nextOrderNumber, nextSequence, formatOrderNumber } from './Counter.js';
export { Order } from './Order.js';
export { IdempotencyLock } from './IdempotencyLock.js';
export { SlotUsage, reserveSlot, releaseSlot, slotCount } from './SlotUsage.js';
export { CateringRequest, ContactMessage } from './Inquiries.js';
export { Settings, getSettings } from './Settings.js';
export { HomeContent, getHomeContent } from './HomeContent.js';
export { Testimonial, Faq, ServiceOffering } from './Content.js';
export { AuditLog } from './AuditLog.js';
export type { UserDoc } from './User.js';
export type { MenuItemDoc } from './MenuItem.js';
export type { OrderDoc } from './Order.js';
export type { SettingsDoc } from './Settings.js';

import mongoose from 'mongoose';
// Reject query-object operator injection globally (spec: Express 5 safe sanitisation).
mongoose.set('sanitizeFilter', true);

/** Builds every declared index. Called by tests and by the deployment migration step; autoIndex should be off in production. */
export async function syncAllIndexes(): Promise<void> {
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
}

/** Creates missing indexes without dropping anything. Safe to run at every startup. */
export async function ensureIndexes(): Promise<void> {
  await Promise.all(Object.values(mongoose.models).map((m) => m.createIndexes()));
}
