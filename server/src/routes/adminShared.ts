import type { auditLogs } from '../db/schema.js';
import { adminSettingsDto, adminUserDto, orderAdminDto } from '../services/dto/index.js';

export { adminSettingsDto, adminUserDto, orderAdminDto };

// A deleted actor leaves actor_id null (the email snapshot stays); the response schema still wants a uuid.
const NO_ACTOR = '00000000-0000-0000-0000-000000000000';

export const auditDtoOf = (a: typeof auditLogs.$inferSelect) => ({
  id: a.id, actorId: a.actorId ?? NO_ACTOR, actorEmail: a.actorEmail, action: a.action, entityType: a.entityType, entityId: a.entityId, summary: a.summary,
  changes: { before: a.changesBefore ?? undefined, after: a.changesAfter ?? undefined }, ip: a.ip ?? undefined, requestId: a.requestId ?? undefined, createdAt: a.createdAt.toISOString(),
});
