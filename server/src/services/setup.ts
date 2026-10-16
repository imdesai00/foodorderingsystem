import { eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { LIMITS, isValidCurrency, isValidTimezone, type req } from '@gl/shared';
import { db } from '../db/client.js';
import * as t from '../db/schema.js';
import type { AuthUser } from '../db/types.js';
import { ApiError } from '../lib/ApiError.js';
import { safeEqual } from '../lib/crypto.js';
import { requiredText, sanitizeText } from '../lib/sanitize.js';
import type { AppContext } from '../context.js';
import { AUTH_USER_COLUMNS, hashPassword } from './auth.js';

export const needsSetup = async (): Promise<boolean> => (await db.select({ id: t.users.id }).from(t.users).where(eq(t.users.role, 'admin')).limit(1)).length === 0;

const done = () => ApiError.of('SETUP_ALREADY_DONE', 'Setup has already been completed');

/**
 * First-run setup. One transaction takes an advisory lock, re-verifies that zero admins exist, then creates the admin, the
 * settings row (shop closed), its seven closed weekday rows and an empty home-content row. Simultaneous requests queue on the
 * lock; the first commits, the rest see an admin and get SETUP_ALREADY_DONE. A failure rolls everything back, lock included.
 */
export async function runSetup(ctx: AppContext, body: z.infer<typeof req.SetupBody>): Promise<AuthUser> {
  if (!ctx.config.setupToken || !safeEqual(body.setupToken, ctx.config.setupToken)) throw ApiError.of('SETUP_TOKEN_INVALID', 'Setup token is incorrect');
  const { admin, business } = body;
  if (!isValidCurrency(business.currency) || !isValidTimezone(business.timezone)) throw ApiError.of('VALIDATION_ERROR', 'Validation failed', [{ path: ['business'], message: 'unknown currency or timezone' }]);
  if (!(await needsSetup())) throw done();
  const passwordHash = await hashPassword(ctx, admin.password); // slow on purpose; kept outside the lock
  const name = requiredText(admin.name, LIMITS.name, 'admin.name');
  const businessName = requiredText(business.businessName, LIMITS.name, 'business.businessName');

  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('gl:setup', 0))`);
    if ((await tx.select({ id: t.users.id }).from(t.users).where(eq(t.users.role, 'admin')).limit(1)).length) throw done();
    const [user] = await tx.insert(t.users).values({ name, email: admin.email, passwordHash, role: 'admin', emailVerified: true }).returning(AUTH_USER_COLUMNS);
    await tx.insert(t.settings).values({
      businessName, currency: business.currency, timezone: business.timezone,
      ...(business.locale ? { locale: business.locale } : {}), ...(business.phone ? { phone: business.phone } : {}),
      ...(business.email ? { email: business.email } : {}), ...(business.address ? { address: sanitizeText(business.address, LIMITS.shortText) } : {}),
    }).onConflictDoNothing();
    await tx.insert(t.businessHours).values([0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, openTime: '09:00', closeTime: '17:00', closed: true }))).onConflictDoNothing();
    await tx.insert(t.homeContent).values({}).onConflictDoNothing();
    return user!;
  });
}
