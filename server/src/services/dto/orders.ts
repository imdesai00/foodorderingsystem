// PORT: rewrite this file for PostgreSQL (see docs/DATABASE.md). Old Mongoose version below.
import { dto } from '@gl/shared';
import { type D, id, iso, opt } from './common.js';
// ---------------- orders ----------------
export const orderDto = (o: Doc<OrderAttrs>): D<typeof dto.OrderDto> => ({
  id: id(o._id), orderNumber: o.orderNumber, customerName: o.customerName, customerEmail: o.customerEmail, customerPhone: o.customerPhone,
  fulfillment: o.fulfillment,
  pickupSlot: o.pickupSlot ? { date: o.pickupSlot.date, start: o.pickupSlot.start, end: o.pickupSlot.end } : undefined,
  deliveryAddress: o.deliveryAddress ? { line1: o.deliveryAddress.line1, line2: opt(o.deliveryAddress.line2), city: o.deliveryAddress.city, postalCode: o.deliveryAddress.postalCode } : undefined,
  deliveryZoneName: opt(o.deliveryZoneName), addressNotes: o.addressNotes ?? '',
  items: o.items.map((l) => ({ dishId: id(l.dishId), name: l.name, quantity: l.quantity, unitPriceCents: l.unitPriceCents, lineTotalCents: l.lineTotalCents })),
  subtotalCents: o.subtotalCents, deliveryFeeCents: o.deliveryFeeCents, taxCents: o.taxCents, totalCents: o.totalCents, currency: o.currency,
  status: o.status,
  statusHistory: o.statusHistory.map((h) => ({ status: h.status, at: iso(h.at), byUserId: h.byUserId ? id(h.byUserId) : undefined, note: opt(h.note) })),
  cancelReason: opt(o.cancelReason), createdAt: iso(o.createdAt), updatedAt: iso(o.updatedAt),
});
export const orderAdminDto = (o: Doc<OrderAttrs>): D<typeof dto.OrderAdminDto> => ({ ...orderDto(o), userId: o.userId ? id(o.userId) : undefined, internalNotes: o.internalNotes ?? '', source: o.source });

