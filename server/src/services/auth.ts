import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { Response } from 'express';
import { User } from '../models/index.js';
import type { UserDoc } from '../models/index.js';
import { op } from '../models/_shared.js';
import { ApiError, notFound } from '../lib/ApiError.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import type { AppContext } from '../context.js';
import { resetPasswordMail, verifyEmailMail } from './emails.js';
import { sendQuietly } from './mail.js';
import { getSettingsOrNull } from './settings.js';
import { SESSION_COOKIE } from '@gl/shared';

export const SESSION_MAX_AGE_MS = 7 * 24 * 3600 * 1000;
export const TOKEN_TTL_MS = 30 * 60 * 1000;

let dummyHash: string | undefined;
/** Compared against when the email is unknown, so unknown-user and wrong-password take the same time. */
const getDummyHash = async (cost: number) => (dummyHash ??= await bcrypt.hash('not-a-real-password', cost));

export const hashPassword = (ctx: AppContext, pw: string): Promise<string> => bcrypt.hash(pw, ctx.config.bcryptCost);

export const signSession = (ctx: AppContext, user: Pick<UserDoc, 'id' | 'tokenVersion'>): string =>
  jwt.sign({ sub: user.id, tokenVersion: user.tokenVersion }, ctx.config.jwtSecret, { algorithm: 'HS256', expiresIn: Math.floor(SESSION_MAX_AGE_MS / 1000) });

export function setSessionCookie(ctx: AppContext, res: Response, user: UserDoc): void {
  res.cookie(SESSION_COOKIE, signSession(ctx, user), {
    httpOnly: true, secure: ctx.config.isProduction, sameSite: 'lax', domain: ctx.config.cookieDomain, maxAge: SESSION_MAX_AGE_MS, path: '/',
  });
}
export function clearSessionCookie(ctx: AppContext, res: Response): void {
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, secure: ctx.config.isProduction, sameSite: 'lax', domain: ctx.config.cookieDomain, path: '/' });
}

/** Resolves a session JWT to a live user, or null. Role and isActive come from the database, never the token. */
export async function userFromToken(ctx: AppContext, token: string | undefined): Promise<UserDoc | null> {
  if (!token) return null;
  let payload: jwt.JwtPayload;
  try {
    const p = jwt.verify(token, ctx.config.jwtSecret, { algorithms: ['HS256'] });
    if (typeof p === 'string') return null;
    payload = p;
  } catch {
    return null;
  }
  if (typeof payload.sub !== 'string' || !/^[a-f0-9]{24}$/i.test(payload.sub)) return null;
  const user = await User.findById(payload.sub);
  if (!user || !user.isActive || user.tokenVersion !== payload.tokenVersion) return null;
  return user;
}

async function issueToken(user: UserDoc, kind: 'verify' | 'reset'): Promise<string> {
  const token = randomToken(32);
  const expires = new Date(Date.now() + TOKEN_TTL_MS);
  if (kind === 'verify') await User.updateOne({ _id: user._id }, { $set: { emailVerificationTokenHash: sha256(token), emailVerificationTokenExpiresAt: expires } });
  else await User.updateOne({ _id: user._id }, { $set: { passwordResetTokenHash: sha256(token), passwordResetTokenExpiresAt: expires } });
  return token;
}

export async function sendVerification(ctx: AppContext, user: UserDoc): Promise<string> {
  const token = await issueToken(user, 'verify');
  const s = await getSettingsOrNull();
  sendQuietly(ctx.mailer, verifyEmailMail(user.email, user.name, { businessName: s?.businessName ?? 'Gathered Ladle' }, `${ctx.config.frontendUrl}/verify-email?token=${token}`));
  return token;
}
export async function sendPasswordReset(ctx: AppContext, user: UserDoc, invite = false): Promise<string> {
  const token = await issueToken(user, 'reset');
  const s = await getSettingsOrNull();
  sendQuietly(ctx.mailer, resetPasswordMail(user.email, user.name, { businessName: s?.businessName ?? 'Gathered Ladle' }, `${ctx.config.frontendUrl}/reset-password?token=${token}`, invite));
  return token;
}

export async function register(ctx: AppContext, b: { name: string; email: string; password: string; phone?: string }) {
  if (await User.exists({ email: b.email })) throw ApiError.of('EMAIL_TAKEN', 'An account with that email already exists');
  try {
    // role is never read from the request: registration always creates a customer
    const user = await User.create({ name: b.name, email: b.email, phone: b.phone, passwordHash: await hashPassword(ctx, b.password), role: 'customer' });
    const token = await sendVerification(ctx, user);
    return { user, devToken: token };
  } catch (e) {
    if ((e as { code?: number }).code === 11000) throw ApiError.of('EMAIL_TAKEN', 'An account with that email already exists');
    throw e;
  }
}

export async function login(ctx: AppContext, email: string, password: string): Promise<UserDoc> {
  const user = await User.findOne({ email }).select('+passwordHash');
  const ok = await bcrypt.compare(password, user?.passwordHash ?? (await getDummyHash(ctx.config.bcryptCost)));
  if (!user || !ok || !user.isActive) throw ApiError.of('AUTH_INVALID_CREDENTIALS', 'Invalid email or password');
  user.lastLoginAt = ctx.now();
  await user.save();
  return user;
}

export async function forgotPassword(ctx: AppContext, email: string): Promise<string | undefined> {
  const user = await User.findOne({ email });
  if (!user || !user.isActive) return undefined;
  return sendPasswordReset(ctx, user);
}

/** Single use: the token is consumed by the same atomic update that proves it valid. */
export async function resetPassword(ctx: AppContext, token: string, newPassword: string): Promise<void> {
  const user = await User.findOneAndUpdate(
    { passwordResetTokenHash: sha256(token), passwordResetTokenExpiresAt: op({ $gt: ctx.now() }) },
    { $set: { passwordHash: await hashPassword(ctx, newPassword), emailVerified: true }, $unset: { passwordResetTokenHash: 1, passwordResetTokenExpiresAt: 1 }, $inc: { tokenVersion: 1 } },
  );
  if (!user) throw ApiError.of('TOKEN_INVALID', 'This link is invalid or has expired');
}

export async function verifyEmail(ctx: AppContext, token: string): Promise<void> {
  const user = await User.findOneAndUpdate(
    { emailVerificationTokenHash: sha256(token), emailVerificationTokenExpiresAt: op({ $gt: ctx.now() }) },
    { $set: { emailVerified: true }, $unset: { emailVerificationTokenHash: 1, emailVerificationTokenExpiresAt: 1 } },
  );
  if (!user) throw ApiError.of('TOKEN_INVALID', 'This link is invalid or has expired');
}

export async function changePassword(ctx: AppContext, user: UserDoc, current: string, next: string): Promise<UserDoc> {
  const withHash = await User.findById(user._id).select('+passwordHash');
  if (!withHash || !(await bcrypt.compare(current, withHash.passwordHash))) throw ApiError.of('AUTH_INVALID_CREDENTIALS', 'Current password is incorrect');
  withHash.passwordHash = await hashPassword(ctx, next);
  withHash.tokenVersion += 1;
  await withHash.save();
  return withHash;
}

// ---------------- saved addresses ----------------
export async function addAddress(user: UserDoc, a: Record<string, unknown>) {
  if (user.savedAddresses.length >= 10) throw ApiError.of('BAD_REQUEST', 'You can save at most 10 addresses');
  user.savedAddresses.push(a as never);
  await user.save();
  return user.savedAddresses[user.savedAddresses.length - 1]!;
}
export async function updateAddress(user: UserDoc, id: string, patch: Record<string, unknown>) {
  const a = user.savedAddresses.find((x) => String(x._id) === id);
  if (!a) throw notFound('Address');
  Object.assign(a, patch);
  await user.save();
  return a;
}
export async function deleteAddress(user: UserDoc, id: string): Promise<void> {
  const idx = user.savedAddresses.findIndex((x) => String(x._id) === id);
  if (idx === -1) throw notFound('Address');
  user.savedAddresses.splice(idx, 1);
  await user.save();
}
