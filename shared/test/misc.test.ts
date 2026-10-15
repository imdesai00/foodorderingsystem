import { describe, expect, it } from 'vitest';
import { addDays, zonedInstant, canTransition, findDeliveryZone, hasRole, isValidCurrency, isValidDateString, isValidTimezone, normalizePostalCode, ORDER_STATUSES, zonedParts } from '../src/index.js';

describe('order transitions', () => {
  it('allows only the forward chain plus cancel from non-terminal states', () => {
    expect(canTransition('pending', 'confirmed')).toBe(true);
    expect(canTransition('pending', 'ready')).toBe(false);
    expect(canTransition('ready', 'cancelled')).toBe(true);
    for (const s of ORDER_STATUSES) {
      expect(canTransition('completed', s)).toBe(false);
      expect(canTransition('cancelled', s)).toBe(false);
    }
  });
});

describe('roles', () => {
  it('ranks customer < staff < admin', () => {
    expect(hasRole('staff', 'staff')).toBe(true);
    expect(hasRole('customer', 'staff')).toBe(false);
    expect(hasRole('admin', 'staff')).toBe(true);
  });
});

describe('delivery zones', () => {
  const zones = [
    { name: 'Near', postalCodes: ['10001', 'SW1A1AA'], feeCents: 300, minOrderCents: 2000 },
    { name: 'Far', postalCodes: ['10002'], feeCents: 700, minOrderCents: 3500 },
  ];
  it('normalizes and matches', () => {
    expect(normalizePostalCode(' sw1a 1aa ')).toBe('SW1A1AA');
    expect(findDeliveryZone(zones, 'sw1a 1aa')?.name).toBe('Near');
    expect(findDeliveryZone(zones, '10002')?.feeCents).toBe(700);
    expect(findDeliveryZone(zones, '99999')).toBeUndefined();
    expect(findDeliveryZone(zones, '   ')).toBeUndefined();
  });
});

describe('validators', () => {
  it('validates timezone, currency, date', () => {
    expect(isValidTimezone('Asia/Kolkata')).toBe(true);
    expect(isValidTimezone('Mars/Base')).toBe(false);
    expect(isValidCurrency('INR')).toBe(true);
    expect(isValidCurrency('ZZZ')).toBe(false);
    expect(isValidDateString('2028-02-29')).toBe(true);
    expect(isValidDateString('2027-02-29')).toBe(false);
  });
  it('zonedParts crosses the date line correctly', () => {
    expect(zonedParts(new Date('2026-07-01T23:30:00Z'), 'Asia/Kolkata')).toMatchObject({ date: '2026-07-02', minutes: 5 * 60 });
  });
});

describe('zonedInstant / addDays', () => {
  it('maps business-local midnight to the right UTC instant', () => {
    expect(zonedInstant('2026-07-01', 0, 'America/New_York').toISOString()).toBe('2026-07-01T04:00:00.000Z'); // EDT
    expect(zonedInstant('2026-01-01', 0, 'America/New_York').toISOString()).toBe('2026-01-01T05:00:00.000Z'); // EST
    expect(zonedInstant('2026-07-01', 0, 'Asia/Kolkata').toISOString()).toBe('2026-06-30T18:30:00.000Z');
    expect(zonedInstant('2026-07-01', 0, 'UTC').toISOString()).toBe('2026-07-01T00:00:00.000Z');
  });
  it('handles DST transition days (day is 23h / 25h long)', () => {
    const start = zonedInstant('2026-03-08', 0, 'America/New_York');
    const next = zonedInstant('2026-03-09', 0, 'America/New_York');
    expect((next.getTime() - start.getTime()) / 3_600_000).toBe(23);
    const fs = zonedInstant('2026-11-01', 0, 'America/New_York');
    const fn = zonedInstant('2026-11-02', 0, 'America/New_York');
    expect((fn.getTime() - fs.getTime()) / 3_600_000).toBe(25);
  });
  it('round-trips through zonedParts', () => {
    const t = zonedInstant('2026-07-04', 13 * 60 + 30, 'Australia/Sydney');
    expect(zonedParts(t, 'Australia/Sydney')).toMatchObject({ date: '2026-07-04', minutes: 13 * 60 + 30 });
  });
  it('addDays crosses month and year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});
