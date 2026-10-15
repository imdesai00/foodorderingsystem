import type { z } from 'zod';
import { computeTotals, findDeliveryZone, LIMITS, type dto, type DeliveryZone, type FulfillmentType } from '@gl/shared';
import { MenuItem } from '../models/index.js';
import type { MenuItemDoc, SettingsDoc } from '../models/index.js';
import { op } from '../models/_shared.js';
import { ApiError } from '../lib/ApiError.js';
import { loadMedia } from './dto.js';

export interface QuoteInput { items: { dishId: string; quantity: number }[]; fulfillment: FulfillmentType; postalCode?: string }
export type CartQuote = z.infer<typeof dto.CartQuoteDto>;

export interface PricedOrder {
  quote: CartQuote;
  zone?: DeliveryZone;
  /** Dishes that priced OK, keyed by id, for snapshotting into the order. */
  dishes: Map<string, MenuItemDoc>;
}

function mergeLines(items: QuoteInput['items']): { dishId: string; quantity: number }[] {
  const merged = new Map<string, number>();
  for (const { dishId, quantity } of items) merged.set(dishId, (merged.get(dishId) ?? 0) + quantity);
  for (const [dishId, quantity] of merged) {
    if (quantity > LIMITS.maxLineQuantity) throw ApiError.of('VALIDATION_ERROR', `Quantity for one dish cannot exceed ${LIMITS.maxLineQuantity}`, [{ path: ['items'], message: `dish ${dishId} quantity ${quantity} too high` }]);
  }
  return [...merged].map(([dishId, quantity]) => ({ dishId, quantity }));
}

/**
 * THE pricing function. /cart/quote, POST /orders, admin manual orders and the AI assistant all call this.
 * Client-supplied prices are never an input. Unknown/unavailable/deleted dishes are flagged, not thrown;
 * `assertOrderable` turns those flags into errors for the paths that must not proceed.
 */
export async function priceCart(input: QuoteInput, settings: SettingsDoc): Promise<PricedOrder> {
  const wanted = mergeLines(input.items);
  const docs = await MenuItem.find({ _id: op({ $in: wanted.map((w) => w.dishId) }) });
  const byId = new Map(docs.map((d) => [String(d._id), d]));
  const media = await loadMedia(docs.flatMap((d) => d.imageIds.slice(0, 1)));

  const dishes = new Map<string, MenuItemDoc>();
  let subtotalCents = 0;
  const lines: CartQuote['lines'] = wanted.map(({ dishId, quantity }) => {
    const d = byId.get(dishId);
    if (!d) return { dishId, quantity, status: 'unknown' as const };
    const image = d.imageIds[0] ? (media.get(String(d.imageIds[0])) ?? null) : null;
    if (d.deletedAt) return { dishId, quantity, name: d.name, image, status: 'deleted' as const };
    if (!d.available) return { dishId, quantity, name: d.name, image, status: 'unavailable' as const };
    dishes.set(dishId, d);
    const lineTotalCents = d.priceCents * quantity;
    subtotalCents += lineTotalCents;
    return { dishId, quantity, name: d.name, unitPriceCents: d.priceCents, lineTotalCents, image, status: 'ok' as const };
  });

  let zone: DeliveryZone | undefined;
  if (input.fulfillment === 'delivery') {
    zone = findDeliveryZone(settings.deliveryZones, input.postalCode ?? '');
    if (!zone) throw ApiError.of('ORDER_OUT_OF_DELIVERY_ZONE', 'We do not deliver to that postal code');
  }
  const deliveryFeeCents = zone?.feeCents ?? 0;
  const requiredCents = zone ? zone.minOrderCents : settings.pickupMinOrderCents;
  const { taxCents, totalCents } = computeTotals({ subtotalCents, deliveryFeeCents, taxRateBps: settings.taxRateBps, taxDeliveryFee: settings.taxDeliveryFee });

  return {
    zone, dishes,
    quote: {
      currency: settings.currency, lines, subtotalCents, deliveryFeeCents, taxCents, totalCents, fulfillment: input.fulfillment, zoneName: zone?.name ?? null,
      minimum: { requiredCents, met: subtotalCents > 0 && subtotalCents >= requiredCents }, ordersOpen: settings.ordersOpen,
      hasProblems: lines.some((l) => l.status !== 'ok'),
    },
  };
}

/** Throws the first blocking problem, in the order the customer should fix them. */
export function assertOrderable(priced: PricedOrder): void {
  const bad = (s: CartQuote['lines'][number]['status'][]) => priced.quote.lines.filter((l) => s.includes(l.status)).map((l) => l.dishId);
  const unknown = bad(['unknown', 'deleted']);
  if (unknown.length) throw ApiError.of('ORDER_UNKNOWN_DISH', 'Some dishes no longer exist', { dishIds: unknown });
  const unavailable = bad(['unavailable']);
  if (unavailable.length) throw ApiError.of('ORDER_DISH_UNAVAILABLE', 'Some dishes are currently unavailable', { dishIds: unavailable });
  if (!priced.quote.minimum.met) {
    throw ApiError.of('ORDER_BELOW_MINIMUM', 'The order is below the minimum', { requiredCents: priced.quote.minimum.requiredCents, subtotalCents: priced.quote.subtotalCents });
  }
}
