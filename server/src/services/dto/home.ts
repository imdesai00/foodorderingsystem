// PORT: rewrite this file for PostgreSQL (see docs/DATABASE.md). Old Mongoose version below.
import { dto } from '@gl/shared';
import { type D, id, iso, opt } from './common.js';
import { loadMedia } from './media.js';
const EMPTY_HOME = { hero: { eyebrow: '', headline: '', subheadline: '', imageMediaId: null, primaryCta: null, secondaryCta: null }, trustItems: [], howItWorks: [], whyUs: [], cateringBanner: { active: false, title: '', body: '', imageMediaId: null }, finalCta: { title: '', body: '' }, updatedAt: null } as const;

export function homeAdminDto(h: Doc<HomeContentAttrs> | null): D<typeof dto.HomeContentAdminDto> {
  if (!h) return structuredClone(EMPTY_HOME) as unknown as D<typeof dto.HomeContentAdminDto>;
  const cta = (c?: { label: string; href: string }) => (c?.label && c.href ? { label: c.label, href: c.href } : null);
  return {
    hero: { eyebrow: h.hero.eyebrow ?? '', headline: h.hero.headline ?? '', subheadline: h.hero.subheadline ?? '', imageMediaId: h.hero.imageMediaId ? id(h.hero.imageMediaId) : null, primaryCta: cta(h.hero.primaryCta), secondaryCta: cta(h.hero.secondaryCta) },
    trustItems: h.trustItems.map((t) => ({ icon: t.icon, label: t.label })),
    howItWorks: h.howItWorks.map((t) => ({ icon: t.icon, title: t.title, body: t.body })),
    whyUs: h.whyUs.map((t) => ({ icon: t.icon, title: t.title, body: t.body })),
    cateringBanner: { active: h.cateringBanner.active, title: h.cateringBanner.title ?? '', body: h.cateringBanner.body ?? '', imageMediaId: h.cateringBanner.imageMediaId ? id(h.cateringBanner.imageMediaId) : null },
    finalCta: { title: h.finalCta.title ?? '', body: h.finalCta.body ?? '' }, updatedAt: iso(h.updatedAt),
  };
}
export async function homePublicDto(h: Doc<HomeContentAttrs> | null): Promise<D<typeof dto.HomeContentDto>> {
  const a = homeAdminDto(h);
  const media = await loadMedia([a.hero.imageMediaId, a.cateringBanner.imageMediaId]);
  const { imageMediaId: heroImg, ...hero } = a.hero;
  const { imageMediaId: banImg, ...banner } = a.cateringBanner;
  return { hero: { ...hero, image: heroImg ? (media.get(heroImg) ?? null) : null }, trustItems: a.trustItems, howItWorks: a.howItWorks, whyUs: a.whyUs, cateringBanner: { ...banner, image: banImg ? (media.get(banImg) ?? null) : null }, finalCta: a.finalCta };
}

