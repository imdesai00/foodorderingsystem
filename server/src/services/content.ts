import type { z } from 'zod';
import type { req } from '@gl/shared';
import { Faq, HomeContent, ServiceOffering, Testimonial } from '../models/index.js';
import { op } from '../models/_shared.js';
import { ApiError, notFound } from '../lib/ApiError.js';
import { slugify, uniqueSlug } from '../lib/text.js';
import { nextSort, sortable } from './catalog.js';
import { mediaExistsAll } from './media.js';

export const nextSortOrder = (model: unknown): Promise<number> => nextSort(sortable(model));

async function assertMedia(...ids: (string | null | undefined)[]): Promise<void> {
  const real = ids.filter((x): x is string => !!x);
  if (!(await mediaExistsAll(real))) throw ApiError.of('VALIDATION_ERROR', 'Some images do not exist', [{ path: ['imageMediaId'], message: 'unknown media id' }]);
}

export async function saveHome(b: z.infer<typeof req.HomeContentBody>) {
  await assertMedia(b.hero.imageMediaId, b.cateringBanner.imageMediaId);
  const doc = (await HomeContent.findById('home')) ?? new HomeContent({});
  doc.set({
    hero: { eyebrow: b.hero.eyebrow, headline: b.hero.headline, subheadline: b.hero.subheadline, imageMediaId: b.hero.imageMediaId ?? undefined, primaryCta: b.hero.primaryCta ?? undefined, secondaryCta: b.hero.secondaryCta ?? undefined },
    trustItems: b.trustItems, howItWorks: b.howItWorks, whyUs: b.whyUs,
    cateringBanner: { active: b.cateringBanner.active, title: b.cateringBanner.title, body: b.cateringBanner.body, imageMediaId: b.cateringBanner.imageMediaId ?? undefined },
    finalCta: b.finalCta,
  });
  await doc.save();
  return doc;
}

export async function createTestimonial(b: z.infer<typeof req.TestimonialBody>) {
  await assertMedia(b.avatarMediaId);
  return Testimonial.create({ ...b, avatarMediaId: b.avatarMediaId ?? undefined, sortOrder: await nextSortOrder(Testimonial) });
}
export async function updateTestimonial(id: string, b: z.infer<typeof req.TestimonialPatchBody>) {
  const t = await Testimonial.findById(id);
  if (!t) throw notFound('Testimonial');
  await assertMedia(b.avatarMediaId);
  const before = t.toObject();
  const { avatarMediaId, rating, ...rest } = b;
  t.set(rest);
  if (rating !== undefined) t.rating = rating ?? undefined;
  if (avatarMediaId !== undefined) t.avatarMediaId = (avatarMediaId ?? undefined) as never;
  await t.save();
  return { before, after: t };
}

export const createFaq = async (b: z.infer<typeof req.FaqBody>) => Faq.create({ ...b, sortOrder: await nextSortOrder(Faq) });
export async function updateFaq(id: string, b: z.infer<typeof req.FaqPatchBody>) {
  const f = await Faq.findById(id);
  if (!f) throw notFound('FAQ');
  const before = f.toObject();
  f.set(b);
  await f.save();
  return { before, after: f };
}

export async function createService(b: z.infer<typeof req.ServiceBody>) {
  await assertMedia(b.imageMediaId);
  const slug = b.slug ?? (await uniqueSlug(slugify(b.title), (s) => ServiceOffering.exists({ slug: s }).then(Boolean)));
  if (b.slug && (await ServiceOffering.exists({ slug }))) throw ApiError.of('CONFLICT', 'A service with that slug already exists');
  return ServiceOffering.create({ ...b, slug, imageMediaId: b.imageMediaId ?? undefined, sortOrder: await nextSortOrder(ServiceOffering) });
}
export async function updateService(id: string, b: z.infer<typeof req.ServicePatchBody>) {
  const s = await ServiceOffering.findById(id);
  if (!s) throw notFound('Service');
  await assertMedia(b.imageMediaId);
  if (b.slug && b.slug !== s.slug && (await ServiceOffering.exists({ slug: b.slug, _id: op({ $ne: s._id }) }))) throw ApiError.of('CONFLICT', 'A service with that slug already exists');
  const before = s.toObject();
  const { imageMediaId, ...rest } = b;
  s.set(rest);
  if (imageMediaId !== undefined) s.imageMediaId = (imageMediaId ?? undefined) as never;
  await s.save();
  return { before, after: s };
}
