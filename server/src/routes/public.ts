import type { z } from 'zod';
import type { req } from '@gl/shared';
import { findDeliveryZone } from '@gl/shared';
import { ApiError } from '../lib/ApiError.js';
import { pageOf } from '../lib/pagination.js';
import type { Handlers } from '../http/route.js';
import * as catalog from '../services/catalog.js';
import * as content from '../services/content.js';
import { categoryDto, faqPublicDto, homePublicDto, menuItemDtos, publicSettingsDto, servicePublicDtos, tagDto, testimonialPublicDtos, toPublicItem } from '../services/dto/index.js';
import { priceCart } from '../services/pricing.js';
import { requireSettings } from '../services/settings.js';
import { listSlots } from '../services/slots.js';

export function registerPublic(h: Handlers): void {
  h.add('public.settings', async ({ ctx }) => publicSettingsDto(await requireSettings(), !!ctx.aiModel()));
  h.add('public.home', async () => homePublicDto(await content.getHome()));

  h.add('public.testimonials', async () => testimonialPublicDtos(await content.publicTestimonials()));
  h.add('public.faqs', async () => (await content.publicFaqs()).map(faqPublicDto));
  h.add('public.services', async () => servicePublicDtos(await content.publicServices()));
  h.add('public.service', async ({ params }) => {
    const row = await content.publicService(params.slug);
    const [base] = await servicePublicDtos([row]);
    return { ...base!, body: row.body };
  });

  // ---------------- menu ----------------
  h.add('menu.categories', async () => (await catalog.publicCategories()).map(categoryDto));
  h.add('menu.tags', async () => (await catalog.publicTags()).map(tagDto));

  h.add('menu.items', async ({ query }) => {
    const q = query as z.infer<typeof req.MenuItemsQuery>;
    const settings = await requireSettings();
    const page = await catalog.publicItems(q);
    const items = (await menuItemDtos(page.items, settings.currency)).map(toPublicItem);
    return pageOf(items, page.total, page.page, page.limit);
  });

  h.add('menu.item', async ({ params }) => {
    const settings = await requireSettings();
    const d = await catalog.publicItem(params.slug);
    return toPublicItem((await menuItemDtos([d], settings.currency))[0]!);
  });

  // ---------------- fulfillment & cart ----------------
  h.add('fulfillment.slots', async ({ ctx, query }) => listSlots(await requireSettings(), query.date, ctx.now()));

  h.add('fulfillment.checkDelivery', async ({ body }) => {
    const s = await requireSettings();
    const zone = findDeliveryZone(s.deliveryZones.map((z) => ({ name: z.name, postalCodes: [...z.postalCodes], feeCents: z.feeCents, minOrderCents: z.minOrderCents })), body.postalCode);
    if (!zone) throw ApiError.of('ORDER_OUT_OF_DELIVERY_ZONE', 'We do not deliver to that postal code');
    return { zoneName: zone.name, feeCents: zone.feeCents, minOrderCents: zone.minOrderCents, currency: s.currency };
  });

  h.add('cart.quote', async ({ body }) => (await priceCart(body as z.infer<typeof req.CartQuoteBody>, await requireSettings())).quote);
}
