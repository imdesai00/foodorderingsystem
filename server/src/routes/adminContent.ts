import type { z } from 'zod';
import type { req } from '@gl/shared';
import { CateringRequest, ContactMessage, Faq, HomeContent, ServiceOffering, Testimonial } from '../models/index.js';
import { notFound } from '../lib/ApiError.js';
import { pageOf } from '../lib/pagination.js';
import { escapeRegex } from '../lib/text.js';
import { op } from '../models/_shared.js';
import { Reply, type Handlers } from '../http/route.js';
import * as catalog from '../services/catalog.js';
import * as content from '../services/content.js';
import { homeAdminDto } from '../services/dto/index.js';
import * as inquiries from '../services/inquiries.js';
import type { CateringAttrs, ContactAttrs, FaqAttrs, ServiceAttrs, TestimonialAttrs } from '../models/types.js';

type Id = { _id: unknown };
const id = (d: Id) => String(d._id);
const oid = (v: unknown) => (v ? String(v) : null);
const snap = (d: { toObject(): object }) => d.toObject();

const testimonialDto = (t: TestimonialAttrs & Id) => ({ id: id(t), quote: t.quote, authorName: t.authorName, authorDetail: t.authorDetail ?? undefined, rating: t.rating ?? undefined, avatarMediaId: oid(t.avatarMediaId), published: t.published, sortOrder: t.sortOrder });
const faqDto = (f: FaqAttrs & Id) => ({ id: id(f), question: f.question, answer: f.answer, published: f.published, sortOrder: f.sortOrder });
const serviceDto = (s: ServiceAttrs & Id) => ({ id: id(s), slug: s.slug, title: s.title, summary: s.summary, body: s.body ?? '', imageMediaId: oid(s.imageMediaId), published: s.published, sortOrder: s.sortOrder });
const replies = (r: { _id: unknown; body: string; sentAt: Date; byUserId: unknown }[]) => r.map((x) => ({ id: String(x._id), body: x.body, sentAt: x.sentAt.toISOString(), byUserId: String(x.byUserId) }));
const cateringDto = (c: CateringAttrs & Id) => ({
  id: id(c), name: c.name, phone: c.phone, email: c.email, eventDate: c.eventDate.toISOString(), eventType: c.eventType ?? undefined, guests: c.guests, budgetCents: c.budgetCents ?? undefined,
  preferences: c.preferences ?? '', message: c.message ?? '', status: c.status, quotedAmountCents: c.quotedAmountCents ?? undefined, adminNotes: c.adminNotes ?? '', replies: replies(c.replies), createdAt: c.createdAt.toISOString(), updatedAt: c.updatedAt.toISOString(),
});
const contactDto = (c: ContactAttrs & Id) => ({ id: id(c), name: c.name, email: c.email, phone: c.phone ?? undefined, message: c.message, status: c.status, readAt: c.readAt ? c.readAt.toISOString() : undefined, replies: replies(c.replies), createdAt: c.createdAt.toISOString() });

export function registerAdminContent(h: Handlers): void {
  // ---------------- home ----------------
  h.add('admin.content.homeGet', async () => homeAdminDto(await HomeContent.findById('home')));
  h.add('admin.content.homePut', async ({ body, audit }) => {
    const before = await HomeContent.findById('home');
    const doc = await content.saveHome(body as z.infer<typeof req.HomeContentBody>);
    await audit({ action: 'content.home.update', entityType: 'HomeContent', entityId: 'home', summary: 'Updated home page content', before: before?.toObject(), after: snap(doc) });
    return homeAdminDto(doc);
  });

  // ---------------- testimonials / faqs / services ----------------
  type M = { find(): { sort(s: object): Promise<unknown[]> } };
  const list = (model: unknown) => (model as M).find().sort({ sortOrder: 1, _id: 1 });

  h.add('admin.testimonials.list', async () => ((await list(Testimonial)) as (TestimonialAttrs & Id)[]).map(testimonialDto));
  h.add('admin.testimonials.create', async ({ body, audit }) => {
    const t = await content.createTestimonial(body);
    await audit({ action: 'testimonial.create', entityType: 'Testimonial', entityId: id(t), summary: `Added testimonial by ${t.authorName}`, after: snap(t) });
    return new Reply(testimonialDto(t), 201);
  });
  h.add('admin.testimonials.reorder', async ({ body, audit }) => {
    await catalog.reorder(catalog.sortable(Testimonial), body.ids);
    await audit({ action: 'testimonial.reorder', entityType: 'Testimonial', entityId: 'bulk', summary: 'Reordered testimonials', after: { ids: body.ids } });
    return { message: 'Order saved' };
  });
  h.add('admin.testimonials.update', async ({ params, body, audit }) => {
    const { before, after } = await content.updateTestimonial(params.id, body);
    await audit({ action: 'testimonial.update', entityType: 'Testimonial', entityId: params.id, summary: `Updated testimonial by ${after.authorName}`, before, after: snap(after) });
    return testimonialDto(after);
  });
  h.add('admin.testimonials.delete', async ({ params, audit }) => {
    const t = await Testimonial.findByIdAndDelete(params.id);
    if (!t) throw notFound('Testimonial');
    await audit({ action: 'testimonial.delete', entityType: 'Testimonial', entityId: params.id, summary: `Deleted testimonial by ${t.authorName}`, before: snap(t) });
    return { message: 'Testimonial deleted' };
  });

  h.add('admin.faqs.list', async () => ((await list(Faq)) as (FaqAttrs & Id)[]).map(faqDto));
  h.add('admin.faqs.create', async ({ body, audit }) => {
    const f = await content.createFaq(body);
    await audit({ action: 'faq.create', entityType: 'Faq', entityId: id(f), summary: `Added FAQ "${f.question}"`, after: snap(f) });
    return new Reply(faqDto(f), 201);
  });
  h.add('admin.faqs.reorder', async ({ body, audit }) => {
    await catalog.reorder(catalog.sortable(Faq), body.ids);
    await audit({ action: 'faq.reorder', entityType: 'Faq', entityId: 'bulk', summary: 'Reordered FAQs', after: { ids: body.ids } });
    return { message: 'Order saved' };
  });
  h.add('admin.faqs.update', async ({ params, body, audit }) => {
    const { before, after } = await content.updateFaq(params.id, body);
    await audit({ action: 'faq.update', entityType: 'Faq', entityId: params.id, summary: `Updated FAQ "${after.question}"`, before, after: snap(after) });
    return faqDto(after);
  });
  h.add('admin.faqs.delete', async ({ params, audit }) => {
    const f = await Faq.findByIdAndDelete(params.id);
    if (!f) throw notFound('FAQ');
    await audit({ action: 'faq.delete', entityType: 'Faq', entityId: params.id, summary: `Deleted FAQ "${f.question}"`, before: snap(f) });
    return { message: 'FAQ deleted' };
  });

  h.add('admin.services.list', async () => ((await list(ServiceOffering)) as (ServiceAttrs & Id)[]).map(serviceDto));
  h.add('admin.services.create', async ({ body, audit }) => {
    const s = await content.createService(body);
    await audit({ action: 'service.create', entityType: 'ServiceOffering', entityId: id(s), summary: `Added service "${s.title}"`, after: snap(s) });
    return new Reply(serviceDto(s), 201);
  });
  h.add('admin.services.reorder', async ({ body, audit }) => {
    await catalog.reorder(catalog.sortable(ServiceOffering), body.ids);
    await audit({ action: 'service.reorder', entityType: 'ServiceOffering', entityId: 'bulk', summary: 'Reordered services', after: { ids: body.ids } });
    return { message: 'Order saved' };
  });
  h.add('admin.services.update', async ({ params, body, audit }) => {
    const { before, after } = await content.updateService(params.id, body);
    await audit({ action: 'service.update', entityType: 'ServiceOffering', entityId: params.id, summary: `Updated service "${after.title}"`, before, after: snap(after) });
    return serviceDto(after);
  });
  h.add('admin.services.delete', async ({ params, audit }) => {
    const s = await ServiceOffering.findByIdAndDelete(params.id);
    if (!s) throw notFound('Service');
    await audit({ action: 'service.delete', entityType: 'ServiceOffering', entityId: params.id, summary: `Deleted service "${s.title}"`, before: snap(s) });
    return { message: 'Service deleted' };
  });

}
