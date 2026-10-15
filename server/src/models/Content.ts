import { Schema, model } from 'mongoose';
import { LIMITS } from '@gl/shared';
import { baseOptions, intField, objectIdRef, slugField } from './_shared.js';
import { markdown, text } from '../lib/sanitize.js';
import type { TestimonialAttrs, FaqAttrs, ServiceAttrs } from './types.js';
export type { TestimonialAttrs, FaqAttrs, ServiceAttrs };

const testimonialSchema = new Schema<TestimonialAttrs>(
  {
    quote: { type: String, required: true, trim: true, maxlength: LIMITS.description, set: text(LIMITS.description) },
    authorName: { type: String, required: true, trim: true, maxlength: LIMITS.name, set: text(LIMITS.name) },
    authorDetail: { type: String, trim: true, maxlength: LIMITS.shortText, set: text(LIMITS.shortText) },
    rating: intField({ min: 1, max: 5 }),
    avatarMediaId: objectIdRef('Media'),
    published: { type: Boolean, default: false },
    sortOrder: intField({ default: 0 }),
  },
  baseOptions(),
);
testimonialSchema.index({ published: 1, sortOrder: 1 });

const faqSchema = new Schema<FaqAttrs>(
  {
    question: { type: String, required: true, trim: true, maxlength: LIMITS.shortText, set: text(LIMITS.shortText) },
    answer: { type: String, required: true, trim: true, maxlength: LIMITS.markdown, set: markdown() },
    published: { type: Boolean, default: false },
    sortOrder: intField({ default: 0 }),
  },
  baseOptions(),
);
faqSchema.index({ published: 1, sortOrder: 1 });

const serviceSchema = new Schema<ServiceAttrs>(
  {
    title: { type: String, required: true, trim: true, maxlength: LIMITS.name, set: text(LIMITS.name) },
    slug: slugField,
    summary: { type: String, required: true, trim: true, maxlength: LIMITS.description, set: text(LIMITS.description) },
    body: { type: String, default: '', trim: true, maxlength: LIMITS.markdown, set: markdown() },
    imageMediaId: objectIdRef('Media'),
    published: { type: Boolean, default: false },
    sortOrder: intField({ default: 0 }),
  },
  baseOptions(),
);
serviceSchema.index({ slug: 1 }, { unique: true });
serviceSchema.index({ published: 1, sortOrder: 1 });

export const Testimonial = model('Testimonial', testimonialSchema);
export const Faq = model('Faq', faqSchema);
export const ServiceOffering = model('ServiceOffering', serviceSchema);
