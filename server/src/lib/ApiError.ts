import { ERROR_CODES, type ErrorCode } from '@gl/shared';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code: ErrorCode,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Status is taken from the shared catalogue so code and HTTP status can never disagree. */
  static of(code: ErrorCode, message: string, details?: unknown): ApiError {
    return new ApiError(ERROR_CODES[code].status, message, code, details);
  }
}

export const notFound = (what = 'Resource'): ApiError => ApiError.of('NOT_FOUND', `${what} not found`);
