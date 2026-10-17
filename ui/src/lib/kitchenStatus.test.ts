import { describe, expect, it } from 'vitest';
import { kitchenStatus, type HoursInput } from './kitchenStatus';

const weekdays = [1, 2, 3, 4, 5].map((day) => ({ day, open: '11:00', close: '20:00', closed: false }));
const base: HoursInput = {
  weeklyHours: [...weekdays, { day: 6, open: '12:00', close: '16:00', closed: false }, { day: 0, open: '00:00', close: '00:00', closed: true }],
  closures: [], timezone: 'UTC', ordersOpen: true, locale: 'en-US',
};
// 2026-10-14 is a Wednesday
const at = (iso: string) => new Date(iso);

describe('kitchenStatus', () => {
  it('says the kitchen is open and when it closes', () => {
    expect(kitchenStatus(base, at('2026-10-14T13:05:00Z'))).toEqual({ state: 'open', text: 'Kitchen open · until 8:00 PM' });
  });
  it('says when it opens later today', () => {
    expect(kitchenStatus(base, at('2026-10-14T08:00:00Z'))).toEqual({ state: 'later', text: 'Opens today at 11:00 AM' });
  });
  it('after closing, points at the next opening (tomorrow)', () => {
    expect(kitchenStatus(base, at('2026-10-14T20:00:00Z'))).toEqual({ state: 'closed', text: 'Kitchen closed · opens tomorrow at 11:00 AM' });
  });
  it('skips closed weekdays and dated closures', () => {
    // Saturday 17th after hours -> Sunday closed -> Monday 19th is a dated closure -> Tuesday
    const s = { ...base, closures: [{ date: '2026-10-19' }] };
    expect(kitchenStatus(s, at('2026-10-17T18:00:00Z'))).toEqual({ state: 'closed', text: 'Kitchen closed · opens Tuesday at 11:00 AM' });
  });
  it('a dated closure today overrides the weekly hours', () => {
    expect(kitchenStatus({ ...base, closures: [{ date: '2026-10-14' }] }, at('2026-10-14T13:00:00Z'))?.state).toBe('closed');
  });
  it('uses the shop time zone, not the browser one', () => {
    // 02:00 UTC Thursday is 19:00 Wednesday in Los Angeles: still open
    expect(kitchenStatus({ ...base, timezone: 'America/Los_Angeles' }, at('2026-10-15T02:00:00Z'))?.state).toBe('open');
  });
  it('the "taking orders" switch wins over the hours', () => {
    expect(kitchenStatus({ ...base, ordersOpen: false }, at('2026-10-14T13:00:00Z'))).toEqual({ state: 'paused', text: 'Not taking orders right now' });
  });
  it('shows nothing when no opening hours are configured', () => {
    expect(kitchenStatus({ ...base, weeklyHours: [] })).toBeNull();
  });
});
