import { Schema, model, type HydratedDocument } from 'mongoose';
import { FULFILLMENT_TYPES, LIMITS, ORDER_SOURCES, ORDER_STATUSES, PATTERNS, canTransition, computeTotals } from '@gl/shared';
import { baseOptions, dateStringField, emailField, intField, moneyField, objectIdRef, timeField } from './_shared.js';
import { text } from '../lib/sanitize.js';
import type { OrderAttrs } from './types.js';
export type { OrderAttrs };

const itemSchema = new Schema(
  {
    dishId: objectIdRef('MenuItem', true),
    name: { type: String, required: true, trim: true, maxlength: LIMITS.name },
    quantity: intField({ required: true, min: 1, max: LIMITS.maxLineQuantity }),
    unitPriceCents: moneyField(),
    lineTotalCents: moneyField(),
  },
  { _id: false },
);

const historySchema = new Schema(
  {
    status: { type: String, enum: [...ORDER_STATUSES], required: true },
    at: { type: Date, required: true, default: () => new Date() },
    byUserId: objectIdRef('User'),
    note: { type: String, trim: true, maxlength: LIMITS.freeText, set: text() },
  },
  { _id: false },
);

const pickupSlotSchema = new Schema({ date: dateStringField(), start: timeField, end: timeField }, { _id: false });

const addressSchema = new Schema(
  {
    line1: { type: String, required: true, trim: true, maxlength: LIMITS.shortText, set: text(LIMITS.shortText) },
    line2: { type: String, trim: true, maxlength: LIMITS.shortText, set: text(LIMITS.shortText) },
    city: { type: String, required: true, trim: true, maxlength: LIMITS.name, set: text(LIMITS.name) },
    postalCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 20 },
  },
  { _id: false },
);

const orderSchema = new Schema<OrderAttrs>(
  {
    orderNumber: { type: String, required: true, match: PATTERNS.orderNumber, immutable: true },
    userId: objectIdRef('User'),
    guestAccessTokenHash: { type: String, select: false },
    customerName: { type: String, required: true, trim: true, maxlength: LIMITS.name, set: text(LIMITS.name) },
    customerEmail: emailField(),
    customerPhone: { type: String, required: true, trim: true, maxlength: LIMITS.phone },
    fulfillment: { type: String, enum: [...FULFILLMENT_TYPES], required: true },
    pickupSlot: { type: pickupSlotSchema },
    deliveryAddress: { type: addressSchema },
    deliveryZoneName: { type: String, trim: true, maxlength: LIMITS.name },
    addressNotes: { type: String, default: '', trim: true, maxlength: LIMITS.freeText, set: text() },
    items: {
      type: [itemSchema],
      required: true,
      validate: { validator: (a: unknown[]) => a.length >= 1 && a.length <= LIMITS.maxOrderLines, message: `an order needs 1-${LIMITS.maxOrderLines} lines` },
    },
    subtotalCents: moneyField(),
    deliveryFeeCents: { ...moneyField(), default: 0 },
    taxCents: { ...moneyField(), default: 0 },
    totalCents: moneyField(),
    // Snapshots so historical tax stays explainable after Settings change (spec addition, see DATABASE.md).
    taxRateBps: { ...intField({ required: true, min: 0, max: 10000 }), default: 0 },
    taxAppliesToDeliveryFee: { type: Boolean, required: true, default: false },
    currency: { type: String, required: true, uppercase: true, match: PATTERNS.currency },
    status: { type: String, enum: [...ORDER_STATUSES], required: true, default: 'pending' },
    statusHistory: {
      type: [historySchema],
      default: [],
      validate: { validator: (a: unknown[]) => a.length <= LIMITS.maxStatusHistory, message: 'statusHistory too long' },
    },
    cancelReason: { type: String, trim: true, maxlength: LIMITS.freeText, set: text() },
    internalNotes: { type: String, default: '', trim: true, maxlength: LIMITS.freeText, set: text() },
    source: { type: String, enum: [...ORDER_SOURCES], default: 'web', required: true },
    // SHA-256 of (scope + client Idempotency-Key). Unique + sparse.
    idempotencyKey: { type: String, maxlength: 128 },
    // SHA-256 of the canonical request body, to tell "same key + same body" from "same key + different body".
    idempotencyRequestHash: { type: String, select: false, maxlength: 128 },
  },
  baseOptions(),
);

orderSchema.index({ orderNumber: 1 }, { unique: true });
orderSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });
orderSchema.index({ userId: 1, createdAt: -1 });
orderSchema.index({ customerEmail: 1, createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ 'pickupSlot.date': 1, 'pickupSlot.start': 1 });
orderSchema.index({ createdAt: -1 });

export type OrderDoc = HydratedDocument<OrderAttrs>;

orderSchema.pre('validate', function (this: OrderDoc) {
  // fulfillment-specific shape
  if (this.fulfillment === 'pickup') {
    if (!this.pickupSlot) this.invalidate('pickupSlot', 'pickupSlot is required for pickup orders');
    if (this.deliveryAddress) this.invalidate('deliveryAddress', 'deliveryAddress must be empty for pickup orders');
    if (this.deliveryFeeCents !== 0) this.invalidate('deliveryFeeCents', 'pickup orders have no delivery fee');
  } else if (this.fulfillment === 'delivery') {
    if (!this.deliveryAddress) this.invalidate('deliveryAddress', 'deliveryAddress is required for delivery orders');
    if (!this.deliveryZoneName) this.invalidate('deliveryZoneName', 'deliveryZoneName is required for delivery orders');
    if (this.pickupSlot) this.invalidate('pickupSlot', 'pickupSlot must be empty for delivery orders');
  }

  // money invariants
  let subtotal = 0;
  for (const [i, line] of this.items.entries()) {
    if (line.lineTotalCents !== line.quantity * line.unitPriceCents) this.invalidate(`items.${i}.lineTotalCents`, 'lineTotalCents must equal quantity * unitPriceCents');
    subtotal += line.lineTotalCents;
  }
  if (this.subtotalCents !== subtotal) this.invalidate('subtotalCents', 'subtotalCents must equal the sum of line totals');
  if (Number.isSafeInteger(this.subtotalCents) && Number.isSafeInteger(this.deliveryFeeCents)) {
    const expected = computeTotals({
      subtotalCents: this.subtotalCents,
      deliveryFeeCents: this.deliveryFeeCents,
      taxRateBps: this.taxRateBps,
      taxAppliesToDeliveryFee: this.taxAppliesToDeliveryFee,
    });
    if (this.taxCents !== expected.taxCents) this.invalidate('taxCents', `taxCents must be ${expected.taxCents} for the snapshotted rate`);
    if (this.totalCents !== expected.totalCents) this.invalidate('totalCents', 'totalCents must equal subtotal + delivery fee + tax');
  }

  // status invariants
  if (this.isNew && this.statusHistory.length === 0) this.statusHistory.push({ status: this.status, at: new Date() });
  const hist = this.statusHistory;
  if (hist.length === 0 || hist[hist.length - 1]?.status !== this.status) this.invalidate('status', 'status must equal the last statusHistory entry');
  for (let i = 1; i < hist.length; i++) {
    const from = hist[i - 1]?.status;
    const to = hist[i]?.status;
    if (from && to && !canTransition(from, to)) this.invalidate('statusHistory', `illegal transition ${from} -> ${to}`);
  }
  if (this.status === 'cancelled' && !this.cancelReason) this.invalidate('cancelReason', 'cancelReason is required when cancelling');
});

export const Order = model('Order', orderSchema);
