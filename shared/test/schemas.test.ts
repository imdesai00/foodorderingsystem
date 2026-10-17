import { describe, expect, it } from 'vitest';
import { req } from '../src/index.js';

const oid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const pass = (s: { safeParse(v: unknown): { success: boolean } }, v: unknown) => expect(s.safeParse(v).success).toBe(true);
const fail = (s: { safeParse(v: unknown): { success: boolean } }, v: unknown) => expect(s.safeParse(v).success).toBe(false);

const customer = { name: 'Pat', email: ' Pat@Example.TEST ', phone: '+15550100' };
const items = [{ dishId: oid, quantity: 2 }];
const addr = { line1: '1 Main', city: 'NYC', postalCode: '10001' };

describe('CreateOrderBody', () => {
  it('accepts pickup with a slot and normalises email', () => {
    const r = req.CreateOrderBody.parse({ customer, fulfillment: 'pickup', pickupSlot: { date: '2026-07-02', start: '12:00' }, items });
    expect(r.customer.email).toBe('pat@example.test');
  });
  it('accepts delivery with an address', () => pass(req.CreateOrderBody, { customer, fulfillment: 'delivery', delivery: addr, items }));
  it('rejects the wrong fulfillment shape', () => {
    fail(req.CreateOrderBody, { customer, fulfillment: 'pickup', items });
    fail(req.CreateOrderBody, { customer, fulfillment: 'delivery', items });
    fail(req.CreateOrderBody, { customer, fulfillment: 'pickup', pickupSlot: { date: '2026-07-02', start: '12:00' }, delivery: addr, items });
  });
  it('rejects bad items, prices smuggled in, bad slot date, privileged source', () => {
    fail(req.CreateOrderBody, { customer, fulfillment: 'delivery', delivery: addr, items: [] });
    fail(req.CreateOrderBody, { customer, fulfillment: 'delivery', delivery: addr, items: [{ dishId: oid, quantity: 0 }] });
    fail(req.CreateOrderBody, { customer, fulfillment: 'delivery', delivery: addr, items: [{ dishId: oid, quantity: 100 }] });
    fail(req.CreateOrderBody, { customer, fulfillment: 'delivery', delivery: addr, items: [{ dishId: 'nope', quantity: 1 }] });
    fail(req.CreateOrderBody, { customer, fulfillment: 'pickup', pickupSlot: { date: '2026-02-30', start: '12:00' }, items });
    fail(req.CreateOrderBody, { customer, fulfillment: 'delivery', delivery: addr, items, source: 'admin' });
  });
  it('strips unknown keys (client prices are never read)', () => {
    const r = req.CreateOrderBody.parse({ customer, fulfillment: 'delivery', delivery: addr, items: [{ dishId: oid, quantity: 1, unitPriceCents: 1 }], totalCents: 1 });
    expect(r).not.toHaveProperty('totalCents');
    expect(r.items[0]).not.toHaveProperty('unitPriceCents');
  });
});

describe('cart / delivery / slots', () => {
  it('delivery quote needs a postal code', () => {
    fail(req.CartQuoteBody, { items, fulfillment: 'delivery' });
    pass(req.CartQuoteBody, { items, fulfillment: 'delivery', postalCode: '10001' });
    pass(req.CartQuoteBody, { items, fulfillment: 'pickup' });
  });
  it('slots query needs a real date', () => {
    pass(req.SlotsQuery, { date: '2028-02-29' });
    fail(req.SlotsQuery, { date: '2027-02-29' });
  });
});

describe('auth bodies', () => {
  it('enforces the 8-72 password rule', () => {
    const b = { name: 'A', email: 'a@b.co' };
    fail(req.RegisterBody, { ...b, password: 'short' });
    fail(req.RegisterBody, { ...b, password: 'x'.repeat(73) });
    pass(req.RegisterBody, { ...b, password: 'x'.repeat(72) });
  });
  it('registration cannot choose a role', () => {
    const r = req.RegisterBody.parse({ name: 'A', email: 'a@b.co', password: 'longenough', role: 'admin' });
    expect(r).not.toHaveProperty('role');
  });
  it('staff creation cannot create customers', () => {
    fail(req.CreateStaffBody, { name: 'A', email: 'a@b.co', role: 'customer' });
    expect(req.CreateStaffBody.parse({ name: 'A', email: 'a@b.co' }).role).toBe('staff');
  });
});

describe('agent chat', () => {
  const m = (role: string, content = 'hi') => ({ role, content });
  it('accepts 1-30 user/assistant turns and rejects system turns', () => {
    pass(req.ChatBody, { messages: [m('user')] });
    fail(req.ChatBody, { messages: [m('system')] });
    fail(req.ChatBody, { messages: [] });
    fail(req.ChatBody, { messages: Array.from({ length: 31 }, () => m('user')) });
    fail(req.ChatBody, { messages: [m('user', '')] });
    fail(req.ChatBody, { messages: [m('user', 'x'.repeat(4001))] });
  });
});

describe('admin bodies', () => {
  it('cancelling requires a reason', () => {
    fail(req.OrderStatusBody, { status: 'cancelled' });
    pass(req.OrderStatusBody, { status: 'cancelled', cancelReason: 'Out of stock' });
    pass(req.OrderStatusBody, { status: 'confirmed' });
    fail(req.BulkStatusBody, { ids: [oid], status: 'cancelled' });
  });
  it('rejects unknown statuses and empty patches', () => {
    fail(req.OrderStatusBody, { status: 'shipped' });
    fail(req.MenuPatchBody, {});
    fail(req.UserPatchBody, {});
  });
  it('stats custom range needs ordered from/to', () => {
    fail(req.StatsQuery, { range: 'custom' });
    fail(req.StatsQuery, { range: 'custom', from: '2026-02-02', to: '2026-02-01' });
    pass(req.StatsQuery, { range: 'custom', from: '2026-02-01', to: '2026-02-02' });
    expect(req.StatsQuery.parse({}).range).toBe('7d');
  });
  it('settings: exactly 7 weekly hours, http(s) social links only, bounded tax', () => {
    const h = (d: number) => ({ day: d, open: '10:00', close: '14:00', closed: false });
    fail(req.SettingsPatchBody, { weeklyHours: [0, 1, 2].map(h) });
    pass(req.SettingsPatchBody, { weeklyHours: [0, 1, 2, 3, 4, 5, 6].map(h) });
    fail(req.SettingsPatchBody, { socialLinks: [{ platform: 'x', url: 'javascript:alert(1)' }] });
    fail(req.SettingsPatchBody, { taxRateBps: 10001 });
    fail(req.SettingsPatchBody, { currency: 'ZZZ' });
    fail(req.SettingsPatchBody, { timezone: 'Mars/Base' });
  });
  it('home content CTA must be site-relative or http(s)', () => {
    const base = { hero: { eyebrow: '', headline: '', subheadline: '', imageMediaId: null, primaryCta: { label: 'Go', href: 'javascript:x' }, secondaryCta: null }, trustItems: [], howItWorks: [], whyUs: [], cateringBanner: { active: false, title: '', body: '', imageMediaId: null }, finalCta: { title: '', body: '' } };
    fail(req.HomeContentBody, base);
    pass(req.HomeContentBody, { ...base, hero: { ...base.hero, primaryCta: { label: 'Menu', href: '/menu' } } });
    fail(req.HomeContentBody, { ...base, hero: { ...base.hero, primaryCta: { label: 'Menu', href: '//evil.test' } } });
  });
});

describe('inquiries', () => {
  it('honeypot is accepted by the schema (the handler silently drops it)', () => {
    const b = { name: 'A', email: 'a@b.co', message: 'hi' };
    pass(req.ContactBody, b);
    pass(req.ContactBody, { ...b, website: '' });
    pass(req.ContactBody, { ...b, website: 'http://spam' });
  });
  it('catering needs a real date and guests', () => {
    const b = { name: 'A', phone: '5550100', email: 'a@b.co', eventDate: '2026-09-01', guests: 20, message: 'hi' };
    pass(req.CateringBody, b);
    fail(req.CateringBody, { ...b, guests: 0 });
    fail(req.CateringBody, { ...b, eventDate: '2026-13-01' });
  });
});

describe('setup', () => {
  it('requires token, admin and valid business settings', () => {
    const b = { setupToken: 't', admin: { name: 'A', email: 'a@b.co', password: 'longenough' }, business: { businessName: 'K', currency: 'USD', timezone: 'America/New_York' } };
    pass(req.SetupBody, b);
    fail(req.SetupBody, { ...b, setupToken: '' });
    fail(req.SetupBody, { ...b, business: { ...b.business, timezone: 'Nope/Zone' } });
  });
});
