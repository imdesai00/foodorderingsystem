import { Schema, model } from 'mongoose';
import { LIMITS, PATTERNS, SINGLETON_IDS } from '@gl/shared';
import { baseOptions, objectIdRef } from './_shared.js';
import { text } from '../lib/sanitize.js';
import type { HomeContentAttrs } from './types.js';
export type { HomeContentAttrs };

const t = (max: number) => ({ type: String, default: '', trim: true, maxlength: max, set: text(max) });
const icon = { type: String, required: true, match: PATTERNS.iconKey, maxlength: 40 };
const cta = new Schema({ label: { ...t(LIMITS.label), required: true }, href: { type: String, required: true, maxlength: LIMITS.url, match: /^(\/(?!\/)|https?:\/\/)\S*$/ } }, { _id: false });
const trustItem = new Schema({ icon, label: { ...t(LIMITS.shortText), required: true } }, { _id: false });
const cardItem = new Schema({ icon, title: { ...t(LIMITS.name), required: true }, body: { ...t(LIMITS.description), required: true } }, { _id: false });

const lim = (n: number) => ({ validator: (a: unknown[]) => a.length <= n, message: `at most ${n} entries` });

// Every field is optional: an empty value hides that section on the storefront (see DATABASE.md).
const homeSchema = new Schema<HomeContentAttrs>(
  {
    _id: { type: String, default: SINGLETON_IDS.home, immutable: true, validate: { validator: (v: string) => v === SINGLETON_IDS.home, message: 'HomeContent is a singleton' } },
    hero: {
      eyebrow: t(LIMITS.shortText),
      headline: t(LIMITS.shortText),
      subheadline: t(LIMITS.description),
      imageMediaId: objectIdRef('Media'),
      primaryCta: { type: cta },
      secondaryCta: { type: cta },
    },
    trustItems: { type: [trustItem], default: [], validate: lim(LIMITS.maxTrustItems) },
    howItWorks: { type: [cardItem], default: [], validate: lim(LIMITS.maxHowItWorks) },
    whyUs: { type: [cardItem], default: [], validate: lim(LIMITS.maxWhyUs) },
    cateringBanner: { active: { type: Boolean, default: false }, title: t(LIMITS.shortText), body: t(LIMITS.description), imageMediaId: objectIdRef('Media') },
    finalCta: { title: t(LIMITS.shortText), body: t(LIMITS.description) },
  },
  baseOptions({ minimize: false }),
);

export const HomeContent = model('HomeContent', homeSchema);
export const getHomeContent = () => HomeContent.findById(SINGLETON_IDS.home);
