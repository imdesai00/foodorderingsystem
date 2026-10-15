import { Types } from 'mongoose';
import { computeTotals } from '@gl/shared';
import { Category, MenuItem, Order, Tag, User, Settings, Media } from '../src/models/index.js';

let n = 0;
const uniq = () => ++n;

export const oid = () => new Types.ObjectId();

export const userAttrs = (o: Record<string, unknown> = {}) => ({
  email: `user${uniq()}@example.test`,
  name: 'Test User',
  passwordHash: '$2a$12$abcdefghijklmnopqrstuuabcdefghijklmnopqrstuvwxyz01234',
  ...o,
});
export const createUser = (o: Record<string, unknown> = {}) => User.create(userAttrs(o));

export const createCategory = (o: Record<string, unknown> = {}) => Category.create({ name: `Category ${uniq()}`, slug: `category-${n}`, ...o });
export const createTag = (o: Record<string, unknown> = {}) => Tag.create({ name: `Tag ${uniq()}`, slug: `tag-${n}`, kind: 'general', ...o });

export async function menuItemAttrs(o: Record<string, unknown> = {}) {
  const categoryId = (o.categoryId as Types.ObjectId | undefined) ?? (await createCategory())._id;
  return { slug: `dish-${uniq()}`, name: `Dish ${n}`, priceCents: 1250, categoryId, ...o };
}
export const createMenuItem = async (o: Record<string, unknown> = {}) => MenuItem.create(await menuItemAttrs(o));

export const mediaAttrs = (o: Record<string, unknown> = {}) => ({
  storageKey: `k-${uniq()}.webp`, url: `/uploads/k-${n}.webp`, mimeType: 'image/webp', sizeBytes: 1000, width: 800, height: 600, uploadedBy: oid(), ...o,
});
export const createMedia = (o: Record<string, unknown> = {}) => Media.create(mediaAttrs(o));

export const settingsAttrs = (o: Record<string, unknown> = {}) => ({
  businessName: 'Test Kitchen', currency: 'USD', timezone: 'America/New_York', ...o,
});
export const createSettings = (o: Record<string, unknown> = {}) => Settings.create(settingsAttrs(o));

/** Builds a pickup order whose money fields satisfy every invariant. */
export function orderAttrs(o: Record<string, unknown> = {}) {
  const items = [
    { dishId: oid(), name: 'Dal', quantity: 2, unitPriceCents: 900, lineTotalCents: 1800 },
    { dishId: oid(), name: 'Rice', quantity: 1, unitPriceCents: 333, lineTotalCents: 333 },
  ];
  const subtotalCents = 2133;
  const taxRateBps = 825;
  const { taxCents, totalCents } = computeTotals({ subtotalCents, deliveryFeeCents: 0, taxRateBps, taxAppliesToDeliveryFee: false });
  return {
    orderNumber: `GL-${String(uniq()).padStart(6, '0')}`,
    customerName: 'Pat Guest', customerEmail: 'Pat@Example.test', customerPhone: '+15550100',
    fulfillment: 'pickup', pickupSlot: { date: '2026-07-02', start: '12:00', end: '12:30' },
    items, subtotalCents, deliveryFeeCents: 0, taxRateBps, taxAppliesToDeliveryFee: false, taxCents, totalCents,
    currency: 'usd', ...o,
  };
}
export const buildOrder = (o: Record<string, unknown> = {}) => new Order(orderAttrs(o));
export const createOrder = (o: Record<string, unknown> = {}) => Order.create(orderAttrs(o));
