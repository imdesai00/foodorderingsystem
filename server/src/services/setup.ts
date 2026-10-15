import { Counter, Settings, User } from '../models/index.js';
import type { z } from 'zod';
import type { req } from '@gl/shared';
import { ApiError } from '../lib/ApiError.js';
import { safeEqual } from '../lib/crypto.js';
import type { AppContext } from '../context.js';
import { hashPassword } from './auth.js';

export const needsSetup = async (): Promise<boolean> => !(await User.exists({ role: 'admin' }));

/**
 * First-run setup. The "zero admins" rule is enforced atomically: the right to run is claimed by inserting a unique-_id
 * lock document, so two simultaneous requests cannot both create an admin. A failed attempt releases the lock.
 */
export async function runSetup(ctx: AppContext, body: z.infer<typeof req.SetupBody>) {
  if (!ctx.config.setupToken || !safeEqual(body.setupToken, ctx.config.setupToken)) throw ApiError.of('SETUP_TOKEN_INVALID', 'Setup token is incorrect');
  if (!(await needsSetup())) throw ApiError.of('SETUP_ALREADY_DONE', 'Setup has already been completed');
  try {
    await Counter.create({ _id: 'setup-lock', seq: 1 });
  } catch (e) {
    if ((e as { code?: number }).code === 11000) throw ApiError.of('SETUP_ALREADY_DONE', 'Setup has already been completed');
    throw e;
  }
  try {
    const user = await User.create({ name: body.admin.name, email: body.admin.email, passwordHash: await hashPassword(ctx, body.admin.password), role: 'admin', emailVerified: true });
    await Settings.create({ ...body.business });
    return user;
  } catch (e) {
    await Counter.deleteOne({ _id: 'setup-lock' });
    await User.deleteMany({ email: body.admin.email, role: 'admin' });
    throw e;
  }
}
