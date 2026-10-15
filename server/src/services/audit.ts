import type { Request } from 'express';
import { AuditLog } from '../models/index.js';

export interface AuditEntry { action: string; entityType: string; entityId: string; summary: string; before?: unknown; after?: unknown }

/** Writes one insert-only audit row for the authenticated actor of `req`. Secrets are redacted by the model. */
export async function recordAudit(req: Request, e: AuditEntry): Promise<void> {
  const actor = req.user;
  if (!actor) throw new Error('recordAudit requires an authenticated actor');
  await AuditLog.create({
    actorId: actor._id, actorEmail: actor.email, action: e.action, entityType: e.entityType, entityId: e.entityId, summary: e.summary,
    changes: { before: e.before, after: e.after }, ip: req.ip, requestId: req.requestId,
  });
}
