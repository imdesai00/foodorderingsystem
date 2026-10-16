// PORT: rewrite this file for PostgreSQL (see docs/DATABASE.md). Old Mongoose version below.
import { dto } from '@gl/shared';
import { type D, id, iso, opt } from './common.js';
// ---------------- users ----------------
export const addressDto = (a: UserAttrs['savedAddresses'][number]): D<typeof dto.AddressDto> => ({
  id: id(a._id), label: a.label, line1: a.line1, line2: opt(a.line2), city: a.city, postalCode: a.postalCode, notes: opt(a.notes),
});
export const userDto = (u: Doc<UserAttrs>): D<typeof dto.UserDto> => ({
  id: id(u._id), email: u.email, name: u.name, phone: opt(u.phone), role: u.role, emailVerified: u.emailVerified, isVip: u.isVip,
  savedAddresses: u.savedAddresses.map(addressDto), createdAt: iso(u.createdAt),
});
export const adminUserDto = (u: Doc<UserAttrs>): D<typeof dto.AdminUserDto> => ({ ...userDto(u), isActive: u.isActive, lastLoginAt: u.lastLoginAt ? iso(u.lastLoginAt) : null });

