import { describe, expect, it } from 'vitest';
import { activeOverride, applyFlagOverrides, arrayMove, blankForm, dishToForm, formToBody, fromMinorUnits, mergeSubsetOrder, moveTarget, serverFieldErrors, slugify, toMinorUnits, type Dish } from './logic';

const CAT = '00000000-0000-4000-8000-000000000011';
const dish = (over: Partial<Dish> = {}): Dish => ({
  id: 'd1', slug: 'jollof-rice', name: 'Jollof rice', description: 'Smoky', priceCents: 1250, currency: 'USD', category: { id: CAT, name: 'Mains', slug: 'mains' },
  tags: [], allergens: [], ingredients: ['rice'], images: [], available: true, featured: false, sortOrder: 0, orderCount: 0, deletedAt: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', ...over,
});

describe('slugify', () => {
  it('lowercases, strips accents and collapses punctuation', () => {
    expect(slugify('  Crème Brûlée & Co! ')).toBe('creme-brulee-co');
    expect(slugify('Jollof Rice')).toBe('jollof-rice');
  });
  it('never returns an empty slug', () => expect(slugify('***')).toBe('item'));
});

describe('money input', () => {
  it('converts to minor units for 2-digit currencies', () => {
    expect(toMinorUnits('12', 2)).toBe(1200);
    expect(toMinorUnits('12.5', 2)).toBe(1250);
    expect(toMinorUnits('1,500.05', 2)).toBe(150005);
    expect(toMinorUnits('0.1', 2)).toBe(10);
    expect(toMinorUnits('19.99', 2)).toBe(1999);
  });
  it('respects zero- and three-digit currencies', () => {
    expect(toMinorUnits('500', 0)).toBe(500);
    expect(toMinorUnits('500.5', 0)).toBeNaN();
    expect(toMinorUnits('1.234', 3)).toBe(1234);
  });
  it('blank is undefined, junk and extra decimals are NaN', () => {
    expect(toMinorUnits('  ', 2)).toBeUndefined();
    expect(toMinorUnits('abc', 2)).toBeNaN();
    expect(toMinorUnits('1.999', 2)).toBeNaN();
    expect(toMinorUnits('-3', 2)).toBeNaN();
  });
  it('round-trips with fromMinorUnits', () => {
    expect(fromMinorUnits(1250, 2)).toBe('12.50');
    expect(fromMinorUnits(500, 0)).toBe('500');
    expect(toMinorUnits(fromMinorUnits(150005, 2), 2)).toBe(150005);
  });
});

describe('reorder math', () => {
  it('arrayMove moves one item and leaves the input untouched', () => {
    const a = ['a', 'b', 'c', 'd'];
    expect(arrayMove(a, 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(arrayMove(a, 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(arrayMove(a, 1, 1)).toEqual(a);
    expect(arrayMove(a, 9, 0)).toEqual(a);
    expect(a).toEqual(['a', 'b', 'c', 'd']);
  });
  it('moveTarget refuses to leave the list', () => {
    expect(moveTarget(0, -1, 3)).toBeNull();
    expect(moveTarget(2, 1, 3)).toBeNull();
    expect(moveTarget(1, 1, 3)).toBe(2);
  });
  it('mergeSubsetOrder keeps hidden items in place', () => {
    const all = ['a', 'b', 'c', 'd', 'e'];
    // visible (filtered) subset b, d, e reordered to e, b, d
    expect(mergeSubsetOrder(all, ['e', 'b', 'd'])).toEqual(['a', 'e', 'c', 'b', 'd']);
    // whole list
    expect(mergeSubsetOrder(all, ['e', 'd', 'c', 'b', 'a'])).toEqual(['e', 'd', 'c', 'b', 'a']);
  });
  it('mergeSubsetOrder ignores ids that no longer exist', () => {
    expect(mergeSubsetOrder(['a', 'b', 'c'], ['c', 'gone', 'a'])).toEqual(['c', 'b', 'a']);
  });
});

describe('optimistic overrides', () => {
  const data = {};
  it('applies only while the data it was made against is current', () => {
    const items = [dish(), dish({ id: 'd2' })];
    const overrides = { d1: { base: data, value: { available: false } } };
    expect(applyFlagOverrides(items, overrides, data)[0]!.available).toBe(false);
    expect(applyFlagOverrides(items, overrides, data)[1]!.available).toBe(true);
    expect(applyFlagOverrides(items, overrides, {})[0]!.available).toBe(true);
    expect(activeOverride(undefined, data)).toBeUndefined();
  });
});

describe('formToBody', () => {
  const base = { ...blankForm(CAT), name: 'Egusi soup', price: '14.50' };
  it('builds a valid create body, omitting an untouched slug', () => {
    const r = formToBody(base, 2);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.body).toMatchObject({ name: 'Egusi soup', priceCents: 1450, categoryId: CAT, available: true, featured: false });
      expect(r.body).not.toHaveProperty('slug');
    }
  });
  it('sends an edited slug', () => {
    const r = formToBody({ ...base, slugTouched: true, slug: 'egusi' }, 2);
    expect(r.ok && r.body.slug).toBe('egusi');
  });
  it('reports required fields and bad numbers per field', () => {
    const r = formToBody({ ...blankForm(), compareAt: 'x', servesMin: '5', servesMax: '2' }, 2);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['categoryId', 'compareAt', 'name', 'price', 'servesMax']);
  });
  it('uses the currency digits in the error and rejects extra decimals', () => {
    const r = formToBody({ ...base, price: '1.234' }, 2);
    expect(!r.ok && r.errors.price).toBeTruthy();
  });
  it('edit mode only sends a slug that changed, and refuses to clear set optionals', () => {
    const d = dish({ compareAtPriceCents: 1500, servesMin: 2 });
    const form = dishToForm(d, 2);
    const same = formToBody(form, 2, d);
    expect(same.ok && same.body).not.toHaveProperty('slug');
    const cleared = formToBody({ ...form, compareAt: '', servesMin: '' }, 2, d);
    expect(!cleared.ok && Object.keys(cleared.errors).sort()).toEqual(['compareAt', 'servesMin']);
  });
  it('maps server field paths to form fields', () => {
    expect(serverFieldErrors({ priceCents: 'bad', 'imageIds.0': 'unknown', other: 'x' })).toEqual({ price: 'bad', images: 'unknown', _form: 'x' });
  });
});
