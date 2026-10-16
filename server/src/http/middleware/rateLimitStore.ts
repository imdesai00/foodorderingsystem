import type { ClientRateLimitInfo, Options, Store } from 'express-rate-limit';
import { sql } from 'drizzle-orm';
import { db } from '../../db/client.js';

/**
 * Rate-limit counters in PostgreSQL (table `rate_limits`, UNLOGGED: fast, and losing it in a crash only resets the counters),
 * so the limits hold across every API instance and survive restarts of one. One atomic upsert per hit: when the window has
 * expired the row restarts at 1, otherwise it increments, and the new count and reset time come back in the same statement.
 */
export class PgRateLimitStore implements Store {
  localKeys = false;
  prefix: string;
  private windowMs = 60_000;
  constructor(scope: string) { this.prefix = `${scope}:`; }

  init(options: Options): void { this.windowMs = options.windowMs; }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    const r = await db.execute<{ count: number; reset_at: Date | string }>(sql`
      insert into rate_limits (key, count, reset_at) values (${this.prefix + key}, 1, now() + ${this.windowMs} * interval '1 millisecond')
      on conflict (key) do update set
        count = case when rate_limits.reset_at <= now() then 1 else rate_limits.count + 1 end,
        reset_at = case when rate_limits.reset_at <= now() then now() + ${this.windowMs} * interval '1 millisecond' else rate_limits.reset_at end
      returning count, reset_at`);
    const row = r.rows[0]!;
    return { totalHits: Number(row.count), resetTime: new Date(row.reset_at) };
  }

  async decrement(key: string): Promise<void> {
    await db.execute(sql`update rate_limits set count = greatest(count - 1, 0) where key = ${this.prefix + key}`);
  }

  async resetKey(key: string): Promise<void> {
    await db.execute(sql`delete from rate_limits where key = ${this.prefix + key}`);
  }
}

/** Deletes counters whose window has ended. Run periodically; correctness never depends on it (expired rows restart on the next hit). */
export async function purgeRateLimits(): Promise<number> {
  const r = await db.execute(sql`delete from rate_limits where reset_at < now() - interval '1 minute'`);
  return r.rowCount ?? 0;
}
