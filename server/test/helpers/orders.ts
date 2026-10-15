import { randomUUID } from 'node:crypto';
import type { Client } from './app.js';

export interface OrderInput {
  items: { dishId: string; quantity: number }[];
  fulfillment?: 'pickup' | 'delivery';
  email?: string;
  slot?: { date: string; start: string };
  postalCode?: string;
  extra?: Record<string, unknown>;
}

/** 2026-07-02 is the day after the test clock; 12:00 is well inside 08:00-22:00 and past the lead time. */
export const SLOT = { date: '2026-07-02', start: '12:00' };

export function orderBody(i: OrderInput) {
  const fulfillment = i.fulfillment ?? 'pickup';
  return {
    customer: { name: 'Pat Guest', email: i.email ?? 'pat@example.test', phone: '+15550100' },
    fulfillment,
    ...(fulfillment === 'pickup' ? { pickupSlot: i.slot ?? SLOT } : { delivery: { line1: '1 Main St', city: 'New York', postalCode: i.postalCode ?? '10001' } }),
    items: i.items,
    ...i.extra,
  };
}

export const place = (c: Client, i: OrderInput, key: string = randomUUID()) => c.post('/api/orders', orderBody(i), { 'Idempotency-Key': key });
