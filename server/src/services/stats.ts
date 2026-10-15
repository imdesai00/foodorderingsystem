import type { z } from 'zod';
import { addDays, daysBetween, zonedInstant, zonedParts, type dto, type req } from '@gl/shared';
import { CateringRequest, ContactMessage, Order, User } from '../models/index.js';
import type { SettingsDoc } from '../models/index.js';
import { op } from '../models/_shared.js';
import { orderAdminDto } from './dto.js';

type Stats = z.infer<typeof dto.StatsDto>;

/** Inclusive business-day window for the requested range, plus the equal-length window right before it. */
export function resolveRange(q: z.infer<typeof req.StatsQuery>, settings: SettingsDoc, now: Date) {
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


async function kpisFor(start: Date, end: Date) {
  const window = { createdAt: op({ $gte: start, $lt: end }) };
  const [agg, newCustomers] = await Promise.all([
    Order.aggregate<{ revenue: number; orders: number }>([{ $match: { ...window, status: { $ne: 'cancelled' } } }, { $group: { _id: null, revenue: { $sum: '$totalCents' }, orders: { $sum: 1 } } }]),
    User.countDocuments({ role: 'customer', ...window }),
  ]);
  const revenue = agg[0]?.revenue ?? 0;
  const orders = agg[0]?.orders ?? 0;
  return { revenue, orders, aov: orders ? Math.round(revenue / orders) : 0, newCustomers };
}

export async function computeStats(q: z.infer<typeof req.StatsQuery>, settings: SettingsDoc, now: Date): Promise<Stats> {
  const r = resolveRange(q, settings, now);
  const window = { createdAt: op({ $gte: r.start, $lt: r.end }) };
  const matchLive = { ...window, status: { $ne: 'cancelled' } };

  const [cur, prev, byDay, byStatus, split, top, pendingCatering, unreadContact, recent] = await Promise.all([
    kpisFor(r.start, r.end),
    kpisFor(r.prevStart, r.prevEnd),
    Order.aggregate<{ _id: string; revenue: number; orders: number }>([
      { $match: matchLive },
      { $group: { _id: { $dateToString: { date: '$createdAt', format: '%Y-%m-%d', timezone: r.tz } }, revenue: { $sum: '$totalCents' }, orders: { $sum: 1 } } },
    ]),
    Order.aggregate<{ _id: string; n: number }>([{ $match: window }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    Order.aggregate<{ _id: string; n: number; revenue: number }>([{ $match: matchLive }, { $group: { _id: '$fulfillment', n: { $sum: 1 }, revenue: { $sum: '$totalCents' } } }]),
    Order.aggregate<{ _id: unknown; name: string; quantity: number; revenue: number }>([
      { $match: matchLive }, { $unwind: '$items' },
      { $group: { _id: '$items.dishId', name: { $last: '$items.name' }, quantity: { $sum: '$items.quantity' }, revenue: { $sum: '$items.lineTotalCents' } } },
      { $sort: { quantity: -1, revenue: -1, _id: 1 } }, { $limit: 5 },
    ]),
    CateringRequest.countDocuments({ status: 'new' }),
    ContactMessage.countDocuments({ status: 'new' }),
    Order.find({}).sort({ createdAt: -1, _id: -1 }).limit(10),
  ]);

  const dayMap = new Map(byDay.map((d) => [d._id, d]));
  const revenueByDay = Array.from({ length: r.days }, (_, i) => {
    const date = addDays(r.from, i);
    return { date, revenueCents: dayMap.get(date)?.revenue ?? 0, orders: dayMap.get(date)?.orders ?? 0 };
  });
  const statusMap = new Map(byStatus.map((s) => [s._id, s.n]));
  const splitMap = new Map(split.map((s) => [s._id, s]));

  return {
    range: { from: r.start.toISOString(), to: r.end.toISOString(), previousFrom: r.prevStart.toISOString(), previousTo: r.prevEnd.toISOString(), timezone: r.tz },
    currency: settings.currency,
    kpis: {
      revenueCents: { value: cur.revenue, previous: prev.revenue }, orders: { value: cur.orders, previous: prev.orders },
      averageOrderValueCents: { value: cur.aov, previous: prev.aov }, newCustomers: { value: cur.newCustomers, previous: prev.newCustomers },
    },
    revenueByDay,
    ordersByStatus: (['pending', 'confirmed', 'ready', 'completed', 'cancelled'] as const).map((status) => ({ status, count: statusMap.get(status) ?? 0 })),
    fulfillmentSplit: (['pickup', 'delivery'] as const).map((fulfillment) => ({ fulfillment, count: splitMap.get(fulfillment)?.n ?? 0, revenueCents: splitMap.get(fulfillment)?.revenue ?? 0 })),
    topDishes: top.map((t) => ({ dishId: String(t._id), name: t.name, quantity: t.quantity, revenueCents: t.revenue })),
    pendingCatering, unreadContact, recentOrders: recent.map(orderAdminDto),
  };
}
