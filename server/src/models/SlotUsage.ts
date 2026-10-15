import { Schema, model } from 'mongoose';
import { baseOptions, op, dateStringField, intField, timeField } from './_shared.js';
import type { SlotUsageAttrs } from './types.js';
export type { SlotUsageAttrs };

/**
 * One row per (date, start) pickup slot holding the number of non-cancelled orders in it.
 * Capacity is enforced by an atomic conditional $inc, so concurrent checkouts cannot oversell a slot.
 */
const slotUsageSchema = new Schema<SlotUsageAttrs>({ date: dateStringField(), start: timeField, count: intField({ default: 0, min: 0 }) }, baseOptions());
slotUsageSchema.index({ date: 1, start: 1 }, { unique: true });

export const SlotUsage = model('SlotUsage', slotUsageSchema);

/** Takes one place in the slot. Returns false (and changes nothing) when the slot is at capacity. */
export async function reserveSlot(date: string, start: string, capacity: number): Promise<boolean> {
  try {
    const doc = await SlotUsage.findOneAndUpdate({ date, start, count: op({ $lt: capacity }) }, { $inc: { count: 1 } }, { upsert: true, new: true });
    return doc !== null;
  } catch (e) {
    // The upsert collides with the unique index exactly when the row exists but count >= capacity.
    if ((e as { code?: number }).code === 11000) return false;
    throw e;
  }
}

/** Gives a place back (order cancelled or failed after reserving). Never goes below zero. */
export async function releaseSlot(date: string, start: string): Promise<void> {
  await SlotUsage.updateOne({ date, start, count: op({ $gt: 0 }) }, { $inc: { count: -1 } });
}

export const slotCount = async (date: string, start: string): Promise<number> => (await SlotUsage.findOne({ date, start }))?.count ?? 0;
