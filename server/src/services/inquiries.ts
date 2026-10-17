import { and, asc, desc, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import { LIMITS, type CateringStatus, type ContactStatus, type req } from '@gl/shared';
import { db } from '../db/client.js';
import { containsLike } from '../db/search.js';
import { cateringReplies, cateringRequests, contactMessages, contactReplies } from '../db/schema.js';
import { notFound } from '../lib/ApiError.js';
import { pageOf } from '../lib/pagination.js';
import { sanitizeText } from '../lib/sanitize.js';
import type { AppContext } from '../context.js';
import { inquiryNoticeMail, replyMail } from './emails.js';
import { sendQuietly } from './mail.js';
import { getSettings } from './settings.js';

type CateringRow = typeof cateringRequests.$inferSelect;
type ContactRow = typeof contactMessages.$inferSelect;
type ReplyRow = typeof cateringReplies.$inferSelect | typeof contactReplies.$inferSelect;
export type CateringFull = CateringRow & { replies: (typeof cateringReplies.$inferSelect)[] };
export type ContactFull = ContactRow & { replies: (typeof contactReplies.$inferSelect)[] };

// A reply written by a since-deleted user keeps its text; the API still needs an id, so it gets the nil UUID.
const NIL_UUID = '00000000-0000-0000-0000-000000000000';
const repliesDto = (r: ReplyRow[]) => r.map((x) => ({ id: x.id, body: x.body, sentAt: x.sentAt.toISOString(), byUserId: x.byUserId ?? NIL_UUID }));

export const cateringDto = (c: CateringFull) => ({
  id: c.id, name: c.name, phone: c.phone, email: c.email, eventDate: `${c.eventDate}T00:00:00.000Z`, eventType: c.eventType ?? undefined, guests: c.guests, budgetCents: c.budgetCents ?? undefined,
  preferences: c.preferences, message: c.message, status: c.status, quotedAmountCents: c.quotedAmountCents ?? undefined, adminNotes: c.adminNotes, replies: repliesDto(c.replies),
  createdAt: c.createdAt.toISOString(), updatedAt: c.updatedAt.toISOString(),
});
export const contactDto = (c: ContactFull) => ({
  id: c.id, name: c.name, email: c.email, phone: c.phone ?? undefined, message: c.message, status: c.status, readAt: c.readAt ? c.readAt.toISOString() : undefined,
  replies: repliesDto(c.replies), createdAt: c.createdAt.toISOString(),
});

async function notifyOwner(ctx: AppContext, kind: string, from: string, body: string) {
  const s = await getSettings();
  if (s?.email) sendQuietly(ctx.mailer, inquiryNoticeMail(s.email, s, kind, from, body));
}

export async function submitCatering(ctx: AppContext, b: z.infer<typeof req.CateringBody>) {
  const [row] = await db.insert(cateringRequests).values({
    name: sanitizeText(b.name, LIMITS.name), phone: b.phone.trim(), email: b.email.trim().toLowerCase(), eventDate: b.eventDate,
    eventType: b.eventType ? sanitizeText(b.eventType, LIMITS.name) || null : null, guests: b.guests, budgetCents: b.budgetCents ?? null,
    preferences: sanitizeText(b.preferences ?? ''), message: sanitizeText(b.message),
  }).returning();
  await notifyOwner(ctx, 'catering request', b.name, `${b.name} (${b.email}, ${b.phone}) asks about ${b.guests} guests on ${b.eventDate}.\n\n${b.message}`);
  return row!;
}

export async function submitContact(ctx: AppContext, b: z.infer<typeof req.ContactBody>) {
  const [row] = await db.insert(contactMessages).values({
    name: sanitizeText(b.name, LIMITS.name), email: b.email.trim().toLowerCase(), phone: b.phone?.trim() || null, message: sanitizeText(b.message),
  }).returning();
  await notifyOwner(ctx, 'message', b.name, `${b.name} (${b.email}):\n\n${b.message}`);
  return row!;
}

// ---------------- admin reads ----------------
const searchOr = (q: string | undefined, fields: SQL[]) => (q ? or(...fields.map((f) => containsLike(sql`lower(${f})`, q))) : undefined);

export async function listCatering(q: { status?: string; q?: string; page: number; limit: number }) {
  const where = and(q.status ? eq(cateringRequests.status, q.status as CateringStatus) : undefined, searchOr(q.q, [sql`${cateringRequests.name}`, sql`${cateringRequests.email}`, sql`${cateringRequests.phone}`, sql`${cateringRequests.message}`]));
  const [rows, [total]] = await Promise.all([
    db.select().from(cateringRequests).where(where).orderBy(desc(cateringRequests.createdAt), desc(cateringRequests.id)).limit(q.limit).offset((q.page - 1) * q.limit),
    db.select({ n: sql<number>`count(*)::int` }).from(cateringRequests).where(where),
  ]);
  const replies = rows.length ? await db.select().from(cateringReplies).where(inArray(cateringReplies.requestId, rows.map((r) => r.id))).orderBy(asc(cateringReplies.sentAt), asc(cateringReplies.id)) : [];
  return pageOf(rows.map((r) => cateringDto({ ...r, replies: replies.filter((x) => x.requestId === r.id) })), total!.n, q.page, q.limit);
}

export async function getCatering(id: string): Promise<CateringFull> {
  const [row] = await db.select().from(cateringRequests).where(eq(cateringRequests.id, id));
  if (!row) throw notFound('Catering request');
  const replies = await db.select().from(cateringReplies).where(eq(cateringReplies.requestId, id)).orderBy(asc(cateringReplies.sentAt), asc(cateringReplies.id));
  return { ...row, replies };
}

export async function listContact(q: { status?: string; q?: string; page: number; limit: number }) {
  const where = and(q.status ? eq(contactMessages.status, q.status as ContactStatus) : undefined, searchOr(q.q, [sql`${contactMessages.name}`, sql`${contactMessages.email}`, sql`${contactMessages.message}`]));
  const [rows, [total]] = await Promise.all([
    db.select().from(contactMessages).where(where).orderBy(desc(contactMessages.createdAt), desc(contactMessages.id)).limit(q.limit).offset((q.page - 1) * q.limit),
    db.select({ n: sql<number>`count(*)::int` }).from(contactMessages).where(where),
  ]);
  const replies = rows.length ? await db.select().from(contactReplies).where(inArray(contactReplies.messageId, rows.map((r) => r.id))).orderBy(asc(contactReplies.sentAt), asc(contactReplies.id)) : [];
  return pageOf(rows.map((r) => contactDto({ ...r, replies: replies.filter((x) => x.messageId === r.id) })), total!.n, q.page, q.limit);
}

export async function getContact(id: string): Promise<ContactFull> {
  const [row] = await db.select().from(contactMessages).where(eq(contactMessages.id, id));
  if (!row) throw notFound('Message');
  const replies = await db.select().from(contactReplies).where(eq(contactReplies.messageId, id)).orderBy(asc(contactReplies.sentAt), asc(contactReplies.id));
  return { ...row, replies };
}

// ---------------- admin writes ----------------
export async function updateCatering(id: string, b: z.infer<typeof req.CateringPatchBody>): Promise<{ before: CateringFull; after: CateringFull }> {
  const before = await getCatering(id);
  await db.update(cateringRequests).set({
    ...(b.status !== undefined ? { status: b.status } : {}),
    ...(b.adminNotes !== undefined ? { adminNotes: sanitizeText(b.adminNotes) } : {}),
    ...(b.quotedAmountCents !== undefined ? { quotedAmountCents: b.quotedAmountCents } : {}),
  }).where(eq(cateringRequests.id, id));
  return { before, after: await getCatering(id) };
}

/** Opening a new message marks it read (status new -> read), once. */
export async function openContact(ctx: AppContext, id: string): Promise<ContactFull> {
  await db.update(contactMessages).set({ status: 'read', readAt: ctx.now() }).where(and(eq(contactMessages.id, id), eq(contactMessages.status, 'new')));
  return getContact(id);
}

export async function updateContact(ctx: AppContext, id: string, status: ContactStatus): Promise<{ before: ContactFull; after: ContactFull }> {
  const before = await getContact(id);
  await db.update(contactMessages).set({ status, ...(status !== 'new' ? { readAt: before.readAt ?? ctx.now() } : {}) }).where(eq(contactMessages.id, id));
  return { before, after: await getContact(id) };
}

/** Emails the customer, stores the reply, and advances the status. `kind` selects the table. The mail goes first: a failed send stores nothing. */
export async function replyTo(ctx: AppContext, kind: 'catering', id: string, body: string, subject: string | undefined, by: { id: string }): Promise<CateringFull>;
export async function replyTo(ctx: AppContext, kind: 'contact', id: string, body: string, subject: string | undefined, by: { id: string }): Promise<ContactFull>;
export async function replyTo(ctx: AppContext, kind: 'catering' | 'contact', id: string, body: string, subject: string | undefined, by: { id: string }): Promise<CateringFull | ContactFull> {
  const doc = kind === 'catering' ? await getCatering(id) : await getContact(id);
  const s = await getSettings();
  const text = sanitizeText(body);
  await ctx.mailer.send(replyMail(doc.email, { businessName: s?.businessName ?? 'Gathered Ladle' }, subject ?? 'Re: your enquiry', body));
  await db.transaction(async (tx) => {
    if (kind === 'catering') {
      await tx.insert(cateringReplies).values({ requestId: id, body: text, byUserId: by.id });
      await tx.update(cateringRequests).set({ status: 'contacted' }).where(and(eq(cateringRequests.id, id), eq(cateringRequests.status, 'new')));
    } else {
      await tx.insert(contactReplies).values({ messageId: id, body: text, byUserId: by.id });
      await tx.update(contactMessages).set({ status: 'replied' }).where(eq(contactMessages.id, id));
    }
  });
  return kind === 'catering' ? getCatering(id) : getContact(id);
}
