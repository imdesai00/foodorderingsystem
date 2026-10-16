import { dayName, formatTime } from './format';

export interface HoursInput {
  weeklyHours: { day: number; open: string; close: string; closed: boolean }[];
  closures: { date: string; reason?: string }[];
  timezone: string;
  ordersOpen: boolean;
  locale?: string;
}

export type KitchenState = 'open' | 'later' | 'closed' | 'paused';
export interface KitchenStatus { state: KitchenState; text: string }

/** Wall-clock parts of `now` in the shop's own time zone (falls back to the browser's zone if the name is unknown). */
function shopClock(now: Date, timezone: string): { date: string; day: number; minutes: number } {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  } catch {
    parts = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  }
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { date: `${get('year')}-${get('month')}-${get('day')}`, day, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number) as [number, number]; return h * 60 + m; };
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/**
 * One line for the kitchen-status strip, computed from the owner's opening hours, closures and the "taking orders" switch.
 * Pure (takes `now`) so it is testable; the strip re-evaluates it every minute.
 */
export function kitchenStatus(s: HoursInput, now: Date = new Date()): KitchenStatus | null {
  if (!s.ordersOpen) return { state: 'paused', text: 'Not taking orders right now' };
  if (s.weeklyHours.every((h) => h.closed) || s.weeklyHours.length === 0) return null;
  const clock = shopClock(now, s.timezone);
  const closed = new Set(s.closures.map((c) => c.date));
  const hoursOn = (day: number) => s.weeklyHours.find((h) => h.day === day && !h.closed);
  const today = closed.has(clock.date) ? undefined : hoursOn(clock.day);
  if (today) {
    const open = toMin(today.open);
    const close = toMin(today.close);
    if (clock.minutes >= open && clock.minutes < close) return { state: 'open', text: `Kitchen open · until ${formatTime(today.close, s.locale)}` };
    if (clock.minutes < open) return { state: 'later', text: `Opens today at ${formatTime(today.open, s.locale)}` };
  }
  for (let i = 1; i <= 14; i++) {
    const date = addDays(clock.date, i);
    const day = (clock.day + i) % 7;
    const h = closed.has(date) ? undefined : hoursOn(day);
    if (h) return { state: 'closed', text: `Kitchen closed · opens ${i === 1 ? 'tomorrow' : dayName(day, s.locale, 'long')} at ${formatTime(h.open, s.locale)}` };
  }
  return { state: 'closed', text: 'Kitchen closed' };
}
