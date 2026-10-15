import { describe, expect, it } from 'vitest';
import { diffValues, formatLeaf } from './diff';

describe('diffValues', () => {
  it('classifies changed, added, removed and unchanged keys', () => {
    const d = diffValues({ role: 'staff', isVip: false, gone: 1 }, { role: 'admin', isVip: false, fresh: true });
    expect(Object.fromEntries(d.map((e) => [e.path, e.kind]))).toEqual({ role: 'changed', isVip: 'same', gone: 'removed', fresh: 'added' });
    expect(d.find((e) => e.path === 'role')).toMatchObject({ before: 'staff', after: 'admin' });
  });
  it('flattens nested objects and arrays', () => {
    const d = diffValues({ a: { b: 1 }, list: [1, 2] }, { a: { b: 2 }, list: [1, 2, 3] });
    expect(d.map((e) => `${e.path}:${e.kind}`)).toEqual(['a.b:changed', 'list[0]:same', 'list[1]:same', 'list[2]:added']);
  });
  it('treats a missing side as all added or all removed (create / delete)', () => {
    expect(diffValues(undefined, { x: 1 }).every((e) => e.kind === 'added')).toBe(true);
    expect(diffValues({ x: 1 }, undefined).every((e) => e.kind === 'removed')).toBe(true);
    expect(diffValues(undefined, undefined)).toEqual([]);
  });
  it('handles primitives and null vs missing', () => {
    expect(diffValues('a', 'b')).toEqual([{ path: '(value)', kind: 'changed', before: 'a', after: 'b' }]);
    expect(diffValues({ x: null }, { x: undefined }).map((e) => e.kind)).toEqual(['changed']);
  });
  it('sorts numeric path segments naturally', () => {
    expect(diffValues(undefined, { l: Array.from({ length: 11 }, (_, i) => i) }).map((e) => e.path).slice(-2)).toEqual(['l[9]', 'l[10]']);
  });
});

describe('formatLeaf', () => {
  it('renders everything as text', () => {
    expect(formatLeaf('<img src=x onerror=alert(1)>')).toBe('<img src=x onerror=alert(1)>');
    expect(formatLeaf(null)).toBe('null');
    expect(formatLeaf('')).toBe('(empty text)');
    expect(formatLeaf(12)).toBe('12');
    expect(formatLeaf([])).toMatch(/empty/);
  });
});
