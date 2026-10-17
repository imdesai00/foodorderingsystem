import { and, asc, eq, ne } from 'drizzle-orm';
import type { z } from 'zod';
import { LIMITS, type req } from '@gl/shared';
import { db, type DbOrTx, type Tx } from '../db/client.js';
import * as t from '../db/schema.js';
import { ApiError, notFound } from '../lib/ApiError.js';
import { sanitizeMarkdown } from '../lib/sanitize.js';
import { slugify, uniqueSlug } from '../lib/text.js';
import { clean, cleanRequired, isFkViolation, isUnique, lockSort, nextSortOrder } from './catalog.js';
import type { FaqRow, HomeData, ServiceRow, TestimonialRow } from './dto/home.js';
import { mediaExistsAll } from './media.js';

const MEDIA_MISSING = () => ApiError.of('VALIDATION_ERROR', 'Some images do not exist', [{ path: ['imageMediaId'], message: 'unknown media id' }]);

async function assertMedia(dbx: DbOrTx, ...ids: (string | null | undefined)[]): Promise<void> {
  const real = ids.filter((x): x is string => !!x);
  if (!(await mediaExistsAll(real, dbx))) throw MEDIA_MISSING();
}
/** The RESTRICT foreign keys are the backstop for a media row deleted between the existence check and the write. */
async function guardMediaFk<T>(run: () => Promise<T>): Promise<T> {
  try { return await run(); } catch (e) { if (isFkViolation(e)) throw MEDIA_MISSING(); throw e; }
}

// ---------------- home ----------------
export async function getHome(dbx: DbOrTx = db): Promise<HomeData | null> {
  const [row] = await dbx.select().from(t.homeContent).where(eq(t.homeContent.id, 1));
  if (!row) return null;
  const trust = await dbx.select().from(t.homeTrustItems).orderBy(asc(t.homeTrustItems.position));
  const blocks = await dbx.select().from(t.homeBlocks).orderBy(asc(t.homeBlocks.kind), asc(t.homeBlocks.position));
  const card = (kind: 'how_it_works' | 'why_us') => blocks.filter((b) => b.kind === kind).map((b) => ({ icon: b.icon, title: b.title, body: b.body }));
  return { row, trustItems: trust.map((x) => ({ icon: x.icon, label: x.label })), howItWorks: card('how_it_works'), whyUs: card('why_us') };
}

/** Replaces the whole home page: upsert of the singleton, then delete + insert of the list rows, in one transaction. */
export async function saveHome(b: z.infer<typeof req.HomeContentBody>): Promise<{ before: HomeData | null; after: HomeData }> {
  const cta = (c: { label: string; href: string } | null) => (c ? { label: cleanRequired('label', c.label, LIMITS.label), href: c.href } : null);
  const primary = cta(b.hero.primaryCta);
  const secondary = cta(b.hero.secondaryCta);
  const trust = b.trustItems.map((x) => ({ icon: x.icon, label: cleanRequired('label', x.label, LIMITS.shortText) }));
  const card = (kind: 'how_it_works' | 'why_us', items: typeof b.howItWorks) =>
    items.map((x, position) => ({ kind, position, icon: x.icon, title: cleanRequired('title', x.title, LIMITS.name), body: cleanRequired('body', x.body, LIMITS.description) }));
  const blocks = [...card('how_it_works', b.howItWorks), ...card('why_us', b.whyUs)];
  const values = {
    heroEyebrow: clean(b.hero.eyebrow, LIMITS.shortText), heroHeadline: clean(b.hero.headline, LIMITS.shortText), heroSubheadline: clean(b.hero.subheadline, LIMITS.description),
    heroImageMediaId: b.hero.imageMediaId, heroPrimaryCtaLabel: primary?.label ?? null, heroPrimaryCtaHref: primary?.href ?? null,
    heroSecondaryCtaLabel: secondary?.label ?? null, heroSecondaryCtaHref: secondary?.href ?? null,
    cateringActive: b.cateringBanner.active, cateringTitle: clean(b.cateringBanner.title, LIMITS.shortText), cateringBody: clean(b.cateringBanner.body, LIMITS.description),
    cateringImageMediaId: b.cateringBanner.imageMediaId, finalCtaTitle: clean(b.finalCta.title, LIMITS.shortText), finalCtaBody: clean(b.finalCta.body, LIMITS.description),
  };
  return guardMediaFk(() => db.transaction(async (tx: Tx) => {
    await assertMedia(tx, b.hero.imageMediaId, b.cateringBanner.imageMediaId);
    const before = await getHome(tx);
    // The upsert takes the row lock first, so two concurrent PUTs apply one after the other, each replacing the lists completely.
    await tx.insert(t.homeContent).values({ id: 1, ...values }).onConflictDoUpdate({ target: t.homeContent.id, set: { ...values, updatedAt: new Date() } });
    await tx.delete(t.homeTrustItems);
    await tx.delete(t.homeBlocks);
    if (trust.length) await tx.insert(t.homeTrustItems).values(trust.map((x, position) => ({ position, ...x })));
    if (blocks.length) await tx.insert(t.homeBlocks).values(blocks);
    return { before, after: (await getHome(tx))! };
  }));
}

// ---------------- testimonials ----------------
export const listTestimonials = (): Promise<TestimonialRow[]> => db.select().from(t.testimonials).orderBy(asc(t.testimonials.sortOrder), asc(t.testimonials.id));
export const publicTestimonials = (): Promise<TestimonialRow[]> => db.select().from(t.testimonials).where(eq(t.testimonials.published, true)).orderBy(asc(t.testimonials.sortOrder), asc(t.testimonials.id));

export async function createTestimonial(b: z.infer<typeof req.TestimonialBody>): Promise<TestimonialRow> {
  const quote = cleanRequired('quote', b.quote, LIMITS.description);
  const authorName = cleanRequired('authorName', b.authorName, LIMITS.name);
  return guardMediaFk(() => db.transaction(async (tx) => {
    await assertMedia(tx, b.avatarMediaId);
    await lockSort(tx, 'testimonials');
    const [row] = await tx.insert(t.testimonials).values({
      quote, authorName, authorDetail: b.authorDetail === undefined ? null : clean(b.authorDetail, LIMITS.shortText), rating: b.rating ?? null,
      avatarMediaId: b.avatarMediaId ?? null, published: b.published ?? false, sortOrder: await nextSortOrder(tx, 'testimonials'),
    }).returning();
    return row!;
  }));
}
export async function updateTestimonial(id: string, b: z.infer<typeof req.TestimonialPatchBody>): Promise<{ before: TestimonialRow; after: TestimonialRow }> {
  return guardMediaFk(() => db.transaction(async (tx) => {
    const [before] = await tx.select().from(t.testimonials).where(eq(t.testimonials.id, id)).for('update');
    if (!before) throw notFound('Testimonial');
    await assertMedia(tx, b.avatarMediaId);
    const set: Partial<typeof t.testimonials.$inferInsert> = { updatedAt: new Date() };
    if (b.quote !== undefined) set.quote = cleanRequired('quote', b.quote, LIMITS.description);
    if (b.authorName !== undefined) set.authorName = cleanRequired('authorName', b.authorName, LIMITS.name);
    if (b.authorDetail !== undefined) set.authorDetail = clean(b.authorDetail, LIMITS.shortText);
    if (b.rating !== undefined) set.rating = b.rating;
    if (b.avatarMediaId !== undefined) set.avatarMediaId = b.avatarMediaId;
    if (b.published !== undefined) set.published = b.published;
    const [after] = await tx.update(t.testimonials).set(set).where(eq(t.testimonials.id, id)).returning();
    return { before, after: after! };
  }));
}
export async function deleteTestimonial(id: string): Promise<TestimonialRow> {
  const [row] = await db.delete(t.testimonials).where(eq(t.testimonials.id, id)).returning();
  if (!row) throw notFound('Testimonial');
  return row;
}

// ---------------- FAQs ----------------
export const listFaqs = (): Promise<FaqRow[]> => db.select().from(t.faqs).orderBy(asc(t.faqs.sortOrder), asc(t.faqs.id));
export const publicFaqs = (): Promise<FaqRow[]> => db.select().from(t.faqs).where(eq(t.faqs.published, true)).orderBy(asc(t.faqs.sortOrder), asc(t.faqs.id));

const answerOf = (v: string): string => {
  const s = sanitizeMarkdown(v, LIMITS.markdown);
  if (!s) throw ApiError.of('VALIDATION_ERROR', 'Validation failed', [{ path: ['answer'], message: 'answer is required' }]);
  return s;
};
export async function createFaq(b: z.infer<typeof req.FaqBody>): Promise<FaqRow> {
  const question = cleanRequired('question', b.question, LIMITS.shortText);
  const answer = answerOf(b.answer);
  return db.transaction(async (tx) => {
    await lockSort(tx, 'faqs');
    const [row] = await tx.insert(t.faqs).values({ question, answer, published: b.published ?? false, sortOrder: await nextSortOrder(tx, 'faqs') }).returning();
    return row!;
  });
}
export async function updateFaq(id: string, b: z.infer<typeof req.FaqPatchBody>): Promise<{ before: FaqRow; after: FaqRow }> {
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(t.faqs).where(eq(t.faqs.id, id)).for('update');
    if (!before) throw notFound('FAQ');
    const set: Partial<typeof t.faqs.$inferInsert> = { updatedAt: new Date() };
    if (b.question !== undefined) set.question = cleanRequired('question', b.question, LIMITS.shortText);
    if (b.answer !== undefined) set.answer = answerOf(b.answer);
    if (b.published !== undefined) set.published = b.published;
    const [after] = await tx.update(t.faqs).set(set).where(eq(t.faqs.id, id)).returning();
    return { before, after: after! };
  });
}
export async function deleteFaq(id: string): Promise<FaqRow> {
  const [row] = await db.delete(t.faqs).where(eq(t.faqs.id, id)).returning();
  if (!row) throw notFound('FAQ');
  return row;
}

// ---------------- services ----------------
export const listServices = (): Promise<ServiceRow[]> => db.select().from(t.services).orderBy(asc(t.services.sortOrder), asc(t.services.id));
export const publicServices = (): Promise<ServiceRow[]> => db.select().from(t.services).where(eq(t.services.published, true)).orderBy(asc(t.services.sortOrder), asc(t.services.id));
export async function publicService(slug: string): Promise<ServiceRow> {
  const [row] = await db.select().from(t.services).where(and(eq(t.services.slug, slug), eq(t.services.published, true)));
  if (!row) throw notFound('Service');
  return row;
}

const SERVICE_TAKEN = () => ApiError.of('CONFLICT', 'A service with that slug already exists');
export async function createService(b: z.infer<typeof req.ServiceBody>): Promise<ServiceRow> {
  const title = cleanRequired('title', b.title, LIMITS.name);
  const summary = cleanRequired('summary', b.summary, LIMITS.description);
  for (let attempt = 0; ; attempt++) {
    try {
      return await guardMediaFk(() => db.transaction(async (tx) => {
        await assertMedia(tx, b.imageMediaId);
        await lockSort(tx, 'services');
        const taken = async (slug: string) => (await tx.select({ id: t.services.id }).from(t.services).where(eq(t.services.slug, slug)).limit(1)).length > 0;
        const slug = b.slug ?? (await uniqueSlug(slugify(title), taken));
        if (b.slug && (await taken(slug))) throw SERVICE_TAKEN();
        const [row] = await tx.insert(t.services).values({
          title, slug, summary, body: sanitizeMarkdown(b.body ?? '', LIMITS.markdown), imageMediaId: b.imageMediaId ?? null, published: b.published ?? false, sortOrder: await nextSortOrder(tx, 'services'),
        }).returning();
        return row!;
      }));
    } catch (e) {
      if (isUnique(e, 'services_slug_key')) {
        if (b.slug) throw SERVICE_TAKEN();
        if (attempt < 5) continue;
      }
      throw e;
    }
  }
}
export async function updateService(id: string, b: z.infer<typeof req.ServicePatchBody>): Promise<{ before: ServiceRow; after: ServiceRow }> {
  try {
    return await guardMediaFk(() => db.transaction(async (tx) => {
      const [before] = await tx.select().from(t.services).where(eq(t.services.id, id)).for('update');
      if (!before) throw notFound('Service');
      await assertMedia(tx, b.imageMediaId);
      if (b.slug && b.slug !== before.slug) {
        const [dup] = await tx.select({ id: t.services.id }).from(t.services).where(and(eq(t.services.slug, b.slug), ne(t.services.id, id))).limit(1);
        if (dup) throw SERVICE_TAKEN();
      }
      const set: Partial<typeof t.services.$inferInsert> = { updatedAt: new Date() };
      if (b.title !== undefined) set.title = cleanRequired('title', b.title, LIMITS.name);
      if (b.slug !== undefined) set.slug = b.slug;
      if (b.summary !== undefined) set.summary = cleanRequired('summary', b.summary, LIMITS.description);
      if (b.body !== undefined) set.body = sanitizeMarkdown(b.body, LIMITS.markdown);
      if (b.imageMediaId !== undefined) set.imageMediaId = b.imageMediaId;
      if (b.published !== undefined) set.published = b.published;
      const [after] = await tx.update(t.services).set(set).where(eq(t.services.id, id)).returning();
      return { before, after: after! };
    }));
  } catch (e) {
    if (isUnique(e, 'services_slug_key')) throw SERVICE_TAKEN();
    throw e;
  }
}
export async function deleteService(id: string): Promise<ServiceRow> {
  const [row] = await db.delete(t.services).where(eq(t.services.id, id)).returning();
  if (!row) throw notFound('Service');
  return row;
}
