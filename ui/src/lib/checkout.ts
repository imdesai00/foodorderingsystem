import { req } from '@gl/shared';
import type { z } from 'zod';
import type { CartLine } from '@/cart/cartReducer';
import { issuesToErrors, type FieldMap } from './form';

export type Fulfillment = 'pickup' | 'delivery';

export interface CheckoutValues {
  name: string;
  email: string;
  phone: string;
  fulfillment: Fulfillment;
  slotDate: string;
  slotStart: string;
  postalCode: string;
  line1: string;
  line2: string;
  city: string;
  notes: string;
}
export const emptyCheckout: CheckoutValues = { name: '', email: '', phone: '', fulfillment: 'pickup', slotDate: '', slotStart: '', postalCode: '', line1: '', line2: '', city: '', notes: '' };

export type OrderBody = z.infer<typeof req.CreateOrderBody>;

/** Shapes the form into the exact API body. Prices are never included: the server prices every order. */
export function buildOrderBody(v: CheckoutValues, lines: readonly CartLine[], source: 'web' | 'agent' = 'web'): Record<string, unknown> {
  const base = {
    customer: { name: v.name.trim(), email: v.email.trim(), phone: v.phone.trim() },
    fulfillment: v.fulfillment,
    items: lines.map((l) => ({ dishId: l.dishId, quantity: l.quantity })),
    ...(v.notes.trim() ? { addressNotes: v.notes.trim() } : {}),
    source,
  };
  return v.fulfillment === 'pickup'
    ? { ...base, pickupSlot: { date: v.slotDate, start: v.slotStart } }
    : { ...base, delivery: { line1: v.line1.trim(), ...(v.line2.trim() ? { line2: v.line2.trim() } : {}), city: v.city.trim(), postalCode: v.postalCode.trim() } };
}

/** Maps request-body paths to form fields + labels, so schema errors land on the right input in plain language. */
const FIELDS: FieldMap = {
  'customer.name': { field: 'name', label: 'Name' },
  'customer.email': { field: 'email', label: 'Email' },
  'customer.phone': { field: 'phone', label: 'Phone number' },
  'pickupSlot.date': { field: 'slotDate', label: 'Pickup date' },
  'pickupSlot.start': { field: 'slotStart', label: 'Pickup time' },
  'pickupSlot': { field: 'slotStart', label: 'Pickup time' },
  'delivery.line1': { field: 'line1', label: 'Street address' },
  'delivery.line2': { field: 'line2', label: 'Address line 2' },
  'delivery.city': { field: 'city', label: 'City' },
  'delivery.postalCode': { field: 'postalCode', label: 'Postal code' },
  'delivery': { field: 'line1', label: 'Street address' },
  'addressNotes': { field: 'notes', label: 'Notes' },
  'items': { field: 'items', label: 'Your cart' },
};

/** Order the fields appear on screen, so the first error is the first one a person meets. */
export const FIELD_ORDER = ['name', 'email', 'phone', 'slotDate', 'slotStart', 'postalCode', 'line1', 'line2', 'city', 'notes', 'items'] as const;

export type CheckoutResult = { ok: true; body: OrderBody } | { ok: false; errors: Record<string, string> };

/** Validates with the SAME schema the server uses (from @gl/shared), so the rules cannot drift. */
export function validateCheckout(v: CheckoutValues, lines: readonly CartLine[], opts: { skipSlot?: boolean } = {}): CheckoutResult {
  const raw = buildOrderBody(v, lines);
  const parsed = req.CreateOrderBody.safeParse(raw);
  if (parsed.success) return { ok: true, body: parsed.data };
  const errors = issuesToErrors(parsed.error.issues, FIELDS);
  // The schema reports a missing slot on the "fulfillment" path; show it where the person chooses the slot.
  if (v.fulfillment === 'pickup' && !opts.skipSlot) {
    if (!v.slotDate) errors.slotDate = 'Choose a pickup date.';
    else if (!v.slotStart) errors.slotStart = 'Choose a pickup time.';
  }
  if (v.fulfillment === 'delivery') {
    if (!v.postalCode.trim()) errors.postalCode = 'Enter your postal code.';
  }
  delete errors._form;
  return { ok: false, errors };
}

/** Which step's fields hold the given errors (step index 1 = details). */
export const firstErrorField = (errors: Record<string, string>): string | undefined => FIELD_ORDER.find((f) => errors[f]);

/** Stable text for "is this the same order as the one I already tried to place?" so retries reuse the Idempotency-Key. */
export function bodyFingerprint(body: unknown): string {
  const sort = (x: unknown): unknown => (Array.isArray(x) ? x.map(sort) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x as object).sort(([a], [b]) => a.localeCompare(b)).map(([k, val]) => [k, sort(val)])) : x);
  return JSON.stringify(sort(body));
}
