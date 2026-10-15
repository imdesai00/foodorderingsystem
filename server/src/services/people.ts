import type { z } from 'zod';
import type { req } from '@gl/shared';
import { Order, User } from '../models/index.js';
import type { UserDoc } from '../models/index.js';
import { op } from '../models/_shared.js';
import { ApiError, notFound } from '../lib/ApiError.js';
import { escapeRegex } from '../lib/text.js';
import { pageOf } from '../lib/pagination.js';
import { randomToken } from '../lib/crypto.js';
import type { AppContext } from '../context.js';
import { hashPassword, sendPasswordReset } from './auth.js';

// ---------------- users ----------------
export async function listUsers(q: z.infer<typeof req.UsersQuery>) {
  const filter: Record<string, unknown> = {};
  if (q.role) filter.role = q.role;
  if (q.active) filter.isActive = q.active === 'true';
  if (q.q) { const rx = op({ $regex: escapeRegex(q.q), $options: 'i' }); filter.$or = [{ name: rx }, { email: rx }]; }
  const [docs, total] = await Promise.all([User.find(filter).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit), User.countDocuments(filter)]);
  return pageOf(docs, total, q.page, q.limit);
}

export async function createStaff(ctx: AppContext, b: z.infer<typeof req.CreateStaffBody>): Promise<UserDoc> {
  if (await User.exists({ email: b.email })) throw ApiError.of('EMAIL_TAKEN', 'A user with that email already exists');
  // Random unusable password: the invitee sets their own through the emailed link.
  const user = await User.create({ name: b.name, email: b.email, role: b.role, emailVerified: true, passwordHash: await hashPassword(ctx, randomToken(32)) });
  await sendPasswordReset(ctx, user, true);
  return user;
}

/** Guards: no self-demotion/deactivation, and never zero active admins. tokenVersion is bumped on role/active change. */
export async function updateUser(actor: UserDoc, id: string, b: z.infer<typeof req.UserPatchBody>) {
  const target = await User.findById(id);
  if (!target) throw notFound('User');
  const before = target.toObject();
  const losesAdmin = target.role === 'admin' && target.isActive && ((b.role !== undefined && b.role !== 'admin') || b.isActive === false);
  if (String(target._id) === String(actor._id) && ((b.role !== undefined && b.role !== target.role) || b.isActive === false)) {
    throw ApiError.of('SELF_MODIFICATION_FORBIDDEN', 'You cannot change your own role or deactivate yourself');
  }
  if (losesAdmin && (await User.countDocuments({ role: 'admin', isActive: true, _id: op({ $ne: target._id }) })) === 0) {
    throw ApiError.of('LAST_ADMIN', 'There must always be at least one active admin');
  }
  let bump = false;
  if (b.role !== undefined && b.role !== target.role) { target.role = b.role; bump = true; }
  if (b.isActive !== undefined && b.isActive !== target.isActive) { target.isActive = b.isActive; bump = true; }
  if (b.isVip !== undefined) target.isVip = b.isVip;
  if (bump) target.tokenVersion += 1;
  await target.save();
  if (losesAdmin) {
    // The pre-check above is not atomic: two admins removing each other at the same instant both pass it.
    // Verifying after the write guarantees the system never ends up with zero active admins (the worst case is a spurious refusal).
    if ((await User.countDocuments({ role: 'admin', isActive: true })) === 0) {
      target.role = before.role;
      target.isActive = before.isActive;
      target.tokenVersion += 1;
      await target.save();
      throw ApiError.of('LAST_ADMIN', 'There must always be at least one active admin');
    }
  }
  return { before, after: target };
}

// ---------------- customers ----------------
interface Row { key: string; userId?: string; name: string; email: string; phone?: string; isVip: boolean; isActive?: boolean; registered: boolean; orderCount: number; lifetimeSpendCents: number; lastOrderAt: Date | null; createdAt: Date | null }

/** Registered customers plus guests grouped by email. Computed in memory: sized for one kitchen, not a marketplace. */
async function allCustomers(): Promise<Row[]> {
  const stats = await Order.aggregate<{ _id: string; name: string; phone: string; n: number; spend: number; last: Date }>([
    { $sort: { createdAt: 1 } },
    { $group: { _id: '$customerEmail', name: { $last: '$customerName' }, phone: { $last: '$customerPhone' }, n: { $sum: { $cond: [{ $ne: ['$status', 'cancelled'] }, 1, 0] } }, spend: { $sum: { $cond: [{ $ne: ['$status', 'cancelled'] }, '$totalCents', 0] } }, last: { $max: '$createdAt' } } },
  ]);
  const byEmail = new Map(stats.map((s) => [s._id, s]));
  const users = await User.find({ role: 'customer' });
  const rows: Row[] = users.map((u) => {
    const s = byEmail.get(u.email);
    byEmail.delete(u.email);
    return { key: `user:${u._id}`, userId: String(u._id), name: u.name, email: u.email, phone: u.phone ?? s?.phone, isVip: u.isVip, isActive: u.isActive, registered: true, orderCount: s?.n ?? 0, lifetimeSpendCents: s?.spend ?? 0, lastOrderAt: s?.last ?? null, createdAt: u.createdAt };
  });
  for (const [email, s] of byEmail) rows.push({ key: `guest:${email}`, name: s.name, email, phone: s.phone, isVip: false, registered: false, orderCount: s.n, lifetimeSpendCents: s.spend, lastOrderAt: s.last, createdAt: null });
  return rows.sort((a, b) => (b.lastOrderAt?.getTime() ?? 0) - (a.lastOrderAt?.getTime() ?? 0) || a.email.localeCompare(b.email));
}

export async function listCustomers(q: z.infer<typeof req.CustomersQuery>, currency: string) {
  let rows = await allCustomers();
  if (q.registered) rows = rows.filter((r) => r.registered === (q.registered === 'true'));
  if (q.vip) rows = rows.filter((r) => r.isVip === (q.vip === 'true'));
  if (q.q) { const n = q.q.toLowerCase(); rows = rows.filter((r) => r.name.toLowerCase().includes(n) || r.email.includes(n) || (r.phone ?? '').includes(n)); }
  const slice = rows.slice((q.page - 1) * q.limit, q.page * q.limit);
  return pageOf(slice.map((r) => customerDto(r, currency)), rows.length, q.page, q.limit);
}

export const customerDto = (r: Row, currency: string) => ({
  key: r.key, userId: r.userId, name: r.name, email: r.email, phone: r.phone, isVip: r.isVip, isActive: r.isActive, registered: r.registered,
  orderCount: r.orderCount, lifetimeSpendCents: r.lifetimeSpendCents, currency, lastOrderAt: r.lastOrderAt ? r.lastOrderAt.toISOString() : null, createdAt: r.createdAt ? r.createdAt.toISOString() : null,
});

export async function customerDetail(key: string, currency: string) {
  const rows = await allCustomers();
  const row = rows.find((r) => r.key === key);
  if (!row) throw notFound('Customer');
  const user = row.userId ? await User.findById(row.userId) : null;
  const orders = await Order.find(user ? { $or: [{ userId: user._id }, { customerEmail: row.email }] } : { customerEmail: row.email }).sort({ createdAt: -1 }).limit(100);
  return { row: customerDto(row, currency), orders, addresses: user?.savedAddresses ?? [] };
}
