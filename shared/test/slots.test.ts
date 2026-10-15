import { describe, expect, it } from 'vitest';
import { checkPickupSlot, generateSlots, type SlotRules } from '../src/index.js';

const week = (over: Partial<Record<number, { open: string; close: string; closed: boolean }>> = {}) =>
  [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '10:00', close: '14:00', closed: false, ...over[day] }));

const rules = (o: Partial<SlotRules> = {}): SlotRules => ({
  timezone: 'America/New_York',
  weeklyHours: week({ 0: { open: '10:00', close: '14:00', closed: true } }),
  closures: [{ date: '2026-07-07' }],
  pickupSlots: { slotLengthMinutes: 30, leadTimeMinutes: 60, daysAhead: 7, capacityPerSlot: 2 },
  ...o,
});
// 2026-07-01 is a Wednesday. 12:00 UTC = 08:00 New York (EDT, UTC-4).
const now = new Date('2026-07-01T12:00:00Z');

describe('generateSlots', () => {
  it('builds a grid inside opening hours', () => {
    const s = generateSlots(rules(), '2026-07-02', now);
    expect(s).toHaveLength(8);
    expect(s[0]).toEqual({ date: '2026-07-02', start: '10:00', end: '10:30' });
    expect(s.at(-1)).toEqual({ date: '2026-07-02', start: '13:30', end: '14:00' });
  });
  it('applies lead time in the business timezone (now 10:30 local + 60 min => first slot 11:30)', () => {
    const early = generateSlots(rules(), '2026-07-01', new Date('2026-07-01T14:30:00Z')); // 10:30 local
    expect(early[0]?.start).toBe('11:30');
  });
  it('returns nothing on closure dates, closed weekdays, past days and beyond daysAhead', () => {
    expect(generateSlots(rules(), '2026-07-07', now)).toEqual([]);
    expect(generateSlots(rules(), '2026-07-05', now)).toEqual([]); // Sunday
    expect(generateSlots(rules(), '2026-06-30', now)).toEqual([]);
    expect(generateSlots(rules(), '2026-07-09', now)).toEqual([]);
    expect(generateSlots(rules(), 'nope', now)).toEqual([]);
  });
});

describe('checkPickupSlot', () => {
  const ok = { date: '2026-07-02', start: '12:00', end: '12:30' };
  it('accepts a valid slot', () => expect(checkPickupSlot(rules(), ok, now, 0)).toEqual({ ok: true }));
  it('rejects a slot inside the lead time window (now 09:30 local, slot 10:00)', () => {
    const later = new Date('2026-07-01T13:30:00Z');
    const slot = { date: '2026-07-01', start: '10:00', end: '10:30' };
    expect(checkPickupSlot(rules(), slot, later, 0)).toEqual({ ok: false, reason: 'TOO_SOON' });
    expect(checkPickupSlot(rules(), { date: '2026-07-01', start: '10:30', end: '11:00' }, later, 0)).toEqual({ ok: true });
  });
  it('rejects at capacity (non-cancelled count supplied by caller)', () => {
    expect(checkPickupSlot(rules(), ok, now, 1).ok).toBe(true);
    expect(checkPickupSlot(rules(), ok, now, 2)).toEqual({ ok: false, reason: 'AT_CAPACITY' });
  });
  it.each([
    [{ date: '2026-07-07', start: '12:00', end: '12:30' }, 'CLOSED_DAY'],
    [{ date: '2026-07-05', start: '12:00', end: '12:30' }, 'CLOSED_DAY'],
    [{ date: '2026-07-02', start: '09:30', end: '10:00' }, 'OUTSIDE_HOURS'],
    [{ date: '2026-07-02', start: '13:45', end: '14:15' }, 'OUTSIDE_HOURS'],
    [{ date: '2026-07-02', start: '12:10', end: '12:40' }, 'OFF_GRID'],
    [{ date: '2026-07-02', start: '12:00', end: '13:00' }, 'OFF_GRID'],
    [{ date: '2026-07-01', start: '08:30', end: '09:00' }, 'OUTSIDE_HOURS'],
    [{ date: '2026-06-30', start: '12:00', end: '12:30' }, 'TOO_SOON'],
    [{ date: '2026-07-09', start: '12:00', end: '12:30' }, 'TOO_FAR'],
    [{ date: '2026-02-30', start: '12:00', end: '12:30' }, 'INVALID_DATE'],
  ])('rejects %j as %s', (slot, reason) => {
    const r = checkPickupSlot(rules(), slot as never, now, 0);
    expect(r).toEqual({ ok: false, reason });
  });
});
