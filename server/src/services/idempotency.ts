import { IdempotencyLock } from '../models/index.js';
import { ApiError } from '../lib/ApiError.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const POLL_MS = 100;
const MAX_POLLS = 50; // 5 s

/**
 * Runs `work` at most once per key. Concurrent duplicates wait for the original and then receive its stored result via
 * `lookup`; a duplicate with a different body fails fast. `lookup` must throw IDEMPOTENCY_KEY_REUSED on a body mismatch.
 */
export async function runIdempotent<T>(key: string | undefined, requestHash: string, lookup: () => Promise<T | undefined>, work: () => Promise<T>): Promise<T> {
  if (!key) return work();
  const known = await lookup();
  if (known) return known;

  for (let polls = 0; ; polls++) {
    try {
      await IdempotencyLock.create({ _id: key, requestHash });
      break;
    } catch (e) {
      if ((e as { code?: number }).code !== 11000) throw e;
      const holder = await IdempotencyLock.findById(key);
      if (holder && holder.requestHash !== requestHash) throw ApiError.of('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key is already being used for a different order');
      const done = await lookup();
      if (done) return done;
      if (polls >= MAX_POLLS) throw ApiError.of('IDEMPOTENCY_IN_PROGRESS', 'Your original request is still being processed. Please wait a moment.');
      await sleep(POLL_MS);
    }
  }
  try {
    const raced = await lookup(); // the original may have finished between our last check and taking the lock
    return raced ?? (await work());
  } finally {
    await IdempotencyLock.deleteOne({ _id: key });
  }
}
