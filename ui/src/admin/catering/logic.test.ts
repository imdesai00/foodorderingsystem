import { describe, expect, it } from 'vitest';
import { buildColumns, fromMinorUnits, toMinorUnits, type BoardData, type CateringRequest } from './logic';

const req = (id: string, status: CateringRequest['status']) => ({ id, status, name: id } as unknown as CateringRequest);
const empty = (): BoardData => ({ new: { items: [], total: 0 }, contacted: { items: [], total: 0 }, quoted: { items: [], total: 0 }, booked: { items: [], total: 0 }, declined: { items: [], total: 0 } });

describe('buildColumns', () => {
  it('groups by status in lifecycle order', () => {
    const d = empty();
    d.new = { items: [req('a', 'new'), req('b', 'new')], total: 2 };
    d.booked = { items: [req('c', 'booked')], total: 1 };
    const cols = buildColumns(d);
    expect(cols.map((c) => c.status)).toEqual(['new', 'contacted', 'quoted', 'booked', 'declined']);
    expect(cols[0]!.items.map((i) => i.id)).toEqual(['a', 'b']);
    expect(cols[3]!.items).toHaveLength(1);
  });
  it('moves a card with an override and reports unloaded rows', () => {
    const d = empty();
    d.new = { items: [req('a', 'new')], total: 5 };
    const cols = buildColumns(d, { a: req('a', 'quoted') });
    expect(cols[0]!.items).toHaveLength(0);
    expect(cols[2]!.items.map((i) => i.id)).toEqual(['a']);
    expect(cols[0]!.hidden).toBe(4);
  });
});

describe('money input', () => {
  it('converts to minor units', () => {
    expect(toMinorUnits('1,500.50', 2)).toBe(150050);
    expect(toMinorUnits('1500', 0)).toBe(1500);
    expect(toMinorUnits('', 2)).toBeUndefined();
    expect(toMinorUnits('abc', 2)).toBeNaN();
    expect(toMinorUnits('1.234', 2)).toBeNaN();
  });
  it('formats back', () => {
    expect(fromMinorUnits(150050, 2)).toBe('1500.50');
    expect(fromMinorUnits(undefined, 2)).toBe('');
  });
});
