import type { z } from 'zod';
import type { req } from '@gl/shared';
import { Reply, type Handlers } from '../http/route.js';
import * as inquiries from '../services/inquiries.js';

// Catering requests and the contact inbox. (Split out of adminContent.ts for the PostgreSQL port.)
export function registerAdminInquiries(h: Handlers): void {
  // ---------------- catering ----------------
  h.add('admin.catering.list', async ({ query }) => inquiries.listCatering(query as z.infer<typeof req.InquiryListQuery>));
  h.add('admin.catering.get', async ({ params }) => inquiries.cateringDto(await inquiries.getCatering(params.id)));
  h.add('admin.catering.update', async ({ params, body, audit }) => {
    const { before, after } = await inquiries.updateCatering(params.id, body as z.infer<typeof req.CateringPatchBody>);
    await audit({
      action: 'catering.update', entityType: 'CateringRequest', entityId: params.id, summary: `Updated catering request from ${after.name}`,
      before: { status: before.status, quotedAmountCents: before.quotedAmountCents, adminNotes: before.adminNotes },
      after: { status: after.status, quotedAmountCents: after.quotedAmountCents, adminNotes: after.adminNotes },
    });
    return inquiries.cateringDto(after);
  });
  h.add('admin.catering.reply', async ({ ctx, user, params, body, audit }) => {
    const c = await inquiries.replyTo(ctx, 'catering', params.id, body.body, body.subject, user!);
    await audit({ action: 'catering.reply', entityType: 'CateringRequest', entityId: params.id, summary: `Replied to ${c.email}`, after: { body: body.body } });
    return new Reply(inquiries.cateringDto(c), 201);
  });

  // ---------------- inbox ----------------
  h.add('admin.contact.list', async ({ query }) => inquiries.listContact(query as z.infer<typeof req.InquiryListQuery>));
  h.add('admin.contact.get', async ({ ctx, params }) => inquiries.contactDto(await inquiries.openContact(ctx, params.id)));
  h.add('admin.contact.update', async ({ ctx, params, body, audit }) => {
    const { before, after } = await inquiries.updateContact(ctx, params.id, body.status);
    await audit({ action: 'contact.update', entityType: 'ContactMessage', entityId: params.id, summary: `Marked message from ${after.name} ${after.status}`, before: { status: before.status }, after: { status: after.status } });
    return inquiries.contactDto(after);
  });
  h.add('admin.contact.reply', async ({ ctx, user, params, body, audit }) => {
    const c = await inquiries.replyTo(ctx, 'contact', params.id, body.body, body.subject, user!);
    await audit({ action: 'contact.reply', entityType: 'ContactMessage', entityId: params.id, summary: `Replied to ${c.email}`, after: { body: body.body } });
    return new Reply(inquiries.contactDto(c), 201);
  });
}
