import { describe, expect, it } from 'vitest';
import { ORDER_STATUSES, ORDER_TRANSITIONS, canTransition } from '@gl/shared';
import {
  bulkTargets, bulkToastMessage, buildExportQuery, buildFilterQuery, buildListQuery, canCancel, customerKeyOf, hasActiveFilters, isUnseen, itemsSummary, nextStatus, resolveMove, summarizeBulk,
} from './logic';
import { addLine, buildBody, composeInternalNotes, emptyValues, serverFieldErrors, validate } from './newOrder';
import { makeOrder } from './testkit';

const f = { status: 'all', q: '', from: '', to: '', fulfillment: '', source: '' };

describe('transitions', () => {
  it('walks pending -> confirmed -> ready -> completed from the shared table', () => {
    expect(nextStatus('pending')).toBe('confirmed');
    expect(nextStatus('confirmed')).toBe('ready');
    expect(nextStatus('ready')).toBe('completed');
    expect(nextStatus('completed')).toBeUndefined();
    expect(nextStatus('cancelled')).toBeUndefined();
  });
  it('allows cancelling only non-terminal orders', () => {
    expect(ORDER_STATUSES.filter(canCancel)).toEqual(['pending', 'confirmed', 'ready']);
  });
  it('resolveMove agrees with the shared table for every pair', () => {
    for (const from of ORDER_STATUSES) for (const to of ORDER_STATUSES) {
      const r = resolveMove(from, to);
      if (from === to) expect(r.kind).toBe('noop');
      else if (!canTransition(from, to)) expect(r.kind).toBe('invalid');
      else expect(r.kind).toBe(to === 'cancelled' ? 'cancel' : 'move');
    }
  });
  it('explains invalid drops', () => {
    const skip = resolveMove('pending', 'ready');
    expect(skip).toMatchObject({ kind: 'invalid' });
    expect((skip as { message: string }).message).toContain('can only move to confirmed or cancelled');
    expect((resolveMove('completed', 'pending') as { message: string }).message).toContain('cannot be changed');
    expect(ORDER_TRANSITIONS.pending).toContain('confirmed');
  });
});

describe('filter queries', () => {
  it('omits blanks and the "all" status', () => {
    expect(buildFilterQuery(f)).toEqual({});
    expect(hasActiveFilters(f)).toBe(false);
  });
  it('builds the list query with paging and the export query without', () => {
    const active = { status: 'pending', q: ' ada ', from: '2026-10-01', to: '2026-10-15', fulfillment: 'delivery', source: 'admin' };
    expect(buildListQuery(active, 3)).toEqual({ status: 'pending', q: 'ada', from: '2026-10-01', to: '2026-10-15', fulfillment: 'delivery', source: 'admin', page: 3, limit: 20 });
    expect(buildExportQuery(active)).toEqual({ status: 'pending', q: 'ada', from: '2026-10-01', to: '2026-10-15', fulfillment: 'delivery', source: 'admin' });
  });
  it('can leave the status out for tab counts and the board', () => {
    expect(buildFilterQuery({ ...f, status: 'ready', q: 'x' }, { withStatus: false })).toEqual({ q: 'x' });
  });
  it('ignores an unknown status value from the URL', () => {
    expect(buildFilterQuery({ ...f, status: 'bogus' })).toEqual({});
  });
});

describe('bulk results', () => {
  const labels = new Map([['a', 'GL-1'], ['b', 'GL-2'], ['c', 'GL-3']]);
  it('labels failures with order numbers', () => {
    const s = summarizeBulk({ updated: ['a'], failed: [{ id: 'b', code: 'ORDER_INVALID_TRANSITION', message: 'Cannot go there' }, { id: 'zz', code: 'NOT_FOUND', message: 'Gone' }] }, labels);
    expect(s.updatedCount).toBe(1);
    expect(s.failures).toEqual([{ id: 'b', label: 'GL-2', message: 'Cannot go there' }, { id: 'zz', label: 'zz', message: 'Gone' }]);
  });
  it('words the toast for full, partial and no success', () => {
    expect(bulkToastMessage({ updatedCount: 2, failures: [] }, 'ready')).toEqual({ tone: 'success', text: '2 orders marked ready.' });
    expect(bulkToastMessage({ updatedCount: 1, failures: [] }, 'ready').text).toBe('1 order marked ready.');
    expect(bulkToastMessage({ updatedCount: 1, failures: [{ id: 'b', label: 'GL-2', message: 'x' }] }, 'ready')).toMatchObject({ tone: 'info', text: '1 order marked ready; 1 failed.' });
    expect(bulkToastMessage({ updatedCount: 0, failures: [{ id: 'b', label: 'GL-2', message: 'x' }] }, 'ready').tone).toBe('error');
  });
  it('offers only targets valid for at least one selected order', () => {
    expect(bulkTargets([makeOrder({ status: 'pending' })])).toEqual(['confirmed', 'cancelled']);
    expect(bulkTargets([makeOrder({ status: 'pending' }), makeOrder({ status: 'ready' })])).toEqual(['confirmed', 'completed', 'cancelled']);
    expect(bulkTargets([makeOrder({ status: 'completed' })])).toEqual([]);
  });
});

describe('small helpers', () => {
  it('flags orders newer than unseenSince', () => {
    expect(isUnseen('2026-10-15T10:00:00Z', '2026-10-15T09:00:00Z')).toBe(true);
    expect(isUnseen('2026-10-15T08:00:00Z', '2026-10-15T09:00:00Z')).toBe(false);
    expect(isUnseen('2026-10-15T10:00:00Z', null)).toBe(false);
  });
  it('summarises items', () => {
    const items = ['A', 'B', 'C'].map((name, i) => ({ dishId: `${i}`, name, quantity: i + 1, unitPriceCents: 1, lineTotalCents: 1 }));
    expect(itemsSummary(items)).toBe('1 × A, 2 × B +1 more');
    expect(itemsSummary(items.slice(0, 1))).toBe('1 × A');
  });
  it('derives the customer key', () => {
    expect(customerKeyOf({ userId: 'u1', customerEmail: 'a@b.co' })).toBe('user:u1');
    expect(customerKeyOf({ customerEmail: 'a@b.co' })).toBe('guest:a@b.co');
  });
});

describe('new order form logic', () => {
  const dish = { dishId: '00000000-0000-4000-8000-000000000012', name: 'Dal', unitPriceCents: 900 };
  it('merges repeated dishes and caps at 99', () => {
    const once = addLine([], dish);
    expect(addLine(once, dish, 2)[0]!.quantity).toBe(3);
    expect(addLine([{ ...dish, quantity: 98 }], dish, 5)[0]!.quantity).toBe(99);
  });
  it('records the phone / walk-in origin in the internal notes', () => {
    expect(composeInternalNotes('phone', '')).toBe('Phone order');
    expect(composeInternalNotes('walk-in', ' extra spicy ')).toBe('Walk-in order. extra spicy');
  });
  it('validates required fields with plain messages', () => {
    const { errors } = validate(emptyValues());
    expect(errors.name).toBeTruthy();
    expect(errors.phone).toBeTruthy();
    expect(errors.email).toBeTruthy();
    expect(errors.lines).toBe('Add at least one dish.');
    expect(errors.slot ?? errors.date).toBeTruthy();
  });
  it('builds a valid pickup body and a valid delivery body', () => {
    const base = { ...emptyValues(), name: 'Ada', phone: '+1 555 0100', email: 'ada@example.com', lines: [{ ...dish, quantity: 2 }] };
    const pickup = { ...base, date: '2026-10-16', slot: '12:00' };
    expect(validate(pickup).errors).toEqual({});
    expect(buildBody(pickup)).toMatchObject({ fulfillment: 'pickup', pickupSlot: { date: '2026-10-16', start: '12:00' }, items: [{ dishId: dish.dishId, quantity: 2 }], initialStatus: 'confirmed' });
    const delivery = { ...base, fulfillment: 'delivery' as const, line1: '1 Main St', city: 'Town', postalCode: '12345' };
    expect(validate(delivery).errors).toEqual({});
    expect(buildBody(delivery)).not.toHaveProperty('pickupSlot');
    expect(validate({ ...delivery, postalCode: '' }).errors.postalCode).toBeTruthy();
  });
  it('maps server field errors to form fields', () => {
    expect(serverFieldErrors({ 'customer.email': 'Invalid', 'delivery.postalCode': 'Bad', unknown: 'x' })).toEqual({ email: 'Invalid', postalCode: 'Bad' });
  });
});
