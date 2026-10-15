import { describe, expect, it } from 'vitest';
import { activeGuard, roleGuard } from './guards';

const admin = { id: 'a1', role: 'admin', isActive: true } as const;
describe('user guards', () => {
  it('blocks changing your own role and deactivating yourself', () => {
    expect(roleGuard({ target: admin, currentUserId: 'a1', activeAdmins: 3 })).toMatchObject({ disabled: true, reason: expect.stringMatching(/own role/) });
    expect(activeGuard({ target: admin, currentUserId: 'a1', activeAdmins: 3 })).toMatchObject({ disabled: true, reason: expect.stringMatching(/own account/) });
  });
  it('blocks demoting or deactivating the last active admin', () => {
    expect(roleGuard({ target: admin, currentUserId: 'other', activeAdmins: 1 }).disabled).toBe(true);
    expect(activeGuard({ target: admin, currentUserId: 'other', activeAdmins: 1 }).reason).toMatch(/only active admin/);
  });
  it('allows changes when other admins exist or the count is unknown', () => {
    expect(roleGuard({ target: admin, currentUserId: 'other', activeAdmins: 2 }).disabled).toBe(false);
    expect(roleGuard({ target: admin, currentUserId: 'other', activeAdmins: undefined }).disabled).toBe(false);
  });
  it('never blocks staff or reactivation', () => {
    expect(roleGuard({ target: { id: 's', role: 'staff', isActive: true }, currentUserId: 'a1', activeAdmins: 1 }).disabled).toBe(false);
    expect(activeGuard({ target: { id: 'a1', role: 'admin', isActive: false }, currentUserId: 'a1', activeAdmins: 0 }).disabled).toBe(false);
  });
});
