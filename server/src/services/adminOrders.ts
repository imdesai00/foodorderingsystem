import { once } from 'node:events';
import type { Response } from 'express';
import type { z } from 'zod';
import { addDays, minorUnitDigits, zonedInstant, type req } from '@gl/shared';
import { CateringRequest, ContactMessage, MenuItem, Order, User } from '../models/index.js';
import type { OrderDoc, SettingsDoc } from '../models/index.js';
import { op } from '../models/_shared.js';
import { csvCell, escapeRegex } from '../lib/text.js';
import { pageOf, parseSort } from '../lib/pagination.js';
import { ApiError } from '../lib/ApiError.js';
import type { AppContext } from '../context.js';
import { changeStatus } from './orders.js';
import { orderAdminDto } from './dto.js';

type Filters = Omit<z.infer<typeof req.AdminOrdersQuery>, 'page' | 'limit'>;
const SORTABLE = ['createdAt', 'totalCents', 'orderNumber', 'status'] as const;

export function orderFilter(f: Filters, settings: SettingsDoc): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  if (f.status) filter.status = f.status;
  if (f.fulfillment) filter.fulfillment = f.fulfillment;
  if (f.source) filter.source = f.source;
  if (f.slotDate) filter['pickupSlot.date'] = f.slotDate;
  if (f.from || f.to) {
    const range: Record<string, Date> = {};
    if (f.from) range.$gte = zonedInstant(f.from, 0, settings.timezone);
    if (f.to) range.$lt = zonedInstant(addDays(f.to, 1), 0, settings.timezone);
    filter.createdAt = op(range);
  }
  if (f.q) {
    const rx = op({ $regex: escapeRegex(f.q), $options: 'i' });
    filter.$or = [{ orderNumber: rx }, { customerName: rx }, { customerEmail: rx }, { customerPhone: rx }];
  }
  return filter;
}

export async function listOrders(settings: SettingsDoc, q: z.infer<typeof req.AdminOrdersQuery>) {
  const filter = orderFilter(q, settings);
  const sort = parseSort(q.sort, SORTABLE, { createdAt: -1, _id: -1 });
  const { status: _status, ...withoutStatus } = q;
  void _status;
  const [docs, total, grouped] = await Promise.all([
    Order.find(filter).sort(sort).skip((q.page - 1) * q.limit).limit(q.limit),
    Order.countDocuments(filter),
    Order.aggregate<{ _id: string; n: number }>([{ $match: orderFilter(withoutStatus, settings) }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  const statusCounts = { pending: 0, confirmed: 0, ready: 0, completed: 0, cancelled: 0 };
  for (const g of grouped) if (g._id in statusCounts) statusCounts[g._id as keyof typeof statusCounts] = g.n;
  return { ...pageOf(docs.map(orderAdminDto), total, q.page, q.limit), statusCounts };
}

const decimal = (cents: number, digits: number): string => (cents / 10 ** digits).toFixed(digits);

/** Streams the filtered orders as CSV through a cursor, so memory stays flat however many orders match. */
export async function exportCsv(res: Response, settings: SettingsDoc, q: z.infer<typeof req.AdminOrdersExportQuery>): Promise<void> {
  const digits = minorUnitDigits(settings.currency, settings.locale);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="orders.csv"');
  const header = ['Order', 'Created', 'Status', 'Customer', 'Email', 'Phone', 'Fulfillment', 'Pickup date', 'Pickup start', 'Address', 'Zone', 'Items', 'Subtotal', 'Delivery', 'Tax', 'Total', 'Currency', 'Source', 'Notes'];
  res.write(`${header.map(csvCell).join(',')}\r\n`);
  const cursor = Order.find(orderFilter(q, settings)).sort(parseSort(q.sort, SORTABLE, { createdAt: -1, _id: -1 })).cursor();
  for await (const o of cursor) {
    const addr = o.deliveryAddress ? [o.deliveryAddress.line1, o.deliveryAddress.line2, o.deliveryAddress.city, o.deliveryAddress.postalCode].filter(Boolean).join(', ') : '';
    const row = [
      o.orderNumber, o.createdAt, o.status, o.customerName, o.customerEmail, o.customerPhone, o.fulfillment, o.pickupSlot?.date, o.pickupSlot?.start, addr, o.deliveryZoneName,
      o.items.map((i) => `${i.quantity} x ${i.name}`).join('; '), decimal(o.subtotalCents, digits), decimal(o.deliveryFeeCents, digits), decimal(o.taxCents, digits), decimal(o.totalCents, digits), o.currency, o.source, o.addressNotes,
    ];
    if (!res.write(`${row.map(csvCell).join(',')}\r\n`)) await once(res, 'drain');
  }
  res.end();
}

export async function bulkStatus(ctx: AppContext, settings: SettingsDoc, b: z.infer<typeof req.BulkStatusBody>, byUserId: OrderDoc['_id']) {
  const updated: string[] = [];
  const failed: { id: string; code: string; message: string }[] = [];
  for (const id of new Set(b.ids)) {
    try {
      await changeStatus(ctx, id, { status: b.status, byUserId, cancelReason: b.cancelReason }, settings);
      updated.push(id);
    } catch (e) {
      if (e instanceof ApiError) failed.push({ id, code: e.code, message: e.message });
      else failed.push({ id, code: 'INTERNAL_ERROR', message: 'Unexpected error' });
    }
  }
  return { updated, failed };
}

export async function globalSearch(q: string) {
  const rx = op({ $regex: escapeRegex(q), $options: 'i' });
  const [orders, users, guests, dishes] = await Promise.all([
    Order.find({ $or: [{ orderNumber: rx }, { customerName: rx }, { customerEmail: rx }, { customerPhone: rx }] }).sort({ createdAt: -1 }).limit(8),
    User.find({ role: 'customer', $or: [{ name: rx }, { email: rx }] }).limit(6),
    Order.aggregate<{ _id: string; name: string }>([
      { $match: { userId: null, $or: [{ customerName: rx }, { customerEmail: rx }] } }, { $sort: { createdAt: -1 } },
      { $group: { _id: '$customerEmail', name: { $first: '$customerName' } } }, { $limit: 6 },
    ]),
    MenuItem.find({ deletedAt: null, name: rx }).limit(6),
  ]);
  const registered = new Set(users.map((u) => u.email));
  return {
    orders: orders.map((o) => ({ id: String(o._id), orderNumber: o.orderNumber, customerName: o.customerName, status: o.status, totalCents: o.totalCents, currency: o.currency })),
    customers: [
      ...users.map((u) => ({ key: `user:${u._id}`, name: u.name, email: u.email })),
      ...guests.filter((g) => !registered.has(g._id)).map((g) => ({ key: `guest:${g._id}`, name: g.name, email: g._id })),
    ],
    dishes: dishes.map((d) => ({ id: String(d._id), name: d.name, slug: d.slug })),
  };
}

export async function notificationSummary(user: { notificationsSeenAt?: Date | null; createdAt: Date }) {
  const since = user.notificationsSeenAt ?? user.createdAt;
  const after = { createdAt: op({ $gt: since }) };
  const [newOrders, newCatering, newContact, pendingOrders] = await Promise.all([
    Order.countDocuments(after), CateringRequest.countDocuments(after), ContactMessage.countDocuments(after), Order.countDocuments({ status: 'pending' }),
  ]);
  return { since: since.toISOString(), newOrders, newCatering, newContact, pendingOrders };
}
