import type { z } from 'zod';
import type { req } from '@gl/shared';
import { pageOf } from '../lib/pagination.js';
import { Reply, type Handlers } from '../http/route.js';
import { adminSettingsDto, adminUserDto, auditDtoOf } from './adminShared.js';
import { listAddresses } from '../services/auth.js';
import * as people from '../services/people.js';
import * as settingsAdmin from '../services/settingsAdmin.js';
import { requireSettings } from '../services/settings.js';

// Identity-side admin routes: users, settings, audit log, onboarding checklist. (Split out of adminOps.ts for the PostgreSQL port.)
export function registerAdminPeople(h: Handlers): void {
  // ---------------- onboarding ----------------
  h.add('admin.onboarding', async () => settingsAdmin.onboarding());

  // ---------------- users ----------------
  h.add('admin.users.list', async ({ query }) => {
    const p = await people.listUsers(query as z.infer<typeof req.UsersQuery>);
    return pageOf(p.items.map((i) => adminUserDto(i.user, i.addresses)), p.total, p.page, p.limit);
  });
  h.add('admin.users.create', async ({ ctx, body, audit }) => {
    const u = await people.createStaff(ctx, body as z.infer<typeof req.CreateStaffBody>);
    await audit({ action: 'user.create', entityType: 'User', entityId: u.id, summary: `Invited ${u.role} ${u.email}`, after: { email: u.email, role: u.role } });
    return new Reply(adminUserDto(u), 201);
  });
  h.add('admin.users.update', async ({ user, params, body, audit }) => {
    const { before, after } = await people.updateUser(user!, params.id, body as z.infer<typeof req.UserPatchBody>);
    await audit({
      action: 'user.update', entityType: 'User', entityId: params.id, summary: `Updated ${after.email}`,
      before: { role: before.role, isActive: before.isActive, isVip: before.isVip }, after: { role: after.role, isActive: after.isActive, isVip: after.isVip },
    });
    return adminUserDto(after, await listAddresses(after.id));
  });

  // ---------------- settings / audit ----------------
  h.add('admin.settings.get', async () => adminSettingsDto(await requireSettings()));
  h.add('admin.settings.patch', async ({ body, audit }) => {
    const { before, after } = await settingsAdmin.patchSettings(body as z.infer<typeof req.SettingsPatchBody>);
    const keys = Object.keys(body);
    await audit({ action: 'settings.update', entityType: 'Settings', entityId: 'settings', summary: `Updated settings: ${keys.join(', ')}`, before: pick(before, keys), after: pick(after, keys) });
    return adminSettingsDto(after);
  });
  h.add('admin.audit', async ({ query }) => {
    const s = await requireSettings();
    const p = await settingsAdmin.listAudit(query as z.infer<typeof req.AuditQuery>, s.timezone);
    return pageOf(p.items.map(auditDtoOf), p.total, p.page, p.limit);
  });
}

const pick = (o: object, keys: string[]) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, (o as Record<string, unknown>)[k]]));
