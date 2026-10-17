import { and, count, desc, eq, gte, lt, ne, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { addDays, daysBetween, zonedInstant, zonedParts, ORDER_STATUSES, type dto, type req } from '@gl/shared';
import { db } from '../db/client.js';
import { cateringRequests, contactMessages, orderItems, orders, users } from '../db/schema.js';
import type { SettingsData } from '../db/types.js';
import { orderAdminDto } from './dto/orders.js';
import { withRelations } from './orders.js';

type Stats = z.infer<typeof dto.StatsDto>;

/** Inclusive business-day window for the requested range, plus the equal-length window right before it. */
export function resolveRange(q: z.infer<typeof req.StatsQuery>, settings: Pick<SettingsData, 'timezone'>, now: Date) {
  const tz = settings.timezone;
  const today = zonedParts(now, tz).date;
  let from = today;
  let to = today;
  if (q.range === '7d') from = addDays(today, -6);
  else if (q.range === '30d') from = addDays(today, -29);
  else if (q.range === 'custom') { from = q.from!; to = q.to!; }
  const days = daysBetween(from, to) + 1;
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(prevTo, -(days - 1));
  const at = (d: string) => zonedInstant(d, 0, tz);
  return { tz, from, to, days, start: at(from), end: at(addDays(to, 1)), prevStart: at(prevFrom), prevEnd: at(from) };
}

const inWindow = (start: Date, end: Date) => and(gte(orders.createdAt, start), lt(orders.createdAt, end));
const revenue = sql<number>`coalesce(sum(${orders.totalCents}), 0)::bigint`;
const n = sql<number>`count(*)::int`;

async function kpisFor(start: Date, end: Date) {
  const [[agg], [cust]] = await Promise.all([
    db.select({ revenue, orders: n }).from(orders).where(and(inWindow(start, end), ne(orders.status, 'cancelled'))),
    db.select({ n: count() }).from(users).where(and(eq(users.role, 'customer'), gte(users.createdAt, start), lt(users.createdAt, end))),
  ]);
  const rev = agg!.revenue;
  return { revenue: rev, orders: agg!.orders, aov: agg!.orders ? Math.round(rev / agg!.orders) : 0, newCustomers: cust!.n };
}

export async function computeStats(q: z.infer<typeof req.StatsQuery>, settings: SettingsData, now: Date): Promise<Stats> {
  const r = resolveRange(q, settings, now);
  const window = inWindow(r.start, r.end);
  const live = and(window, ne(orders.status, 'cancelled'));
  // Business-timezone calendar day of each order. GROUP BY 1 (ordinal) because the tz is a bind parameter and repeating it would not match.
  const day = sql<string>`((${orders.createdAt} at time zone ${r.tz})::date)::text`;
  const topQuantity = sql<number>`sum(${orderItems.quantity})::int`;
  const topRevenue = sql<number>`sum(${orderItems.lineTotalCents})::bigint`;

  const [cur, prev, byDay, byStatus, split, top, [pendingCatering], [unreadContact], recent] = await Promise.all([
    kpisFor(r.start, r.end),
    kpisFor(r.prevStart, r.prevEnd),
    db.select({ day, revenue, orders: n }).from(orders).where(live).groupBy(sql`1`),
    db.select({ status: orders.status, n }).from(orders).where(window).groupBy(orders.status),
    db.select({ fulfillment: orders.fulfillment, n, revenue }).from(orders).where(live).groupBy(orders.fulfillment),
    db.select({ dishId: orderItems.dishId, name: sql<string>`(array_agg(${orderItems.name} order by ${orders.createdAt} desc, ${orders.id} desc))[1]`, quantity: topQuantity, revenue: topRevenue })
      .from(orderItems).innerJoin(orders, eq(orders.id, orderItems.orderId)).where(live).groupBy(orderItems.dishId)
      .orderBy(desc(topQuantity), desc(topRevenue), orderItems.dishId).limit(5),
    db.select({ n: count() }).from(cateringRequests).where(eq(cateringRequests.status, 'new')),
    db.select({ n: count() }).from(contactMessages).where(eq(contactMessages.status, 'new')),
    db.select().from(orders).orderBy(desc(orders.createdAt), desc(orders.id)).limit(10),
  ]);

  const dayMap = new Map(byDay.map((d) => [d.day, d]));
  const revenueByDay = Array.from({ length: r.days }, (_, i) => {
    const date = addDays(r.from, i);
    return { date, revenueCents: dayMap.get(date)?.revenue ?? 0, orders: dayMap.get(date)?.orders ?? 0 };
  });
  const statusMap = new Map(byStatus.map((s) => [s.status, s.n]));
  const splitMap = new Map(split.map((s) => [s.fulfillment, s]));

  return {
    range: { from: r.start.toISOString(), to: r.end.toISOString(), previousFrom: r.prevStart.toISOString(), previousTo: r.prevEnd.toISOString(), timezone: r.tz },
    currency: settings.currency,
    kpis: {
      revenueCents: { value: cur.revenue, previous: prev.revenue }, orders: { value: cur.orders, previous: prev.orders },
      averageOrderValueCents: { value: cur.aov, previous: prev.aov }, newCustomers: { value: cur.newCustomers, previous: prev.newCustomers },
    },
    revenueByDay,
    ordersByStatus: ORDER_STATUSES.map((status) => ({ status, count: statusMap.get(status) ?? 0 })),
    fulfillmentSplit: (['pickup', 'delivery'] as const).map((fulfillment) => ({ fulfillment, count: splitMap.get(fulfillment)?.n ?? 0, revenueCents: splitMap.get(fulfillment)?.revenue ?? 0 })),
    topDishes: top.map((t) => ({ dishId: t.dishId, name: t.name, quantity: t.quantity, revenueCents: t.revenue })),
    pendingCatering: pendingCatering!.n, unreadContact: unreadContact!.n, recentOrders: (await withRelations(db, recent)).map(orderAdminDto),
  };
}
