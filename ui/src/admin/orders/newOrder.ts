import { req } from '@gl/shared';
import { issuesToErrors, type FieldMap } from '@/lib/form';

export interface Line { dishId: string; name: string; unitPriceCents: number; quantity: number }
export type Origin = 'phone' | 'walk-in';

export interface NewOrderValues {
  origin: Origin;
  name: string; phone: string; email: string;
  fulfillment: 'pickup' | 'delivery';
  date: string; slot: string;
  line1: string; line2: string; city: string; postalCode: string;
  addressNotes: string; internalNotes: string;
  initialStatus: 'pending' | 'confirmed';
  skipAvailabilityChecks: boolean; sendEmail: boolean;
  lines: Line[];
}

export const emptyValues = (): NewOrderValues => ({
  origin: 'phone', name: '', phone: '', email: '', fulfillment: 'pickup', date: '', slot: '',
  line1: '', line2: '', city: '', postalCode: '', addressNotes: '', internalNotes: '', initialStatus: 'confirmed',
  skipAvailabilityChecks: false, sendEmail: true, lines: [],
});

const ORIGIN_NOTE: Record<Origin, string> = { phone: 'Phone order', 'walk-in': 'Walk-in order' };

/** The contract has no phone/walk-in field (the server records source "admin"), so the origin is kept in the internal notes. */
export function composeInternalNotes(origin: Origin, notes: string): string {
  const t = notes.trim();
  return t ? `${ORIGIN_NOTE[origin]}. ${t}` : ORIGIN_NOTE[origin];
}

export function addLine(lines: Line[], dish: Omit<Line, 'quantity'>, quantity = 1): Line[] {
  const found = lines.find((l) => l.dishId === dish.dishId);
  if (found) return lines.map((l) => (l.dishId === dish.dishId ? { ...l, quantity: Math.min(99, l.quantity + quantity) } : l));
  return [...lines, { ...dish, quantity }];
}

export function buildBody(v: NewOrderValues) {
  const addressLine2 = v.line2.trim();
  return {
    customer: { name: v.name.trim(), email: v.email.trim(), phone: v.phone.trim() },
    fulfillment: v.fulfillment,
    ...(v.fulfillment === 'pickup' ? { pickupSlot: { date: v.date, start: v.slot } } : {
      delivery: { line1: v.line1.trim(), ...(addressLine2 ? { line2: addressLine2 } : {}), city: v.city.trim(), postalCode: v.postalCode.trim() },
    }),
    ...(v.addressNotes.trim() ? { addressNotes: v.addressNotes.trim() } : {}),
    items: v.lines.map((l) => ({ dishId: l.dishId, quantity: l.quantity })),
    internalNotes: composeInternalNotes(v.origin, v.internalNotes),
    initialStatus: v.initialStatus,
    ...(v.skipAvailabilityChecks ? { skipAvailabilityChecks: true } : {}),
    ...(v.sendEmail ? { sendEmail: true } : {}),
  };
}

export const FIELDS: FieldMap = {
  'customer.name': { field: 'name', label: 'Name' }, 'customer.phone': { field: 'phone', label: 'Phone' }, 'customer.email': { field: 'email', label: 'Email' },
  'pickupSlot.date': { field: 'date', label: 'Date' }, 'pickupSlot.start': { field: 'slot', label: 'Time' }, pickupSlot: { field: 'slot', label: 'Time' },
  'delivery.line1': { field: 'line1', label: 'Address' }, 'delivery.city': { field: 'city', label: 'City' }, 'delivery.postalCode': { field: 'postalCode', label: 'Postal code' },
  delivery: { field: 'line1', label: 'Address' }, items: { field: 'lines', label: 'Dishes' }, addressNotes: { field: 'addressNotes', label: 'Notes' },
};

/** Zod validation of the request body with plain-language messages keyed by form field. */
export function validate(v: NewOrderValues): { errors: Record<string, string>; body: ReturnType<typeof buildBody> } {
  const body = buildBody(v);
  const parsed = req.AdminCreateOrderBody.safeParse(body);
  const errors = parsed.success ? {} : issuesToErrors(parsed.error.issues, FIELDS);
  if (v.lines.length === 0) errors.lines = 'Add at least one dish.';
  return { errors, body };
}

/** Maps server field errors (dotted paths) onto form fields. */
export function serverFieldErrors(fieldErrors: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [path, msg] of Object.entries(fieldErrors)) {
    const key = FIELDS[path]?.field ?? FIELDS[path.split('.').slice(0, -1).join('.')]?.field;
    if (key) out[key] ??= msg;
  }
  return out;
}

export const bodyFingerprint = (body: unknown): string => JSON.stringify(body);
