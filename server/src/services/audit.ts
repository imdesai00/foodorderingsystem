import type { Request } from 'express';
import { db } from '../db/client.js';
import { auditLogs } from '../db/schema.js';
import { redactSecrets } from '../lib/redact.js';

export interface AuditEntry { action: string; entityType: string; entityId: string; summary: string; before?: unknown; after?: unknown }

/** Writes one insert-only audit row for the authenticated actor of `req`. Secrets are redacted before they reach the database. */
export async function recordAudit(req: Request, e: AuditEntry): Promise<void> {
  const actor = req.user;
  if (!actor) throw new Error('recordAudit requires an authenticated actor');
  await db.insert(auditLogs).values({
    actorId: actor.id, actorEmail: actor.email, action: e.action, entityType: e.entityType, entityId: e.entityId.slice(0, 80), summary: e.summary.slice(0, 500),
    changesBefore: e.before === undefined ? null : redactSecrets(e.before), changesAfter: e.after === undefined ? null : redactSecrets(e.after),
    ip: req.ip, requestId: req.requestId,
  });
}
