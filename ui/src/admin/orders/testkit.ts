import { vi } from 'vitest';
import type { AdminOrder } from './logic';

export const SETTINGS = { currency: 'USD', locale: 'en-US', timezone: 'UTC', businessName: 'Test Kitchen' };

export function makeOrder(over: Partial<AdminOrder> = {}): AdminOrder {
  return {
    id: '00000000-0000-4000-8000-000000000011', orderNumber: 'GL-1001', customerName: 'Ada Lovelace', customerEmail: 'ada@example.com', customerPhone: '+1 555 0100',
    fulfillment: 'pickup', pickupSlot: { date: '2026-10-16', start: '12:00', end: '12:30' }, addressNotes: '',
    items: [{ dishId: '00000000-0000-4000-8000-000000000012', name: 'Dal', quantity: 2, unitPriceCents: 900, lineTotalCents: 1800 }],
    subtotalCents: 1800, deliveryFeeCents: 0, taxCents: 0, totalCents: 1800, currency: 'USD', status: 'pending',
    statusHistory: [{ status: 'pending', at: '2026-10-15T10:00:00.000Z' }], createdAt: '2026-10-15T10:00:00.000Z', updatedAt: '2026-10-15T10:00:00.000Z',
    internalNotes: '', source: 'web', ...over,
  } as AdminOrder;
}

export type Handler = (url: URL, init: RequestInit) => { status?: number; data?: unknown; code?: string; message?: string } | undefined;

/** Stubs fetch with an API-shaped responder. Unknown requests fail the test loudly. */
export function stubApi(handler: Handler) {
  const calls: { method: string; path: string; search: string; body: unknown; headers: Record<string, string> }[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    if (url.pathname === '/api/auth/csrf') return json(200, { success: true, data: { csrfToken: 't' } });
    calls.push({ method, path: url.pathname, search: url.search, body: init.body ? JSON.parse(String(init.body)) : undefined, headers: (init.headers ?? {}) as Record<string, string> });
    const r = handler(url, init);
    if (!r) return json(500, { success: false, code: 'INTERNAL_ERROR', message: `unhandled ${method} ${url.pathname}` });
    if (r.code) return json(r.status ?? 400, { success: false, code: r.code, message: r.message ?? r.code });
    return json(r.status ?? 200, { success: true, data: r.data });
  });
  vi.stubGlobal('fetch', fn);
  return { calls, fn };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

export const pageOfOrders = (items: AdminOrder[], total = items.length) => ({ items, page: 1, limit: 20, total, totalPages: Math.max(1, Math.ceil(total / 20)) });
