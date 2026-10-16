import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { desc, eq } from 'drizzle-orm';
import { FRONTEND, startHarness, type Harness } from '../helpers/app.js';
import { loginAs, openShop, PASSWORD, uniqueEmail } from '../helpers/shop.js';
import { db } from '../../src/db/client.js';
import { userAddresses, users } from '../../src/db/schema.js';
import { sha256 } from '../../src/lib/crypto.js';

const userByEmail = async (email: string) => (await db.select().from(users).where(eq(users.email, email)))[0]!;
const patchUser = (email: string, set: Partial<typeof users.$inferInsert>) => db.update(users).set(set).where(eq(users.email, email));

let h: Harness;
beforeAll(async () => { h = await startHarness({ env: { EXPOSE_AUTH_TOKENS_IN_API: 'true' } }); });
afterAll(() => h.stop());
beforeEach(async () => { await h.reset(); await openShop(h); });

const register = (c = h.client(), email = uniqueEmail('cust')) => c.post('/api/auth/register', { name: 'Casey', email, password: PASSWORD }).then((r) => ({ c, email, r }));

describe('registration', () => {
  it('always creates a customer, sets an httpOnly SameSite=Lax cookie, never returns the token in the body', async () => {
    const c = h.client();
    const r = await c.post('/api/auth/register', { name: 'Casey', email: 'Casey@Example.TEST', password: PASSWORD, role: 'admin', isVip: true }).expect(201);
    expect(r.body.data.user).toMatchObject({ email: 'casey@example.test', role: 'customer', emailVerified: false, isVip: false });
    const cookie = (r.headers['set-cookie'] as unknown as string[]).find((x) => x.startsWith('gl_session='))!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(JSON.stringify(r.body)).not.toMatch(/eyJ/); // no JWT in the body
    expect(r.body.data).not.toHaveProperty('passwordHash');
  });

  it('rejects duplicates (case-insensitive) and weak/oversized passwords', async () => {
    const { email } = await register();
    expect((await h.client().post('/api/auth/register', { name: 'X', email: email.toUpperCase(), password: PASSWORD }).expect(409)).body.code).toBe('EMAIL_TAKEN');
    await h.client().post('/api/auth/register', { name: 'X', email: uniqueEmail(), password: 'short' }).expect(400);
    await h.client().post('/api/auth/register', { name: 'X', email: uniqueEmail(), password: 'x'.repeat(73) }).expect(400);
    await h.client().post('/api/auth/register', { name: 'X', email: uniqueEmail(), password: 'x'.repeat(72) }).expect(201);
  });

  it('stores the password as a bcrypt hash (cost from config) and a hashed verification token, and sends a verification email', async () => {
    const c = h.client();
    const email = uniqueEmail('cust');
    const r = await c.post('/api/auth/register', { name: 'Casey', email, password: PASSWORD }).expect(201);
    const u = await userByEmail(email);
    expect(u.passwordHash).toMatch(/^\$2[aby]\$04\$/); // NODE_ENV=test uses cost 4
    expect(u.passwordHash).not.toContain(PASSWORD);
    const token = r.body.data.devToken as string;
    expect(u.emailVerificationTokenHash).toBe(sha256(token));
    expect(u.emailVerificationTokenHash).not.toBe(token);
    expect(u.emailVerificationExpiresAt!.getTime() - h.clock.now.getTime()).toBe(30 * 60_000);
    expect(h.ctx.mailer.outbox.some((m) => m.to === email && /verify/i.test(m.subject))).toBe(true);
  });

  it('strips markup from the name', async () => {
    const r = await h.client().post('/api/auth/register', { name: '<b>Casey</b><script>x</script>', email: uniqueEmail('cust'), password: PASSWORD }).expect(201);
    expect(r.body.data.user.name).toBe('Casey');
    await h.client().post('/api/auth/register', { name: '<b></b>', email: uniqueEmail('cust'), password: PASSWORD }).expect(400);
  });

  it('two simultaneous registrations of one email: exactly one account, the other gets EMAIL_TAKEN', async () => {
    const email = uniqueEmail('race');
    const rs = await Promise.all(Array.from({ length: 4 }, () => h.client().post('/api/auth/register', { name: 'Casey', email, password: PASSWORD })));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 409).every((r) => r.body.code === 'EMAIL_TAKEN')).toBe(true);
    expect(await db.select().from(users).where(eq(users.email, email))).toHaveLength(1);
  });
});

describe('login', () => {
  it('logs in, and /me reflects the live database role', async () => {
    const { c, email } = await register();
    const c2 = h.client();
    await c2.post('/api/auth/login', { email, password: PASSWORD }).expect(200);
    expect((await c2.get('/api/auth/me').expect(200)).body.data.user.email).toBe(email);
    await patchUser(email, { role: 'staff' }); // role in DB changed without re-issuing the token
    expect((await c.get('/api/auth/me').expect(200)).body.data.user.role).toBe('staff');
  });

  it('gives the same generic 401 for unknown email, wrong password and inactive accounts', async () => {
    const { email } = await register();
    const unknown = await h.client().post('/api/auth/login', { email: 'nobody@example.test', password: PASSWORD }).expect(401);
    const wrong = await h.client().post('/api/auth/login', { email, password: 'wrong-password-1' }).expect(401);
    await patchUser(email, { isActive: false });
    const inactive = await h.client().post('/api/auth/login', { email, password: PASSWORD }).expect(401);
    for (const r of [unknown, wrong, inactive]) expect(r.body).toMatchObject({ success: false, code: 'AUTH_INVALID_CREDENTIALS', statusCode: 401 });
    expect(unknown.body.message).toBe(wrong.body.message);
    expect(wrong.body.message).toBe(inactive.body.message);
  });

  it('records lastLoginAt on every successful login', async () => {
    const { email } = await register();
    expect((await userByEmail(email)).lastLoginAt).toBeNull();
    h.clock.now = new Date(h.clock.now.getTime() + 3600_000);
    await h.client().post('/api/auth/login', { email, password: PASSWORD }).expect(200);
    expect((await userByEmail(email)).lastLoginAt).toEqual(h.clock.now);
  });

  it('SQL metacharacters in credentials are plain text: no bypass, no error', async () => {
    const { email } = await register();
    await h.client().post('/api/auth/login', { email, password: "' OR '1'='1" }).expect(401);
    await h.client().post('/api/auth/login', { email: "' OR '1'='1", password: PASSWORD }).expect(400);
    await h.client().post('/api/auth/login', { email: `${email}'; DROP TABLE users; --`, password: PASSWORD }).expect(400);
    expect((await db.select().from(users)).length).toBeGreaterThan(0);
  });

  it('logout clears the cookie', async () => {
    const { c } = await register();
    await c.post('/api/auth/logout').expect(200);
    await c.get('/api/auth/me').expect(401);
  });

  it('/me requires a session', async () => {
    expect((await h.client().get('/api/auth/me').expect(401)).body.code).toBe('AUTH_REQUIRED');
  });
});

describe('CSRF', () => {
  it('rejects writes without the header, with a mismatched token, or from another Origin', async () => {
    const c = h.client();
    const token = await c.token();
    const body = { email: 'a@b.co', password: PASSWORD };
    expect((await c.agent.post('/api/auth/login').send(body).expect(403)).body.code).toBe('CSRF_INVALID'); // no header
    await c.agent.post('/api/auth/login').set('X-CSRF-Token', `${token}x`).set('Origin', FRONTEND).send(body).expect(403);
    await c.agent.post('/api/auth/login').set('X-CSRF-Token', token).set('Origin', 'https://evil.example').send(body).expect(403);
    await c.agent.post('/api/auth/login').set('X-CSRF-Token', token).set('Origin', FRONTEND).send(body).expect(401); // passes CSRF, fails credentials
  });

  it('rejects a self-made token even when header and cookie match (signature required)', async () => {
    const forged = 'attacker.value';
    await h.client().agent.post('/api/auth/login').set('Cookie', `gl_csrf=${forged}`).set('X-CSRF-Token', forged).set('Origin', FRONTEND).send({ email: 'a@b.co', password: PASSWORD }).expect(403);
  });

  it('protects every method that changes state, and leaves GET alone', async () => {
    const { c } = await register();
    const id = (await c.post('/api/auth/me/addresses', { label: 'Home', line1: '1 Main', city: 'NYC', postalCode: '10001' })).body.data.id;
    const routes = [['post', '/api/auth/me/addresses'], ['patch', `/api/auth/me/addresses/${id}`], ['delete', `/api/auth/me/addresses/${id}`], ['put', '/api/admin/content/home']] as const;
    for (const [m, path] of routes) {
      const r = await c.agent[m](path).set('Origin', FRONTEND);
      expect(r.status, `${m} ${path}`).toBe(403);
      expect(r.body.code, `${m} ${path}`).toBe('CSRF_INVALID');
    }
    await c.get('/api/auth/me').expect(200);
    await c.get('/api/auth/me/addresses').expect(200);
  });

  it('issues a stable token while the cookie is valid', async () => {
    const c = h.client();
    const a = (await c.get('/api/auth/csrf').expect(200)).body.data.csrfToken;
    const b = (await c.get('/api/auth/csrf').expect(200)).body.data.csrfToken;
    expect(a).toBe(b);
  });
});

describe('tokenVersion revocation', () => {
  it('changing the password revokes every other session and keeps the current one', async () => {
    const { c, email } = await register();
    const other = h.client();
    await other.post('/api/auth/login', { email, password: PASSWORD }).expect(200);
    await c.post('/api/auth/change-password', { currentPassword: PASSWORD, newPassword: 'a-brand-new-password' }).expect(200);
    await other.get('/api/auth/me').expect(401);
    await c.get('/api/auth/me').expect(200);
    await h.client().post('/api/auth/login', { email, password: PASSWORD }).expect(401);
    await h.client().post('/api/auth/login', { email, password: 'a-brand-new-password' }).expect(200);
  });

  it('rejects a wrong current password', async () => {
    const { c } = await register();
    await c.post('/api/auth/change-password', { currentPassword: 'not-it-at-all', newPassword: 'a-brand-new-password' }).expect(401);
  });

  it('deactivation and role change by an admin kill existing sessions immediately', async () => {
    const admin = await loginAs(h, 'admin');
    const victim = await loginAs(h, 'customer');
    await victim.client.get('/api/auth/me').expect(200);
    await admin.client.patch(`/api/admin/users/${victim.id}`, { isActive: false }).expect(200);
    await victim.client.get('/api/auth/me').expect(401);
    await admin.client.patch(`/api/admin/users/${victim.id}`, { isActive: true }).expect(200);
    await victim.client.get('/api/auth/me').expect(401); // old token stays dead after reactivation
    const staff = await loginAs(h, 'staff');
    await staff.client.get('/api/admin/stats').expect(200);
    await admin.client.patch(`/api/admin/users/${staff.id}`, { role: 'customer' }).expect(200);
    await staff.client.get('/api/admin/stats').expect(401);
  });

  it('rejects tokens that are tampered, signed with another secret, or use alg none', async () => {
    await register();
    const jwt = (await import('jsonwebtoken')).default;
    const [u] = await db.select().from(users).orderBy(desc(users.createdAt)).limit(1);
    const forged = jwt.sign({ sub: u!.id, tokenVersion: u!.tokenVersion }, 'x'.repeat(40));
    await h.client().agent.get('/api/auth/me').set('Cookie', `gl_session=${forged}`).expect(401);
    const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: u!.id, tokenVersion: 0 })).toString('base64url')}.`;
    await h.client().agent.get('/api/auth/me').set('Cookie', `gl_session=${none}`).expect(401);
    // a correctly signed token whose subject is not a UUID never reaches the database
    const notUuid = jwt.sign({ sub: "1' OR '1'='1", tokenVersion: 0 }, h.config.jwtSecret);
    await h.client().agent.get('/api/auth/me').set('Cookie', `gl_session=${notUuid}`).expect(401);
  });

  it('a stale tokenVersion is refused even though the signature is valid', async () => {
    const { c, email } = await register();
    await c.get('/api/auth/me').expect(200);
    await patchUser(email, { tokenVersion: 1 });
    await c.get('/api/auth/me').expect(401);
  });
});

describe('forgot / reset password', () => {
  it('answers identically for known and unknown emails', async () => {
    const { email } = await register();
    const known = await h.client().post('/api/auth/forgot-password', { email }).expect(200);
    const unknown = await h.client().post('/api/auth/forgot-password', { email: 'ghost@example.test' }).expect(200);
    expect(known.body.data.message).toBe(unknown.body.data.message);
    expect(unknown.body.data.devToken).toBeUndefined();
  });

  it('resets once with a hashed, expiring token, bumps tokenVersion, and never reuses it', async () => {
    const { c, email } = await register();
    const { body } = await h.client().post('/api/auth/forgot-password', { email }).expect(200);
    const token = body.data.devToken as string;
    const stored = await userByEmail(email);
    expect(stored.passwordResetTokenHash).toBe(sha256(token));
    expect(stored.passwordResetTokenHash).not.toBe(token);
    expect(stored.passwordResetExpiresAt!.getTime() - h.clock.now.getTime()).toBe(30 * 60_000);
    expect(h.ctx.mailer.outbox.at(-1)!.text).toContain(token);

    await h.client().post('/api/auth/reset-password', { token, newPassword: 'reset-password-123' }).expect(200);
    const after = await userByEmail(email);
    expect(after.passwordResetTokenHash).toBeNull();
    expect(after.tokenVersion).toBe(stored.tokenVersion + 1);
    await c.get('/api/auth/me').expect(401); // old session revoked
    await h.client().post('/api/auth/login', { email, password: 'reset-password-123' }).expect(200);
    expect((await h.client().post('/api/auth/reset-password', { token, newPassword: 'another-password-1' }).expect(400)).body.code).toBe('TOKEN_INVALID'); // single use
  });

  it('expires after 30 minutes', async () => {
    const { email } = await register();
    const token = (await h.client().post('/api/auth/forgot-password', { email })).body.data.devToken as string;
    h.clock.now = new Date(h.clock.now.getTime() + 30 * 60_000 + 1000);
    expect((await h.client().post('/api/auth/reset-password', { token, newPassword: 'reset-password-123' }).expect(400)).body.code).toBe('TOKEN_INVALID');
  });

  it('two simultaneous resets with one token: exactly one succeeds (single use is atomic)', async () => {
    const { email } = await register();
    const token = (await h.client().post('/api/auth/forgot-password', { email })).body.data.devToken as string;
    const rs = await Promise.all(['reset-password-aaa', 'reset-password-bbb', 'reset-password-ccc'].map((newPassword) => h.client().post('/api/auth/reset-password', { token, newPassword })));
    expect(rs.filter((r) => r.status === 200)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 400).every((r) => r.body.code === 'TOKEN_INVALID')).toBe(true);
    expect((await userByEmail(email)).tokenVersion).toBe(1);
  });

  it('a deactivated account gets no reset mail', async () => {
    const { email } = await register();
    await patchUser(email, { isActive: false });
    const before = h.ctx.mailer.outbox.length;
    await h.client().post('/api/auth/forgot-password', { email }).expect(200);
    expect(h.ctx.mailer.outbox.length).toBe(before);
  });

  it('rejects garbage tokens', async () => {
    await h.client().post('/api/auth/reset-password', { token: 'x'.repeat(40), newPassword: 'reset-password-123' }).expect(400);
    await h.client().post('/api/auth/reset-password', { token: 'short', newPassword: 'reset-password-123' }).expect(400);
  });
});

describe('email verification', () => {
  it('verifies once, and gates /orders/me until then', async () => {
    const { c } = await register();
    expect((await c.get('/api/orders/me').expect(403)).body.code).toBe('EMAIL_NOT_VERIFIED');
    const token = (await c.post('/api/auth/resend-verification').expect(200)).body.data.devToken as string;
    await h.client().post('/api/auth/verify-email', { token }).expect(200);
    await c.get('/api/orders/me').expect(200);
    expect((await h.client().post('/api/auth/verify-email', { token }).expect(400)).body.code).toBe('TOKEN_INVALID');
    expect((await c.post('/api/auth/resend-verification').expect(200)).body.data.message).toMatch(/already verified/);
  });

  it('the token expires after 30 minutes and is stored only as a hash', async () => {
    const { c, email } = await register();
    const token = (await c.post('/api/auth/resend-verification').expect(200)).body.data.devToken as string;
    expect((await userByEmail(email)).emailVerificationTokenHash).toBe(sha256(token));
    h.clock.now = new Date(h.clock.now.getTime() + 31 * 60_000);
    expect((await h.client().post('/api/auth/verify-email', { token }).expect(400)).body.code).toBe('TOKEN_INVALID');
    expect((await userByEmail(email)).emailVerified).toBe(false);
  });
});

describe('profile and addresses', () => {
  it('updates the profile and manages up to 10 saved addresses', async () => {
    const { c } = await register();
    expect((await c.patch('/api/auth/profile', { name: 'New Name', phone: '+15551234' }).expect(200)).body.data.user).toMatchObject({ name: 'New Name', phone: '+15551234' });
    const a = await c.post('/api/auth/me/addresses', { label: 'Home', line1: '1 Main St', city: 'NYC', postalCode: '10001' }).expect(201);
    const id = a.body.data.id as string;
    expect((await c.patch(`/api/auth/me/addresses/${id}`, { line1: '2 Main St' }).expect(200)).body.data.line1).toBe('2 Main St');
    expect((await c.get('/api/auth/me/addresses').expect(200)).body.data).toHaveLength(1);
    for (let i = 0; i < 9; i++) await c.post('/api/auth/me/addresses', { label: `A${i}`, line1: 'x st', city: 'NYC', postalCode: '10001' }).expect(201);
    expect((await c.post('/api/auth/me/addresses', { label: 'one too many', line1: 'x st', city: 'NYC', postalCode: '10001' }).expect(400)).body.code).toBe('BAD_REQUEST');
    await c.delete(`/api/auth/me/addresses/${id}`).expect(200);
    await c.delete(`/api/auth/me/addresses/${id}`).expect(404);
  });

  it('upper-cases the postal code, strips markup, and lists addresses oldest first', async () => {
    const { c } = await register();
    const a = await c.post('/api/auth/me/addresses', { label: '<i>Home</i>', line1: '1 Main St', city: 'London', postalCode: ' sw1a 1aa ', notes: 'ring <script>x</script>twice' }).expect(201);
    expect(a.body.data).toMatchObject({ label: 'Home', postalCode: 'SW1A 1AA', notes: 'ring twice' });
    await c.post('/api/auth/me/addresses', { label: 'Work', line1: '2 Main St', city: 'London', postalCode: 'ec1a1bb' }).expect(201);
    expect((await c.get('/api/auth/me/addresses')).body.data.map((x: { label: string }) => x.label)).toEqual(['Home', 'Work']);
    expect((await c.get('/api/auth/me')).body.data.user.savedAddresses).toHaveLength(2);
  });

  it('the 10-address cap holds under 15 simultaneous creates (row lock on the user)', async () => {
    const { c, email } = await register();
    const rs = await Promise.all(Array.from({ length: 15 }, (_, i) => c.post('/api/auth/me/addresses', { label: `A${i}`, line1: 'x st', city: 'NYC', postalCode: '10001' })));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(10);
    expect(rs.filter((r) => r.status === 400).every((r) => r.body.code === 'BAD_REQUEST')).toBe(true);
    expect(await db.select().from(userAddresses).where(eq(userAddresses.userId, (await userByEmail(email)).id))).toHaveLength(10);
  });

  it('deleting the user removes the saved addresses (ON DELETE CASCADE)', async () => {
    const { c, email } = await register();
    await c.post('/api/auth/me/addresses', { label: 'Home', line1: '1 Main', city: 'NYC', postalCode: '10001' }).expect(201);
    await db.delete(users).where(eq(users.email, email));
    expect(await db.select().from(userAddresses)).toHaveLength(0);
  });

  it("cannot touch another user's addresses", async () => {
    const a = await register();
    const b = await register();
    const id = (await a.c.post('/api/auth/me/addresses', { label: 'Home', line1: '1 Main', city: 'NYC', postalCode: '10001' })).body.data.id;
    await b.c.patch(`/api/auth/me/addresses/${id}`, { line1: 'hacked' }).expect(404);
    await b.c.delete(`/api/auth/me/addresses/${id}`).expect(404);
  });
});

describe('rate limiting', () => {
  it('limits login to 10 per 15 min per IP+email, with Retry-After, without blocking other emails', async () => {
    {
      const c = h.clientWith({ enabled: true });
      for (let i = 0; i < 10; i++) await c.post('/api/auth/login', { email: 'victim@example.test', password: 'wrong-password-1' }).expect(401);
      const blocked = await c.post('/api/auth/login', { email: 'victim@example.test', password: 'wrong-password-1' }).expect(429);
      expect(blocked.body).toMatchObject({ success: false, code: 'RATE_LIMITED', statusCode: 429 });
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
      await c.post('/api/auth/login', { email: 'someone-else@example.test', password: 'wrong-password-1' }).expect(401);
    }
  });
});
