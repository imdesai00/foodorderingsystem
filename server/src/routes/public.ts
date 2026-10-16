import type { z } from 'zod';
import type { req } from '@gl/shared';
import { findDeliveryZone } from '@gl/shared';
import { Category, Faq, HomeContent, MenuItem, ServiceOffering, Tag, Testimonial } from '../models/index.js';
import { searchMenuText } from '../models/MenuItem.js';
import { op } from '../models/_shared.js';
import { ApiError, notFound } from '../lib/ApiError.js';
import { pageOf } from '../lib/pagination.js';
import type { Handlers } from '../http/route.js';
import { categoryDto, homePublicDto, loadMedia, menuItemDtos, publicSettingsDto, tagDto, toPublicItem } from '../services/dto/index.js';
import { priceCart } from '../services/pricing.js';
import { requireSettings } from '../services/settings.js';
import { listSlots } from '../services/slots.js';

const LIVE = { deletedAt: null } as const;

export function registerPublic(h: Handlers): void {
  h.add('public.settings', async ({ ctx }) => publicSettingsDto(await requireSettings(), !!ctx.aiModel()));
  h.add('public.home', async () => homePublicDto(await HomeContent.findById('home')));

  h.add('public.testimonials', async () => {
    const rows = await Testimonial.find({ published: true }).sort({ sortOrder: 1, _id: 1 });
    const media = await loadMedia(rows.map((r) => r.avatarMediaId));
    return rows.map((t) => ({ id: String(t._id), quote: t.quote, authorName: t.authorName, authorDetail: t.authorDetail ?? undefined, rating: t.rating ?? undefined, avatar: t.avatarMediaId ? (media.get(String(t.avatarMediaId)) ?? null) : null }));
  });
  h.add('public.faqs', async () => (await Faq.find({ published: true }).sort({ sortOrder: 1, _id: 1 })).map((f) => ({ id: String(f._id), question: f.question, answer: f.answer })));

  const service = async (s: InstanceType<typeof ServiceOffering>[], media: Awaited<ReturnType<typeof loadMedia>>) =>
    s.map((x) => ({ id: String(x._id), slug: x.slug, title: x.title, summary: x.summary, image: x.imageMediaId ? (media.get(String(x.imageMediaId)) ?? null) : null }));
  h.add('public.services', async () => {
    const rows = await ServiceOffering.find({ published: true }).sort({ sortOrder: 1, _id: 1 });
    return service(rows, await loadMedia(rows.map((r) => r.imageMediaId)));
  });
  h.add('public.service', async ({ params }) => {
    const row = await ServiceOffering.findOne({ slug: params.slug, published: true });
    if (!row) throw notFound('Service');
    const [base] = await service([row], await loadMedia([row.imageMediaId]));
    return { ...base!, body: row.body };
  });

  // ---------------- menu ----------------
  h.add('menu.categories', async () => {
    const used = await MenuItem.distinct('categoryId', { ...LIVE, available: true });
    return (await Category.find({ ...LIVE, isActive: true, _id: op({ $in: used }) }).sort({ sortOrder: 1, name: 1 })).map(categoryDto);
  });
  h.add('menu.tags', async () => {
    const items = await MenuItem.find({ ...LIVE, available: true }).select('tagIds allergenIds');
    const ids = [...new Set(items.flatMap((i) => [...i.tagIds, ...i.allergenIds].map(String)))];
    return (await Tag.find({ _id: op({ $in: ids }) }).sort({ kind: 1, name: 1 })).map(tagDto);
  });

  h.add('menu.items', async ({ query }) => {
    const q = query as z.infer<typeof req.MenuItemsQuery>;
    const settings = await requireSettings();
    const filter: Record<string, unknown> = { ...LIVE, available: true };
    if (q.category) {
      const c = await Category.findOne({ slug: q.category, ...LIVE, isActive: true });
      filter.categoryId = c?._id ?? null;
    }
    if (q.tag) {
      const tags = await Tag.find({ slug: q.tag });
      filter.$or = [{ tagIds: op({ $in: tags.map((t) => t._id) }) }, { allergenIds: op({ $in: tags.map((t) => t._id) }) }];
    }
    if (q.featured === 'true') filter.featured = true;
    const sorts = { popular: { orderCount: -1, sortOrder: 1 }, price_asc: { priceCents: 1, sortOrder: 1 }, price_desc: { priceCents: -1, sortOrder: 1 }, newest: { createdAt: -1 } } as const;
    const sort: Record<string, 1 | -1> = q.sort ? { ...sorts[q.sort] } : { sortOrder: 1, name: 1 };
    const find = q.q ? searchMenuText(q.q).and([filter]) : MenuItem.find(filter);
    const [docs, total] = await Promise.all([
      find.clone().sort(sort).skip((q.page - 1) * q.limit).limit(q.limit),
      q.q ? searchMenuText(q.q).and([filter]).countDocuments() : MenuItem.countDocuments(filter),
    ]);
    const items = (await menuItemDtos(docs, settings.currency)).map(toPublicItem);
    return pageOf(items, total, q.page, q.limit);
  });

  h.add('menu.item', async ({ params }) => {
    const settings = await requireSettings();
    const d = await MenuItem.findOne({ slug: params.slug, ...LIVE, available: true });
    if (!d) throw notFound('Dish');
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
