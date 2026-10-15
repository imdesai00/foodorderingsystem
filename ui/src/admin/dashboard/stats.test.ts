import { describe, expect, it } from 'vitest';
import { changeAria, changeOf, changeText, needsAttention, revenueSeries, splitSeries, statusSeries, PENDING_WAIT_MINUTES } from './stats';

describe('changeOf', () => {
  it('computes percent up and down', () => {
    expect(changeOf(150, 100)).toEqual({ direction: 'up', percent: 50 });
    expect(changeOf(75, 100)).toEqual({ direction: 'down', percent: 25 });
    expect(changeOf(101, 300)).toEqual({ direction: 'down', percent: 66.3 });
  });
  it('handles zero previous', () => {
    expect(changeOf(5, 0)).toEqual({ direction: 'new', percent: null });
    expect(changeOf(0, 0)).toEqual({ direction: 'flat', percent: 0 });
  });
  it('handles equal and non-finite values', () => {
    expect(changeOf(10, 10).direction).toBe('flat');
    expect(changeOf(NaN, 3)).toEqual({ direction: 'flat', percent: null });
  });
  it('formats text and aria', () => {
    expect(changeText(changeOf(150, 100))).toBe('+50%');
    expect(changeText(changeOf(50, 100))).toBe('-50%');
    expect(changeText(changeOf(1, 0))).toBe('New');
    expect(changeAria(changeOf(150, 100), 'Orders')).toBe('Orders: up 50 percent compared with the previous period');
    expect(changeAria(changeOf(1, 0), 'Orders')).toMatch(/nothing to compare/);
  });
});

describe('series shaping', () => {
  it('sorts revenue by date and labels', () => {
    const s = revenueSeries([{ date: '2026-01-02', revenueCents: 5, orders: 1 }, { date: '2026-01-01', revenueCents: 9, orders: 2 }], (d) => `L${d}`);
    expect(s.map((p) => p.label)).toEqual(['L2026-01-01', 'L2026-01-02']);
  });
  it('fills missing statuses with zero in lifecycle order', () => {
    const s = statusSeries([{ status: 'ready', count: 3 }]);
    expect(s.map((p) => p.status)).toEqual(['pending', 'confirmed', 'ready', 'completed', 'cancelled']);
    expect(s.find((p) => p.status === 'ready')!.count).toBe(3);
    expect(s.find((p) => p.status === 'pending')!.count).toBe(0);
  });
  it('computes fulfillment shares and survives an empty split', () => {
    expect(splitSeries([{ fulfillment: 'pickup', count: 3, revenueCents: 30 }, { fulfillment: 'delivery', count: 1, revenueCents: 10 }]).map((p) => p.share)).toEqual([75, 25]);
    expect(splitSeries([]).map((p) => p.share)).toEqual([0, 0]);
  });
});

describe('needsAttention', () => {
  const now = Date.parse('2026-01-01T12:00:00Z');
  const order = (id: string, status: string, minsAgo: number) => ({ id, orderNumber: `GL-${id}`, customerName: 'A', status, createdAt: new Date(now - minsAgo * 60_000).toISOString() });
  it('lists stale pending orders, catering and unread messages', () => {
    const res = needsAttention({ recentOrders: [order('1', 'pending', PENDING_WAIT_MINUTES + 5), order('2', 'pending', 2), order('3', 'completed', 500)] as never, pendingCatering: 2, unreadContact: 1 }, now);
    expect(res.map((r) => r.kind)).toEqual(['order', 'catering', 'contact']);
  });
  it('is empty when nothing waits', () => {
    expect(needsAttention({ recentOrders: [], pendingCatering: 0, unreadContact: 0 }, now)).toEqual([]);
  });
});
