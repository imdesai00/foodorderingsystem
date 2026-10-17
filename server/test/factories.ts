import { randomUUID } from 'node:crypto';
import { computeTotals } from '@gl/shared';
import { db } from '../src/db/client.js';
import {
  businessHours, categories, media, menuItems, orderItems, orderStatusHistory, orders, settings, tags, users,
} from '../src/db/schema.js';

/** Row factories. Every one inserts through the real schema, so constraints are exercised exactly as in production. */
let n = 0;
const uniq = () => ++n;

export const newId = () => randomUUID();
type Over<T extends { $inferInsert: unknown }> = Partial<T['$inferInsert']>;

export async function createUser(o: Over<typeof users> = {}) {
  const [row] = await db.insert(users).values({ email: `user${uniq()}@example.test`, name: 'Test User', passwordHash: '$2a$04$abcdefghijklmnopqrstuuabcdefghijklmnopqrstuvwxyz01234', ...o }).returning();
  return row!;
}

export async function createCategory(o: Over<typeof categories> = {}) {
  const [row] = await db.insert(categories).values({ name: `Category ${uniq()}`, slug: `category-${n}`, ...o }).returning();
  return row!;
}

export async function createTag(o: Over<typeof tags> = {}) {
  const [row] = await db.insert(tags).values({ name: `Tag ${uniq()}`, slug: `tag-${n}`, kind: 'general', ...o }).returning();
  return row!;
}

export async function createMenuItem(o: Over<typeof menuItems> = {}) {
  const categoryId = o.categoryId ?? (await createCategory()).id;
  const [row] = await db.insert(menuItems).values({ slug: `dish-${uniq()}`, name: `Dish ${n}`, priceCents: 1250, ...o, categoryId }).returning();
  return row!;
}

export async function createMedia(o: Over<typeof media> = {}) {
  const uploadedBy = o.uploadedBy ?? (await createUser()).id;
  const [row] = await db.insert(media).values({ storageKey: `k-${uniq()}.webp`, url: `/uploads/k-${n}.webp`, mimeType: 'image/webp', sizeBytes: 1000, width: 800, height: 600, ...o, uploadedBy }).returning();
  return row!;
}

/** The singleton settings row plus its seven (closed) weekday rows, like the setup wizard creates. */
export async function createSettings(o: Over<typeof settings> = {}) {
  const [row] = await db.insert(settings).values({ businessName: 'Test Kitchen', currency: 'USD', timezone: 'America/New_York', ...o }).returning();
  await db.insert(businessHours).values([0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, openTime: '09:00', closeTime: '17:00', closed: true })));
  return row!;
}

export interface OrderLineInput { dishId: string; name: string; quantity: number; unitPriceCents: number }

/**
 * Inserts a pickup order (or whatever `o` overrides) with consistent money, its lines and its first history row.
 * `items` default to two lines of freshly created dishes, since order_items.dish_id is a real foreign key.
 */
export async function createOrder(o: Over<typeof orders> & { items?: OrderLineInput[]; createdAt?: Date } = {}) {
  const { items, ...rest } = o;
  const lines = items ?? [
    { dishId: (await createMenuItem()).id, name: 'Dal', quantity: 2, unitPriceCents: 900 },
    { dishId: (await createMenuItem()).id, name: 'Rice', quantity: 1, unitPriceCents: 333 },
  ];
  const subtotalCents = lines.reduce((s, l) => s + l.quantity * l.unitPriceCents, 0);
  const taxRateBps = rest.taxRateBps ?? 825;
  const deliveryFeeCents = rest.deliveryFeeCents ?? 0;
  const { taxCents, totalCents } = computeTotals({ subtotalCents, deliveryFeeCents, taxRateBps, taxDeliveryFee: rest.taxDeliveryFee ?? false });
  const status = rest.status ?? 'pending';
  const [order] = await db.insert(orders).values({
    orderNumber: `GL-${String(uniq()).padStart(6, '0')}`,
    customerName: 'Pat Guest', customerEmail: 'pat@example.test', customerPhone: '+15550100',
    fulfillment: 'pickup', pickupDate: '2026-07-02', pickupStart: '12:00', pickupEnd: '12:30',
    subtotalCents, deliveryFeeCents, taxCents, totalCents, taxRateBps, currency: 'USD', status,
    ...(status === 'cancelled' ? { cancelReason: 'test' } : {}),
    ...rest,
  }).returning();
  await db.insert(orderItems).values(lines.map((l, position) => ({ orderId: order!.id, position, dishId: l.dishId, name: l.name, quantity: l.quantity, unitPriceCents: l.unitPriceCents, lineTotalCents: l.quantity * l.unitPriceCents })));
  await db.insert(orderStatusHistory).values({ orderId: order!.id, status, at: order!.createdAt });
  return order!;
}
