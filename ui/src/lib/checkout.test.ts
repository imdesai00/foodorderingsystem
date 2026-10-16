import { describe, expect, it } from 'vitest';
import { bodyFingerprint, buildOrderBody, emptyCheckout, firstErrorField, validateCheckout, type CheckoutValues } from './checkout';
import { friendlyIssue, passwordStrength, issuesToErrors } from './form';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const lines = [{ dishId: A, quantity: 2 }];
const pickup: CheckoutValues = { ...emptyCheckout, name: 'Pat Guest', email: 'pat@example.test', phone: '+15550100', slotDate: '2026-07-02', slotStart: '12:00' };
const delivery: CheckoutValues = { ...emptyCheckout, name: 'Pat Guest', email: 'pat@example.test', phone: '+15550100', fulfillment: 'delivery', postalCode: '10001', line1: '1 Main St', city: 'New York' };

describe('buildOrderBody', () => {
  it('shapes a pickup order and never includes prices', () => {
    const body = buildOrderBody(pickup, lines);
    expect(body).toEqual({ customer: { name: 'Pat Guest', email: 'pat@example.test', phone: '+15550100' }, fulfillment: 'pickup', pickupSlot: { date: '2026-07-02', start: '12:00' }, items: [{ dishId: A, quantity: 2 }], source: 'web' });
    expect(JSON.stringify(body)).not.toMatch(/price|total|cents/i);
  });
  it('shapes a delivery order with optional fields only when present, and trims', () => {
    const body = buildOrderBody({ ...delivery, name: '  Pat  ', line2: ' Apt 4 ', notes: ' Ring twice ' }, lines);
    expect(body).toMatchObject({ customer: { name: 'Pat' }, delivery: { line1: '1 Main St', line2: 'Apt 4', city: 'New York', postalCode: '10001' }, addressNotes: 'Ring twice' });
    expect(body).not.toHaveProperty('pickupSlot');
    expect(buildOrderBody(delivery, lines)).not.toHaveProperty('addressNotes');
    expect((buildOrderBody(delivery, lines) as { delivery: object }).delivery).not.toHaveProperty('line2');
  });
  it('can mark an assistant-originated order', () => {
    expect(buildOrderBody(pickup, lines, 'agent')).toMatchObject({ source: 'agent' });
  });
});

describe('validateCheckout (uses the server schema from @gl/shared)', () => {
  it('accepts complete pickup and delivery details', () => {
    expect(validateCheckout(pickup, lines).ok).toBe(true);
    expect(validateCheckout(delivery, lines).ok).toBe(true);
  });
  it('requires name, email and phone with plain-language messages mapped to the right fields', () => {
    const r = validateCheckout({ ...pickup, name: '', email: 'nope', phone: '' }, lines);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.name).toBe('Name is required.');
      expect(r.errors.email).toBe('Enter a valid email address.');
      expect(r.errors.phone).toBeTruthy();
      expect(Object.values(r.errors).join(' ')).not.toMatch(/expected|string|>=/i);
    }
  });
  it('pickup needs a date and then a time', () => {
    let r = validateCheckout({ ...pickup, slotDate: '', slotStart: '' }, lines);
    expect(!r.ok && r.errors.slotDate).toBe('Choose a pickup date.');
    r = validateCheckout({ ...pickup, slotStart: '' }, lines);
    expect(!r.ok && r.errors.slotStart).toBe('Choose a pickup time.');
  });
  it('delivery needs postal code, street and city', () => {
    const r = validateCheckout({ ...delivery, postalCode: '', line1: '', city: '' }, lines);
    expect(r.ok).toBe(false);
    if (!r.ok) { expect(r.errors.postalCode).toBe('Enter your postal code.'); expect(r.errors.line1).toBeTruthy(); expect(r.errors.city).toBeTruthy(); }
  });
  it('rejects an empty cart and over-long notes', () => {
    const r1 = validateCheckout(pickup, []);
    expect(!r1.ok && r1.errors.items).toBeTruthy();
    const r2 = validateCheckout({ ...pickup, notes: 'x'.repeat(2001) }, lines);
    expect(!r2.ok && r2.errors.notes).toMatch(/at most 2000/);
  });
  it('reports the first problem in on-screen order', () => {
    const r = validateCheckout({ ...pickup, email: '', phone: '' }, lines);
    expect(!r.ok && firstErrorField(r.errors)).toBe('email');
    expect(firstErrorField({})).toBeUndefined();
  });
  it('rejects a stuffed-in HTML name? The server sanitises; the client only enforces the length rule', () => {
    expect(validateCheckout({ ...pickup, name: 'x'.repeat(121) }, lines).ok).toBe(false);
  });
});

describe('bodyFingerprint', () => {
  it('is independent of key order, and changes when the order changes', () => {
    const a = buildOrderBody(pickup, lines);
    const reordered = JSON.parse(JSON.stringify(a), (_k, v) => v) as Record<string, unknown>;
    expect(bodyFingerprint(a)).toBe(bodyFingerprint(Object.fromEntries(Object.entries(reordered).reverse())));
    expect(bodyFingerprint(a)).not.toBe(bodyFingerprint(buildOrderBody({ ...pickup, slotStart: '12:30' }, lines)));
    expect(bodyFingerprint(a)).not.toBe(bodyFingerprint(buildOrderBody(pickup, [{ dishId: A, quantity: 3 }])));
  });
});

describe('friendly messages and password strength', () => {
  it('turns issue codes into plain language', () => {
    const e = issuesToErrors([{ code: 'too_small', origin: 'string', minimum: 8, path: ['pw'], message: 'x' } as never], { pw: { field: 'pw', label: 'Password' } });
    expect(e.pw).toBe('Password must be at least 8 characters.');
    expect(friendlyIssue({ code: 'invalid_type', path: [], message: 'x' } as never, 'Name')).toBe('Name is required.');
  });
  it('rates length first and penalises obvious passwords', () => {
    expect(passwordStrength('short').label).toBe('Too short');
    expect(passwordStrength('password1234').score).toBeLessThanOrEqual(1);
    expect(passwordStrength('aaaaaaaaaaaaaaaa').score).toBeLessThanOrEqual(1);
    expect(passwordStrength('correct-horse-battery').score).toBeGreaterThanOrEqual(3);
    expect(passwordStrength('Tr0ub4dor&3-and-more').label).toBe('Strong');
  });
});
