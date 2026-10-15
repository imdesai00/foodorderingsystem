import { ORDER_STATUSES } from '@gl/shared';
import type { Dto } from '@/lib/types';

export type Stats = Dto<'StatsDto'>;
export type Onboarding = Dto<'OnboardingDto'>;

/** Pending orders older than this are surfaced in "Needs attention". */
export const PENDING_WAIT_MINUTES = 15;

export interface Change {
  direction: 'up' | 'down' | 'flat' | 'new';
  /** Absolute percentage (always >= 0). null when there is no previous value to compare with. */
  percent: number | null;
}

/** Percent change vs the previous period. previous = 0 has no ratio: "new" when value > 0, otherwise flat. */
export function changeOf(value: number, previous: number): Change {
  if (!Number.isFinite(value) || !Number.isFinite(previous)) return { direction: 'flat', percent: null };
  if (previous === 0) return value > 0 ? { direction: 'new', percent: null } : { direction: 'flat', percent: 0 };
  const pct = Math.round(((value - previous) / Math.abs(previous)) * 1000) / 10;
  if (pct === 0) return { direction: 'flat', percent: 0 };
  return { direction: pct > 0 ? 'up' : 'down', percent: Math.abs(pct) };
}

export function changeText(c: Change): string {
  if (c.direction === 'new') return 'New';
  if (c.direction === 'flat') return '0%';
  return `${c.direction === 'up' ? '+' : '-'}${c.percent}%`;
}

export function changeAria(c: Change, metric: string): string {
  switch (c.direction) {
    case 'new': return `${metric}: no activity in the previous period, so there is nothing to compare with`;
    case 'flat': return `${metric}: unchanged compared with the previous period`;
    default: return `${metric}: ${c.direction} ${c.percent} percent compared with the previous period`;
  }
}

export interface RevenuePoint { date: string; label: string; revenueCents: number; orders: number }

export function revenueSeries(days: Stats['revenueByDay'], labelOf: (date: string) => string): RevenuePoint[] {
  return [...days].sort((a, b) => a.date.localeCompare(b.date)).map((d) => ({ date: d.date, label: labelOf(d.date), revenueCents: d.revenueCents, orders: d.orders }));
}

export interface StatusPoint { status: (typeof ORDER_STATUSES)[number]; count: number }
/** Always returns every status in lifecycle order (missing ones as 0) so the chart does not jump around. */
export function statusSeries(rows: Stats['ordersByStatus']): StatusPoint[] {
  const m = new Map(rows.map((r) => [r.status, r.count]));
  return ORDER_STATUSES.map((status) => ({ status, count: m.get(status) ?? 0 }));
}

export interface SplitPoint { fulfillment: 'pickup' | 'delivery'; count: number; revenueCents: number; share: number }
export function splitSeries(rows: Stats['fulfillmentSplit']): SplitPoint[] {
  const total = rows.reduce((n, r) => n + r.count, 0);
  return (['pickup', 'delivery'] as const).map((f) => {
    const r = rows.find((x) => x.fulfillment === f);
    const count = r?.count ?? 0;
    return { fulfillment: f, count, revenueCents: r?.revenueCents ?? 0, share: total === 0 ? 0 : Math.round((count / total) * 100) };
  });
}

export type Attention =
  | { kind: 'order'; id: string; orderNumber: string; customerName: string; waitingMinutes: number }
  | { kind: 'catering'; count: number }
  | { kind: 'contact'; count: number };

/** Built only from what the stats payload provides: stale pending orders among the recent ones, new catering requests, unread messages. */
export function needsAttention(s: Pick<Stats, 'recentOrders' | 'pendingCatering' | 'unreadContact'>, now: number): Attention[] {
  const out: Attention[] = [];
  for (const o of s.recentOrders) {
    if (o.status !== 'pending') continue;
    const waitingMinutes = Math.floor((now - new Date(o.createdAt).getTime()) / 60_000);
    if (waitingMinutes >= PENDING_WAIT_MINUTES) out.push({ kind: 'order', id: o.id, orderNumber: o.orderNumber, customerName: o.customerName, waitingMinutes });
  }
  out.sort((a, b) => (b.kind === 'order' && a.kind === 'order' ? b.waitingMinutes - a.waitingMinutes : 0));
  if (s.pendingCatering > 0) out.push({ kind: 'catering', count: s.pendingCatering });
  if (s.unreadContact > 0) out.push({ kind: 'contact', count: s.unreadContact });
  return out;
}

export const ONBOARDING_STEPS: Record<Onboarding['steps'][number]['key'], { label: string; to: string }> = {
  categories: { label: 'Add a menu category', to: '/admin/taxonomy' },
  dishes: { label: 'Add your first dishes', to: '/admin/menu' },
  hours: { label: 'Set your opening hours', to: '/admin/settings' },
  deliveryZones: { label: 'Define delivery zones', to: '/admin/settings' },
  heroImage: { label: 'Choose a homepage hero image', to: '/admin/content' },
  openOrdering: { label: 'Open the shop for orders', to: '/admin/settings' },
};

export function compactMoney(cents: number, currency: string, locale: string | undefined, digits: number): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(cents / 10 ** digits);
  } catch { return String(cents / 10 ** digits); }
}
