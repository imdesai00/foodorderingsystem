import type { Types } from 'mongoose';
import type { z } from 'zod';
import { canTransition, type OrderStatus, type req } from '@gl/shared';
import { MenuItem, Order, nextOrderNumber } from '../models/index.js';
import type { OrderDoc, SettingsDoc, UserDoc } from '../models/index.js';
import { op } from '../models/_shared.js';
import { ApiError, notFound } from '../lib/ApiError.js';
import { canonicalJson, hmac, safeEqual, sha256 } from '../lib/crypto.js';
import { sanitizeText } from '../lib/sanitize.js';
import type { AppContext } from '../context.js';
import { orderConfirmationMail, orderStatusMail } from './emails.js';
import { sendQuietly } from './mail.js';
import { runIdempotent } from './idempotency.js';
import { assertOrderable, priceCart } from './pricing.js';
import { requireSettings } from './settings.js';
import { release, reserve, slotFor } from './slots.js';

type CreateBody = z.infer<typeof req.CreateOrderBody>;
type AdminBody = z.infer<typeof req.AdminCreateOrderBody>;

/** Guest tracking token: re-derivable from the order, so an idempotent replay can return it again. Only its hash is stored. */
export const guestTokenFor = (ctx: AppContext, orderId: Types.ObjectId | string): string => hmac(ctx.config.jwtSecret, `guest:${String(orderId)}`);

export const trackUrl = (ctx: AppContext, o: { orderNumber: string; _id: Types.ObjectId; userId?: Types.ObjectId | null }): string =>
  o.userId ? `${ctx.config.frontendUrl}/orders/${o._id}` : `${ctx.config.frontendUrl}/track/${o.orderNumber}?token=${guestTokenFor(ctx, o._id)}`;

export interface CreateResult { order: OrderDoc; guestAccessToken?: string; replay: boolean }

interface CreateOptions {
  user?: UserDoc;
  source: 'web' | 'agent' | 'admin';
  idempotencyKey?: string;
  admin?: { byUser: UserDoc; skipChecks: boolean; initialStatus: 'pending' | 'confirmed'; internalNotes?: string; userId?: string; sendEmail: boolean };
}

export async function createOrder(ctx: AppContext, body: CreateBody | AdminBody, opts: CreateOptions): Promise<CreateResult> {
  const settings = await requireSettings();
  const now = ctx.now();
  const email = body.customer.email;
  const scope = opts.admin ? `a:${opts.admin.byUser.id}` : opts.user ? `u:${opts.user.id}` : `g:${email}`;
  const keyHash = opts.idempotencyKey ? sha256(`${scope}\n${opts.idempotencyKey}`) : undefined;
  const requestHash = sha256(canonicalJson(body));
  const force = opts.admin?.skipChecks ?? false;

  const replayIfKnown = async (): Promise<CreateResult | undefined> => {
    if (!keyHash) return undefined;
    const existing = await Order.findOne({ idempotencyKey: keyHash }).select('+idempotencyRequestHash');
    if (!existing) return undefined;
    if (existing.idempotencyRequestHash !== requestHash) throw ApiError.of('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different order');
    return { order: existing, guestAccessToken: existing.userId ? undefined : guestTokenFor(ctx, existing._id), replay: true };
  };

  return runIdempotent(keyHash, requestHash, replayIfKnown, async () => {
    if (!force && !settings.ordersOpen) throw ApiError.of('ORDERS_CLOSED', settings.closedMessage || 'We are not taking orders right now');

    const priced = await priceCart({ items: body.items, fulfillment: body.fulfillment, postalCode: body.delivery?.postalCode }, settings);
    if (force) {
      // Walk-in staff may bypass the minimum, but never sell something that does not exist.
      const unknown = priced.quote.lines.filter((l) => l.status === 'unknown' || l.status === 'deleted');
      if (unknown.length) throw ApiError.of('ORDER_UNKNOWN_DISH', 'Some dishes no longer exist', { dishIds: unknown.map((l) => l.dishId) });
      const off = priced.quote.lines.filter((l) => l.status === 'unavailable');
      if (off.length) throw ApiError.of('ORDER_DISH_UNAVAILABLE', 'Some dishes are currently unavailable', { dishIds: off.map((l) => l.dishId) });
    } else assertOrderable(priced);

    let slot: ReturnType<typeof slotFor> | undefined;
    if (body.fulfillment === 'pickup') {
      slot = slotFor(settings, body.pickupSlot!.date, body.pickupSlot!.start);
      await reserve(settings, slot, now, force);
    }

    const userId = opts.admin ? opts.admin.userId : opts.user?.id;
    const byUserId = opts.admin?.byUser._id;
    const status = opts.admin?.initialStatus ?? 'pending';
    try {
      const order = new Order({
        orderNumber: await nextOrderNumber(), userId, customerName: body.customer.name, customerEmail: email, customerPhone: body.customer.phone,
        fulfillment: body.fulfillment, pickupSlot: slot ? { date: slot.date, start: slot.start, end: slot.end } : undefined,
        deliveryAddress: body.delivery, deliveryZoneName: priced.zone?.name, addressNotes: sanitizeText(body.addressNotes ?? ''),
        items: priced.quote.lines.filter((l) => l.status === 'ok').map((l) => ({ dishId: l.dishId, name: l.name, quantity: l.quantity, unitPriceCents: l.unitPriceCents, lineTotalCents: l.lineTotalCents })),
        subtotalCents: priced.quote.subtotalCents, deliveryFeeCents: priced.quote.deliveryFeeCents, taxCents: priced.quote.taxCents, totalCents: priced.quote.totalCents,
        taxRateBps: settings.taxRateBps, taxDeliveryFee: settings.taxDeliveryFee, currency: settings.currency,
        status, statusHistory: [{ status, at: now, byUserId }], source: opts.source, internalNotes: opts.admin?.internalNotes ?? '',
        idempotencyKey: keyHash, idempotencyRequestHash: keyHash ? requestHash : undefined,
      });
      if (!userId) order.guestAccessTokenHash = sha256(guestTokenFor(ctx, order._id));
      await order.save();
      if (!opts.admin || opts.admin.sendEmail) {
        sendQuietly(ctx.mailer, orderConfirmationMail(order.toObject(), settings, trackUrl(ctx, order)));
      }
      return { order, guestAccessToken: userId ? undefined : guestTokenFor(ctx, order._id), replay: false };
    } catch (e) {
      if (slot) await release(slot);
      if ((e as { code?: number }).code === 11000 && keyHash) {
        const again = await replayIfKnown(); // another instance committed the same key first
        if (again) return again;
      }
      throw e;
    }
  });
}

export interface StatusChange { status: OrderStatus; byUserId?: Types.ObjectId; note?: string; cancelReason?: string; email?: boolean }

/** Atomic compare-and-set on the current status, so two staff clicking at once cannot both apply side effects. */
export async function changeStatus(ctx: AppContext, orderId: string | Types.ObjectId, change: StatusChange, settingsIn?: SettingsDoc): Promise<OrderDoc> {
  const current = await Order.findById(orderId);
  if (!current) throw notFound('Order');
  if (!canTransition(current.status, change.status)) {
    throw ApiError.of('ORDER_INVALID_TRANSITION', `Cannot change an order from ${current.status} to ${change.status}`, { from: current.status, to: change.status });
  }
  const set: Record<string, unknown> = { status: change.status };
  if (change.status === 'cancelled') set.cancelReason = sanitizeText(change.cancelReason ?? '');
  const updated = await Order.findOneAndUpdate(
    { _id: current._id, status: current.status },
    { $set: set, $push: { statusHistory: { status: change.status, at: ctx.now(), byUserId: change.byUserId, note: change.note ? sanitizeText(change.note, 500) : undefined } } },
    { new: true },
  );
  if (!updated) throw ApiError.of('ORDER_INVALID_TRANSITION', 'The order was changed by someone else; reload and try again');

  if (change.status === 'cancelled' && updated.pickupSlot) await release(updated.pickupSlot);
  if (change.status === 'completed') await MenuItem.updateMany({ _id: op({ $in: updated.items.map((i) => i.dishId) }) }, { $inc: { orderCount: 1 } });
  if (change.email !== false) {
    const settings = settingsIn ?? (await requireSettings());
    sendQuietly(ctx.mailer, orderStatusMail(updated.toObject(), settings, trackUrl(ctx, updated), change.note));
  }
  return updated;
}

/** Customer/guest cancellation: allowed only while pending. */
export async function cancelByCustomer(ctx: AppContext, order: OrderDoc, reason: string | undefined, byUserId?: Types.ObjectId): Promise<OrderDoc> {
  if (order.status !== 'pending') throw ApiError.of('ORDER_NOT_CANCELLABLE', 'Only pending orders can be cancelled online. Please contact us.');
  try {
    return await changeStatus(ctx, order._id, { status: 'cancelled', byUserId, cancelReason: reason || 'Cancelled by customer', note: 'Cancelled by customer' });
  } catch (e) {
    if (e instanceof ApiError && e.code === 'ORDER_INVALID_TRANSITION') throw ApiError.of('ORDER_NOT_CANCELLABLE', 'The order is no longer pending');
    throw e;
  }
}

/** Guest lookup: wrong order number and wrong token are indistinguishable. */
export async function findByTrackingToken(ctx: AppContext, orderNumber: string, token: string): Promise<OrderDoc> {
  const order = await Order.findOne({ orderNumber }).select('+guestAccessTokenHash');
  const ok = !!order?.guestAccessTokenHash && safeEqual(sha256(token), order.guestAccessTokenHash) && safeEqual(token, guestTokenFor(ctx, order._id));
  if (!order || !ok) throw notFound('Order');
  return order;
}

export async function reorderLines(order: OrderDoc) {
  const dishes = await MenuItem.find({ _id: op({ $in: order.items.map((i) => i.dishId) }) });
  const byId = new Map(dishes.map((d) => [String(d._id), d]));
  const lines: { dishId: string; quantity: number }[] = [];
  const skipped: { dishId: string; name: string; reason: 'unavailable' | 'deleted' }[] = [];
  for (const l of order.items) {
    const d = byId.get(String(l.dishId));
    if (d && !d.deletedAt && d.available) lines.push({ dishId: String(l.dishId), quantity: l.quantity });
    else skipped.push({ dishId: String(l.dishId), name: l.name, reason: !d || d.deletedAt ? 'deleted' : 'unavailable' });
  }
  return { lines, skipped };
}
