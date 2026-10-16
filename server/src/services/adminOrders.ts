import { once } from 'node:events';
import type { Response } from 'express';
import { and, asc, desc, eq, gte, lt, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import { addDays, minorUnitDigits, zonedInstant, type req } from '@gl/shared';
import { db } from '../db/client.js';
import { containsLike, orderSearchText, userSearchText } from '../db/search.js';
import { menuItems, orders, users } from '../db/schema.js';
import type { SettingsData } from '../db/types.js';
import { csvCell } from '../lib/text.js';
import { pageOf, sortClause } from '../lib/pagination.js';
import { ApiError } from '../lib/ApiError.js';
import type { AppContext } from '../context.js';
import { orderAdminDto } from './dto/orders.js';
import { changeStatus, withRelations } from './orders.js';

type Filters = Omit<z.infer<typeof req.AdminOrdersQuery>, 'page' | 'limit'>;
/** Whitelist of sortable fields: the ORDER BY expression and the SQL type the CSV keyset cursor casts its text key back to. */
const SORTABLE: Record<string, { expr: AnyColumn | SQL; type: SQL }> = {
  createdAt: { expr: orders.createdAt, type: sql`timestamptz` },
  totalCents: { expr: orders.totalCents, type: sql`bigint` },
  orderNumber: { expr: orders.orderNumber, type: sql`text` },
  status: { expr: sql`${orders.status}::text`, type: sql`text` },
};
const SORT_EXPRS = Object.fromEntries(Object.entries(SORTABLE).map(([k, v]) => [k, v.expr]));

export function orderFilter(f: Filters, settings: Pick<SettingsData, 'timezone'>, opts: { withStatus?: boolean } = {}): SQL | undefined {
  return and(
    opts.withStatus !== false && f.status ? eq(orders.status, f.status) : undefined,
    f.fulfillment ? eq(orders.fulfillment, f.fulfillment) : undefined,
    f.source ? eq(orders.source, f.source) : undefined,
    f.slotDate ? eq(orders.pickupDate, f.slotDate) : undefined,
    f.from ? gte(orders.createdAt, zonedInstant(f.from, 0, settings.timezone)) : undefined,
    f.to ? lt(orders.createdAt, zonedInstant(addDays(f.to, 1), 0, settings.timezone)) : undefined,
    f.q ? containsLike(orderSearchText, f.q) : undefined,
  );
}

const orderBy = (sort: string | undefined) => sortClause(sort, SORT_EXPRS, [desc(orders.createdAt), desc(orders.id)], orders.id);

export async function listOrders(settings: SettingsData, q: z.infer<typeof req.AdminOrdersQuery>) {
  const where = orderFilter(q, settings);
  const [rows, [total], grouped] = await Promise.all([
    db.select().from(orders).where(where).orderBy(...orderBy(q.sort)).limit(q.limit).offset((q.page - 1) * q.limit),
    db.select({ n: sql<number>`count(*)::int` }).from(orders).where(where),
    db.select({ status: orders.status, n: sql<number>`count(*)::int` }).from(orders).where(orderFilter(q, settings, { withStatus: false })).groupBy(orders.status),
  ]);
  const statusCounts = { pending: 0, confirmed: 0, ready: 0, completed: 0, cancelled: 0 };
  for (const g of grouped) statusCounts[g.status] = g.n;
  const items = (await withRelations(db, rows)).map(orderAdminDto);
  return { ...pageOf(items, total!.n, q.page, q.limit), statusCounts };
}

const decimal = (cents: number, digits: number): string => (cents / 10 ** digits).toFixed(digits);
const BATCH = 500;

/**
 * Streams the filtered orders as CSV. Keyset pagination over (sort column, id) in batches of 500, so memory stays flat however
 * many orders match and no long-lived cursor or transaction is held while a slow client drains the response.
 */
export async function exportCsv(res: Response, settings: SettingsData, q: z.infer<typeof req.AdminOrdersExportQuery>): Promise<void> {
  const digits = minorUnitDigits(settings.currency, settings.locale);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="orders.csv"');
  const header = ['Order', 'Created', 'Status', 'Customer', 'Email', 'Phone', 'Fulfillment', 'Pickup date', 'Pickup start', 'Address', 'Zone', 'Items', 'Subtotal', 'Delivery', 'Tax', 'Total', 'Currency', 'Source', 'Notes'];
  res.write(`${header.map(csvCell).join(',')}\r\n`);

  const field = q.sort?.replace(/^-/, '');
  const spec = (field && SORTABLE[field]) || SORTABLE.createdAt!;
  const sortCol = spec.expr;
  const descending = field && SORTABLE[field] ? q.sort!.startsWith('-') : true;
  const cast = spec.type;
  const order = descending ? [desc(sortCol), desc(orders.id)] : [asc(sortCol), asc(orders.id)];
  const where = orderFilter(q, settings);

  let cursor: { key: string; id: string } | undefined;
  for (;;) {
    // The cursor key is read back as text so timestamptz keeps its microseconds (a JS Date would truncate them).
    const after = cursor ? (descending ? sql`(${sortCol}, ${orders.id}) < (${cursor.key}::${cast}, ${cursor.id}::uuid)` : sql`(${sortCol}, ${orders.id}) > (${cursor.key}::${cast}, ${cursor.id}::uuid)`) : undefined;
    const batch = await db.select({ row: orders, key: sql<string>`${sortCol}::text` }).from(orders).where(and(where, after)).orderBy(...order).limit(BATCH);
    if (!batch.length) break;
    for (const o of await withRelations(db, batch.map((b) => b.row), { history: false })) {
      const addr = o.deliveryLine1 ? [o.deliveryLine1, o.deliveryLine2, o.deliveryCity, o.deliveryPostalCode].filter(Boolean).join(', ') : '';
      const row = [
        o.orderNumber, o.createdAt, o.status, o.customerName, o.customerEmail, o.customerPhone, o.fulfillment, o.pickupDate, o.pickupStart, addr, o.deliveryZoneName,
        o.items.map((i) => `${i.quantity} x ${i.name}`).join('; '), decimal(o.subtotalCents, digits), decimal(o.deliveryFeeCents, digits), decimal(o.taxCents, digits), decimal(o.totalCents, digits), o.currency, o.source, o.addressNotes,
      ];
      if (!res.write(`${row.map(csvCell).join(',')}\r\n`)) await once(res, 'drain');
    }
    if (batch.length < BATCH) break;
    const last = batch[batch.length - 1]!;
    cursor = { key: last.key, id: last.row.id };
  }
  res.end();
}

export async function bulkStatus(ctx: AppContext, settings: SettingsData, b: z.infer<typeof req.BulkStatusBody>, byUserId: string) {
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

/** Orders, customers (registered, plus guests grouped by email) and dishes matching `q` literally (LIKE wildcards are escaped). */
export async function globalSearch(q: string) {
  const [found, people, guests, dishes] = await Promise.all([
    db.select({ id: orders.id, orderNumber: orders.orderNumber, customerName: orders.customerName, status: orders.status, totalCents: orders.totalCents, currency: orders.currency })
      .from(orders).where(containsLike(orderSearchText, q)).orderBy(desc(orders.createdAt), desc(orders.id)).limit(8),
    db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(and(eq(users.role, 'customer'), containsLike(userSearchText, q))).orderBy(asc(users.name)).limit(6),
    db.execute(sql`
      select email, name from (
        select distinct on (orders.customer_email) orders.customer_email as email, orders.customer_name as name, orders.created_at
        from orders
        where orders.user_id is null and ${containsLike(orderSearchText, q)}
          and not exists (select 1 from users u where u.email = orders.customer_email and u.role = 'customer')
        order by orders.customer_email, orders.created_at desc
      ) g order by created_at desc limit 6`),
    db.select({ id: menuItems.id, name: menuItems.name, slug: menuItems.slug }).from(menuItems)
      .where(and(sql`${menuItems.deletedAt} is null`, containsLike(sql`lower(${menuItems.name})`, q))).orderBy(asc(menuItems.name)).limit(6),
  ]);
  return {
    orders: found,
    customers: [
      ...people.map((u) => ({ key: `user:${u.id}`, name: u.name, email: u.email })),
      ...(guests.rows as { email: string; name: string }[]).map((g) => ({ key: `guest:${g.email}`, name: g.name, email: g.email })),
    ],
    dishes,
  };
}

/** Counts since this user last marked notifications seen (or since they were created). Compared in SQL so both sides use the database clock. */
export async function notificationSummary(userId: string) {
  const r = await db.execute(sql`
    with s as (select coalesce(notifications_seen_at, created_at) as since from users where id = ${userId})
    select s.since,
      (select count(*)::int from orders where created_at > s.since) as new_orders,
      (select count(*)::int from catering_requests where created_at > s.since) as new_catering,
      (select count(*)::int from contact_messages where created_at > s.since) as new_contact,
      (select count(*)::int from orders where status = 'pending') as pending_orders
    from s`);
  const row = r.rows[0] as { since: string | Date; new_orders: number; new_catering: number; new_contact: number; pending_orders: number };
  return { since: new Date(row.since).toISOString(), newOrders: row.new_orders, newCatering: row.new_catering, newContact: row.new_contact, pendingOrders: row.pending_orders };
}

export async function markNotificationsSeen(userId: string): Promise<void> {
  await db.update(users).set({ notificationsSeenAt: sql`now()` }).where(eq(users.id, userId));
}
