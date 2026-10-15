import { hasRole, type Role } from '@gl/shared';

export const isStaff = (role: Role | undefined): boolean => !!role && hasRole(role, 'staff');
export const isAdmin = (role: Role | undefined): boolean => !!role && hasRole(role, 'admin');
