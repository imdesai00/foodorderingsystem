import { asc, desc, eq, or, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { req } from '@gl/shared';
import { db } from '../db/client.js';
import { containsLike } from '../db/search.js';
import { orders, userAddresses } from '../db/schema.js';
import { notFound } from '../lib/ApiError.js';
import { pageOf } from '../lib/pagination.js';
import { withRelations } from './orders.js';

export interface CustomerRow {
  key: string; userId?: string; name: string; email: string; phone?: string; isVip: boolean; isActive?: boolean; registered: boolean;
  orderCount: number; lifetimeSpendCents: number; lastOrderAt: Date | null; createdAt: Date | null;
}

/**
 * One row per registered customer plus one per guest email. Order stats are grouped by email: the name and phone are the latest
 * order's, the count and spend skip cancelled orders, `last` covers every order. Guests are emails with no customer account.
 */
const CUSTOMERS_SQL = sql`
  with s as (
    select customer_email as email,
      (array_agg(customer_name order by created_at desc, id desc))[1] as name,
      (array_agg(customer_phone order by created_at desc, id desc))[1] as phone,
      (count(*) filter (where status <> 'cancelled'))::int as n,
      coalesce(sum(total_cents) filter (where status <> 'cancelled'), 0)::bigint as spend,
      max(created_at) as last
    from orders group by customer_email
  ), c as (
    select 'user:' || u.id::text as key, u.id::text as user_id, u.name, u.email, coalesce(u.phone, s.phone) as phone, u.is_vip, u.is_active, true as registered,
      coalesce(s.n, 0) as n, coalesce(s.spend, 0)::bigint as spend, s.last, u.created_at
    from users u left join s on s.email = u.email where u.role = 'customer'
    union all
    select 'guest:' || s.email, null, s.name, s.email, s.phone, false, null, false, s.n, s.spend, s.last, null
    from s where not exists (select 1 from users u where u.email = s.email and u.role = 'customer')
  )`;

type Raw = { key: string; user_id: string | null; name: string; email: string; phone: string | null; is_vip: boolean; is_active: boolean | null; registered: boolean; n: number; spend: number; last: string | Date | null; created_at: string | Date | null };
// Drizzle's raw execute() hands timestamptz back as text, unlike typed selects.
const date = (v: string | Date | null): Date | null => (v === null ? null : new Date(v));
const toRow = (r: Raw): CustomerRow => ({
  key: r.key, userId: r.user_id ?? undefined, name: r.name, email: r.email, phone: r.phone ?? undefined, isVip: r.is_vip, isActive: r.is_active ?? undefined,
  registered: r.registered, orderCount: r.n, lifetimeSpendCents: r.spend, lastOrderAt: date(r.last), createdAt: date(r.created_at),
});

export const customerDto = (r: CustomerRow, currency: string) => ({
  key: r.key, userId: r.userId, name: r.name, email: r.email, phone: r.phone, isVip: r.isVip, isActive: r.isActive, registered: r.registered,
  orderCount: r.orderCount, lifetimeSpendCents: r.lifetimeSpendCents, currency, lastOrderAt: r.lastOrderAt ? r.lastOrderAt.toISOString() : null, createdAt: r.createdAt ? r.createdAt.toISOString() : null,
});

export async function listCustomers(q: z.infer<typeof req.CustomersQuery>, currency: string) {
  const conds = [
    q.registered ? sql`registered = ${q.registered === 'true'}` : undefined,
    q.vip ? sql`is_vip = ${q.vip === 'true'}` : undefined,
    q.q ? or(containsLike(sql`lower(name)`, q.q), containsLike(sql`email`, q.q), containsLike(sql`coalesce(phone, '')`, q.q)) : undefined,
  ].filter((c) => c !== undefined);
  const where = conds.length ? sql`where ${sql.join(conds.map((c) => sql`(${c})`), sql` and `)}` : sql``;
  const [rows, count] = await Promise.all([
    db.execute(sql`${CUSTOMERS_SQL} select * from c ${where} order by last desc nulls last, email asc limit ${q.limit} offset ${(q.page - 1) * q.limit}`),
    db.execute(sql`${CUSTOMERS_SQL} select count(*)::int as total from c ${where}`),
  ]);
  return pageOf((rows.rows as Raw[]).map((r) => customerDto(toRow(r), currency)), (count.rows[0] as { total: number }).total, q.page, q.limit);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function customerDetail(key: string, currency: string) {
  const id = key.startsWith('user:') ? key.slice(5) : undefined;
  if (id !== undefined && !UUID_RE.test(id)) throw notFound('Customer');
  const found = (await db.execute(sql`${CUSTOMERS_SQL} select * from c where ${id !== undefined ? sql`user_id = ${id}` : sql`key = ${key}`}`)).rows[0] as Raw | undefined;
  if (!found) throw notFound('Customer');
  const row = toRow(found);
  const mine = row.userId ? or(eq(orders.userId, row.userId), eq(orders.customerEmail, row.email)) : eq(orders.customerEmail, row.email);
  const [list, addresses] = await Promise.all([
    db.select().from(orders).where(mine).orderBy(desc(orders.createdAt), desc(orders.id)).limit(100),
    row.userId ? db.select().from(userAddresses).where(eq(userAddresses.userId, row.userId)).orderBy(asc(userAddresses.createdAt), asc(userAddresses.id)) : [],
  ]);
  return { row: customerDto(row, currency), orders: await withRelations(db, list), addresses };
}

