import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { LIMITS, type req } from '@gl/shared';
import { db } from '../db/client.js';
import * as t from '../db/schema.js';
import { containsLike, userSearchText } from '../db/search.js';
import type { AuthUser } from '../db/types.js';
import { ApiError, notFound } from '../lib/ApiError.js';
import { randomToken } from '../lib/crypto.js';
import { pageOf } from '../lib/pagination.js';
import { isUniqueViolation } from '../lib/pgError.js';
import { requiredText } from '../lib/sanitize.js';
import type { AppContext } from '../context.js';
import { AUTH_USER_COLUMNS, hashPassword, sendPasswordReset } from './auth.js';
import type { AddressRow } from './dto/users.js';

export async function listUsers(q: z.infer<typeof req.UsersQuery>) {
  const where = and(
    q.role ? eq(t.users.role, q.role) : undefined,
    q.active ? eq(t.users.isActive, q.active === 'true') : undefined,
    q.q ? containsLike(userSearchText, q.q) : undefined,
  );
  const [rows, [total]] = await Promise.all([
    db.select(AUTH_USER_COLUMNS).from(t.users).where(where).orderBy(desc(t.users.createdAt), desc(t.users.id)).limit(q.limit).offset((q.page - 1) * q.limit),
    db.select({ n: count() }).from(t.users).where(where),
  ]);
  const addresses = rows.length ? await db.select().from(t.userAddresses).where(inArray(t.userAddresses.userId, rows.map((u) => u.id))).orderBy(t.userAddresses.createdAt, t.userAddresses.id) : [];
  const byUser = new Map<string, AddressRow[]>();
  for (const a of addresses) byUser.set(a.userId, [...(byUser.get(a.userId) ?? []), a]);
  return pageOf(rows.map((user) => ({ user, addresses: byUser.get(user.id) ?? [] })), total!.n, q.page, q.limit);
}

export async function createStaff(ctx: AppContext, b: z.infer<typeof req.CreateStaffBody>): Promise<AuthUser> {
  const taken = () => ApiError.of('EMAIL_TAKEN', 'A user with that email already exists');
  if ((await db.select({ id: t.users.id }).from(t.users).where(eq(t.users.email, b.email)).limit(1)).length) throw taken();
  let user: AuthUser;
  try {
    // Random unusable password: the invitee sets their own through the emailed link.
    [user] = (await db.insert(t.users).values({ name: requiredText(b.name, LIMITS.name, 'name'), email: b.email, role: b.role, emailVerified: true, passwordHash: await hashPassword(ctx, randomToken(32)) }).returning(AUTH_USER_COLUMNS)) as [AuthUser];
  } catch (e) {
    if (isUniqueViolation(e, 'users_email_key')) throw taken();
    throw e;
  }
  await sendPasswordReset(ctx, user, true);
  return user;
}

const LAST_ADMIN = () => ApiError.of('LAST_ADMIN', 'There must always be at least one active admin');

/**
 * Guards: no self-demotion/deactivation, and never zero active admins. tokenVersion is bumped on role/active change.
 * The whole check-and-write runs in one transaction holding a lock on every active admin row, so two admins removing each
 * other at the same instant are serialised: the second sees the first's committed change and is refused.
 */
export async function updateUser(actor: AuthUser, id: string, b: z.infer<typeof req.UserPatchBody>): Promise<{ before: AuthUser; after: AuthUser }> {
  return db.transaction(async (tx) => {
    const admins = await tx.select({ id: t.users.id }).from(t.users).where(and(eq(t.users.role, 'admin'), eq(t.users.isActive, true))).orderBy(t.users.id).for('update');
    const [before] = await tx.select(AUTH_USER_COLUMNS).from(t.users).where(eq(t.users.id, id)).for('update');
    if (!before) throw notFound('User');
    const losesAdmin = before.role === 'admin' && before.isActive && ((b.role !== undefined && b.role !== 'admin') || b.isActive === false);
    if (before.id === actor.id && ((b.role !== undefined && b.role !== before.role) || b.isActive === false)) {
      throw ApiError.of('SELF_MODIFICATION_FORBIDDEN', 'You cannot change your own role or deactivate yourself');
    }
    if (losesAdmin && admins.filter((a) => a.id !== before.id).length === 0) throw LAST_ADMIN();

    const set: Partial<typeof t.users.$inferInsert> = {};
    let bump = false;
    if (b.role !== undefined && b.role !== before.role) { set.role = b.role; bump = true; }
    if (b.isActive !== undefined && b.isActive !== before.isActive) { set.isActive = b.isActive; bump = true; }
    if (b.isVip !== undefined && b.isVip !== before.isVip) set.isVip = b.isVip;
    if (!Object.keys(set).length) return { before, after: before };
    const [after] = await tx.update(t.users).set(bump ? { ...set, tokenVersion: sql`${t.users.tokenVersion} + 1` } : set).where(eq(t.users.id, id)).returning(AUTH_USER_COLUMNS);

    if (losesAdmin) {
      // Defence in depth: verify the invariant on the state we are about to commit, and roll back if it does not hold.
      const [left] = await tx.select({ n: count() }).from(t.users).where(and(eq(t.users.role, 'admin'), eq(t.users.isActive, true)));
      if (left!.n === 0) throw LAST_ADMIN();
    }
    return { before, after: after! };
  });
}
