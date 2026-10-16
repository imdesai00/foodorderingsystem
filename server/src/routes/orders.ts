import type { z } from 'zod';
import type { req } from '@gl/shared';
import { Order } from '../models/index.js';
import { ApiError, notFound } from '../lib/ApiError.js';
import { pageOf } from '../lib/pagination.js';
import { Reply, type Handlers } from '../http/route.js';
import { orderDto } from '../services/dto/index.js';
import * as agent from '../services/agent.js';
import * as inquiries from '../services/inquiries.js';
import * as orders from '../services/orders.js';

export function registerOrders(h: Handlers): void {
  h.add('orders.create', async ({ ctx, user, body, headers }) => {
    const b = body as z.infer<typeof req.CreateOrderBody>;
    const r = await orders.createOrder(ctx, b, { user, source: b.source ?? 'web', idempotencyKey: headers['idempotency-key'] });
    const trackingPath = r.order.userId ? `/orders/${r.order._id}` : `/track/${r.order.orderNumber}?token=${r.guestAccessToken}`;
    return new Reply({ order: orderDto(r.order), guestAccessToken: r.guestAccessToken, trackingPath }, r.replay ? 200 : 201, r.replay ? { 'Idempotency-Replayed': 'true' } : {});
  });

  h.add('orders.mine', async ({ user, query }) => {
    const q = query as z.infer<typeof req.MyOrdersQuery>;
    const filter = { userId: user!._id, ...(q.status ? { status: q.status } : {}) };
    const [docs, total] = await Promise.all([Order.find(filter).sort({ createdAt: -1, _id: -1 }).skip((q.page - 1) * q.limit).limit(q.limit), Order.countDocuments(filter)]);
    return pageOf(docs.map(orderDto), total, q.page, q.limit);
  });

  const mine = async (userId: unknown, orderId: string) => {
    const o = await Order.findOne({ _id: orderId, userId });
    if (!o) throw notFound('Order');
    return o;
  };
  h.add('orders.mineOne', async ({ user, params }) => orderDto(await mine(user!._id, params.orderId)));
  h.add('orders.mineCancel', async ({ ctx, user, params, body }) => orderDto(await orders.cancelByCustomer(ctx, await mine(user!._id, params.orderId), body.reason, user!._id)));
  h.add('orders.mineReorder', async ({ user, params }) => orders.reorderLines(await mine(user!._id, params.orderId)));

  h.add('orders.track', async ({ ctx, params, query }) => orderDto(await orders.findByTrackingToken(ctx, params.orderNumber, query.token)));
  h.add('orders.trackCancel', async ({ ctx, params, body }) => {
    const o = await orders.findByTrackingToken(ctx, params.orderNumber, body.token);
    return orderDto(await orders.cancelByCustomer(ctx, o, body.reason));
  });

  // ---------------- inquiries ----------------
  const received = { message: 'Thank you, we have your message and will be in touch.' };
  h.add('inquiries.catering', async ({ ctx, body }) => {
    if (!body.website) await inquiries.submitCatering(ctx, body);
    return new Reply(received, 201);
  });
  h.add('inquiries.contact', async ({ ctx, body }) => {
    if (!body.website) await inquiries.submitContact(ctx, body);
    return new Reply(received, 201);
  });

  // ---------------- assistant ----------------
  h.add('agent.chat', async ({ ctx, body }) => {
    if (!ctx.aiModel()) throw ApiError.of('AI_DISABLED', 'The assistant is not available right now');
    return agent.chat(ctx, body.messages);
  });
}
