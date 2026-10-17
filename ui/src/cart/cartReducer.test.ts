import { describe, expect, it, vi } from 'vitest';
import { cartReducer, emptyCart, itemCount, loadCart, saveCart, sanitizeLines, STORAGE_KEY, MAX_QTY, type CartState } from './cartReducer';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
/** A well-formed UUID unique per i. */
const uuidN = (i: number): string => `00000000-0000-4000-8000-${i.toString(16).padStart(12, '0')}`;
const state = (lines: CartState['lines']): CartState => ({ lines });

describe('cartReducer', () => {
  it('adds new dishes and increments existing ones', () => {
    let s = cartReducer(emptyCart, { type: 'add', dishId: A });
    s = cartReducer(s, { type: 'add', dishId: A, quantity: 2 });
    s = cartReducer(s, { type: 'add', dishId: B });
    expect(s.lines).toEqual([{ dishId: A, quantity: 3 }, { dishId: B, quantity: 1 }]);
    expect(itemCount(s)).toBe(4);
  });
  it('caps a line at 99 and ignores malformed ids', () => {
    let s = cartReducer(emptyCart, { type: 'add', dishId: A, quantity: 500 });
    expect(s.lines[0]!.quantity).toBe(MAX_QTY);
    s = cartReducer(s, { type: 'add', dishId: A, quantity: 5 });
    expect(s.lines[0]!.quantity).toBe(MAX_QTY);
    expect(cartReducer(emptyCart, { type: 'add', dishId: 'not-an-id' })).toBe(emptyCart);
  });
  it('setQuantity updates, and removes the line at zero or below', () => {
    const s = state([{ dishId: A, quantity: 2 }]);
    expect(cartReducer(s, { type: 'setQuantity', dishId: A, quantity: 7 }).lines[0]!.quantity).toBe(7);
    expect(cartReducer(s, { type: 'setQuantity', dishId: A, quantity: 0 }).lines).toEqual([]);
    expect(cartReducer(s, { type: 'setQuantity', dishId: A, quantity: -3 }).lines).toEqual([]);
    expect(cartReducer(s, { type: 'setQuantity', dishId: A, quantity: 2.9 }).lines[0]!.quantity).toBe(2);
  });
  it('remove and clear', () => {
    const s = state([{ dishId: A, quantity: 1 }, { dishId: B, quantity: 1 }]);
    expect(cartReducer(s, { type: 'remove', dishId: A }).lines).toEqual([{ dishId: B, quantity: 1 }]);
    expect(cartReducer(s, { type: 'clear' }).lines).toEqual([]);
  });
  it('never carries a price: state only has dishId and quantity', () => {
    const s = cartReducer(emptyCart, { type: 'replace', lines: [{ dishId: A, quantity: 1, priceCents: 1, unitPriceCents: 1 } as never] });
    expect(Object.keys(s.lines[0]!).sort()).toEqual(['dishId', 'quantity']);
  });
  it('replace sanitises: drops junk, merges duplicates, enforces 1..99', () => {
    expect(sanitizeLines([{ dishId: A, quantity: 2 }, { dishId: A, quantity: 3 }, { dishId: 'x', quantity: 1 }, { dishId: B, quantity: 0 }, { dishId: B, quantity: NaN }, null, 'str', { dishId: B, quantity: 1000 }])).toEqual([{ dishId: A, quantity: 5 }, { dishId: B, quantity: MAX_QTY }]);
    expect(sanitizeLines('nope')).toEqual([]);
    expect(sanitizeLines(Array.from({ length: 80 }, (_, i) => ({ dishId: uuidN(i), quantity: 1 }))).length).toBe(50);
  });
  it('stays under 50 lines when adding', () => {
    let s = emptyCart;
    for (let i = 0; i < 60; i++) s = cartReducer(s, { type: 'add', dishId: uuidN(i) });
    expect(s.lines).toHaveLength(50);
  });
});

describe('persistence', () => {
  it('round-trips ids and quantities only', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    saveCart(state([{ dishId: A, quantity: 2 }]), storage);
    expect(JSON.parse(store.get(STORAGE_KEY)!)).toEqual({ lines: [{ dishId: A, quantity: 2 }] });
    expect(loadCart(storage)).toEqual(state([{ dishId: A, quantity: 2 }]));
  });
  it('recovers from corrupt or tampered storage', () => {
    const get = (v: string | null) => ({ getItem: () => v });
    expect(loadCart(get('{not json'))).toEqual(emptyCart);
    expect(loadCart(get(null))).toEqual(emptyCart);
    expect(loadCart(get(JSON.stringify({ lines: [{ dishId: A, quantity: 2, priceCents: 1 }, { dishId: '../../x', quantity: 1 }] })))).toEqual(state([{ dishId: A, quantity: 2 }]));
    expect(loadCart(get(JSON.stringify({ lines: 'bogus' })))).toEqual(emptyCart);
  });
  it('survives blocked or full storage', () => {
    expect(() => saveCart(state([{ dishId: A, quantity: 1 }]), { setItem: vi.fn(() => { throw new Error('QuotaExceeded'); }) })).not.toThrow();
    expect(loadCart({ getItem: () => { throw new Error('SecurityError'); } })).toEqual(emptyCart);
  });
});
