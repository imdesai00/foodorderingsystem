import type { z } from 'zod';
import type { req } from '@gl/shared';
import { Reply, type Handlers } from '../http/route.js';
import * as catalog from '../services/catalog.js';
import * as content from '../services/content.js';
import { faqAdminDto, homeAdminDto, serviceAdminDto, testimonialAdminDto } from '../services/dto/index.js';

const { plain } = catalog;

export function registerAdminContent(h: Handlers): void {
  // ---------------- home ----------------
  h.add('admin.content.homeGet', async () => homeAdminDto(await content.getHome()));
  h.add('admin.content.homePut', async ({ body, audit }) => {
    const { before, after } = await content.saveHome(body as z.infer<typeof req.HomeContentBody>);
    await audit({ action: 'content.home.update', entityType: 'HomeContent', entityId: 'home', summary: 'Updated home page content', before: before ? homeAdminDto(before) : undefined, after: homeAdminDto(after) });
    return homeAdminDto(after);
  });

  // ---------------- testimonials ----------------
  h.add('admin.testimonials.list', async () => (await content.listTestimonials()).map(testimonialAdminDto));
  h.add('admin.testimonials.create', async ({ body, audit }) => {
    const x = await content.createTestimonial(body);
    await audit({ action: 'testimonial.create', entityType: 'Testimonial', entityId: x.id, summary: `Added testimonial by ${x.authorName}`, after: plain(x) });
    return new Reply(testimonialAdminDto(x), 201);
  });
  h.add('admin.testimonials.reorder', async ({ body, audit }) => {
    await catalog.reorder('testimonials', body.ids);
    await audit({ action: 'testimonial.reorder', entityType: 'Testimonial', entityId: 'bulk', summary: 'Reordered testimonials', after: { ids: body.ids } });
    return { message: 'Order saved' };
  });
  h.add('admin.testimonials.update', async ({ params, body, audit }) => {
    const { before, after } = await content.updateTestimonial(params.id, body);
    await audit({ action: 'testimonial.update', entityType: 'Testimonial', entityId: params.id, summary: `Updated testimonial by ${after.authorName}`, before: plain(before), after: plain(after) });
    return testimonialAdminDto(after);
  });
  h.add('admin.testimonials.delete', async ({ params, audit }) => {
    const x = await content.deleteTestimonial(params.id);
    await audit({ action: 'testimonial.delete', entityType: 'Testimonial', entityId: params.id, summary: `Deleted testimonial by ${x.authorName}`, before: plain(x) });
    return { message: 'Testimonial deleted' };
  });

  // ---------------- FAQs ----------------
  h.add('admin.faqs.list', async () => (await content.listFaqs()).map(faqAdminDto));
  h.add('admin.faqs.create', async ({ body, audit }) => {
    const x = await content.createFaq(body);
    await audit({ action: 'faq.create', entityType: 'Faq', entityId: x.id, summary: `Added FAQ "${x.question}"`, after: plain(x) });
    return new Reply(faqAdminDto(x), 201);
  });
  h.add('admin.faqs.reorder', async ({ body, audit }) => {
    await catalog.reorder('faqs', body.ids);
    await audit({ action: 'faq.reorder', entityType: 'Faq', entityId: 'bulk', summary: 'Reordered FAQs', after: { ids: body.ids } });
    return { message: 'Order saved' };
  });
  h.add('admin.faqs.update', async ({ params, body, audit }) => {
    const { before, after } = await content.updateFaq(params.id, body);
    await audit({ action: 'faq.update', entityType: 'Faq', entityId: params.id, summary: `Updated FAQ "${after.question}"`, before: plain(before), after: plain(after) });
    return faqAdminDto(after);
  });
  h.add('admin.faqs.delete', async ({ params, audit }) => {
    const x = await content.deleteFaq(params.id);
    await audit({ action: 'faq.delete', entityType: 'Faq', entityId: params.id, summary: `Deleted FAQ "${x.question}"`, before: plain(x) });
    return { message: 'FAQ deleted' };
  });

  // ---------------- services ----------------
  h.add('admin.services.list', async () => (await content.listServices()).map(serviceAdminDto));
  h.add('admin.services.create', async ({ body, audit }) => {
    const x = await content.createService(body);
    await audit({ action: 'service.create', entityType: 'ServiceOffering', entityId: x.id, summary: `Added service "${x.title}"`, after: plain(x) });
    return new Reply(serviceAdminDto(x), 201);
  });
  h.add('admin.services.reorder', async ({ body, audit }) => {
    await catalog.reorder('services', body.ids);
    await audit({ action: 'service.reorder', entityType: 'ServiceOffering', entityId: 'bulk', summary: 'Reordered services', after: { ids: body.ids } });
    return { message: 'Order saved' };
  });
  h.add('admin.services.update', async ({ params, body, audit }) => {
    const { before, after } = await content.updateService(params.id, body);
    await audit({ action: 'service.update', entityType: 'ServiceOffering', entityId: params.id, summary: `Updated service "${after.title}"`, before: plain(before), after: plain(after) });
    return serviceAdminDto(after);
  });
  h.add('admin.services.delete', async ({ params, audit }) => {
    const x = await content.deleteService(params.id);
    await audit({ action: 'service.delete', entityType: 'ServiceOffering', entityId: params.id, summary: `Deleted service "${x.title}"`, before: plain(x) });
    return { message: 'Service deleted' };
  });
}
