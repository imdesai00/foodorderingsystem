import { dto } from '@gl/shared';
import type { userAddresses } from '../../db/schema.js';
import type { AuthUser } from '../../db/types.js';
import { type D, iso, opt } from './common.js';

export type AddressRow = typeof userAddresses.$inferSelect;

export const addressDto = (a: AddressRow): D<typeof dto.AddressDto> => ({
  id: a.id, label: a.label, line1: a.line1, line2: opt(a.line2), city: a.city, postalCode: a.postalCode, notes: opt(a.notes),
});
export const userDto = (u: AuthUser, addresses: AddressRow[] = []): D<typeof dto.UserDto> => ({
  id: u.id, email: u.email, name: u.name, phone: opt(u.phone), role: u.role, emailVerified: u.emailVerified, isVip: u.isVip,
  savedAddresses: addresses.map(addressDto), createdAt: iso(u.createdAt),
});
export const adminUserDto = (u: AuthUser, addresses: AddressRow[] = []): D<typeof dto.AdminUserDto> => ({
  ...userDto(u, addresses), isActive: u.isActive, lastLoginAt: u.lastLoginAt ? iso(u.lastLoginAt) : null,
});
