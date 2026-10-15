import { LIMITS, req } from '@gl/shared';
import { deepEqual } from '@/admin/settings/logic';
import { friendlyIssue } from '@/lib/form';
import type { Dto, MediaRef } from '@/lib/types';
import { moveItem } from './reorder';

export type HomeAdmin = Dto<'HomeContentAdminDto'>;
/** Everything PUT accepts (the DTO minus updatedAt). */
export type HomeBody = Omit<HomeAdmin, 'updatedAt'>;
/** Draft = body plus resolved images for the pickers and the preview. */
export interface HomeDraft extends HomeBody { heroImage: MediaRef | null; bannerImage: MediaRef | null }

export type ListKey = 'trustItems' | 'howItWorks' | 'whyUs';
export const LIST_MAX: Record<ListKey, number> = { trustItems: LIMITS.maxTrustItems, howItWorks: LIMITS.maxHowItWorks, whyUs: LIMITS.maxWhyUs };

export const toDraft = (h: HomeAdmin, refs: Record<string, MediaRef>): HomeDraft => {
  const { updatedAt: _u, ...body } = h;
  void _u;
  return { ...body, heroImage: h.hero.imageMediaId ? refs[h.hero.imageMediaId] ?? null : null, bannerImage: h.cateringBanner.imageMediaId ? refs[h.cateringBanner.imageMediaId] ?? null : null };
};

export const toBody = (d: HomeDraft): HomeBody => {
  const { heroImage: _h, bannerImage: _b, ...body } = d;
  void _h; void _b;
  return body;
};

export const isHomeDirty = (original: HomeDraft, current: HomeDraft): boolean => !deepEqual(toBody(original), toBody(current));

type Item = HomeBody[ListKey][number];

/** Reorders one of the three item lists (trust items, how it works, why us). */
export function moveListItem(d: HomeDraft, key: ListKey, from: number, to: number): HomeDraft {
  return { ...d, [key]: moveItem(d[key] as Item[], from, to) };
}

export function removeListItem(d: HomeDraft, key: ListKey, index: number): HomeDraft {
  return { ...d, [key]: (d[key] as Item[]).filter((_, i) => i !== index) };
}

export function addListItem(d: HomeDraft, key: ListKey, icon: string): HomeDraft {
  const list = d[key] as Item[];
  if (list.length >= LIST_MAX[key]) return d;
  const item = key === 'trustItems' ? { icon, label: '' } : { icon, title: '', body: '' };
  return { ...d, [key]: [...list, item] };
}

export function updateListItem(d: HomeDraft, key: ListKey, index: number, patch: Record<string, string>): HomeDraft {
  return { ...d, [key]: (d[key] as Item[]).map((x, i) => (i === index ? { ...x, ...patch } : x)) };
}

/** A CTA is "present" only when it has a label or a link; a half-filled CTA stays so the schema can flag it. */
export const blankCta = { label: '', href: '' };

/** Validates with the shared schema; errors keyed by dotted path ("hero.primaryCta.label", "howItWorks.2.title"). */
export function validateHome(body: HomeBody): Record<string, string> {
  const parsed = req.HomeContentBody.safeParse(body);
  if (parsed.success) return {};
  const out: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const last = String(issue.path[issue.path.length - 1] ?? '');
    const key = issue.path.join('.') || '_form';
    out[key] ??= last === 'href' ? 'Use a path like /menu or a full https:// link.' : friendlyIssue(issue, LABEL[last]);
  }
  return out;
}
const LABEL: Record<string, string> = { label: 'Label', title: 'Title', body: 'Text', eyebrow: 'Eyebrow', headline: 'Headline', subheadline: 'Subheadline', icon: 'Icon' };
