import { asc, desc, type AnyColumn, type SQL } from 'drizzle-orm';

export interface Page<T> { items: T[]; page: number; limit: number; total: number; totalPages: number }

export const pageOf = <T>(items: T[], total: number, page: number, limit: number): Page<T> => ({ items, page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) });

/**
 * Turns "?sort=-createdAt" into ORDER BY terms using a whitelist of sortable columns (so user input never reaches SQL as an identifier).
 * Unknown fields fall back to `fallback`. `tiebreak` keeps pagination stable when the sort column has duplicates.
 */
export function sortClause(sort: string | undefined, allowed: Record<string, AnyColumn | SQL>, fallback: SQL[], tiebreak?: AnyColumn): SQL[] {
  if (!sort) return fallback;
  const dir = sort.startsWith('-') ? desc : asc;
  const col = allowed[sort.replace(/^-/, '')];
  if (!col) return fallback;
  return tiebreak ? [dir(col), dir(tiebreak)] : [dir(col)];
}
