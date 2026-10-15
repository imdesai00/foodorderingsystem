import { Schema, model } from 'mongoose';
import { ORDER_NUMBER_PAD, ORDER_NUMBER_PREFIX } from '@gl/shared';

const counterSchema = new Schema({ _id: { type: String, required: true }, seq: { type: Number, required: true, default: 0 } }, { timestamps: true });
export const Counter = model('Counter', counterSchema);

export const formatOrderNumber = (seq: number): string => `${ORDER_NUMBER_PREFIX}${String(seq).padStart(ORDER_NUMBER_PAD, '0')}`;

/** Atomic: concurrent callers can never receive the same number. */
export async function nextSequence(name: string): Promise<number> {
  const doc = await Counter.findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { upsert: true, new: true, setDefaultsOnInsert: true });
  return doc.seq;
}
export const nextOrderNumber = async (): Promise<string> => formatOrderNumber(await nextSequence('order'));
