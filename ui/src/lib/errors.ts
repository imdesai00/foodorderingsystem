import type { ErrorCode } from '@gl/shared';

/** Friendly copy per API error code. Raw server messages are never shown to people. */
const FRIENDLY: Record<ErrorCode | 'NETWORK' | 'UNKNOWN', string> = {
  VALIDATION_ERROR: 'Some of the details need another look.',
  BAD_REQUEST: 'We could not understand that request.',
  IDEMPOTENCY_KEY_REQUIRED: 'Something went wrong sending your order. Please try again.',
  TOKEN_INVALID: 'This link is invalid or has expired.',
  UPLOAD_INVALID: 'That file is not a usable image.',
  AUTH_REQUIRED: 'Please sign in to continue.',
  AUTH_INVALID_CREDENTIALS: 'That email and password do not match.',
  FORBIDDEN: 'You do not have access to this.',
  CSRF_INVALID: 'Your session expired. Please try again.',
  EMAIL_NOT_VERIFIED: 'Please verify your email to see your orders.',
  SETUP_TOKEN_INVALID: 'That setup token is not correct.',
  NOT_FOUND: 'We could not find that.',
  CONFLICT: 'That is already in use.',
  EMAIL_TAKEN: 'An account with that email already exists.',
  SETUP_ALREADY_DONE: 'Setup has already been completed.',
  IDEMPOTENCY_KEY_REUSED: 'That order was already submitted with different details. Please review and try again.',
  IDEMPOTENCY_IN_PROGRESS: 'Your order is still being processed. Please wait a moment.',
  ORDER_NOT_CANCELLABLE: 'This order can no longer be cancelled online. Please contact us.',
  ORDER_INVALID_TRANSITION: 'That change is not possible for this order.',
  MEDIA_IN_USE: 'That image is still in use.',
  CATEGORY_IN_USE: 'That category still has dishes.',
  LAST_ADMIN: 'There must always be at least one active admin.',
  SELF_MODIFICATION_FORBIDDEN: 'You cannot change your own role or access.',
  PAYLOAD_TOO_LARGE: 'That is too much data to send at once.',
  UPLOAD_TOO_LARGE: 'That file is too large.',
  UNSUPPORTED_MEDIA_TYPE: 'That file type is not supported.',
  ORDER_UNKNOWN_DISH: 'Some dishes in your cart are no longer on the menu.',
  ORDER_DISH_UNAVAILABLE: 'Some dishes in your cart are unavailable right now.',
  ORDERS_CLOSED: 'We are not taking orders right now.',
  ORDER_BELOW_MINIMUM: 'Your order is below the minimum.',
  ORDER_SLOT_UNAVAILABLE: 'That pickup time is no longer available. Please choose another.',
  ORDER_OUT_OF_DELIVERY_ZONE: 'Sorry, we do not deliver to that postal code yet.',
  RATE_LIMITED: 'Too many attempts. Please wait a moment and try again.',
  INTERNAL_ERROR: 'Something went wrong on our side. Please try again.',
  AI_UPSTREAM: 'The assistant is having trouble. Please try again.',
  AI_DISABLED: 'The assistant is not available.',
  SERVICE_UNAVAILABLE: 'The service is temporarily unavailable.',
  NETWORK: 'We could not reach the server. Check your connection and try again.',
  UNKNOWN: 'Something went wrong. Please try again.',
};

export interface FieldIssue { path: string[]; message: string }

export class ApiHttpError extends Error {
  readonly friendly: string;
  constructor(readonly status: number, readonly code: ErrorCode | 'NETWORK' | 'UNKNOWN', readonly details?: unknown, serverMessage?: string) {
    super(serverMessage ?? code);
    this.name = 'ApiHttpError';
    this.friendly = FRIENDLY[code] ?? FRIENDLY.UNKNOWN;
  }
  /** Per-field validation messages from a VALIDATION_ERROR, keyed by dotted path. */
  get fieldErrors(): Record<string, string> {
    if (this.code !== 'VALIDATION_ERROR' || !Array.isArray(this.details)) return {};
    const out: Record<string, string> = {};
    for (const i of this.details as FieldIssue[]) if (Array.isArray(i.path)) out[i.path.join('.')] ??= i.message;
    return out;
  }
}

/** The one place UI code turns an unknown thrown value into text for a person. */
export function messageFor(err: unknown): string {
  return err instanceof ApiHttpError ? err.friendly : FRIENDLY.UNKNOWN;
}
export const isCode = (err: unknown, ...codes: string[]): err is ApiHttpError => err instanceof ApiHttpError && codes.includes(err.code);
