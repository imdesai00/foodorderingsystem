-- Counters for the strict rate limiters (see src/http/middleware/rateLimitStore.ts). UNLOGGED: no WAL, so hits stay cheap; a crash
-- merely resets the counters. Not part of the Drizzle schema because it is infrastructure, not application data.
CREATE UNLOGGED TABLE rate_limits (
  key text PRIMARY KEY,
  count integer NOT NULL,
  reset_at timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX rate_limits_reset_idx ON rate_limits (reset_at);
