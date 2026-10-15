import { describe, expect, it } from 'vitest';
import { LIST_MAX, addListItem, isHomeDirty, moveListItem, removeListItem, toBody, updateListItem, validateHome, type HomeDraft } from './homeLogic';
import { idsOf, moveItem, orderChanged } from './reorder';

const draft = (): HomeDraft => ({
  hero: { eyebrow: '', headline: 'Hello', subheadline: '', imageMediaId: null, primaryCta: null, secondaryCta: null },
  trustItems: [{ icon: 'leaf', label: 'A' }, { icon: 'truck', label: 'B' }, { icon: 'star', label: 'C' }],
  howItWorks: [], whyUs: [{ icon: 'heart', title: 'T1', body: 'b1' }, { icon: 'shield', title: 'T2', body: 'b2' }],
  cateringBanner: { active: false, title: '', body: '', imageMediaId: null }, finalCta: { title: '', body: '' }, heroImage: null, bannerImage: null,
});

describe('moveItem', () => {
  it('moves forward, backward and clamps', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(moveItem(['a', 'b', 'c'], 0, 9)).toEqual(['b', 'c', 'a']);
    expect(moveItem(['a', 'b', 'c'], 1, -4)).toEqual(['b', 'a', 'c']);
  });
  it('does not mutate and ignores a bad index', () => {
    const src = ['a', 'b'];
    expect(moveItem(src, 5, 0)).toEqual(['a', 'b']);
    moveItem(src, 0, 1);
    expect(src).toEqual(['a', 'b']);
  });
  it('reports order changes by id', () => {
    const a = [{ id: '1' }, { id: '2' }];
    expect(idsOf(a)).toEqual(['1', '2']);
    expect(orderChanged(a, moveItem(a, 0, 1))).toBe(true);
    expect(orderChanged(a, [...a])).toBe(false);
  });
});

describe('home draft list operations', () => {
  it('reorders one list without touching the others', () => {
    const d = moveListItem(draft(), 'trustItems', 2, 0);
    expect(d.trustItems.map((t) => t.label)).toEqual(['C', 'A', 'B']);
    expect(d.whyUs).toEqual(draft().whyUs);
  });
  it('adds up to the limit, updates and removes', () => {
    let d = draft();
    for (let i = 0; i < 20; i++) d = addListItem(d, 'trustItems', 'leaf');
    expect(d.trustItems).toHaveLength(LIST_MAX.trustItems);
    d = updateListItem(draft(), 'whyUs', 1, { title: 'Changed' });
    expect(d.whyUs[1]).toEqual({ icon: 'shield', title: 'Changed', body: 'b2' });
    expect(removeListItem(draft(), 'whyUs', 0).whyUs.map((x) => x.title)).toEqual(['T2']);
  });
  it('is dirty only when the API body differs (images refs alone do not count)', () => {
    expect(isHomeDirty(draft(), draft())).toBe(false);
    expect(isHomeDirty(draft(), moveListItem(draft(), 'trustItems', 0, 1))).toBe(true);
    expect(toBody(draft())).not.toHaveProperty('heroImage');
  });
});

describe('validateHome', () => {
  it('accepts the draft and flags blank items and bad links with item paths', () => {
    expect(validateHome(toBody(draft()))).toEqual({});
    const d = addListItem(draft(), 'howItWorks', 'leaf');
    d.hero.primaryCta = { label: 'Go', href: 'javascript:alert(1)' };
    const e = validateHome(toBody(d));
    expect(e['howItWorks.0.title']).toBeTruthy();
    expect(e['hero.primaryCta.href']).toBeTruthy();
  });
});
