import { describe, expect, it } from 'vitest';
import {
  addClosures, bpsToPercent, copyHoursToAll, diffToPatch, expandRange, fromMinor, groupClosures, parsePostalCodes, percentToBps, removeClosureDates,
  toMinor, validateHours, validatePatch, type SettingsDoc, type WeeklyHour,
} from './logic';

const hours = (): WeeklyHour[] => [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '09:00', close: '17:00', closed: day === 0 }));
export const doc = (): SettingsDoc => ({
  businessName: 'Test Kitchen', logoMediaId: null, currency: 'USD', locale: 'en-US', timezone: 'America/New_York', phone: '+1 555 0100', email: 'hi@example.com', address: '1 Main St',
  socialLinks: [], weeklyHours: hours(), closures: [], deliveryZones: [{ name: 'Local', postalCodes: ['10001'], feeCents: 300, minOrderCents: 2000 }],
  pickupMinOrderCents: 0, taxRateBps: 825, taxDeliveryFee: false, pickupSlots: { slotLengthMinutes: 15, leadTimeMinutes: 60, daysAhead: 7, capacityPerSlot: 5 },
  ordersOpen: true, closedMessage: '', announcementBanner: { text: '', active: false, tone: 'info' }, seo: { defaultTitle: 'T', defaultDescription: 'D', ogImageMediaId: null },
});

describe('diffToPatch', () => {
  it('is empty when nothing changed', () => expect(diffToPatch(doc(), doc())).toEqual({}));
  it('includes only the changed top-level fields', () => {
    const cur = doc();
    cur.businessName = 'New name';
    cur.ordersOpen = false;
    expect(diffToPatch(doc(), cur)).toEqual({ businessName: 'New name', ordersOpen: false });
  });
  it('sends nested objects whole when any part changes', () => {
    const cur = doc();
    cur.pickupSlots = { ...cur.pickupSlots, capacityPerSlot: 9 };
    cur.seo = { ...cur.seo, defaultTitle: 'Changed' };
    expect(diffToPatch(doc(), cur)).toEqual({ pickupSlots: { slotLengthMinutes: 15, leadTimeMinutes: 60, daysAhead: 7, capacityPerSlot: 9 }, seo: { defaultTitle: 'Changed', defaultDescription: 'D', ogImageMediaId: null } });
  });
  it('detects a change inside arrays and reverting removes it', () => {
    const cur = doc();
    cur.deliveryZones[0]!.feeCents = 500;
    expect(Object.keys(diffToPatch(doc(), cur))).toEqual(['deliveryZones']);
    cur.deliveryZones[0]!.feeCents = 300;
    expect(diffToPatch(doc(), cur)).toEqual({});
  });
  it('produces patches the shared schema accepts, and rejects bad values', () => {
    const cur = doc();
    cur.taxRateBps = 1000;
    expect(validatePatch(diffToPatch(doc(), cur))).toEqual({});
    cur.email = 'not-an-email';
    cur.deliveryZones[0]!.postalCodes = [];
    const errs = validatePatch(diffToPatch(doc(), cur));
    expect(errs.email).toBeTruthy();
    expect(errs['deliveryZones.0.postalCodes']).toBeTruthy();
  });
});

describe('percent <-> bps', () => {
  it('converts both ways', () => {
    expect(percentToBps('8.25')).toBe(825);
    expect(percentToBps('8.25%')).toBe(825);
    expect(percentToBps('8,5')).toBe(850);
    expect(percentToBps('100')).toBe(10000);
    expect(percentToBps('0')).toBe(0);
    expect(bpsToPercent(825)).toBe('8.25');
    expect(bpsToPercent(800)).toBe('8');
    expect(bpsToPercent(5)).toBe('0.05');
  });
  it('rejects invalid input', () => {
    for (const bad of ['', 'abc', '8.255', '-1', '100.01', '1e2']) expect(percentToBps(bad)).toBeNaN();
  });
  it('round-trips every basis point', () => { for (let b = 0; b <= 10000; b += 7) expect(percentToBps(bpsToPercent(b))).toBe(b); });
});

describe('money text', () => {
  it('converts with the currency digits', () => {
    expect(toMinor('12.5', 2)).toBe(1250);
    expect(toMinor('1,200', 2)).toBe(120000);
    expect(toMinor('7', 0)).toBe(7);
    expect(toMinor('1.234', 3)).toBe(1234);
    expect(fromMinor(1250, 2)).toBe('12.50');
    expect(fromMinor(7, 0)).toBe('7');
  });
  it('rejects too many decimals or junk', () => { for (const [t, d] of [['1.234', 2], ['', 2], ['x', 2], ['1.5', 0]] as const) expect(toMinor(t, d)).toBeNaN(); });
});

describe('weekly hours', () => {
  it('copies one day to all days', () => {
    const h = hours();
    h[2] = { day: 2, open: '11:00', close: '20:30', closed: false };
    const out = copyHoursToAll(h, 2);
    expect(out).toHaveLength(7);
    expect(out.every((x) => x.open === '11:00' && x.close === '20:30' && !x.closed)).toBe(true);
    expect(out.map((x) => x.day)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
  it('validates open days only', () => {
    const h = hours();
    h[1] = { day: 1, open: '18:00', close: '09:00', closed: false };
    h[2] = { day: 2, open: '18:00', close: '09:00', closed: true };
    h[3] = { day: 3, open: '', close: '17:00', closed: false };
    const e = validateHours(h);
    expect(e['weeklyHours.1.close']).toMatch(/after/);
    expect(e['weeklyHours.2.close']).toBeUndefined();
    expect(e['weeklyHours.3.open']).toBeTruthy();
    expect(validateHours(hours())).toEqual({});
  });
});

describe('postal codes', () => {
  it('splits on commas/newlines, normalizes and dedupes', () => {
    expect(parsePostalCodes('10001, 10002\n10001;sw1a 1aa', ['10002'])).toEqual({ codes: ['10001', 'SW1A1AA'], rejected: [] });
  });
  it('rejects too short or too long entries and ignores blanks', () => {
    const r = parsePostalCodes('1,, 12345678901234567890123, 90210');
    expect(r.codes).toEqual(['90210']);
    expect(r.rejected).toEqual(['1', '12345678901234567890123']);
  });
});

describe('closures', () => {
  it('expands inclusive ranges and handles bad input', () => {
    expect(expandRange('2026-12-24', '2026-12-26')).toEqual(['2026-12-24', '2026-12-25', '2026-12-26']);
    expect(expandRange('2026-02-28', '2026-03-01')).toEqual(['2026-02-28', '2026-03-01']);
    expect(expandRange('2026-12-24')).toEqual(['2026-12-24']);
    expect(expandRange('2026-12-26', '2026-12-24')).toEqual([]);
    expect(expandRange('2026-02-30')).toEqual([]);
  });
  it('adds, merges, groups and removes', () => {
    let list = addClosures([], '2026-12-24', '2026-12-26', 'Holiday');
    list = addClosures(list, '2026-01-01', undefined, '');
    expect(list.map((c) => c.date)).toEqual(['2026-01-01', '2026-12-24', '2026-12-25', '2026-12-26']);
    expect(list[0]).toEqual({ date: '2026-01-01' });
    const groups = groupClosures(list);
    expect(groups.map((g) => [g.from, g.to, g.reason])).toEqual([['2026-01-01', '2026-01-01', ''], ['2026-12-24', '2026-12-26', 'Holiday']]);
    expect(removeClosureDates(list, groups[1]!.dates)).toEqual([{ date: '2026-01-01' }]);
  });
});
