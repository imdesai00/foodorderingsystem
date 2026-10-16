export interface PgErr { code?: string; constraint?: string; detail?: string }

/** The driver error behind a rejected query (Drizzle wraps it in `cause`). */
export const pgErr = (e: unknown): PgErr => {
  const cause = (e as { cause?: unknown } | null)?.cause;
  return (cause && typeof cause === 'object' ? cause : e ?? {}) as PgErr;
};

/** True for a unique violation (23505), optionally on one named constraint/index. */
export const isUniqueViolation = (e: unknown, constraint?: string): boolean => {
  const p = pgErr(e);
  return p.code === '23505' && (constraint === undefined || p.constraint === constraint);
};
