import { and, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { addDays, checkPickupSlot, daysBetween, fromMinutes, generateSlots, toMinutes, weekdayOf, zonedParts, type Slot, type SlotRules, type dto } from '@gl/shared';
import { db, type DbOrTx } from '../db/client.js';
import { slotUsage } from '../db/schema.js';
import type { SettingsData } from '../db/types.js';
import { ApiError } from '../lib/ApiError.js';

export const rulesOf = (s: SettingsData): SlotRules => ({
  timezone: s.timezone,
  weeklyHours: s.weeklyHours.map((h) => ({ day: h.day, open: h.open, close: h.close, closed: h.closed })),
  closures: s.closures.map((c) => ({ date: c.date, reason: c.reason ?? undefined })),
  pickupSlots: { slotLengthMinutes: s.pickupSlots.slotLengthMinutes, leadTimeMinutes: s.pickupSlots.leadTimeMinutes, daysAhead: s.pickupSlots.daysAhead, capacityPerSlot: s.pickupSlots.capacityPerSlot },
});

export async function listSlots(s: SettingsData, date: string, now: Date): Promise<z.infer<typeof dto.SlotsDto>> {
  const rules = rulesOf(s);
  const candidates = generateSlots(rules, date, now);
  const usage = candidates.length ? await db.select({ start: slotUsage.start, count: slotUsage.count }).from(slotUsage).where(eq(slotUsage.date, date)) : [];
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

export const slotFor = (s: SettingsData, date: string, start: string): Slot => ({ date, start, end: fromMinutes(toMinutes(start) + s.pickupSlots.slotLengthMinutes) });

/**
 * Validates every slot rule and takes a place with one conditional upsert. Call it inside the order's transaction so a later
 * failure rolls the reservation back. `force` (admin walk-ins) skips the rules and the capacity limit but still counts.
 */
export async function reserve(tx: DbOrTx, s: SettingsData, slot: Slot, now: Date, force = false): Promise<void> {
  if (!force) {
    const check = checkPickupSlot(rulesOf(s), slot, now, 0);
    if (!check.ok) throw ApiError.of('ORDER_SLOT_UNAVAILABLE', 'That pickup time is not available', { reason: check.reason });
  }
  const capacity = force ? Number.MAX_SAFE_INTEGER : s.pickupSlots.capacityPerSlot;
  const taken = await tx.execute(sql`
    insert into slot_usage (date, start, count) values (${slot.date}, ${slot.start}, 1)
    on conflict (date, start) do update set count = slot_usage.count + 1 where slot_usage.count < ${capacity}::bigint
    returning count`);
  if (taken.rows.length === 0) throw ApiError.of('ORDER_SLOT_UNAVAILABLE', 'That pickup time is full', { reason: 'AT_CAPACITY' });
}

/** Gives a place back (order cancelled). Never goes below zero. */
export async function release(tx: DbOrTx, slot: { date: string; start: string }): Promise<void> {
  await tx.update(slotUsage).set({ count: sql`${slotUsage.count} - 1` }).where(and(eq(slotUsage.date, slot.date), eq(slotUsage.start, slot.start), sql`${slotUsage.count} > 0`));
}

/**
 * Rebuilds slot_usage counts from the non-cancelled pickup orders. Reservations now roll back with their order, so drift
 * should not happen; this is the safety net. Rows touched within `graceMs` are skipped (a live checkout holds their lock anyway).
 * One statement; returns how many rows it repaired.
 */
export async function reconcileSlotUsage(now: Date, graceMs = 120_000): Promise<number> {
  const cutoff = new Date(now.getTime() - graceMs);
  const r = await db.execute(sql`
    update slot_usage u set count = t.n
    from (
      select s.date, s.start, (select count(*)::int from orders o where o.fulfillment = 'pickup' and o.status <> 'cancelled' and o.pickup_date = s.date and o.pickup_start = s.start) as n
      from slot_usage s where s.updated_at < ${cutoff}
    ) t
    where u.date = t.date and u.start = t.start and u.updated_at < ${cutoff} and u.count <> t.n`);
  return r.rowCount ?? 0;
}

export const todayIn = (tz: string, now: Date): string => zonedParts(now, tz).date;
export { addDays };
