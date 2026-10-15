import type { Dto } from '@/lib/types';

export type AdminUser = Dto<'AdminUserDto'>;
export interface Guard { disabled: boolean; reason?: string }
export interface GuardInput {
  target: Pick<AdminUser, 'id' | 'role' | 'isActive'>;
  currentUserId: string | undefined;
  /** Number of active admins in the whole system (not just the visible page); undefined while unknown. */
  activeAdmins: number | undefined;
}

const SELF_ROLE = 'You cannot change your own role.';
const SELF_ACTIVE = 'You cannot deactivate your own account.';
const LAST_ADMIN = 'This is the only active admin. Make someone else an admin first.';

const isLastAdmin = ({ target, activeAdmins }: GuardInput): boolean => target.role === 'admin' && target.isActive && activeAdmins !== undefined && activeAdmins <= 1;

/** Mirrors the server: no self role change, and the last active admin cannot be demoted. The server still has the final say. */
export function roleGuard(i: GuardInput): Guard {
  if (i.target.id === i.currentUserId) return { disabled: true, reason: SELF_ROLE };
  if (isLastAdmin(i)) return { disabled: true, reason: LAST_ADMIN };
  return { disabled: false };
}

/** Deactivating is guarded like a role change; reactivating is always allowed. */
export function activeGuard(i: GuardInput): Guard {
  if (!i.target.isActive) return { disabled: false };
  if (i.target.id === i.currentUserId) return { disabled: true, reason: SELF_ACTIVE };
  if (isLastAdmin(i)) return { disabled: true, reason: LAST_ADMIN };
  return { disabled: false };
}

export const ROLE_LABEL = { customer: 'Customer', staff: 'Staff', admin: 'Admin' } as const;
export const ROLE_OPTIONS = (['staff', 'admin', 'customer'] as const).map((r) => ({ value: r, label: ROLE_LABEL[r] }));
