import { describe, expect, it } from 'vitest';
import { applyBps, computeTotals, formatMoney, minorUnitDigits } from '../src/index.js';

describe('applyBps', () => {
  it('rounds half up', () => {
    expect(applyBps(1000, 825)).toBe(83); // 82.5 -> 83
    expect(applyBps(1001, 500)).toBe(50); // 50.05 -> 50
    expect(applyBps(10, 500)).toBe(1); // 0.5 -> 1
    expect(applyBps(9, 500)).toBe(0); // 0.45 -> 0
  });
  it('handles zero and bounds', () => {
    expect(applyBps(0, 825)).toBe(0);
    expect(applyBps(12345, 0)).toBe(0);
    expect(applyBps(12345, 10000)).toBe(12345);
  });
  it('rejects bad input', () => {
    expect(() => applyBps(-1, 100)).toThrow();
    expect(() => applyBps(1.5, 100)).toThrow();
    expect(() => applyBps(100, 10001)).toThrow();
    expect(() => applyBps(100, 1.5)).toThrow();
  });
});

describe('computeTotals', () => {
  it('rounds tax once on the whole order, not per line', () => {
    // three lines of 333 would give 3*round(333*.05=16.65)=51 per-line; once on 999 gives round(49.95)=50
    expect(computeTotals({ subtotalCents: 999, deliveryFeeCents: 0, taxRateBps: 500, taxAppliesToDeliveryFee: false }).taxCents).toBe(50);
  });
  it('includes the delivery fee in the base only when flagged', () => {
    const a = computeTotals({ subtotalCents: 2000, deliveryFeeCents: 500, taxRateBps: 1000, taxAppliesToDeliveryFee: false });
    const b = computeTotals({ subtotalCents: 2000, deliveryFeeCents: 500, taxRateBps: 1000, taxAppliesToDeliveryFee: true });
    expect(a).toEqual({ taxCents: 200, totalCents: 2700 });
    expect(b).toEqual({ taxCents: 250, totalCents: 2750 });
  });
});

describe('money formatting', () => {
  it('uses the currency minor unit (JPY has none)', () => {
    expect(minorUnitDigits('USD')).toBe(2);
    expect(minorUnitDigits('JPY')).toBe(0);
    expect(formatMoney(1250, 'USD')).toBe('$12.50');
    expect(formatMoney(1250, 'JPY', 'ja-JP')).toMatch(/1,?250/);
  });
});
