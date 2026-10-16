import type { z } from 'zod';
import type { req } from '@gl/shared';
import { Reply, type Handlers } from '../http/route.js';
import * as auth from '../services/auth.js';
import { addressDto, userDto } from '../services/dto/index.js';

const GENERIC_FORGOT = 'If an account exists for that email, a reset link is on its way.';

export function registerAuth(h: Handlers): void {
  h.add('auth.register', async ({ ctx, res, body }) => {
    const { user, devToken } = await auth.register(ctx, body as z.infer<typeof req.RegisterBody>);
    auth.setSessionCookie(ctx, res, user);
    return new Reply({ user: userDto(user), devToken: ctx.config.exposeAuthTokens ? devToken : undefined }, 201);
  });

  h.add('auth.login', async ({ ctx, res, body }) => {
    const user = await auth.login(ctx, body.email, body.password);
    auth.setSessionCookie(ctx, res, user);
    return { user: userDto(user) };
  });

  h.add('auth.logout', async ({ ctx, res }) => {
    auth.clearSessionCookie(ctx, res);
    return { message: 'Signed out' };
  });

  h.add('auth.me', async ({ user }) => ({ user: userDto(user!) }));

  h.add('auth.profile', async ({ user, body }) => {
    const b = body as z.infer<typeof req.ProfileBody>;
    if (b.name !== undefined) user!.name = b.name;
    if (b.phone !== undefined) user!.phone = b.phone === '' ? undefined : b.phone;
    await user!.save();
    return { user: userDto(user!) };
  });

  h.add('auth.changePassword', async ({ ctx, res, user, body }) => {
    const updated = await auth.changePassword(ctx, user!, body.currentPassword, body.newPassword);
    auth.setSessionCookie(ctx, res, updated); // the old cookie is now revoked by tokenVersion
    return { user: userDto(updated) };
  });

  h.add('auth.forgot', async ({ ctx, body }) => {
    const token = await auth.forgotPassword(ctx, body.email);
    return { message: GENERIC_FORGOT, devToken: ctx.config.exposeAuthTokens ? token : undefined };
  });

  h.add('auth.reset', async ({ ctx, body }) => {
    await auth.resetPassword(ctx, body.token, body.newPassword);
    return { message: 'Your password has been updated. You can sign in now.' };
  });

  h.add('auth.verify', async ({ ctx, body }) => {
    await auth.verifyEmail(ctx, body.token);
    return { message: 'Your email is verified.' };
  });

  h.add('auth.resend', async ({ ctx, user }) => {
    if (user!.emailVerified) return { message: 'Your email is already verified.' };
    const token = await auth.sendVerification(ctx, user!);
    return { message: 'We sent you a new verification email.', devToken: ctx.config.exposeAuthTokens ? token : undefined };
  });

  h.add('auth.addresses.list', async ({ user }) => user!.savedAddresses.map(addressDto));
  h.add('auth.addresses.create', async ({ user, body }) => new Reply(addressDto(await auth.addAddress(user!, body)), 201));
  h.add('auth.addresses.update', async ({ user, params, body }) => addressDto(await auth.updateAddress(user!, params.addressId, body)));
  h.add('auth.addresses.delete', async ({ user, params }) => {
    await auth.deleteAddress(user!, params.addressId);
    return { message: 'Address removed' };
  });
}
