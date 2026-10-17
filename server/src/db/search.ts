import { sql, type SQL } from 'drizzle-orm';
import { orders, users } from './schema.js';

/**
 * Admin search. These expressions are byte-for-byte the ones the trigram GIN indexes in drizzle/0001_extras.sql are built on,
 * so `ILIKE` against them is index-assisted. Change them only together with a migration.
 */
export const orderSearchText = sql`lower(${orders.orderNumber} || ' ' || ${orders.customerName} || ' ' || ${orders.customerEmail} || ' ' || ${orders.customerPhone})`;
export const userSearchText = sql`lower(${users.name} || ' ' || ${users.email} || ' ' || coalesce(${users.phone}, ''))`;

/** Escapes `%`, `_` and `\` so user input is matched literally inside a LIKE pattern. */
export const escapeLike = (s: string): string => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** `expr ILIKE '%term%'` with the term parameterised and escaped. */
export const containsLike = (expr: SQL, term: string): SQL => sql`${expr} ilike ${`%${escapeLike(term.toLowerCase())}%`} escape '\\'`;
