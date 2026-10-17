import type { dto } from '@gl/shared';
import type { orderItems, orderStatusHistory, orders } from '../../db/schema.js';
import { type D, iso, opt } from './common.js';

export type OrderRow = typeof orders.$inferSelect;
export type OrderItemRow = typeof orderItems.$inferSelect;
export type OrderHistoryRow = typeof orderStatusHistory.$inferSelect;
/** An order row with its lines and status history, which the API always returns together. */
export type OrderFull = OrderRow & { items: OrderItemRow[]; statusHistory: OrderHistoryRow[] };

export const orderDto = (o: OrderFull): D<typeof dto.OrderDto> => ({
  id: o.id, orderNumber: o.orderNumber, customerName: o.customerName, customerEmail: o.customerEmail, customerPhone: o.customerPhone,
  fulfillment: o.fulfillment,
  pickupSlot: o.pickupDate && o.pickupStart && o.pickupEnd ? { date: o.pickupDate, start: o.pickupStart, end: o.pickupEnd } : undefined,
  deliveryAddress: o.deliveryLine1 && o.deliveryCity && o.deliveryPostalCode ? { line1: o.deliveryLine1, line2: opt(o.deliveryLine2), city: o.deliveryCity, postalCode: o.deliveryPostalCode } : undefined,
  deliveryZoneName: opt(o.deliveryZoneName), addressNotes: o.addressNotes,
  items: o.items.map((l) => ({ dishId: l.dishId, name: l.name, quantity: l.quantity, unitPriceCents: l.unitPriceCents, lineTotalCents: l.lineTotalCents })),
  subtotalCents: o.subtotalCents, deliveryFeeCents: o.deliveryFeeCents, taxCents: o.taxCents, totalCents: o.totalCents, currency: o.currency,
  status: o.status,
  statusHistory: o.statusHistory.map((h) => ({ status: h.status, at: iso(h.at), byUserId: opt(h.byUserId), note: opt(h.note) })),
  cancelReason: opt(o.cancelReason), createdAt: iso(o.createdAt), updatedAt: iso(o.updatedAt),
});

export const orderAdminDto = (o: OrderFull): D<typeof dto.OrderAdminDto> => ({ ...orderDto(o), userId: opt(o.userId), internalNotes: o.internalNotes, source: o.source });
