import type { z } from 'zod';
import type { req } from '@gl/shared';
import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { orders as ordersTable } from '../db/schema.js';
import { notFound } from '../lib/ApiError.js';
import { sanitizeText } from '../lib/sanitize.js';
import { Reply, SENT, type Handlers } from '../http/route.js';
import { orderAdminDto } from '../services/dto/orders.js';
import * as adminOrders from '../services/adminOrders.js';
import * as customers from '../services/customers.js';
import * as orders from '../services/orders.js';
import { computeStats } from '../services/stats.js';
import { requireSettings } from '../services/settings.js';

// Dashboard, orders and customers. Catering and the contact inbox are in adminInquiries.ts, identity and settings in adminPeople.ts.
export function registerAdminOps(h: Handlers): void {
  // ---------------- dashboard ----------------
  h.add('admin.stats', async ({ ctx, query }) => computeStats(query as z.infer<typeof req.StatsQuery>, await requireSettings(), ctx.now()));
  h.add('admin.search', async ({ query }) => adminOrders.globalSearch(query.q));
  h.add('admin.notifications', async ({ user }) => adminOrders.notificationSummary(user!.id));
  h.add('admin.notificationsSeen', async ({ user }) => {
    await adminOrders.markNotificationsSeen(user!.id);
    return { message: 'Marked as seen' };
  });

  // ---------------- orders ----------------
  h.add('admin.orders.list', async ({ query }) => adminOrders.listOrders(await requireSettings(), query as z.infer<typeof req.AdminOrdersQuery>));
  h.add('admin.orders.export', async ({ res, query }) => {
    await adminOrders.exportCsv(res, await requireSettings(), query as z.infer<typeof req.AdminOrdersExportQuery>);
    return SENT;
  });
  h.add('admin.orders.get', async ({ params }) => {
    const o = await orders.getOrder(params.id);
    if (!o) throw notFound('Order');
    return orderAdminDto(o);
  });
  h.add('admin.orders.create', async ({ ctx, user, body, headers, audit }) => {
    const b = body as z.infer<typeof req.AdminCreateOrderBody>;
    const r = await orders.createOrder(ctx, b, {
      source: 'admin', idempotencyKey: headers['idempotency-key'],
      admin: { byUser: user!, skipChecks: !!b.skipAvailabilityChecks, initialStatus: b.initialStatus ?? 'pending', internalNotes: b.internalNotes, userId: b.userId, sendEmail: b.sendEmail ?? true },
    });
    await audit({ action: 'order.create', entityType: 'Order', entityId: r.order.id, summary: `Created ${r.order.fulfillment} order ${r.order.orderNumber} for ${r.order.customerName}`, after: { orderNumber: r.order.orderNumber, totalCents: r.order.totalCents, skipChecks: !!b.skipAvailabilityChecks } });
    return new Reply(orderAdminDto(r.order), r.replay ? 200 : 201);
  });
  h.add('admin.orders.status', async ({ ctx, user, params, body, audit }) => {
    const b = body as z.infer<typeof req.OrderStatusBody>;
    const before = await orders.getOrder(params.id);
    if (!before) throw notFound('Order');
    const updated = await orders.changeStatus(ctx, params.id, { status: b.status, byUserId: user!.id, note: b.note, cancelReason: b.cancelReason });
    await audit({ action: 'order.status', entityType: 'Order', entityId: params.id, summary: `${updated.orderNumber}: ${before.status} -> ${updated.status}`, before: { status: before.status }, after: { status: updated.status, note: b.note, cancelReason: b.cancelReason } });
    return orderAdminDto(updated);
  });
  h.add('admin.orders.bulk', async ({ ctx, user, body, audit }) => {
    const b = body as z.infer<typeof req.BulkStatusBody>;
    const result = await adminOrders.bulkStatus(ctx, await requireSettings(), b, user!.id);
    await audit({ action: 'order.bulkStatus', entityType: 'Order', entityId: 'bulk', summary: `Bulk set ${result.updated.length} order(s) to ${b.status}${result.failed.length ? `, ${result.failed.length} failed` : ''}`, after: { status: b.status, updated: result.updated, failed: result.failed } });
    return result;
  });
  h.add('admin.orders.notes', async ({ params, body, audit }) => {
    const [before] = await db.select({ internalNotes: ordersTable.internalNotes }).from(ordersTable).where(eq(ordersTable.id, params.id));
    if (!before) throw notFound('Order');
    const [row] = await db.update(ordersTable).set({ internalNotes: sanitizeText(body.internalNotes) }).where(eq(ordersTable.id, params.id)).returning();
    if (!row) throw notFound('Order');
    await audit({ action: 'order.notes', entityType: 'Order', entityId: params.id, summary: `Edited internal notes on ${row.orderNumber}`, before: { internalNotes: before.internalNotes }, after: { internalNotes: row.internalNotes } });
    return orderAdminDto((await orders.getOrder(params.id))!);
  });

  // ---------------- customers ----------------
  h.add('admin.customers.list', async ({ query }) => customers.listCustomers(query as z.infer<typeof req.CustomersQuery>, (await requireSettings()).currency));
  h.add('admin.customers.get', async ({ params }) => {
    const s = await requireSettings();
    const d = await customers.customerDetail(decodeURIComponent(params.key), s.currency);
    return {
      customer: d.row, orders: d.orders.map(orderAdminDto),
      savedAddresses: d.addresses.map((a) => ({ id: a.id, label: a.label, line1: a.line1, line2: a.line2 ?? undefined, city: a.city, postalCode: a.postalCode, notes: a.notes ?? undefined })),
    };
  });
}
