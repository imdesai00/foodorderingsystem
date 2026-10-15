import { formatMoney } from '@gl/shared';

export const money = (cents: number, currency: string, locale?: string): string => formatMoney(cents, currency, locale);

export function formatDate(date: string | Date, locale?: string, opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }): string {
  const d = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T12:00:00`) : new Date(date);
  return new Intl.DateTimeFormat(locale, opts).format(d);
}

/** "12:00" -> "12:00 PM" in the user's locale. */
export function formatTime(hhmm: string, locale?: string): string {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(new Date(2000, 0, 1, h, m));
}

export const formatDateTime = (iso: string, locale?: string): string => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

export const DAY_NAMES = [0, 1, 2, 3, 4, 5, 6] as const;
export const dayName = (day: number, locale?: string, style: 'long' | 'short' = 'long'): string =>
  new Intl.DateTimeFormat(locale, { weekday: style }).format(new Date(2024, 0, 7 + day)); // Jan 7 2024 was a Sunday

export const cx = (...parts: (string | false | null | undefined)[]): string => parts.filter(Boolean).join(' ');
