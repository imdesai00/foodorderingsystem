import { LIMITS } from './limits.js';

export const isMoneyInt = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

/** Minor-unit digits for a currency (USD 2, JPY 0, KWD 3), taken from Intl so zero-decimal currencies are correct. */
export function minorUnitDigits(currency: string, locale = 'en-US'): number {
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
}

export function formatMoney(cents: number, currency: string, locale = 'en-US'): string {
  const digits = minorUnitDigits(currency, locale);
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(cents / 10 ** digits);
}

/** Round-half-up of base * bps / 10000 using integer math only (no float drift). */
export function applyBps(baseCents: number, bps: number): number {
  if (!isMoneyInt(baseCents)) throw new RangeError('baseCents must be a non-negative safe integer');
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) throw new RangeError('bps must be an integer in 0..10000');
  return Math.floor((baseCents * bps + 5_000) / 10_000);
}

export interface TotalsInput {
  subtotalCents: number;
  deliveryFeeCents: number;
  taxRateBps: number;
  /** When true the delivery fee is part of the taxable base (tax is ALWAYS added on top of listed prices). */
  taxAppliesToDeliveryFee: boolean;
}

/** Tax is rounded exactly once per order, never per line. */
export function computeTotals(i: TotalsInput): { taxCents: number; totalCents: number } {
  const base = i.subtotalCents + (i.taxAppliesToDeliveryFee ? i.deliveryFeeCents : 0);
  const taxCents = applyBps(base, i.taxRateBps);
  return { taxCents, totalCents: i.subtotalCents + i.deliveryFeeCents + taxCents };
}

export const clampQuantity = (q: number): number => Math.min(LIMITS.maxLineQuantity, Math.max(1, Math.trunc(q)));
