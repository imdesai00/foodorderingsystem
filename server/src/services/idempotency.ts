import { eq, sql } from 'drizzle-orm';
import type { Tx } from '../db/client.js';
import { orders } from '../db/schema.js';
import { ApiError } from '../lib/ApiError.js';
import { canonicalJson, sha256 } from '../lib/crypto.js';

/** The stored key: SHA-256 of the caller's scope and the client's Idempotency-Key, so keys never collide across customers. */
export const keyHashOf = (scope: string, clientKey: string): string => sha256(`${scope}\n${clientKey}`);
/** Tells "same key, same body" (replay) from "same key, different body" (conflict). */
export const requestHashOf = (body: unknown): string => sha256(canonicalJson(body));

/**
 * First statement of the order transaction when a key is given. The transaction-scoped advisory lock serialises every request
 * carrying the same key: duplicates simply wait for the first one to commit, then find its order here and replay it.
 * There is no lock row to leak, so a crashed request can never block its retries.
 */
export async function lockAndFindOrder(tx: Tx, keyHash: string, requestHash: string): Promise<typeof orders.$inferSelect | undefined> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${keyHash}, 0))`);
  const [existing] = await tx.select().from(orders).where(eq(orders.idempotencyKey, keyHash));
  if (existing && existing.idempotencyRequestHash !== requestHash) throw ApiError.of('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different order');
  return existing;
}
