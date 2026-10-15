import { Schema, model } from 'mongoose';
import { CATERING_STATUSES, CONTACT_STATUSES, LIMITS } from '@gl/shared';
import { baseOptions, emailField, intField, moneyField, objectIdRef } from './_shared.js';
import { text } from '../lib/sanitize.js';
import type { CateringAttrs, ContactAttrs } from './types.js';
export type { CateringAttrs, ContactAttrs };

const replySchema = new Schema(
  {
    body: { type: String, required: true, trim: true, minlength: 1, maxlength: LIMITS.freeText, set: text() },
    sentAt: { type: Date, required: true, default: () => new Date() },
    byUserId: objectIdRef('User', true),
  },
  { _id: true },
);

const cateringSchema = new Schema<CateringAttrs>(
  {
    name: { type: String, required: true, trim: true, maxlength: LIMITS.name, set: text(LIMITS.name) },
    phone: { type: String, required: true, trim: true, maxlength: LIMITS.phone },
    email: emailField(),
    eventDate: { type: Date, required: true },
    eventType: { type: String, trim: true, maxlength: LIMITS.name, set: text(LIMITS.name) },
    guests: intField({ required: true, min: 1, max: 10000 }),
    budgetCents: moneyField(false),
    preferences: { type: String, default: '', trim: true, maxlength: LIMITS.freeText, set: text() },
    message: { type: String, default: '', trim: true, maxlength: LIMITS.freeText, set: text() },
    status: { type: String, enum: [...CATERING_STATUSES], default: 'new', required: true },
    quotedAmountCents: moneyField(false),
    adminNotes: { type: String, default: '', trim: true, maxlength: LIMITS.freeText, set: text() },
    replies: { type: [replySchema], default: [] },
  },
  baseOptions(),
);
cateringSchema.index({ status: 1, createdAt: -1 });
cateringSchema.index({ eventDate: 1 });

const contactSchema = new Schema<ContactAttrs>(
  {
    name: { type: String, required: true, trim: true, maxlength: LIMITS.name, set: text(LIMITS.name) },
    email: emailField(),
    phone: { type: String, trim: true, maxlength: LIMITS.phone },
    message: { type: String, required: true, trim: true, minlength: 1, maxlength: LIMITS.freeText, set: text() },
    status: { type: String, enum: [...CONTACT_STATUSES], default: 'new', required: true },
    readAt: { type: Date },
    replies: { type: [replySchema], default: [] },
  },
  baseOptions(),
);
contactSchema.index({ status: 1, createdAt: -1 });

export const CateringRequest = model('CateringRequest', cateringSchema);
export const ContactMessage = model('ContactMessage', contactSchema);
