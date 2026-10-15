// Pure schema validation: no database connection required.
import { describe, expect, it } from 'vitest';
import { HomeContent, Settings, User, Testimonial, Faq, ServiceOffering, Media, Tag, Category, CateringRequest, ContactMessage, AuditLog } from '../../src/models/index.js';
import { buildOrder, oid, orderAttrs, settingsAttrs, userAttrs, mediaAttrs } from '../factories.js';
import { sanitizeMarkdown, sanitizeText } from '../../src/lib/sanitize.js';
import { redactSecrets } from '../../src/lib/redact.js';

const errPaths = async (doc: { validate(): Promise<void> }) => {
  try { await doc.validate(); return [] as string[]; } catch (e) { return Object.keys((e as { errors: object }).errors); }
};

describe('User', () => {
  it('lowercases email, defaults to a safe customer', async () => {
    const u = new User(userAttrs({ email: '  Foo@Example.TEST ' }));
    await u.validate();
    expect(u.email).toBe('foo@example.test');
    expect(u.role).toBe('customer');
    expect(u.isActive).toBe(true);
    expect(u.tokenVersion).toBe(0);
    expect(u.emailVerified).toBe(false);
  });
  it('rejects bad email, bad role, missing hash, negative tokenVersion', async () => {
    expect(await errPaths(new User(userAttrs({ email: 'nope' })))).toContain('email');
    expect(await errPaths(new User(userAttrs({ role: 'owner' })))).toContain('role');
    expect(await errPaths(new User({ email: 'a@b.co', name: 'x' }))).toContain('passwordHash');
    expect(await errPaths(new User(userAttrs({ tokenVersion: -1 })))).toContain('tokenVersion');
  });
  it('never serializes secrets', () => {
    const json = new User(userAttrs({ passwordResetTokenHash: 'abc', emailVerificationTokenHash: 'def' })).toJSON() as Record<string, unknown>;
    for (const k of ['passwordHash', 'passwordResetTokenHash', 'emailVerificationTokenHash', '__v', '_id']) expect(json).not.toHaveProperty(k);
    expect(json).toHaveProperty('id');
  });
  it('caps saved addresses and strips tags from labels', async () => {
    const addr = (i: number) => ({ label: `<b>Home${i}</b>`, line1: '1 Main', city: 'X', postalCode: '10001' });
    const u = new User(userAttrs({ savedAddresses: Array.from({ length: 11 }, (_, i) => addr(i)) }));
    expect(await errPaths(u)).toContain('savedAddresses');
    expect(u.savedAddresses[0]?.label).toBe('Home0');
  });
});

describe('Order invariants', () => {
  it('accepts a consistent pickup order, normalises email/currency, seeds statusHistory', async () => {
    const o = buildOrder();
    await o.validate();
    expect(o.customerEmail).toBe('pat@example.test');
    expect(o.currency).toBe('USD');
    expect(o.status).toBe('pending');
    expect(o.statusHistory.map((h) => h.status)).toEqual(['pending']);
  });
  it('rejects pickup without slot, pickup with address or fee', async () => {
    expect(await errPaths(buildOrder({ pickupSlot: undefined }))).toContain('pickupSlot');
    expect(await errPaths(buildOrder({ deliveryAddress: { line1: 'a', city: 'b', postalCode: '1' } }))).toContain('deliveryAddress');
    expect(await errPaths(buildOrder({ deliveryFeeCents: 300, totalCents: 2133 + 300 + 176 }))).toContain('deliveryFeeCents');
  });
  it('requires address + zone for delivery and forbids a slot', async () => {
    const base = { fulfillment: 'delivery', pickupSlot: undefined };
    const paths = await errPaths(buildOrder(base));
    expect(paths).toContain('deliveryAddress');
    expect(paths).toContain('deliveryZoneName');
    expect(await errPaths(buildOrder({ ...base, deliveryAddress: { line1: 'a', city: 'b', postalCode: '1' }, deliveryZoneName: 'Z', pickupSlot: { date: '2026-07-02', start: '12:00', end: '12:30' } }))).toContain('pickupSlot');
  });
  it('accepts a delivery order with a taxable fee', async () => {
    const subtotalCents = 2133, fee = 400;
    const taxCents = Math.floor((((subtotalCents + fee) * 825) + 5000) / 10000);
    const o = buildOrder({ fulfillment: 'delivery', pickupSlot: undefined, deliveryAddress: { line1: 'a', city: 'b', postalCode: '10001' }, deliveryZoneName: 'Near', deliveryFeeCents: fee, taxAppliesToDeliveryFee: true, taxCents, totalCents: subtotalCents + fee + taxCents });
    await o.validate();
  });
  it('rejects tampered money', async () => {
    const a = orderAttrs();
    expect(await errPaths(buildOrder({ subtotalCents: a.subtotalCents - 1 }))).toContain('subtotalCents');
    expect(await errPaths(buildOrder({ totalCents: a.totalCents + 1 }))).toContain('totalCents');
    expect(await errPaths(buildOrder({ taxCents: a.taxCents + 1 }))).toContain('taxCents');
    const bad = [{ ...a.items[0]!, lineTotalCents: 1 }, a.items[1]!];
    expect(await errPaths(buildOrder({ items: bad }))).toContain('items.0.lineTotalCents');
  });
  it('rejects non-integer money, zero quantity, empty items, bad order number, bad slot date', async () => {
    expect(await errPaths(buildOrder({ subtotalCents: 21.5 }))).toContain('subtotalCents');
    const a = orderAttrs();
    expect(await errPaths(buildOrder({ items: [{ ...a.items[0]!, quantity: 0, lineTotalCents: 0 }] }))).toContain('items.0.quantity');
    expect(await errPaths(buildOrder({ items: [] }))).toContain('items');
    expect(await errPaths(buildOrder({ orderNumber: 'X-1' }))).toContain('orderNumber');
    expect(await errPaths(buildOrder({ pickupSlot: { date: '2026-02-30', start: '12:00', end: '12:30' } }))).toContain('pickupSlot.date');
  });
  it('enforces status history consistency and the transition table', async () => {
    const t = (status: string, at = new Date()) => ({ status, at });
    expect(await errPaths(buildOrder({ status: 'confirmed' }))).toEqual([]); // new doc: history seeded with the initial status
    expect(await errPaths(buildOrder({ status: 'ready', statusHistory: [t('pending'), t('confirmed')] }))).toContain('status');
    expect(await errPaths(buildOrder({ status: 'ready', statusHistory: [t('pending'), t('ready')] }))).toContain('statusHistory');
    expect(await errPaths(buildOrder({ status: 'completed', statusHistory: [t('pending'), t('confirmed'), t('ready'), t('completed')] }))).toEqual([]);
    expect(await errPaths(buildOrder({ status: 'pending', statusHistory: [t('cancelled'), t('pending')] }))).toContain('statusHistory');
  });
  it('requires a reason to cancel', async () => {
    const h = [{ status: 'pending', at: new Date() }, { status: 'cancelled', at: new Date() }];
    expect(await errPaths(buildOrder({ status: 'cancelled', statusHistory: h }))).toContain('cancelReason');
    expect(await errPaths(buildOrder({ status: 'cancelled', statusHistory: h, cancelReason: 'Out of stock' }))).toEqual([]);
  });
  it('sanitises free text and hides secrets in JSON', () => {
    const o = buildOrder({ addressNotes: 'Leave at <script>alert(1)</script>door', guestAccessTokenHash: 'h', idempotencyRequestHash: 'r' });
    expect(o.addressNotes).toBe('Leave at door');
    const json = o.toJSON() as Record<string, unknown>;
    expect(json).not.toHaveProperty('guestAccessTokenHash');
    expect(json).not.toHaveProperty('idempotencyRequestHash');
  });
});

describe('Settings', () => {
  it('defaults to a fully closed, order-closed shop', async () => {
    const s = new Settings(settingsAttrs());
    await s.validate();
    expect(s._id).toBe('settings');
    expect(s.ordersOpen).toBe(false);
    expect(s.weeklyHours).toHaveLength(7);
    expect(s.weeklyHours.every((h) => h.closed)).toBe(true);
    expect(s.deliveryZones).toEqual([]);
  });
  it('rejects a wrong singleton id, unknown currency/timezone, bad tax', async () => {
    expect(await errPaths(new Settings(settingsAttrs({ _id: 'second' })))).toContain('_id');
    expect(await errPaths(new Settings(settingsAttrs({ currency: 'ZZZ' })))).toContain('currency');
    expect(await errPaths(new Settings(settingsAttrs({ timezone: 'Mars/Base' })))).toContain('timezone');
    expect(await errPaths(new Settings(settingsAttrs({ taxRateBps: 10001 })))).toContain('taxRateBps');
    expect(await errPaths(new Settings(settingsAttrs({ taxRateBps: 8.5 })))).toContain('taxRateBps');
  });
  const hours = (over: Record<number, object> = {}) => [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '10:00', close: '14:00', closed: false, ...over[day] }));
  it('validates weekly hours', async () => {
    expect(await errPaths(new Settings(settingsAttrs({ weeklyHours: hours() })))).toEqual([]);
    expect(await errPaths(new Settings(settingsAttrs({ weeklyHours: hours().slice(0, 6) })))).toContain('weeklyHours');
    expect(await errPaths(new Settings(settingsAttrs({ weeklyHours: [...hours().slice(0, 6), { day: 0, open: '10:00', close: '14:00', closed: false }] })))).toContain('weeklyHours');
    expect(await errPaths(new Settings(settingsAttrs({ weeklyHours: hours({ 2: { open: '15:00', close: '09:00' } }) })))).toContain('weeklyHours.2.close');
    expect(await errPaths(new Settings(settingsAttrs({ weeklyHours: hours({ 2: { open: '25:00' } }) })))).toContain('weeklyHours.2.open');
    // a closed day may keep any stored hours
    expect(await errPaths(new Settings(settingsAttrs({ weeklyHours: hours({ 2: { open: '15:00', close: '09:00', closed: true } }) })))).toEqual([]);
  });
  it('validates closures, zones and normalises postal codes', async () => {
    expect(await errPaths(new Settings(settingsAttrs({ closures: [{ date: '2026-12-25' }, { date: '2026-12-25' }] })))).toContain('closures');
    expect(await errPaths(new Settings(settingsAttrs({ closures: [{ date: '2026-13-01' }] })))).toContain('closures');
    const z = (name: string, postalCodes: string[]) => ({ name, postalCodes, feeCents: 300, minOrderCents: 2000 });
    const ok = new Settings(settingsAttrs({ deliveryZones: [z('Near', [' sw1a 1aa ', '10001'])] }));
    await ok.validate();
    expect(ok.deliveryZones[0]?.postalCodes).toEqual(['SW1A1AA', '10001']);
    expect(await errPaths(new Settings(settingsAttrs({ deliveryZones: [z('A', ['10001']), z('B', ['10001'])] })))).toContain('deliveryZones');
    expect(await errPaths(new Settings(settingsAttrs({ deliveryZones: [z('A', ['10001']), z('a', ['10002'])] })))).toContain('deliveryZones');
    expect(await errPaths(new Settings(settingsAttrs({ deliveryZones: [z('A', [])] })))).toContain('deliveryZones');
    expect(await errPaths(new Settings(settingsAttrs({ deliveryZones: [{ ...z('A', ['1']), feeCents: -1 }] })))).toContain('deliveryZones.0.feeCents');
  });
  it('validates pickup slot config and social links', async () => {
    expect(await errPaths(new Settings(settingsAttrs({ pickupSlots: { slotLengthMinutes: 2, leadTimeMinutes: 0, daysAhead: 7, capacityPerSlot: 1 } })))).toContain('pickupSlots.slotLengthMinutes');
    expect(await errPaths(new Settings(settingsAttrs({ pickupSlots: { slotLengthMinutes: 30, leadTimeMinutes: 0, daysAhead: 7, capacityPerSlot: 0 } })))).toContain('pickupSlots.capacityPerSlot');
    expect(await errPaths(new Settings(settingsAttrs({ socialLinks: [{ platform: 'x', url: 'javascript:alert(1)' }] })))).toContain('socialLinks.0.url');
    expect(await errPaths(new Settings(settingsAttrs({ socialLinks: [{ platform: 'x', url: 'https://example.test/me' }] })))).toEqual([]);
  });
});

describe('HomeContent', () => {
  it('is valid when completely empty (sections hide themselves) and singleton-bound', async () => {
    const h = new HomeContent({});
    await h.validate();
    expect(h._id).toBe('home');
    expect(h.trustItems).toEqual([]);
    expect(await errPaths(new HomeContent({ _id: 'other' }))).toContain('_id');
  });
  it('rejects unsafe CTA hrefs and bad icon keys', async () => {
    const paths = await errPaths(new HomeContent({ hero: { primaryCta: { label: 'Go', href: 'javascript:alert(1)' } }, trustItems: [{ icon: 'Bad Icon', label: 'x' }] }));
    expect(paths).toContain('hero.primaryCta.href');
    expect(paths).toContain('trustItems.0.icon');
    expect(await errPaths(new HomeContent({ hero: { primaryCta: { label: 'Go', href: '//evil.test' } } }))).toContain('hero.primaryCta.href');
    expect(await errPaths(new HomeContent({ hero: { primaryCta: { label: 'Menu', href: '/menu' } } }))).toEqual([]);
  });
});

describe('Content, inquiries, media, taxonomy', () => {
  it('Testimonial rating 1-5 integer', async () => {
    expect(await errPaths(new Testimonial({ quote: 'q', authorName: 'a', rating: 6 }))).toContain('rating');
    expect(await errPaths(new Testimonial({ quote: 'q', authorName: 'a', rating: 4.5 }))).toContain('rating');
    expect(await errPaths(new Testimonial({ quote: 'q', authorName: 'a', rating: 5 }))).toEqual([]);
  });
  it('Faq/Service markdown has raw HTML stripped but keeps markdown', () => {
    const f = new Faq({ question: 'q', answer: '**bold** <img src=x onerror=alert(1)> and <script>x</script>ok\n> quote' });
    expect(f.answer).toBe('**bold**  and ok\n> quote');
    const s = new ServiceOffering({ title: 't', slug: 't', summary: 's', body: '# H\n<iframe src=//x></iframe>' });
    expect(s.body).toBe('# H');
  });
  it('Service slug format', async () => {
    expect(await errPaths(new ServiceOffering({ title: 't', slug: 'Not A Slug', summary: 's' }))).toContain('slug');
  });
  it('Catering and Contact validation', async () => {
    const base = { name: 'n', phone: '1', email: 'a@b.co', eventDate: new Date(), guests: 10 };
    expect(await errPaths(new CateringRequest(base))).toEqual([]);
    expect(await errPaths(new CateringRequest({ ...base, guests: 0 }))).toContain('guests');
    expect(await errPaths(new CateringRequest({ ...base, budgetCents: 10.5 }))).toContain('budgetCents');
    expect(await errPaths(new CateringRequest({ ...base, status: 'maybe' }))).toContain('status');
    expect(await errPaths(new ContactMessage({ name: 'n', email: 'bad', message: 'hi' }))).toContain('email');
    expect(await errPaths(new ContactMessage({ name: 'n', email: 'a@b.co', message: '' }))).toContain('message');
  });
  it('Media constraints', async () => {
    expect(await errPaths(new Media(mediaAttrs()))).toEqual([]);
    expect(await errPaths(new Media(mediaAttrs({ sizeBytes: 6 * 1024 * 1024 })))).toContain('sizeBytes');
    expect(await errPaths(new Media(mediaAttrs({ mimeType: 'image/gif' })))).toContain('mimeType');
    expect(await errPaths(new Media(mediaAttrs({ variants: [{ format: 'bmp', width: 1, url: '/x' }] })))).toContain('variants.0.format');
  });
  it('Tag kind and Category slug', async () => {
    expect(await errPaths(new Tag({ name: 'n', slug: 'n', kind: 'weird' }))).toContain('kind');
    expect(await errPaths(new Category({ name: 'n', slug: 'Bad Slug' }))).toContain('slug');
  });
});

describe('AuditLog', () => {
  const base = { actorId: oid(), actorEmail: 'a@b.co', action: 'menu.update', entityType: 'MenuItem', entityId: 'x' };
  it('redacts secrets from before/after before validation completes', async () => {
    const a = new AuditLog({ ...base, changes: { before: { name: 'a', passwordHash: 'h', nested: { resetToken: 't' } }, after: { apiKey: 'k', name: 'b' } } });
    await a.validate();
    expect(a.changes.before).toEqual({ name: 'a', passwordHash: '[REDACTED]', nested: { resetToken: '[REDACTED]' } });
    expect(a.changes.after).toEqual({ apiKey: '[REDACTED]', name: 'b' });
  });
  it('has no updatedAt', () => {
    expect(AuditLog.schema.path('updatedAt')).toBeUndefined();
    expect(AuditLog.schema.path('createdAt')).toBeDefined();
  });
});

describe('sanitize + redact helpers', () => {
  it('sanitizeText strips tags, decodes entities, trims and caps', () => {
    expect(sanitizeText('  <b>hi</b> & <i>bye</i> ')).toBe('hi & bye');
    expect(sanitizeText('a'.repeat(3000))).toHaveLength(2000);
    expect(sanitizeText(undefined)).toBe('');
    expect(sanitizeText('<img src=x onerror=alert(1)>')).toBe('');
  });
  it('sanitizeMarkdown preserves markdown punctuation', () => {
    expect(sanitizeMarkdown('- a & b\n> q')).toBe('- a & b\n> q');
  });
  it('redactSecrets is deep and does not mutate', () => {
    const src = { a: { password: 'p', list: [{ token: 't', ok: 1 }] } };
    expect(redactSecrets(src)).toEqual({ a: { password: '[REDACTED]', list: [{ token: '[REDACTED]', ok: 1 }] } });
    expect(src.a.password).toBe('p');
  });
});
