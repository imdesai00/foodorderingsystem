/**
 * Browser entry point. Everything the UI needs (enums, limits, money/time/slot/zone rules, request and response
 * schemas, error codes) without the endpoint registry or the OpenAPI builder, which are server/docs tooling.
 */
export * from './enums.js';
export * from './limits.js';
export * from './money.js';
export * from './time.js';
export * from './slots.js';
export * from './zones.js';
export { ERROR_CODES, type ErrorCode } from './api/errors.js';
export { SESSION_COOKIE, CSRF_COOKIE, CSRF_HEADER } from './api/constants.js';
export * as dto from './api/dto.js';
export * as req from './api/requests.js';
