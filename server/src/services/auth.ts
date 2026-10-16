import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { and, asc, count, eq, getTableColumns, gt, sql } from 'drizzle-orm';
import type { Response } from 'express';
import { LIMITS, SESSION_COOKIE } from '@gl/shared';
import { db } from '../db/client.js';
import * as t from '../db/schema.js';
import type { AuthUser } from '../db/types.js';
import { ApiError, notFound } from '../lib/ApiError.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { isUniqueViolation } from '../lib/pgError.js';
import { requiredText, sanitizeText } from '../lib/sanitize.js';
import type { AppContext } from '../context.js';
import type { AddressRow } from './dto/users.js';
import { resetPasswordMail, verifyEmailMail } from './emails.js';
import { sendQuietly } from './mail.js';
import { businessNameOrDefault } from './settings.js';

export const SESSION_MAX_AGE_MS = 7 * 24 * 3600 * 1000;
export const TOKEN_TTL_MS = 30 * 60 * 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Everything except the password hash and the one-time-token hashes: those are only ever selected by the few queries that need them.
const { passwordHash: _ph, emailVerificationTokenHash: _vh, passwordResetTokenHash: _rh, ...safeColumns } = getTableColumns(t.users);
void _ph; void _vh; void _rh;
export const AUTH_USER_COLUMNS = safeColumns;

let dummyHash: string | undefined;
/** Compared against when the email is unknown, so unknown-user and wrong-password take the same time. */
const getDummyHash = async (cost: number) => (dummyHash ??= await bcrypt.hash('not-a-real-password', cost));

export const hashPassword = (ctx: AppContext, pw: string): Promise<string> => bcrypt.hash(pw, ctx.config.bcryptCost);

export const signSession = (ctx: AppContext, user: Pick<AuthUser, 'id' | 'tokenVersion'>): string =>
  jwt.sign({ sub: user.id, tokenVersion: user.tokenVersion }, ctx.config.jwtSecret, { algorithm: 'HS256', expiresIn: Math.floor(SESSION_MAX_AGE_MS / 1000) });

export function setSessionCookie(ctx: AppContext, res: Response, user: Pick<AuthUser, 'id' | 'tokenVersion'>): void {
  res.cookie(SESSION_COOKIE, signSession(ctx, user), {
    httpOnly: true, secure: ctx.config.isProduction, sameSite: 'lax', domain: ctx.config.cookieDomain, maxAge: SESSION_MAX_AGE_MS, path: '/',
  });
}
export function clearSessionCookie(ctx: AppContext, res: Response): void {
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, secure: ctx.config.isProduction, sameSite: 'lax', domain: ctx.config.cookieDomain, path: '/' });
}

/** Resolves a session JWT to a live user, or null. Role, isActive and tokenVersion come from the database on every request, never the token. */
export async function userFromToken(ctx: AppContext, token: string | undefined): Promise<AuthUser | null> {
  if (!token) return null;
  let payload: jwt.JwtPayload;
  try {
    const p = jwt.verify(token, ctx.config.jwtSecret, { algorithms: ['HS256'] });
    if (typeof p === 'string') return null;
    payload = p;
  } catch {
    return null;
  }
  if (typeof payload.sub !== 'string' || !UUID.test(payload.sub)) return null;
  const [user] = await db.select(AUTH_USER_COLUMNS).from(t.users).where(eq(t.users.id, payload.sub));
  if (!user || !user.isActive || user.tokenVersion !== payload.tokenVersion) return null;
  return user;
}

type TokenUser = Pick<AuthUser, 'id' | 'email' | 'name'>;

/** Stores only the SHA-256 of the token; the plain value goes into the email (and the API response in dev/test). */
async function issueToken(ctx: AppContext, userId: string, kind: 'verify' | 'reset'): Promise<string> {
  const token = randomToken(32);
  const expires = new Date(ctx.now().getTime() + TOKEN_TTL_MS);
  const set = kind === 'verify'
    ? { emailVerificationTokenHash: sha256(token), emailVerificationExpiresAt: expires }
    : { passwordResetTokenHash: sha256(token), passwordResetExpiresAt: expires };
  await db.update(t.users).set(set).where(eq(t.users.id, userId));
  return token;
}

export async function sendVerification(ctx: AppContext, user: TokenUser): Promise<string> {
  const token = await issueToken(ctx, user.id, 'verify');
  sendQuietly(ctx.mailer, verifyEmailMail(user.email, user.name, { businessName: await businessNameOrDefault() }, `${ctx.config.frontendUrl}/verify-email?token=${token}`));
  return token;
}
export async function sendPasswordReset(ctx: AppContext, user: TokenUser, invite = false): Promise<string> {
  const token = await issueToken(ctx, user.id, 'reset');
  sendQuietly(ctx.mailer, resetPasswordMail(user.email, user.name, { businessName: await businessNameOrDefault() }, `${ctx.config.frontendUrl}/reset-password?token=${token}`, invite));
  return token;
}

const emailTaken = () => ApiError.of('EMAIL_TAKEN', 'An account with that email already exists');
const emailExists = async (email: string): Promise<boolean> => (await db.select({ id: t.users.id }).from(t.users).where(eq(t.users.email, email)).limit(1)).length > 0;

export async function register(ctx: AppContext, b: { name: string; email: string; password: string; phone?: string }) {
  if (await emailExists(b.email)) throw emailTaken();
  try {
    // role is never read from the request: registration always creates a customer
    const [user] = await db.insert(t.users).values({
      name: requiredText(b.name, LIMITS.name, 'name'), email: b.email, phone: b.phone || null, passwordHash: await hashPassword(ctx, b.password), role: 'customer',
    }).returning(AUTH_USER_COLUMNS);
    const token = await sendVerification(ctx, user!);
    return { user: user!, devToken: token };
  } catch (e) {
    if (isUniqueViolation(e, 'users_email_key')) throw emailTaken();
    throw e;
  }
}

export async function login(ctx: AppContext, email: string, password: string): Promise<AuthUser> {
  const [row] = await db.select({ id: t.users.id, passwordHash: t.users.passwordHash, isActive: t.users.isActive }).from(t.users).where(eq(t.users.email, email));
  const ok = await bcrypt.compare(password, row?.passwordHash ?? (await getDummyHash(ctx.config.bcryptCost)));
  if (!row || !ok || !row.isActive) throw ApiError.of('AUTH_INVALID_CREDENTIALS', 'Invalid email or password');
  const [user] = await db.update(t.users).set({ lastLoginAt: ctx.now() }).where(eq(t.users.id, row.id)).returning(AUTH_USER_COLUMNS);
  return user!;
}

export async function forgotPassword(ctx: AppContext, email: string): Promise<string | undefined> {
  const [user] = await db.select({ id: t.users.id, email: t.users.email, name: t.users.name, isActive: t.users.isActive }).from(t.users).where(eq(t.users.email, email));
  if (!user || !user.isActive) return undefined;
  return sendPasswordReset(ctx, user);
}

/** Single use: the token is consumed by the same atomic UPDATE that proves it valid. */
export async function resetPassword(ctx: AppContext, token: string, newPassword: string): Promise<void> {
  const passwordHash = await hashPassword(ctx, newPassword);
  const rows = await db.update(t.users)
    .set({ passwordHash, emailVerified: true, passwordResetTokenHash: null, passwordResetExpiresAt: null, tokenVersion: sql`${t.users.tokenVersion} + 1` })
    .where(and(eq(t.users.passwordResetTokenHash, sha256(token)), gt(t.users.passwordResetExpiresAt, ctx.now())))
    .returning({ id: t.users.id });
  if (!rows.length) throw ApiError.of('TOKEN_INVALID', 'This link is invalid or has expired');
}

export async function verifyEmail(ctx: AppContext, token: string): Promise<void> {
  const rows = await db.update(t.users)
    .set({ emailVerified: true, emailVerificationTokenHash: null, emailVerificationExpiresAt: null })
    .where(and(eq(t.users.emailVerificationTokenHash, sha256(token)), gt(t.users.emailVerificationExpiresAt, ctx.now())))
    .returning({ id: t.users.id });
  if (!rows.length) throw ApiError.of('TOKEN_INVALID', 'This link is invalid or has expired');
}

export async function changePassword(ctx: AppContext, user: AuthUser, current: string, next: string): Promise<AuthUser> {
  const [row] = await db.select({ passwordHash: t.users.passwordHash }).from(t.users).where(eq(t.users.id, user.id));
  if (!row || !(await bcrypt.compare(current, row.passwordHash))) throw ApiError.of('AUTH_INVALID_CREDENTIALS', 'Current password is incorrect');
  const [updated] = await db.update(t.users)
    .set({ passwordHash: await hashPassword(ctx, next), tokenVersion: sql`${t.users.tokenVersion} + 1` })
    .where(eq(t.users.id, user.id)).returning(AUTH_USER_COLUMNS);
  return updated!;
}

export async function updateProfile(user: AuthUser, b: { name?: string; phone?: string }): Promise<AuthUser> {
  const set: Partial<typeof t.users.$inferInsert> = {};
  if (b.name !== undefined) set.name = requiredText(b.name, LIMITS.name, 'name');
  if (b.phone !== undefined) set.phone = b.phone === '' ? null : b.phone;
  if (!Object.keys(set).length) return user;
  const [updated] = await db.update(t.users).set(set).where(eq(t.users.id, user.id)).returning(AUTH_USER_COLUMNS);
  return updated!;
}

// ---------------- saved addresses ----------------
export const listAddresses = (userId: string): Promise<AddressRow[]> =>
  db.select().from(t.userAddresses).where(eq(t.userAddresses.userId, userId)).orderBy(asc(t.userAddresses.createdAt), asc(t.userAddresses.id));

interface AddressInput { label?: string; line1?: string; line2?: string; city?: string; postalCode?: string; notes?: string }

function cleanAddress(a: AddressInput): Partial<typeof t.userAddresses.$inferInsert> {
  const out: Partial<typeof t.userAddresses.$inferInsert> = {};
  if (a.label !== undefined) out.label = requiredText(a.label, LIMITS.label, 'label');
  if (a.line1 !== undefined) out.line1 = requiredText(a.line1, LIMITS.shortText, 'line1');
  if (a.line2 !== undefined) out.line2 = sanitizeText(a.line2, LIMITS.shortText);
  if (a.city !== undefined) out.city = requiredText(a.city, LIMITS.name, 'city');
  if (a.postalCode !== undefined) out.postalCode = a.postalCode.trim().toUpperCase();
  if (a.notes !== undefined) out.notes = sanitizeText(a.notes);
  return out;
}

/** The cap is enforced under a row lock on the user, so two simultaneous requests cannot both take the last slot. */
export async function addAddress(userId: string, a: AddressInput): Promise<AddressRow> {
  const values = cleanAddress(a) as typeof t.userAddresses.$inferInsert;
  return db.transaction(async (tx) => {
    await tx.select({ id: t.users.id }).from(t.users).where(eq(t.users.id, userId)).for('update');
    const [saved] = await tx.select({ n: count() }).from(t.userAddresses).where(eq(t.userAddresses.userId, userId));
    if (saved!.n >= LIMITS.maxSavedAddresses) throw ApiError.of('BAD_REQUEST', `You can save at most ${LIMITS.maxSavedAddresses} addresses`);
    const [row] = await tx.insert(t.userAddresses).values({ ...values, userId }).returning();
    return row!;
  });
}
export async function updateAddress(userId: string, id: string, patch: AddressInput): Promise<AddressRow> {
  const set = cleanAddress(patch);
  const [row] = Object.keys(set).length
    ? await db.update(t.userAddresses).set(set).where(and(eq(t.userAddresses.id, id), eq(t.userAddresses.userId, userId))).returning()
    : await db.select().from(t.userAddresses).where(and(eq(t.userAddresses.id, id), eq(t.userAddresses.userId, userId)));
  if (!row) throw notFound('Address');
  return row;
}
export async function deleteAddress(userId: string, id: string): Promise<void> {
  const rows = await db.delete(t.userAddresses).where(and(eq(t.userAddresses.id, id), eq(t.userAddresses.userId, userId))).returning({ id: t.userAddresses.id });
  if (!rows.length) throw notFound('Address');
}
