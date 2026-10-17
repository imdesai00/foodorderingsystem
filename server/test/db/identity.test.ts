// Service-level tests for the identity and platform domain (users, auth tokens, saved addresses, settings assembly, setup, audit),
// plus the CHECK constraints of these tables that db/constraints.test.ts does not cover. No HTTP layer: the services run against a real database.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, count, eq, sql } from 'drizzle-orm';
import { loadConfig } from '../../src/config/env.js';
import type { AppContext } from '../../src/context.js';
import { connectDb, db, disconnectDb, pool } from '../../src/db/client.js';
import * as t from '../../src/db/schema.js';
import type { AuthUser } from '../../src/db/types.js';
import { sha256 } from '../../src/lib/crypto.js';
import { addAddress, AUTH_USER_COLUMNS, forgotPassword, listAddresses, login, register, resetPassword, signSession, updateAddress, userFromToken, verifyEmail } from '../../src/services/auth.js';
import { adminUserDto, userDto } from '../../src/services/dto/users.js';
import { createUser, createSettings, newId } from '../factories.js';
import { testEnv } from '../helpers/app.js';
import { createTestDatabase, truncateAll, type TestDatabase } from '../helpers/pg.js';
import { createMailer } from '../../src/services/mail.js';
import { getSettings, requireSettings } from '../../src/services/settings.js';
import { fromConstraint, patchSettings } from '../../src/services/settingsAdmin.js';
import { needsSetup, runSetup } from '../../src/services/setup.js';
import { createStaff, listUsers, updateUser } from '../../src/services/people.js';

let tdb: TestDatabase;
const config = loadConfig(testEnv());
const clock = { now: new Date('2026-07-01T14:00:00Z') };
const ctx: AppContext = { config, mailer: createMailer(config), storage: {} as never, now: () => new Date(clock.now), aiModel: () => undefined };

beforeAll(async () => { tdb = await createTestDatabase(); connectDb({ url: tdb.url, max: 12 }); });
afterAll(async () => { await disconnectDb(); await tdb.drop(); });
beforeEach(async () => { await truncateAll(pool()); ctx.mailer.outbox.length = 0; clock.now = new Date('2026-07-01T14:00:00Z'); });

const codeOf = async (p: PromiseLike<unknown>): Promise<string | undefined> => {
  try { await p; } catch (e) { return ((e as { cause?: { code?: string } }).cause ?? (e as { code?: string })).code; }
  return undefined;
};
const UNIQUE = '23505'; const CHECK = '23514'; const NOT_NULL = '23502'; const RESTRICT = '23001';
const row = async (id: string) => (await db.select().from(t.users).where(eq(t.users.id, id)))[0]!;
const authUser = async (id: string): Promise<AuthUser> => (await db.select(AUTH_USER_COLUMNS).from(t.users).where(eq(t.users.id, id)))[0]!;
const setupBody = (over: Record<string, unknown> = {}, email = 'owner@kitchen.test') => ({
  setupToken: config.setupToken!, admin: { name: 'Owner', email, password: 'correct-horse-battery' },
  business: { businessName: 'Test Kitchen', currency: 'USD', timezone: 'America/New_York' }, ...over,
}) as Parameters<typeof runSetup>[1];

describe('users table', () => {
  it('requires a password hash, a bounded name/phone/email and a non-negative token version', async () => {
    expect(await codeOf(db.insert(t.users).values({ email: 'a@example.test', name: 'A' } as never))).toBe(NOT_NULL);
    expect(await codeOf(createUser({ name: '' }))).toBe(CHECK);
    expect(await codeOf(createUser({ name: 'x'.repeat(121) }))).toBe(CHECK);
    expect(await codeOf(createUser({ phone: 'x'.repeat(41) }))).toBe(CHECK);
    expect(await codeOf(createUser({ email: 'a@' }))).toBe(CHECK);
    expect(await codeOf(createUser({ email: `${'x'.repeat(250)}@e.co` }))).toBe(CHECK);
    expect(await codeOf(createUser({ tokenVersion: -1 }))).toBe(CHECK);
    await expect(createUser({ name: 'x'.repeat(120), phone: 'x'.repeat(40) })).resolves.toBeTruthy();
  });
  it('token and notification columns start empty; the DTO builders never expose hashes', async () => {
    const u = await createUser({ passwordResetTokenHash: 'abc', emailVerificationTokenHash: 'def', phone: '+15550100' });
    expect(u).toMatchObject({ notificationsSeenAt: null, lastLoginAt: null });
    const safe = await authUser(u.id);
    expect(safe).not.toHaveProperty('passwordHash');
    expect(safe).not.toHaveProperty('passwordResetTokenHash');
    expect(safe).not.toHaveProperty('emailVerificationTokenHash');
    for (const dtoOut of [userDto(safe, []), adminUserDto(safe, [])]) {
      const json = JSON.stringify(dtoOut);
      expect(json).not.toMatch(/Hash|abc|def|\$2[aby]/);
      expect(dtoOut).toMatchObject({ id: u.id, email: u.email, phone: '+15550100', savedAddresses: [] });
    }
    expect(adminUserDto(safe, [])).toMatchObject({ isActive: true, lastLoginAt: null });
  });
  it('saved addresses are bounded and cascade with the user', async () => {
    const u = await createUser();
    const base = { userId: u.id, label: 'Home', line1: '1 Main', city: 'NYC', postalCode: '10001' };
    expect(await codeOf(db.insert(t.userAddresses).values({ ...base, label: 'x'.repeat(61) }))).toBe(CHECK);
    expect(await codeOf(db.insert(t.userAddresses).values({ ...base, line1: 'x'.repeat(201) }))).toBe(CHECK);
    expect(await codeOf(db.insert(t.userAddresses).values({ ...base, postalCode: 'x'.repeat(21) }))).toBe(CHECK);
    await db.insert(t.userAddresses).values(base);
    await db.delete(t.users).where(eq(t.users.id, u.id));
    expect(await db.select().from(t.userAddresses)).toHaveLength(0);
  });
  it('addAddress holds the cap under 15 racing calls and upper-cases the postal code', async () => {
    const u = await createUser();
    const settled = await Promise.allSettled(Array.from({ length: 15 }, (_, i) => addAddress(u.id, { label: `A${i}`, line1: 'x', city: 'y', postalCode: ' sw1a 1aa ' })));
    expect(settled.filter((s) => s.status === 'fulfilled')).toHaveLength(10);
    expect(settled.filter((s) => s.status === 'rejected').every((s) => (s as PromiseRejectedResult).reason.code === 'BAD_REQUEST')).toBe(true);
    const saved = await listAddresses(u.id);
    expect(saved).toHaveLength(10);
    expect(new Set(saved.map((a) => a.postalCode))).toEqual(new Set(['SW1A 1AA']));
  });
  it('addresses of one user are invisible to another', async () => {
    const [a, b] = [await createUser(), await createUser()];
    const addr = await addAddress(a.id, { label: 'Home', line1: '1', city: 'c', postalCode: '10001' });
    await expect(updateAddress(b.id, addr.id, { line1: 'hacked' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await listAddresses(a.id))[0]!.line1).toBe('1');
  });
});

describe('sessions and one-time tokens', () => {
  it('userFromToken checks the live row: unknown id, inactive, stale version and bad subjects are all refused', async () => {
    const u = await createUser({ role: 'staff' });
    const token = signSession(ctx, u);
    expect((await userFromToken(ctx, token))?.role).toBe('staff');
    expect(await userFromToken(ctx, undefined)).toBeNull();
    expect(await userFromToken(ctx, 'garbage')).toBeNull();
    expect(await userFromToken(ctx, signSession(ctx, { id: newId(), tokenVersion: 0 }))).toBeNull();
    expect(await userFromToken(ctx, signSession(ctx, { id: "x'; drop table users; --", tokenVersion: 0 }))).toBeNull();
    await db.update(t.users).set({ role: 'admin' }).where(eq(t.users.id, u.id)); // role comes from the row, not the token
    expect((await userFromToken(ctx, token))?.role).toBe('admin');
    await db.update(t.users).set({ tokenVersion: 5 }).where(eq(t.users.id, u.id));
    expect(await userFromToken(ctx, token)).toBeNull();
    await db.update(t.users).set({ tokenVersion: 0, isActive: false }).where(eq(t.users.id, u.id));
    expect(await userFromToken(ctx, token)).toBeNull();
    expect(Object.keys((await userFromToken(ctx, signSession(ctx, { id: (await createUser()).id, tokenVersion: 0 })))!)).not.toContain('passwordHash');
  });
  it('register + login: bcrypt hash at the configured cost, lastLoginAt, generic failure', async () => {
    const { user } = await register(ctx, { name: 'Casey', email: 'casey@example.test', password: 'correct-horse-battery' });
    expect((await row(user.id)).passwordHash).toMatch(/^\$2[aby]\$04\$/);
    expect((await row(user.id)).lastLoginAt).toBeNull();
    clock.now = new Date('2026-07-02T09:00:00Z');
    expect((await login(ctx, 'casey@example.test', 'correct-horse-battery')).id).toBe(user.id);
    expect((await row(user.id)).lastLoginAt).toEqual(clock.now);
    for (const [email, pw] of [['casey@example.test', 'wrong-password-1'], ['nobody@example.test', 'correct-horse-battery']] as const) {
      await expect(login(ctx, email, pw)).rejects.toMatchObject({ code: 'AUTH_INVALID_CREDENTIALS', message: 'Invalid email or password' });
    }
    await expect(register(ctx, { name: 'Dup', email: 'casey@example.test', password: 'correct-horse-battery' })).rejects.toMatchObject({ code: 'EMAIL_TAKEN' });
  });
  it('reset and verification tokens are stored hashed, expire on the context clock, and work once', async () => {
    const { user, devToken } = await register(ctx, { name: 'Casey', email: 'casey@example.test', password: 'correct-horse-battery' });
    expect((await row(user.id)).emailVerificationTokenHash).toBe(sha256(devToken));
    const reset = (await forgotPassword(ctx, 'casey@example.test'))!;
    expect((await row(user.id)).passwordResetTokenHash).toBe(sha256(reset));
    expect(await forgotPassword(ctx, 'ghost@example.test')).toBeUndefined();

    clock.now = new Date(clock.now.getTime() + 29 * 60_000);
    await verifyEmail(ctx, devToken);
    expect((await row(user.id)).emailVerified).toBe(true);
    await expect(verifyEmail(ctx, devToken)).rejects.toMatchObject({ code: 'TOKEN_INVALID' });

    clock.now = new Date(clock.now.getTime() + 2 * 60_000); // 31 minutes after issue
    await expect(resetPassword(ctx, reset, 'brand-new-password')).rejects.toMatchObject({ code: 'TOKEN_INVALID' });
    const fresh = (await forgotPassword(ctx, 'casey@example.test'))!;
    const rs = await Promise.allSettled(['aaaaaaaa-1', 'bbbbbbbb-2', 'cccccccc-3', 'dddddddd-4'].map((p) => resetPassword(ctx, fresh, p)));
    expect(rs.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((await row(user.id)).tokenVersion).toBe(1);
    expect((await row(user.id)).passwordResetTokenHash).toBeNull();
  });
});

describe('guards on role changes (service level)', () => {
  const admins = async (n: number) => Promise.all(Array.from({ length: n }, () => createUser({ role: 'admin' })));
  const active = async () => (await db.select({ n: count() }).from(t.users).where(and(eq(t.users.role, 'admin'), eq(t.users.isActive, true))))[0]!.n;

  it('refuses self-modification and the last admin; allows harmless changes and bumps tokenVersion only for role/active', async () => {
    const [a] = await admins(1);
    const actor = await authUser(a!.id);
    await expect(updateUser(actor, a!.id, { role: 'staff' })).rejects.toMatchObject({ code: 'SELF_MODIFICATION_FORBIDDEN' });
    await expect(updateUser(actor, a!.id, { isActive: false })).rejects.toMatchObject({ code: 'SELF_MODIFICATION_FORBIDDEN' });
    const stranger = await authUser((await createUser({ role: 'staff' })).id);
    await expect(updateUser(stranger, a!.id, { isActive: false })).rejects.toMatchObject({ code: 'LAST_ADMIN' });
    await expect(updateUser(actor, newId(), { isVip: true })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const vip = await updateUser(actor, a!.id, { isVip: true });
    expect(vip.after).toMatchObject({ isVip: true, tokenVersion: 0 });
    expect(vip.before.isVip).toBe(false);
    const c = await createUser();
    expect((await updateUser(actor, c.id, { role: 'staff', isActive: false })).after).toMatchObject({ role: 'staff', isActive: false, tokenVersion: 1 });
  });
  it('N concurrent mutual removals among N admins always leave at least one, and exactly N minus the successes', async () => {
    for (let round = 0; round < 8; round++) {
      await db.delete(t.users).where(eq(t.users.role, 'admin'));
      const list = await admins(4);
      const actors = await Promise.all(list.map((u) => authUser(u.id)));
      const results = await Promise.allSettled(list.map((u, i) => updateUser(actors[i]!, list[(i + 1) % list.length]!.id, i % 2 ? { isActive: false } : { role: 'staff' })));
      const ok = results.filter((r) => r.status === 'fulfilled').length;
      expect(await active(), `round ${round}`).toBe(4 - ok);
      expect(await active()).toBeGreaterThanOrEqual(1);
      for (const r of results) if (r.status === 'rejected') expect(r.reason.code).toBe('LAST_ADMIN');
    }
  });
  it('two simultaneous demotions of the only two admins leave exactly one', async () => {
    for (let round = 0; round < 10; round++) {
      await db.delete(t.users).where(eq(t.users.role, 'admin'));
      const [a, b] = await admins(2);
      const [ua, ub] = [await authUser(a!.id), await authUser(b!.id)];
      const rs = await Promise.allSettled([updateUser(ua, b!.id, { role: 'customer' }), updateUser(ub, a!.id, { role: 'customer' })]);
      expect(rs.filter((r) => r.status === 'fulfilled'), `round ${round}`).toHaveLength(1);
      expect((rs.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason).toMatchObject({ code: 'LAST_ADMIN' });
      expect(await active()).toBe(1);
    }
  });
  it('createStaff invites with a hashed, expiring set-password token and an unusable password', async () => {
    const u = await createStaff(ctx, { name: 'New Cook', email: 'cook@example.test', role: 'staff' });
    expect(u).toMatchObject({ role: 'staff', emailVerified: true });
    const stored = await row(u.id);
    expect(stored.passwordResetTokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.passwordResetExpiresAt!.getTime()).toBe(clock.now.getTime() + 30 * 60_000);
    await expect(createStaff(ctx, { name: 'Dup', email: 'cook@example.test', role: 'admin' })).rejects.toMatchObject({ code: 'EMAIL_TAKEN' });
    await expect(login(ctx, 'cook@example.test', 'anything-at-all-1')).rejects.toMatchObject({ code: 'AUTH_INVALID_CREDENTIALS' });
  });
  it('listUsers pages newest first, filters by role/active/text and attaches the saved addresses', async () => {
    const a = await createUser({ email: 'anna@example.test', name: 'Anna', createdAt: new Date('2026-01-01') });
    await createUser({ email: 'bob@example.test', name: 'Bob', role: 'staff', createdAt: new Date('2026-01-02') });
    await createUser({ email: 'cy@example.test', name: 'Cy', isActive: false, createdAt: new Date('2026-01-03') });
    await addAddress(a.id, { label: 'Home', line1: '1', city: 'c', postalCode: '10001' });
    const q = (o: object) => listUsers({ page: 1, limit: 20, ...o } as never);
    expect((await q({})).items.map((i) => i.user.name)).toEqual(['Cy', 'Bob', 'Anna']);
    expect((await q({ role: 'staff' })).items.map((i) => i.user.name)).toEqual(['Bob']);
    expect((await q({ active: 'false' })).items.map((i) => i.user.name)).toEqual(['Cy']);
    expect((await q({ q: 'ANNA' })).items.map((i) => [i.user.name, i.addresses.length])).toEqual([['Anna', 1]]);
    expect((await q({ limit: 2, page: 2 })).items.map((i) => i.user.name)).toEqual(['Anna']);
    expect(await q({ q: "x' or '1'='1" })).toMatchObject({ total: 0 });
  });
});

describe('setup (service level)', () => {
  it('needsSetup flips once an admin exists; a customer does not count', async () => {
    expect(await needsSetup()).toBe(true);
    await createUser({ role: 'customer' });
    expect(await needsSetup()).toBe(true);
    await createUser({ role: 'admin', isActive: false });
    expect(await needsSetup()).toBe(false);
  });
  it('rejects a wrong token without touching the database, and a missing SETUP_TOKEN', async () => {
    await expect(runSetup(ctx, setupBody({ setupToken: 'wrong-wrong-wrong-wrong' }))).rejects.toMatchObject({ code: 'SETUP_TOKEN_INVALID' });
    await expect(runSetup({ ...ctx, config: { ...config, setupToken: undefined } }, setupBody())).rejects.toMatchObject({ code: 'SETUP_TOKEN_INVALID' });
    expect((await db.select({ n: count() }).from(t.users))[0]!.n).toBe(0);
  });
  it('five simultaneous setups produce exactly one admin, one settings row, seven closed days, one home-content row', async () => {
    const rs = await Promise.allSettled(Array.from({ length: 5 }, (_, i) => runSetup(ctx, setupBody({}, `owner${i}@kitchen.test`))));
    expect(rs.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(rs.filter((r) => r.status === 'rejected').every((r) => (r as PromiseRejectedResult).reason.code === 'SETUP_ALREADY_DONE')).toBe(true);
    for (const [table, n] of [[t.users, 1], [t.settings, 1], [t.businessHours, 7], [t.homeContent, 1]] as const) expect((await db.select({ n: count() }).from(table))[0]!.n).toBe(n);
  });
  it('is atomic: a unique-email clash after the checks leaves no settings, hours or home row behind', async () => {
    await createUser({ email: 'owner@kitchen.test', role: 'customer' });
    expect(await codeOf(runSetup(ctx, setupBody()))).toBe(UNIQUE);
    for (const table of [t.settings, t.businessHours, t.homeContent]) expect((await db.select({ n: count() }).from(table))[0]!.n).toBe(0);
    expect(await needsSetup()).toBe(true);
  });
});

describe('settings assembly and patching (service level)', () => {
  it('getSettings is null before setup; requireSettings throws the "not configured" 404', async () => {
    expect(await getSettings()).toBeNull();
    await expect(requireSettings()).rejects.toMatchObject({ code: 'NOT_FOUND', message: 'The shop has not been set up yet' });
  });
  it('builds the nested shape: seven ordered days, zones by position with sorted codes, closures by date, links by position', async () => {
    await runSetup(ctx, setupBody());
    await patchSettings({
      weeklyHours: [6, 5, 4, 3, 2, 1, 0].map((day) => ({ day, open: '08:00', close: '20:00', closed: day === 0 })),
      deliveryZones: [{ name: 'Zeta', postalCodes: ['b2', 'a1'], feeCents: 100, minOrderCents: 500 }, { name: 'Alpha', postalCodes: ['c3'], feeCents: 200, minOrderCents: 0 }],
      closures: [{ date: '2026-12-25', reason: 'Xmas' }, { date: '2026-01-01' }],
      socialLinks: [{ platform: 'b', url: 'https://b.test' }, { platform: 'a', url: 'https://a.test' }],
      pickupSlots: { slotLengthMinutes: 15, leadTimeMinutes: 30, daysAhead: 3, capacityPerSlot: 2 }, announcementBanner: { text: 'Hi', active: true, tone: 'success' },
      seo: { defaultTitle: 'T', defaultDescription: 'D' }, taxRateBps: 825, taxDeliveryFee: true, pickupMinOrderCents: 1500, ordersOpen: true, phone: '+15550100', email: 'hi@kitchen.test',
    } as never);
    const s = (await getSettings())!;
    expect(s.weeklyHours.map((h) => h.day)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(s.weeklyHours[0]).toEqual({ day: 0, open: '08:00', close: '20:00', closed: true });
    expect(s.deliveryZones.map((z) => [z.name, z.postalCodes, z.feeCents, z.minOrderCents])).toEqual([['Zeta', ['A1', 'B2'], 100, 500], ['Alpha', ['C3'], 200, 0]]);
    expect(s.deliveryZones.every((z) => typeof z.id === 'string')).toBe(true);
    expect(s.closures).toEqual([{ date: '2026-01-01' }, { date: '2026-12-25', reason: 'Xmas' }]);
    expect(s.socialLinks.map((l) => l.platform)).toEqual(['b', 'a']);
    expect(s).toMatchObject({
      id: 1, businessName: 'Test Kitchen', currency: 'USD', timezone: 'America/New_York', locale: 'en-US', phone: '+15550100', email: 'hi@kitchen.test', logoMediaId: null,
      pickupSlots: { slotLengthMinutes: 15, leadTimeMinutes: 30, daysAhead: 3, capacityPerSlot: 2 }, announcementBanner: { text: 'Hi', active: true, tone: 'success' },
      seo: { defaultTitle: 'T', defaultDescription: 'D', ogImageMediaId: null }, taxRateBps: 825, taxDeliveryFee: true, pickupMinOrderCents: 1500, ordersOpen: true,
    });
    expect(s.createdAt).toBeInstanceOf(Date);
  });
  it('fills a missing weekday with a closed default, so the shape is always seven days', async () => {
    await createSettings();
    await db.delete(t.businessHours).where(eq(t.businessHours.day, 3));
    const s = (await getSettings())!;
    expect(s.weeklyHours).toHaveLength(7);
    expect(s.weeklyHours[3]).toEqual({ day: 3, open: '09:00', close: '17:00', closed: true });
  });
  it('patchSettings returns before and after, and refuses to run before setup', async () => {
    await expect(patchSettings({ phone: '+15550100' } as never)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await runSetup(ctx, setupBody());
    const { before, after } = await patchSettings({ ordersOpen: true, deliveryZones: [{ name: 'Near', postalCodes: ['10001'], feeCents: 1, minOrderCents: 0 }] } as never);
    expect([before.ordersOpen, after.ordersOpen]).toEqual([false, true]);
    expect([before.deliveryZones.length, after.deliveryZones.length]).toEqual([0, 1]);
    expect(after.updatedAt.getTime()).toBeGreaterThanOrEqual(before.updatedAt.getTime());
  });
  it('translates the database\'s own uniqueness errors to the validation responses, and leaves other errors alone', async () => {
    const dbErr = (constraint: string, code = '23505') => new Error('wrapped', { cause: { code, constraint } });
    expect(() => fromConstraint(dbErr('delivery_zone_postal_codes_pkey'))).toThrow(expect.objectContaining({ code: 'VALIDATION_ERROR', status: 400, details: [{ path: ['deliveryZones'], message: 'a postal code appears in more than one zone' }] }));
    expect(() => fromConstraint(dbErr('delivery_zones_name_key'))).toThrow(expect.objectContaining({ code: 'VALIDATION_ERROR', details: [{ path: ['deliveryZones'], message: 'delivery zone names must be unique' }] }));
    const other = dbErr('users_email_key');
    expect(() => fromConstraint(other)).toThrow(other);
    // the constraint names really exist in the schema, so the translation can fire
    await runSetup(ctx, setupBody());
    await patchSettings({ deliveryZones: [{ name: 'Near', postalCodes: ['10001'], feeCents: 1, minOrderCents: 0 }] } as never);
    const [zone] = await db.select().from(t.deliveryZones);
    const raw = (e: unknown) => ((e as { cause?: { constraint?: string } }).cause ?? {}).constraint;
    await db.insert(t.deliveryZones).values({ name: 'NEAR', feeCents: 1 }).catch((e) => expect(raw(e)).toBe('delivery_zones_name_key'));
    await db.insert(t.deliveryZonePostalCodes).values({ postalCode: '10001', zoneId: zone!.id }).catch((e) => expect(raw(e)).toBe('delivery_zone_postal_codes_pkey'));
  });
});

describe('settings, home content and audit tables (constraints beyond constraints.test.ts)', () => {
  it('settings: currency shape, lower-case email, integer tax, slot ranges, singleton id cannot change', async () => {
    await createSettings();
    expect(await codeOf(db.update(t.settings).set({ currency: 'usd' }))).toBe(CHECK);
    expect(await codeOf(db.update(t.settings).set({ email: 'Hi@Kitchen.test' }))).toBe(CHECK);
    expect(await codeOf(db.update(t.settings).set({ slotLengthMinutes: 2 }))).toBe(CHECK);
    expect(await codeOf(db.update(t.settings).set({ daysAhead: 91 }))).toBe(CHECK);
    expect(await codeOf(db.update(t.settings).set({ pickupMinOrderCents: -1 }))).toBe(CHECK);
    expect(await codeOf(db.update(t.settings).set({ businessName: '' }))).toBe(CHECK);
    expect(await codeOf(db.update(t.settings).set({ seoDefaultTitle: 'x'.repeat(71) }))).toBe(CHECK);
    expect(await codeOf(db.execute(sql`update settings set tax_rate_bps = 8.5`).then(() => db.execute(sql`select 1`)))).toBeUndefined(); // 8.5 is rounded by the integer column, never stored as a fraction
    expect((await db.select().from(t.settings))[0]!.taxRateBps).toBe(9);
    expect(await codeOf(db.update(t.settings).set({ id: 2 }))).toBe(CHECK);
  });
  it('closures: one per date, real calendar dates, bounded reason; zones: non-negative money, bounded names and codes', async () => {
    await createSettings();
    await db.insert(t.closures).values({ date: '2026-12-25', reason: 'Xmas' });
    expect(await codeOf(db.insert(t.closures).values({ date: '2026-12-25' }))).toBe(UNIQUE);
    expect(await codeOf(db.insert(t.closures).values({ date: '2026-13-01' }))).toBe('22008');
    expect(await codeOf(db.insert(t.closures).values({ date: '2026-02-30' }))).toBe('22008');
    expect(await codeOf(db.insert(t.closures).values({ date: '2026-12-26', reason: 'x'.repeat(201) }))).toBe(CHECK);
    expect(await codeOf(db.insert(t.deliveryZones).values({ name: 'A', feeCents: -1 }))).toBe(CHECK);
    expect(await codeOf(db.insert(t.deliveryZones).values({ name: '', feeCents: 1 }))).toBe(CHECK);
    const [z] = await db.insert(t.deliveryZones).values({ name: 'A', feeCents: 1 }).returning();
    expect(await codeOf(db.insert(t.deliveryZonePostalCodes).values({ postalCode: '', zoneId: z!.id }))).toBe(CHECK);
    expect(await codeOf(db.insert(t.deliveryZonePostalCodes).values({ postalCode: 'x'.repeat(21), zoneId: z!.id }))).toBe(CHECK);
    expect(await codeOf(db.insert(t.deliveryZonePostalCodes).values({ postalCode: '10001', zoneId: newId() }))).toBe('23503');
  });
  it('business_hours cannot exist without the settings row', async () => {
    expect(await codeOf(db.insert(t.businessHours).values({ day: 0, openTime: '09:00', closeTime: '10:00' }))).toBe('23503');
  });
  it('home content: the empty singleton is valid and its CTA pair rule holds in both directions', async () => {
    await db.insert(t.homeContent).values({});
    expect((await db.select().from(t.homeContent))[0]).toMatchObject({ id: 1, heroImageMediaId: null, heroPrimaryCtaLabel: null, cateringActive: false });
    expect(await codeOf(db.update(t.homeContent).set({ heroSecondaryCtaHref: '/menu' }))).toBe(CHECK);
    await expect(db.update(t.homeContent).set({ heroSecondaryCtaHref: '/menu', heroSecondaryCtaLabel: 'Menu' })).resolves.toBeTruthy();
    expect(await codeOf(db.update(t.homeContent).set({ id: 2 }))).toBe(CHECK);
  });
  it('audit_logs: no updated_at column, bounded text fields, actor kept as an email snapshot, rows can only be added', async () => {
    const cols = (await pool().query("select column_name from information_schema.columns where table_name = 'audit_logs'")).rows.map((r) => r.column_name);
    expect(cols).toContain('created_at');
    expect(cols).not.toContain('updated_at');
    const base = { actorEmail: 'a@example.test', action: 'x.y', entityType: 'X', entityId: 'e' };
    expect(await codeOf(db.insert(t.auditLogs).values({ ...base, action: 'x'.repeat(81) }))).toBe(CHECK);
    expect(await codeOf(db.insert(t.auditLogs).values({ ...base, entityType: 'x'.repeat(61) }))).toBe(CHECK);
    expect(await codeOf(db.insert(t.auditLogs).values({ ...base, summary: 'x'.repeat(501) }))).toBe(CHECK);
    expect(await codeOf(db.insert(t.auditLogs).values({ ...base, actorId: newId() }))).toBe('23503');
    const [r] = await db.insert(t.auditLogs).values({ ...base, changesBefore: { a: 1 }, changesAfter: null }).returning();
    expect(r).toMatchObject({ changesBefore: { a: 1 }, changesAfter: null, actorId: null });
    expect(await codeOf(db.update(t.auditLogs).set({ changesAfter: { a: 2 } }))).toBe(RESTRICT);
    expect(await codeOf(db.delete(t.auditLogs))).toBe(RESTRICT);
  });
});
