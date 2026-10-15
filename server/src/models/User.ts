import { Schema, model, type HydratedDocument } from 'mongoose';
import { LIMITS, ROLES } from '@gl/shared';
import { baseOptions, emailField } from './_shared.js';
import { text } from '../lib/sanitize.js';
import type { UserAttrs } from './types.js';
export type { UserAttrs };

const addressSchema = new Schema(
  {
    label: { type: String, required: true, trim: true, maxlength: LIMITS.label, set: text(LIMITS.label) },
    line1: { type: String, required: true, trim: true, maxlength: LIMITS.shortText, set: text(LIMITS.shortText) },
    line2: { type: String, trim: true, maxlength: LIMITS.shortText, set: text(LIMITS.shortText) },
    city: { type: String, required: true, trim: true, maxlength: LIMITS.name, set: text(LIMITS.name) },
    postalCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 20 },
    notes: { type: String, trim: true, maxlength: LIMITS.freeText, set: text() },
  },
  { _id: true },
);

const userSchema = new Schema<UserAttrs>(
  {
    email: emailField(),
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: LIMITS.name, set: text(LIMITS.name) },
    phone: { type: String, trim: true, maxlength: LIMITS.phone },
    // bcrypt hash only. select:false so it is never loaded by accident.
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: [...ROLES], default: 'customer', required: true },
    isActive: { type: Boolean, default: true },
    isVip: { type: Boolean, default: false },
    emailVerified: { type: Boolean, default: false },
    emailVerificationTokenHash: { type: String, select: false },
    emailVerificationTokenExpiresAt: { type: Date, select: false },
    passwordResetTokenHash: { type: String, select: false },
    passwordResetTokenExpiresAt: { type: Date, select: false },
    // Incremented on password change, deactivation or role change. JWTs with an older value are rejected.
    tokenVersion: { type: Number, default: 0, min: 0, validate: { validator: Number.isInteger, message: 'tokenVersion must be an integer' } },
    savedAddresses: {
      type: [addressSchema],
      default: [],
      validate: { validator: (a: unknown[]) => a.length <= LIMITS.maxSavedAddresses, message: `at most ${LIMITS.maxSavedAddresses} saved addresses` },
    },
    notificationsSeenAt: { type: Date },
    lastLoginAt: { type: Date },
  },
  baseOptions(),
);

userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ role: 1, isActive: 1 });
// Fast "who are the admins" and the last-active-admin guard.
userSchema.index({ createdAt: -1 });

export type UserDoc = HydratedDocument<UserAttrs>;
export const User = model('User', userSchema);
