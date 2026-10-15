import { fromMinutes, daysBetween, isValidDateString, toMinutes, wallMinutes, weekdayOf, zonedParts } from './time.js';

export interface WeeklyHour { day: number; open: string; close: string; closed: boolean }
export interface Closure { date: string; reason?: string }
export interface PickupSlotConfig { slotLengthMinutes: number; leadTimeMinutes: number; daysAhead: number; capacityPerSlot: number }
export interface SlotRules { timezone: string; weeklyHours: WeeklyHour[]; closures: Closure[]; pickupSlots: PickupSlotConfig }
export interface Slot { date: string; start: string; end: string }

export type SlotRejection = 'INVALID_DATE' | 'CLOSED_DAY' | 'OUTSIDE_HOURS' | 'OFF_GRID' | 'TOO_SOON' | 'TOO_FAR' | 'AT_CAPACITY';
export type SlotCheck = { ok: true } | { ok: false; reason: SlotRejection };

/** Every candidate slot on `date` that satisfies hours, closures, lead time and daysAhead. Capacity is applied by the caller. */
export function generateSlots(rules: SlotRules, date: string, now: Date): Slot[] {
  if (!isValidDateString(date)) return [];
  const today = zonedParts(now, rules.timezone);
  const ahead = daysBetween(today.date, date);
  if (ahead < 0 || ahead > rules.pickupSlots.daysAhead) return [];
  if (rules.closures.some((c) => c.date === date)) return [];
  const hours = rules.weeklyHours.find((h) => h.day === weekdayOf(date));
  if (!hours || hours.closed) return [];
  const { slotLengthMinutes: len, leadTimeMinutes: lead } = rules.pickupSlots;
  const nowWall = wallMinutes(today.date, today.minutes);
  const out: Slot[] = [];
  for (let s = toMinutes(hours.open); s + len <= toMinutes(hours.close); s += len) {
    if (wallMinutes(date, s) - nowWall >= lead) out.push({ date, start: fromMinutes(s), end: fromMinutes(s + len) });
  }
  return out;
}

/** Rule check for one slot. `existingOrders` is the count of non-cancelled orders already in that slot. */
export function checkPickupSlot(rules: SlotRules, slot: Slot, now: Date, existingOrders: number): SlotCheck {
  if (!isValidDateString(slot.date)) return { ok: false, reason: 'INVALID_DATE' };
  const today = zonedParts(now, rules.timezone);
  const ahead = daysBetween(today.date, slot.date);
  if (ahead > rules.pickupSlots.daysAhead) return { ok: false, reason: 'TOO_FAR' };
  if (ahead < 0) return { ok: false, reason: 'TOO_SOON' };
  if (rules.closures.some((c) => c.date === slot.date)) return { ok: false, reason: 'CLOSED_DAY' };
  const hours = rules.weeklyHours.find((h) => h.day === weekdayOf(slot.date));
  if (!hours || hours.closed) return { ok: false, reason: 'CLOSED_DAY' };
  const start = toMinutes(slot.start);
  const end = toMinutes(slot.end);
  if (start < toMinutes(hours.open) || end > toMinutes(hours.close)) return { ok: false, reason: 'OUTSIDE_HOURS' };
  const len = rules.pickupSlots.slotLengthMinutes;
  if (end - start !== len || (start - toMinutes(hours.open)) % len !== 0) return { ok: false, reason: 'OFF_GRID' };
  if (wallMinutes(slot.date, start) - wallMinutes(today.date, today.minutes) < rules.pickupSlots.leadTimeMinutes) {
    return { ok: false, reason: 'TOO_SOON' };
  }
  if (existingOrders >= rules.pickupSlots.capacityPerSlot) return { ok: false, reason: 'AT_CAPACITY' };
  return { ok: true };
}
