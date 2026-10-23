import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { canTransition, LIMITS, ORDER_NUMBER_PAD, ORDER_NUMBER_PREFIX, type OrderStatus, type req } from '@gl/shared';
import { db, type DbOrTx } from '../db/client.js';
import { menuItems, orderItems, orderStatusHistory, orders } from '../db/schema.js';
import type { AuthUser, SettingsData } from '../db/types.js';
import { ApiError, notFound } from '../lib/ApiError.js';
import { hmac, safeEqual, sha256 } from '../lib/crypto.js';
import { sanitizeText } from '../lib/sanitize.js';
import type { AppContext } from '../context.js';
import type { OrderFull, OrderRow } from './dto/orders.js';
import { orderConfirmationMail, orderStatusMail } from './emails.js';
import { keyHashOf, lockAndFindOrder, requestHashOf } from './idempotency.js';
import { sendQuietly } from './mail.js';
import { assertOrderable, priceCart } from './pricing.js';
import { requireSettings } from './settings.js';
import { release, reserve, slotFor } from './slots.js';

type CreateBody = z.infer<typeof req.CreateOrderBody>;
type AdminBody = z.infer<typeof req.AdminCreateOrderBody>;

/** Guest tracking token: re-derivable from the order, so an idempotent replay can return it again. Only its hash is stored. */
export const guestTokenFor = (ctx: AppContext, orderId: string): string => hmac(ctx.config.jwtSecret, `guest:${orderId}`);

export const trackUrl = (ctx: AppContext, o: { orderNumber: string; id: string; userId?: string | null }): string =>
  o.userId ? `${ctx.config.frontendUrl}/orders/${o.id}` : `${ctx.config.frontendUrl}/track/${o.orderNumber}?token=${guestTokenFor(ctx, o.id)}`;

/** Attaches lines and status history (history in insertion order: its identity id is the order of events). */
export async function withRelations(dbh: DbOrTx, rows: OrderRow[], opts: { history?: boolean } = {}): Promise<OrderFull[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const items = await dbh.select().from(orderItems).where(inArray(orderItems.orderId, ids)).orderBy(orderItems.orderId, orderItems.position);
  const history = opts.history === false ? [] : await dbh.select().from(orderStatusHistory).where(inArray(orderStatusHistory.orderId, ids)).orderBy(orderStatusHistory.id);
  return rows.map((r) => ({ ...r, items: items.filter((i) => i.orderId === r.id), statusHistory: history.filter((h) => h.orderId === r.id) }));
}

export async function getOrder(id: string, dbh: DbOrTx = db): Promise<OrderFull | undefined> {
  const [row] = await dbh.select().from(orders).where(eq(orders.id, id));
  return row ? (await withRelations(dbh, [row]))[0] : undefined;
}

export interface CreateResult { order: OrderFull; guestAccessToken?: string; replay: boolean }

interface CreateOptions {
  user?: AuthUser;
  source: 'web' | 'agent' | 'admin';
  idempotencyKey?: string;
  admin?: { byUser: AuthUser; skipChecks: boolean; initialStatus: 'pending' | 'confirmed'; internalNotes?: string; userId?: string; sendEmail: boolean };
}

/** pg error behind a Drizzle failure (Drizzle wraps the driver error in `cause`). */
const pgErr = (e: unknown): { code?: string; constraint?: string } => ((e as { cause?: object }).cause ?? e) as { code?: string; constraint?: string };

/**
 * One transaction: advisory lock on the idempotency key (duplicates wait, then replay), pricing, the slot reservation, the order
 * number and the rows. Any failure rolls the reservation back with everything else. Emails go out after the commit.
 */
export async function createOrder(ctx: AppContext, body: CreateBody | AdminBody, opts: CreateOptions): Promise<CreateResult> {
  const settings = await requireSettings();
  const now = ctx.now();
  const email = body.customer.email.trim().toLowerCase();
  const scope = opts.admin ? `a:${opts.admin.byUser.id}` : opts.user ? `u:${opts.user.id}` : `g:${body.customer.email}`;
  const keyHash = opts.idempotencyKey ? keyHashOf(scope, opts.idempotencyKey) : undefined;
  const requestHash = requestHashOf(body);
  const force = opts.admin?.skipChecks ?? false;

  let result: CreateResult;
  try {
    result = await db.transaction(async (tx): Promise<CreateResult> => {
      if (keyHash) {
        const existing = await lockAndFindOrder(tx, keyHash, requestHash);
        if (existing) return { order: (await withRelations(tx, [existing]))[0]!, guestAccessToken: existing.userId ? undefined : guestTokenFor(ctx, existing.id), replay: true };
      }
      if (!force && !settings.ordersOpen) throw ApiError.of('ORDERS_CLOSED', settings.closedMessage || 'We are not taking orders right now');

      const priced = await priceCart({ items: body.items, fulfillment: body.fulfillment, postalCode: body.delivery?.postalCode }, settings, tx, false);
      if (force) {
        // Walk-in staff may bypass the minimum, but never sell something that does not exist.
        const unknown = priced.quote.lines.filter((l) => l.status === 'unknown' || l.status === 'deleted');
        if (unknown.length) throw ApiError.of('ORDER_UNKNOWN_DISH', 'Some dishes no longer exist', { dishIds: unknown.map((l) => l.dishId) });
        const off = priced.quote.lines.filter((l) => l.status === 'unavailable');
        if (off.length) throw ApiError.of('ORDER_DISH_UNAVAILABLE', 'Some dishes are currently unavailable', { dishIds: off.map((l) => l.dishId) });
      } else assertOrderable(priced);
      const lines = priced.quote.lines.filter((l) => l.status === 'ok');
      if (lines.length < 1 || lines.length > LIMITS.maxOrderLines) throw ApiError.of('VALIDATION_ERROR', `An order needs 1-${LIMITS.maxOrderLines} lines`);

      let slot: ReturnType<typeof slotFor> | undefined;
      if (body.fulfillment === 'pickup') {
        slot = slotFor(settings, body.pickupSlot!.date, body.pickupSlot!.start);
        await reserve(tx, settings, slot, now, force);
      }

      const id = randomUUID();
      const userId = opts.admin ? opts.admin.userId : opts.user?.id;
      const byUserId = opts.admin?.byUser.id;
      const status = opts.admin?.initialStatus ?? 'pending';
      const seq = ((await tx.execute(sql`select nextval('order_number_seq') as n`)).rows[0] as { n: number }).n;
      const d = body.delivery;
      const [row] = await tx.insert(orders).values({
        id, orderNumber: `${ORDER_NUMBER_PREFIX}${String(seq).padStart(ORDER_NUMBER_PAD, '0')}`, userId: userId ?? null,
        guestAccessTokenHash: userId ? null : sha256(guestTokenFor(ctx, id)),
        customerName: sanitizeText(body.customer.name, LIMITS.name), customerEmail: email, customerPhone: body.customer.phone.trim(),
        fulfillment: body.fulfillment, pickupDate: slot?.date ?? null, pickupStart: slot?.start ?? null, pickupEnd: slot?.end ?? null,
        deliveryLine1: d ? sanitizeText(d.line1, LIMITS.shortText) : null, deliveryLine2: d?.line2 ? sanitizeText(d.line2, LIMITS.shortText) : null,
        deliveryCity: d ? sanitizeText(d.city, LIMITS.name) : null, deliveryPostalCode: d ? d.postalCode.trim().toUpperCase() : null,
        deliveryZoneName: priced.zone?.name ?? null, addressNotes: sanitizeText(body.addressNotes ?? ''),
        subtotalCents: priced.quote.subtotalCents, deliveryFeeCents: priced.quote.deliveryFeeCents, taxCents: priced.quote.taxCents, totalCents: priced.quote.totalCents,
        taxRateBps: settings.taxRateBps, taxDeliveryFee: settings.taxDeliveryFee, currency: settings.currency,
        status, source: opts.source, internalNotes: sanitizeText(opts.admin?.internalNotes ?? ''),
        idempotencyKey: keyHash ?? null, idempotencyRequestHash: keyHash ? requestHash : null,
      }).returning();
      await tx.insert(orderItems).values(lines.map((l, position) => ({ orderId: id, position, dishId: l.dishId, name: l.name!, quantity: l.quantity, unitPriceCents: l.unitPriceCents!, lineTotalCents: l.lineTotalCents! })));
      await tx.insert(orderStatusHistory).values({ orderId: id, status, at: now, byUserId: byUserId ?? null });
      return { order: (await withRelations(tx, [row!]))[0]!, guestAccessToken: userId ? undefined : guestTokenFor(ctx, id), replay: false };
    });
  } catch (e) {
    if (['23503', '23001'].includes(pgErr(e).code ?? '') && pgErr(e).constraint?.includes('user_id')) throw notFound('Customer');
    throw e;
  }

  if (!result.replay && (!opts.admin || opts.admin.sendEmail)) sendQuietly(ctx.mailer, orderConfirmationMail(result.order, settings, trackUrl(ctx, result.order)));
  return result;
}

export interface StatusChange { status: OrderStatus; byUserId?: string; note?: string; cancelReason?: string; email?: boolean }

/**
 * Compare-and-set on the current status inside one transaction, so two staff clicking at once cannot both apply side effects:
 * the loser's UPDATE matches no row. The history row, slot release and dish counters commit or roll back together with the status.
 */
export async function changeStatus(ctx: AppContext, orderId: string, change: StatusChange, settingsIn?: SettingsData): Promise<OrderFull> {
  const updated = await db.transaction(async (tx): Promise<OrderFull> => {
    const [current] = await tx.select().from(orders).where(eq(orders.id, orderId));
    if (!current) throw notFound('Order');
    if (!canTransition(current.status, change.status)) {
      throw ApiError.of('ORDER_INVALID_TRANSITION', `Cannot change an order from ${current.status} to ${change.status}`, { from: current.status, to: change.status });
    }
    const cancelling = change.status === 'cancelled';
    const cancelReason = cancelling ? sanitizeText(change.cancelReason ?? '') : undefined;
    if (cancelling && !cancelReason) throw ApiError.of('VALIDATION_ERROR', 'cancelReason is required when cancelling');
    const [row] = await tx.update(orders).set({ status: change.status, ...(cancelling ? { cancelReason } : {}) })
      .where(and(eq(orders.id, orderId), eq(orders.status, current.status))).returning();
    if (!row) throw ApiError.of('ORDER_INVALID_TRANSITION', 'The order was changed by someone else; reload and try again');
    await tx.insert(orderStatusHistory).values({ orderId, status: change.status, at: ctx.now(), byUserId: change.byUserId ?? null, note: change.note ? sanitizeText(change.note, 500) : null });

    if (cancelling && row.pickupDate && row.pickupStart) await release(tx, { date: row.pickupDate, start: row.pickupStart });
    if (change.status === 'completed') {
      const dishIds = [...new Set((await tx.select({ dishId: orderItems.dishId }).from(orderItems).where(eq(orderItems.orderId, orderId))).map((l) => l.dishId))];
      if (dishIds.length) await tx.update(menuItems).set({ orderCount: sql`${menuItems.orderCount} + 1` }).where(inArray(menuItems.id, dishIds));
    }
    return (await withRelations(tx, [row]))[0]!;
  });

  if (change.email !== false) {
    const settings = settingsIn ?? (await requireSettings());
    sendQuietly(ctx.mailer, orderStatusMail(updated, settings, trackUrl(ctx, updated), change.note));
  }
  return updated;
}

/** Customer/guest cancellation: allowed only while pending. */
export async function cancelByCustomer(ctx: AppContext, order: OrderFull, reason: string | undefined, byUserId?: string): Promise<OrderFull> {
  if (order.status !== 'pending') throw ApiError.of('ORDER_NOT_CANCELLABLE', 'Only pending orders can be cancelled online. Please contact us.');
  try {
    return await changeStatus(ctx, order.id, { status: 'cancelled', byUserId, cancelReason: reason || 'Cancelled by customer', note: 'Cancelled by customer' });
  } catch (e) {
    if (e instanceof ApiError && e.code === 'ORDER_INVALID_TRANSITION') throw ApiError.of('ORDER_NOT_CANCELLABLE', 'The order is no longer pending');
    throw e;
  }
}

/** Guest lookup: wrong order number and wrong token are indistinguishable. */
export async function findByTrackingToken(ctx: AppContext, orderNumber: string, token: string): Promise<OrderFull> {
  const [order] = await db.select().from(orders).where(eq(orders.orderNumber, orderNumber));
  const ok = !!order?.guestAccessTokenHash && safeEqual(sha256(token), order.guestAccessTokenHash) && safeEqual(token, guestTokenFor(ctx, order.id));
  if (!order || !ok) throw notFound('Order');
  return (await withRelations(db, [order]))[0]!;
}

export async function findMine(userId: string, orderId: string): Promise<OrderFull> {
  const [row] = await db.select().from(orders).where(and(eq(orders.id, orderId), eq(orders.userId, userId)));
  if (!row) throw notFound('Order');
  return (await withRelations(db, [row]))[0]!;
}

export async function listMine(userId: string, q: z.infer<typeof req.MyOrdersQuery>) {
  const where = and(eq(orders.userId, userId), q.status ? eq(orders.status, q.status) : undefined);
  const [rows, [total]] = await Promise.all([
    db.select().from(orders).where(where).orderBy(desc(orders.createdAt), desc(orders.id)).limit(q.limit).offset((q.page - 1) * q.limit),
    db.select({ n: sql<number>`count(*)::int` }).from(orders).where(where),
  ]);
  return { rows: await withRelations(db, rows), total: total!.n, page: q.page, limit: q.limit };
}

export async function reorderLines(order: OrderFull) {
  const ids = order.items.map((i) => i.dishId);
  const dishes = ids.length ? await db.select({ id: menuItems.id, available: menuItems.available, deletedAt: menuItems.deletedAt }).from(menuItems).where(inArray(menuItems.id, ids)) : [];
  const byId = new Map(dishes.map((d) => [d.id, d]));
  const lines: { dishId: string; quantity: number }[] = [];
  const skipped: { dishId: string; name: string; reason: 'unavailable' | 'deleted' }[] = [];
  for (const l of order.items) {
    const d = byId.get(l.dishId);
    if (d && !d.deletedAt && d.available) lines.push({ dishId: l.dishId, quantity: l.quantity });
    else skipped.push({ dishId: l.dishId, name: l.name, reason: !d || d.deletedAt ? 'deleted' : 'unavailable' });
  }
  return { lines, skipped };
}
