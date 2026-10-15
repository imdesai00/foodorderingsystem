import { Schema, model } from 'mongoose';
import type { IdempotencyLockAttrs } from './types.js';
export type { IdempotencyLockAttrs };

/**
 * In-flight marker for an Idempotency-Key. Held only while one request is creating the order, so a duplicate request
 * (double click, retry) waits for the original instead of racing it. Completed orders are replayed from Order.idempotencyKey,
 * so these rows are disposable: the TTL clears any lock left behind by a crashed process.
 */
const lockSchema = new Schema<IdempotencyLockAttrs>({
  _id: { type: String, required: true },
  requestHash: { type: String, required: true },
  createdAt: { type: Date, default: () => new Date(), expires: 60 },
});

export const IdempotencyLock = model('IdempotencyLock', lockSchema);
