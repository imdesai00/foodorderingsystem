import mongoose, { Schema, type SchemaOptions } from 'mongoose';
import validator from 'validator';
import { PATTERNS } from '@gl/shared';
import { isValidDateString } from '@gl/shared';

/** Fields that must never be serialized to API responses. */
const HIDDEN = new Set(['__v', 'passwordHash', 'emailVerificationTokenHash', 'passwordResetTokenHash', 'guestAccessTokenHash', 'idempotencyRequestHash']);

export const baseOptions = <T>(extra: SchemaOptions<T> = {}): SchemaOptions<T> => ({
  timestamps: true,
  toJSON: {
    virtuals: true,
    versionKey: false,
    transform: (_doc, ret: Record<string, unknown>) => {
      if (ret._id !== undefined && ret.id === undefined) ret.id = String(ret._id);
      delete ret._id;
      for (const k of HIDDEN) delete ret[k];
      return ret;
    },
  },
  ...extra,
} as SchemaOptions<T>);

export const moneyField = (required = true) => ({
  type: Number,
  required,
  min: 0,
  validate: { validator: Number.isSafeInteger, message: '{PATH} must be an integer number of minor currency units' },
});

export const intField = (opts: { min?: number; max?: number; required?: boolean; default?: number } = {}) => ({
  type: Number,
  ...opts,
  validate: { validator: Number.isInteger, message: '{PATH} must be an integer' },
});

export const emailField = (required = true) => ({
  type: String,
  required,
  lowercase: true,
  trim: true,
  maxlength: 254,
  validate: { validator: (v: string) => (!required && v === '') || validator.isEmail(v), message: '{PATH} must be a valid email' },
});

export const slugField = { type: String, required: true, trim: true, lowercase: true, maxlength: 120, match: PATTERNS.slug };

export const dateStringField = (required = true) => ({
  type: String,
  required,
  validate: { validator: isValidDateString, message: '{PATH} must be a valid YYYY-MM-DD date' },
});

export const timeField = { type: String, required: true, match: PATTERNS.time };

/** Partial-index filter for "not soft-deleted". deletedAt defaults to an explicit null so `$type: 'null'` matches. Index definitions only. */
export const NOT_DELETED_INDEX = { deletedAt: { $type: 'null' } } as const;
/** Query filter for "not soft-deleted" (matches explicit null and a missing field). Mongoose cannot cast `$type` against a Date path. */
export const NOT_DELETED = { deletedAt: null } as const;
export const deletedAtField = { type: Date, default: null };

export const httpUrl = (v: string): boolean => v === '' || validator.isURL(v, { protocols: ['http', 'https'], require_protocol: true });

export const objectIdRef = (ref: string, required = false) => ({ type: Schema.Types.ObjectId, ref, required });

/**
 * With `sanitizeFilter: true` Mongoose rewrites every operator in a filter into a literal `$eq`, which neutralises injected
 * `{ $ne: ... }` objects. Server-authored operators must therefore opt in: `{ count: op({ $lt: capacity }) }`.
 * Never pass anything derived from a request through `op()`.
 */
export const op = <T extends Record<string, unknown>>(operators: T): T => mongoose.trusted(operators) as T;
