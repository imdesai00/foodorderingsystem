import type { z } from 'zod';
import type { req } from '@gl/shared';
import { Order, User } from '../models/index.js';
import { notFound } from '../lib/ApiError.js';
import { pageOf } from '../lib/pagination.js';
import { Reply, SENT, type Handlers } from '../http/route.js';
import { adminSettingsDto, adminUserDto, auditDtoOf, orderAdminDto } from './adminShared.js';
import * as adminOrders from '../services/adminOrders.js';
import * as orders from '../services/orders.js';
import * as people from '../services/people.js';
import * as settingsAdmin from '../services/settingsAdmin.js';
import { computeStats } from '../services/stats.js';
import { requireSettings } from '../services/settings.js';
import type { UserDoc } from '../models/index.js';

export function registerAdminOps(h: Handlers): void {
  // ---------------- dashboard ----------------
  h.add('admin.stats', async ({ ctx, query }) => computeStats(query as z.infer<typeof req.StatsQuery>, await requireSettings(), ctx.now()));
  h.add('admin.search', async ({ query }) => adminOrders.globalSearch(query.q));
  h.add('admin.notifications', async ({ user }) => adminOrders.notificationSummary(user!));
  h.add('admin.notificationsSeen', async ({ user }) => {
    // Compared against document createdAt (stamped by the database layer), so use the same clock, not the business clock.
    await User.updateOne({ _id: user!._id }, { $set: { notificationsSeenAt: new Date() } });
    return { message: 'Marked as seen' };
  });
  h.add('admin.onboarding', async () => settingsAdmin.onboarding());

  // ---------------- orders ----------------
  h.add('admin.orders.list', async ({ query }) => {
    const page = await adminOrders.listOrders(await requireSettings(), query as z.infer<typeof req.AdminOrdersQuery>);
    return page;
  });
  h.add('admin.orders.export', async ({ res, query }) => {
    await adminOrders.exportCsv(res, await requireSettings(), query as z.infer<typeof req.AdminOrdersExportQuery>);
    return SENT;
  });
  h.add('admin.orders.get', async ({ params }) => {
    const o = await Order.findById(params.id);
    if (!o) throw notFound('Order');
    return orderAdminDto(o);
  });
  h.add('admin.orders.create', async ({ ctx, user, body, headers, audit }) => {
    const b = body as z.infer<typeof req.AdminCreateOrderBody>;
    const r = await orders.createOrder(ctx, b, {
      source: 'admin', idempotencyKey: headers['idempotency-key'],
      admin: { byUser: user as UserDoc, skipChecks: !!b.skipAvailabilityChecks, initialStatus: b.initialStatus ?? 'pending', internalNotes: b.internalNotes, userId: b.userId, sendEmail: b.sendEmail ?? true },
    });
    await audit({ action: 'order.create', entityType: 'Order', entityId: String(r.order._id), summary: `Created ${r.order.fulfillment} order ${r.order.orderNumber} for ${r.order.customerName}`, after: { orderNumber: r.order.orderNumber, totalCents: r.order.totalCents, skipChecks: !!b.skipAvailabilityChecks } });
    return new Reply(orderAdminDto(r.order), r.replay ? 200 : 201);
  });
  h.add('admin.orders.status', async ({ ctx, user, params, body, audit }) => {
    const b = body as z.infer<typeof req.OrderStatusBody>;
    const before = await Order.findById(params.id);
    if (!before) throw notFound('Order');
    const updated = await orders.changeStatus(ctx, params.id, { status: b.status, byUserId: user!._id, note: b.note, cancelReason: b.cancelReason });
    await audit({ action: 'order.status', entityType: 'Order', entityId: params.id, summary: `${updated.orderNumber}: ${before.status} -> ${updated.status}`, before: { status: before.status }, after: { status: updated.status, note: b.note, cancelReason: b.cancelReason } });
    return orderAdminDto(updated);
  });
  h.add('admin.orders.bulk', async ({ ctx, user, body, audit }) => {
    const b = body as z.infer<typeof req.BulkStatusBody>;
    const result = await adminOrders.bulkStatus(ctx, await requireSettings(), b, user!._id);
    await audit({ action: 'order.bulkStatus', entityType: 'Order', entityId: 'bulk', summary: `Bulk set ${result.updated.length} order(s) to ${b.status}${result.failed.length ? `, ${result.failed.length} failed` : ''}`, after: { status: b.status, updated: result.updated, failed: result.failed } });
    return result;
  });
  h.add('admin.orders.notes', async ({ params, body, audit }) => {
    const o = await Order.findById(params.id);
    if (!o) throw notFound('Order');
    const before = o.internalNotes;
    o.internalNotes = body.internalNotes;
    await o.save();
    await audit({ action: 'order.notes', entityType: 'Order', entityId: params.id, summary: `Edited internal notes on ${o.orderNumber}`, before: { internalNotes: before }, after: { internalNotes: o.internalNotes } });
    return orderAdminDto(o);
  });

  // ---------------- customers ----------------
  h.add('admin.customers.list', async ({ query }) => people.listCustomers(query as z.infer<typeof req.CustomersQuery>, (await requireSettings()).currency));
  h.add('admin.customers.get', async ({ params }) => {
    const s = await requireSettings();
    const d = await people.customerDetail(decodeURIComponent(params.key), s.currency);
    return { customer: d.row, orders: d.orders.map(orderAdminDto), savedAddresses: d.addresses.map((a) => ({ id: String(a._id), label: a.label, line1: a.line1, line2: a.line2 ?? undefined, city: a.city, postalCode: a.postalCode, notes: a.notes ?? undefined })) };
  });

  // ---------------- users ----------------
  h.add('admin.users.list', async ({ query }) => {
    const p = await people.listUsers(query as z.infer<typeof req.UsersQuery>);
    return pageOf(p.items.map(adminUserDto), p.total, p.page, p.limit);
  });
  h.add('admin.users.create', async ({ ctx, body, audit }) => {
    const u = await people.createStaff(ctx, body as z.infer<typeof req.CreateStaffBody>);
    await audit({ action: 'user.create', entityType: 'User', entityId: String(u._id), summary: `Invited ${u.role} ${u.email}`, after: { email: u.email, role: u.role } });
    return new Reply(adminUserDto(u), 201);
  });
  h.add('admin.users.update', async ({ user, params, body, audit }) => {
    const { before, after } = await people.updateUser(user!, params.id, body as z.infer<typeof req.UserPatchBody>);
    await audit({ action: 'user.update', entityType: 'User', entityId: params.id, summary: `Updated ${after.email}`, before: { role: before.role, isActive: before.isActive, isVip: before.isVip }, after: { role: after.role, isActive: after.isActive, isVip: after.isVip } });
    return adminUserDto(after);
  });

  // ---------------- settings / audit ----------------
  h.add('admin.settings.get', async () => adminSettingsDto(await requireSettings()));
  h.add('admin.settings.patch', async ({ body, audit }) => {
    const { before, after } = await settingsAdmin.patchSettings(body as z.infer<typeof req.SettingsPatchBody>);
    await audit({ action: 'settings.update', entityType: 'Settings', entityId: 'settings', summary: `Updated settings: ${Object.keys(body).join(', ')}`, before: pick(before, Object.keys(body)), after: pick(after.toObject(), Object.keys(body)) });
    return adminSettingsDto(after);
  });
  h.add('admin.audit', async ({ query }) => {
    const s = await requireSettings();
    const p = await settingsAdmin.listAudit(query as z.infer<typeof req.AuditQuery>, s.timezone);
    return pageOf(p.items.map(auditDtoOf), p.total, p.page, p.limit);
  });
}

const pick = (o: object, keys: string[]) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, (o as Record<string, unknown>)[k]]));
