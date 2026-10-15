import { describe, expect, it } from 'vitest';
import { customerPath, parseSort, serializeSort, sortCustomers, type Customer } from './logic';

const c = (name: string, orderCount: number, lastOrderAt: string | null) => ({ key: name, name, email: `${name}@x.io`, orderCount, lifetimeSpendCents: orderCount * 100, lastOrderAt } as unknown as Customer);

describe('sortCustomers', () => {
  const rows = [c('bo', 2, '2026-01-02T00:00:00Z'), c('al', 5, null), c('cy', 1, '2026-02-01T00:00:00Z')];
  it('sorts by numbers both ways', () => {
    expect(sortCustomers(rows, { key: 'orders', dir: 'desc' }).map((r) => r.name)).toEqual(['al', 'bo', 'cy']);
    expect(sortCustomers(rows, { key: 'orders', dir: 'asc' }).map((r) => r.name)).toEqual(['cy', 'bo', 'al']);
  });
  it('puts missing dates last in either direction', () => {
    expect(sortCustomers(rows, { key: 'last', dir: 'desc' }).map((r) => r.name)).toEqual(['cy', 'bo', 'al']);
    expect(sortCustomers(rows, { key: 'last', dir: 'asc' }).map((r) => r.name)).toEqual(['bo', 'cy', 'al']);
  });
  it('sorts names and leaves unknown keys alone', () => {
    expect(sortCustomers(rows, { key: 'name', dir: 'asc' }).map((r) => r.name)).toEqual(['al', 'bo', 'cy']);
    expect(sortCustomers(rows, { key: 'nope', dir: 'asc' })).toBe(rows);
  });
});

describe('sort url + path', () => {
  it('round-trips and rejects junk', () => {
    expect(parseSort(serializeSort({ key: 'spend', dir: 'desc' }))).toEqual({ key: 'spend', dir: 'desc' });
    expect(parseSort('evil:asc')).toBeUndefined();
    expect(parseSort('')).toBeUndefined();
  });
  it('encodes keys', () => {
    expect(customerPath('guest:a+b@x.io')).toBe('/admin/customers/guest%3Aa%2Bb%40x.io');
  });
});
