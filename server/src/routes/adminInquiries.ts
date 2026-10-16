import type { z } from 'zod';
import type { req } from '@gl/shared';
import { notFound } from '../lib/ApiError.js';
import { pageOf } from '../lib/pagination.js';
import { Reply, type Handlers } from '../http/route.js';
import * as inquiries from '../services/inquiries.js';

// Catering requests and the contact inbox. (Split out of adminContent.ts for the PostgreSQL port.)
export function registerAdminInquiries(h: Handlers): void {
  // ---------------- catering ----------------
  const inquiryFilter = (q: { status?: string; q?: string }, fields: string[]) => {
    const f: Record<string, unknown> = {};
    if (q.status) f.status = q.status;
    if (q.q) { const rx = op({ $regex: escapeRegex(q.q), $options: 'i' }); f.$or = fields.map((k) => ({ [k]: rx })); }
    return f;
  };
  h.add('admin.catering.list', async ({ query }) => {
    const f = inquiryFilter(query, ['name', 'email', 'phone', 'message']);
    const [docs, total] = await Promise.all([CateringRequest.find(f).sort({ createdAt: -1 }).skip((query.page - 1) * query.limit).limit(query.limit), CateringRequest.countDocuments(f)]);
    return pageOf(docs.map(cateringDto), total, query.page, query.limit);
  });
  h.add('admin.catering.get', async ({ params }) => {
    const c = await CateringRequest.findById(params.id);
    if (!c) throw notFound('Catering request');
    return cateringDto(c);
  });
  h.add('admin.catering.update', async ({ params, body, audit }) => {
    const c = await CateringRequest.findById(params.id);
    if (!c) throw notFound('Catering request');
    const before = { status: c.status, quotedAmountCents: c.quotedAmountCents, adminNotes: c.adminNotes };
    const b = body as z.infer<typeof req.CateringPatchBody>;
    if (b.status !== undefined) c.status = b.status;
    if (b.adminNotes !== undefined) c.adminNotes = b.adminNotes;
    if (b.quotedAmountCents !== undefined) c.quotedAmountCents = (b.quotedAmountCents ?? undefined) as never;
    await c.save();
    await audit({ action: 'catering.update', entityType: 'CateringRequest', entityId: params.id, summary: `Updated catering request from ${c.name}`, before, after: { status: c.status, quotedAmountCents: c.quotedAmountCents, adminNotes: c.adminNotes } });
    return cateringDto(c);
  });
  h.add('admin.catering.reply', async ({ ctx, user, params, body, audit }) => {
    const c = await inquiries.replyTo(ctx, 'catering', params.id, body.body, body.subject, user!);
    await audit({ action: 'catering.reply', entityType: 'CateringRequest', entityId: params.id, summary: `Replied to ${c.email}`, after: { body: body.body } });
    return new Reply(cateringDto(c as never), 201);
  });

  // ---------------- inbox ----------------
  h.add('admin.contact.list', async ({ query }) => {
    const f = inquiryFilter(query, ['name', 'email', 'message']);
    const [docs, total] = await Promise.all([ContactMessage.find(f).sort({ createdAt: -1 }).skip((query.page - 1) * query.limit).limit(query.limit), ContactMessage.countDocuments(f)]);
    return pageOf(docs.map(contactDto), total, query.page, query.limit);
  });
  h.add('admin.contact.get', async ({ ctx, params }) => {
    const c = await ContactMessage.findById(params.id);
    if (!c) throw notFound('Message');
    if (c.status === 'new') { c.status = 'read'; c.readAt = ctx.now(); await c.save(); }
    return contactDto(c);
  });
  h.add('admin.contact.update', async ({ ctx, params, body, audit }) => {
    const c = await ContactMessage.findById(params.id);
    if (!c) throw notFound('Message');
    const before = c.status;
    c.status = body.status;
    if (body.status !== 'new' && !c.readAt) c.readAt = ctx.now();
    await c.save();
    await audit({ action: 'contact.update', entityType: 'ContactMessage', entityId: params.id, summary: `Marked message from ${c.name} ${c.status}`, before: { status: before }, after: { status: c.status } });
    return contactDto(c);
  });
  h.add('admin.contact.reply', async ({ ctx, user, params, body, audit }) => {
    const c = await inquiries.replyTo(ctx, 'contact', params.id, body.body, body.subject, user!);
    await audit({ action: 'contact.reply', entityType: 'ContactMessage', entityId: params.id, summary: `Replied to ${c.email}`, after: { body: body.body } });
    return new Reply(contactDto(c as never), 201);
  });
}
