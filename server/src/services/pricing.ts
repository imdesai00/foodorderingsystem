import { and, eq, inArray } from 'drizzle-orm';
import type { z } from 'zod';
import { computeTotals, findDeliveryZone, LIMITS, type dto, type DeliveryZone, type FulfillmentType } from '@gl/shared';
import { db, type DbOrTx } from '../db/client.js';
import { menuItemImages, menuItems } from '../db/schema.js';
import type { SettingsData } from '../db/types.js';
import { ApiError } from '../lib/ApiError.js';
import { loadMedia } from './dto/media.js';

export interface QuoteInput { items: { dishId: string; quantity: number }[]; fulfillment: FulfillmentType; postalCode?: string }
export type CartQuote = z.infer<typeof dto.CartQuoteDto>;
type Dish = typeof menuItems.$inferSelect;

export interface PricedOrder {
  quote: CartQuote;
  zone?: DeliveryZone;
  /** Dishes that priced OK, keyed by id, for snapshotting into the order. */
  dishes: Map<string, Dish>;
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
 * Pass the order's transaction as `dbh` (and `withImages: false`, the snapshot does not need them) when pricing inside one.
 */
export async function priceCart(input: QuoteInput, settings: SettingsData, dbh: DbOrTx = db, withImages = true): Promise<PricedOrder> {
  const wanted = mergeLines(input.items);
  const docs = wanted.length ? await dbh.select().from(menuItems).where(inArray(menuItems.id, wanted.map((w) => w.dishId))) : [];
  const byId = new Map(docs.map((d) => [d.id, d]));
  const firstImage = new Map<string, string>();
  if (withImages && docs.length) {
    const imgs = await dbh.select({ dishId: menuItemImages.menuItemId, mediaId: menuItemImages.mediaId }).from(menuItemImages)
      .where(and(inArray(menuItemImages.menuItemId, docs.map((d) => d.id)), eq(menuItemImages.position, 0)));
    for (const i of imgs) firstImage.set(i.dishId, i.mediaId);
  }
  const media = firstImage.size ? await loadMedia([...firstImage.values()]) : undefined;
  const imageOf = (dishId: string) => (firstImage.has(dishId) ? (media?.get(firstImage.get(dishId)!) ?? null) : null);

  const dishes = new Map<string, Dish>();
  let subtotalCents = 0;
  const lines: CartQuote['lines'] = wanted.map(({ dishId, quantity }) => {
    const d = byId.get(dishId);
    if (!d) return { dishId, quantity, status: 'unknown' as const };
    const image = imageOf(dishId);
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
