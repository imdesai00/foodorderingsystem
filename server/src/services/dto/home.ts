import { dto } from '@gl/shared';
import type * as t from '../../db/schema.js';
import { type D, iso } from './common.js';
import { loadMedia } from './media.js';

export type HomeRow = typeof t.homeContent.$inferSelect;
export type TestimonialRow = typeof t.testimonials.$inferSelect;
export type FaqRow = typeof t.faqs.$inferSelect;
export type ServiceRow = typeof t.services.$inferSelect;
/** The singleton row plus its ordered lists (what `getHome()` loads). */
export interface HomeData {
  row: HomeRow;
  trustItems: { icon: string; label: string }[];
  howItWorks: { icon: string; title: string; body: string }[];
  whyUs: { icon: string; title: string; body: string }[];
}

const EMPTY_HOME = { hero: { eyebrow: '', headline: '', subheadline: '', imageMediaId: null, primaryCta: null, secondaryCta: null }, trustItems: [], howItWorks: [], whyUs: [], cateringBanner: { active: false, title: '', body: '', imageMediaId: null }, finalCta: { title: '', body: '' }, updatedAt: null } as const;

export function homeAdminDto(h: HomeData | null): D<typeof dto.HomeContentAdminDto> {
  if (!h) return structuredClone(EMPTY_HOME) as unknown as D<typeof dto.HomeContentAdminDto>;
  const r = h.row;
  const cta = (label: string | null, href: string | null) => (label && href ? { label, href } : null);
  return {
    hero: { eyebrow: r.heroEyebrow, headline: r.heroHeadline, subheadline: r.heroSubheadline, imageMediaId: r.heroImageMediaId, primaryCta: cta(r.heroPrimaryCtaLabel, r.heroPrimaryCtaHref), secondaryCta: cta(r.heroSecondaryCtaLabel, r.heroSecondaryCtaHref) },
    trustItems: h.trustItems.map((x) => ({ icon: x.icon, label: x.label })),
    howItWorks: h.howItWorks.map((x) => ({ icon: x.icon, title: x.title, body: x.body })),
    whyUs: h.whyUs.map((x) => ({ icon: x.icon, title: x.title, body: x.body })),
    cateringBanner: { active: r.cateringActive, title: r.cateringTitle, body: r.cateringBody, imageMediaId: r.cateringImageMediaId },
    finalCta: { title: r.finalCtaTitle, body: r.finalCtaBody }, updatedAt: iso(r.updatedAt),
  };
}
export async function homePublicDto(h: HomeData | null): Promise<D<typeof dto.HomeContentDto>> {
  const a = homeAdminDto(h);
  const media = await loadMedia([a.hero.imageMediaId, a.cateringBanner.imageMediaId]);
  const { imageMediaId: heroImg, ...hero } = a.hero;
  const { imageMediaId: banImg, ...banner } = a.cateringBanner;
  return { hero: { ...hero, image: heroImg ? (media.get(heroImg) ?? null) : null }, trustItems: a.trustItems, howItWorks: a.howItWorks, whyUs: a.whyUs, cateringBanner: { ...banner, image: banImg ? (media.get(banImg) ?? null) : null }, finalCta: a.finalCta };
}

// ---------------- testimonials / faqs / services ----------------
export const testimonialAdminDto = (x: TestimonialRow): D<typeof dto.TestimonialAdminDto> => ({ id: x.id, quote: x.quote, authorName: x.authorName, authorDetail: x.authorDetail ?? undefined, rating: x.rating ?? undefined, avatarMediaId: x.avatarMediaId, published: x.published, sortOrder: x.sortOrder });
export const faqAdminDto = (x: FaqRow): D<typeof dto.FaqAdminDto> => ({ id: x.id, question: x.question, answer: x.answer, published: x.published, sortOrder: x.sortOrder });
export const serviceAdminDto = (x: ServiceRow): D<typeof dto.ServiceAdminDto> => ({ id: x.id, slug: x.slug, title: x.title, summary: x.summary, body: x.body, imageMediaId: x.imageMediaId, published: x.published, sortOrder: x.sortOrder });

export async function testimonialPublicDtos(rows: TestimonialRow[]): Promise<D<typeof dto.TestimonialDto>[]> {
  const media = await loadMedia(rows.map((r) => r.avatarMediaId));
  return rows.map((x) => ({ id: x.id, quote: x.quote, authorName: x.authorName, authorDetail: x.authorDetail ?? undefined, rating: x.rating ?? undefined, avatar: x.avatarMediaId ? (media.get(x.avatarMediaId) ?? null) : null }));
}
export const faqPublicDto = (x: FaqRow): D<typeof dto.FaqDto> => ({ id: x.id, question: x.question, answer: x.answer });
export async function servicePublicDtos(rows: ServiceRow[]): Promise<D<typeof dto.ServiceSummaryDto>[]> {
  const media = await loadMedia(rows.map((r) => r.imageMediaId));
  return rows.map((x) => ({ id: x.id, slug: x.slug, title: x.title, summary: x.summary, image: x.imageMediaId ? (media.get(x.imageMediaId) ?? null) : null }));
}
