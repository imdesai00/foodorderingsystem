import type { z } from 'zod';
import type { req } from '@gl/shared';
import { CateringRequest, ContactMessage } from '../models/index.js';
import type { UserDoc } from '../models/index.js';
import { notFound } from '../lib/ApiError.js';
import type { AppContext } from '../context.js';
import { inquiryNoticeMail, replyMail } from './emails.js';
import { sendQuietly } from './mail.js';
import { getSettingsOrNull } from './settings.js';

async function notifyOwner(ctx: AppContext, kind: string, from: string, body: string) {
  const s = await getSettingsOrNull();
  if (s?.email) sendQuietly(ctx.mailer, inquiryNoticeMail(s.email, s, kind, from, body));
}

export async function submitCatering(ctx: AppContext, b: z.infer<typeof req.CateringBody>) {
  const doc = await CateringRequest.create({
    name: b.name, phone: b.phone, email: b.email, eventDate: new Date(`${b.eventDate}T00:00:00.000Z`), eventType: b.eventType, guests: b.guests,
    budgetCents: b.budgetCents, preferences: b.preferences ?? '', message: b.message,
  });
  await notifyOwner(ctx, 'catering request', b.name, `${b.name} (${b.email}, ${b.phone}) asks about ${b.guests} guests on ${b.eventDate}.\n\n${b.message}`);
  return doc;
}

export async function submitContact(ctx: AppContext, b: z.infer<typeof req.ContactBody>) {
  const doc = await ContactMessage.create({ name: b.name, email: b.email, phone: b.phone, message: b.message });
  await notifyOwner(ctx, 'message', b.name, `${b.name} (${b.email}):\n\n${b.message}`);
  return doc;
}

/** Emails the customer, stores the reply, and advances the status. `kind` selects the collection. */
export async function replyTo(ctx: AppContext, kind: 'catering' | 'contact', id: string, body: string, subject: string | undefined, by: UserDoc) {
  const doc = kind === 'catering' ? await CateringRequest.findById(id) : await ContactMessage.findById(id);
  if (!doc) throw notFound(kind === 'catering' ? 'Catering request' : 'Message');
  const s = await getSettingsOrNull();
  const to = doc.email;
  await ctx.mailer.send(replyMail(to, { businessName: s?.businessName ?? 'Gathered Ladle' }, subject ?? 'Re: your enquiry', body));
  doc.replies.push({ body, sentAt: ctx.now(), byUserId: by._id } as never);
  if (kind === 'contact') doc.status = 'replied';
  else if (doc.status === 'new') doc.status = 'contacted';
  await doc.save();
  return doc;
}
