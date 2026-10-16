import { adminSettingsDto, adminUserDto, orderAdminDto } from '../services/dto/index.js';
import type { AuditAttrs } from '../models/types.js';

export { adminSettingsDto, adminUserDto, orderAdminDto };

export const auditDtoOf = (a: AuditAttrs & { _id: unknown }) => ({
  id: String(a._id), actorId: String(a.actorId), actorEmail: a.actorEmail, action: a.action, entityType: a.entityType, entityId: a.entityId, summary: a.summary ?? '',
  changes: { before: a.changes?.before ?? undefined, after: a.changes?.after ?? undefined }, ip: a.ip ?? undefined, requestId: a.requestId ?? undefined, createdAt: a.createdAt.toISOString(),
});
