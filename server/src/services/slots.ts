import { addDays, checkPickupSlot, daysBetween, fromMinutes, generateSlots, toMinutes, weekdayOf, zonedParts, type Slot, type SlotRules, type dto } from '@gl/shared';
import type { z } from 'zod';
import { Order, SlotUsage, releaseSlot, reserveSlot } from '../models/index.js';
import type { SettingsDoc } from '../models/index.js';
import { op } from '../models/_shared.js';
import { ApiError } from '../lib/ApiError.js';

export const rulesOf = (s: SettingsDoc): SlotRules => ({
  timezone: s.timezone,
  weeklyHours: s.weeklyHours.map((h) => ({ day: h.day, open: h.open, close: h.close, closed: h.closed })),
  closures: s.closures.map((c) => ({ date: c.date, reason: c.reason ?? undefined })),
  pickupSlots: { slotLengthMinutes: s.pickupSlots.slotLengthMinutes, leadTimeMinutes: s.pickupSlots.leadTimeMinutes, daysAhead: s.pickupSlots.daysAhead, capacityPerSlot: s.pickupSlots.capacityPerSlot },
});

export async function listSlots(s: SettingsDoc, date: string, now: Date): Promise<z.infer<typeof dto.SlotsDto>> {
  const rules = rulesOf(s);
  const candidates = generateSlots(rules, date, now);
  const usage = candidates.length ? await SlotUsage.find({ date }) : [];
  const used = new Map(usage.map((u) => [u.start, u.count]));
  const slots = candidates.map((c) => ({ ...c, remaining: Math.max(0, s.pickupSlots.capacityPerSlot - (used.get(c.start) ?? 0)) }));

  let closedReason: z.infer<typeof dto.SlotsDto>['closedReason'] = null;
  if (!s.ordersOpen) closedReason = 'ORDERS_CLOSED';
  else if (slots.length === 0) {
    const ahead = daysBetween(zonedParts(now, s.timezone).date, date);
    if (ahead < 0 || ahead > s.pickupSlots.daysAhead) closedReason = 'OUT_OF_RANGE';
    else {
      const h = rules.weeklyHours.find((x) => x.day === weekdayOf(date));
      if (!h || h.closed || rules.closures.some((c) => c.date === date)) closedReason = 'CLOSED_DAY';
    }
  }
  return { date, slots, closedReason };
}

export const slotFor = (s: SettingsDoc, date: string, start: string): Slot => ({ date, start, end: fromMinutes(toMinutes(start) + s.pickupSlots.slotLengthMinutes) });

/** Validates every slot rule and atomically takes a place. `force` (admin walk-ins) skips rules and capacity but still counts. */
export async function reserve(s: SettingsDoc, slot: Slot, now: Date, force = false): Promise<void> {
  if (!force) {
    const check = checkPickupSlot(rulesOf(s), slot, now, 0);
    if (!check.ok) throw ApiError.of('ORDER_SLOT_UNAVAILABLE', 'That pickup time is not available', { reason: check.reason });
  }
  const ok = await reserveSlot(slot.date, slot.start, force ? Number.MAX_SAFE_INTEGER : s.pickupSlots.capacityPerSlot);
  if (!ok) throw ApiError.of('ORDER_SLOT_UNAVAILABLE', 'That pickup time is full', { reason: 'AT_CAPACITY' });
}
export const release = (slot: { date: string; start: string }): Promise<void> => releaseSlot(slot.date, slot.start);

/**
 * Repairs leaked reservations (process died between reserve and insert) by recomputing counts from non-cancelled orders.
 * Only slots idle for `graceMs` are touched and counts only ever move toward the truth, so a live checkout is never disturbed.
 */
export async function reconcileSlotUsage(now: Date, graceMs = 120_000): Promise<number> {
  const truth = await Order.aggregate<{ _id: { date: string; start: string }; n: number }>([
    { $match: { fulfillment: 'pickup', status: { $ne: 'cancelled' } } },
    { $group: { _id: { date: '$pickupSlot.date', start: '$pickupSlot.start' }, n: { $sum: 1 } } },
  ]);
  const actual = new Map(truth.map((t) => [`${t._id.date}|${t._id.start}`, t.n]));
  const cutoff = new Date(now.getTime() - graceMs);
  let fixed = 0;
  for (const row of await SlotUsage.find({ updatedAt: op({ $lt: cutoff }) })) {
    const want = actual.get(`${row.date}|${row.start}`) ?? 0;
    if (row.count !== want) {
      const r = await SlotUsage.updateOne({ _id: row._id, count: row.count, updatedAt: op({ $lt: cutoff }) }, { $set: { count: want } });
      fixed += r.modifiedCount;
    }
  }
  return fixed;
}

export const todayIn = (tz: string, now: Date): string => zonedParts(now, tz).date;
export { addDays };
