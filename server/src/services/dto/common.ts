import type { z } from 'zod';

// Shared helpers for the DTO mappers. DTOs are the API response shapes defined in @gl/shared; mappers turn database rows
// (and the child rows they need) into those shapes. They never expose password hashes or token hashes.
export type D<T extends z.ZodType> = z.infer<T>;
export const id = (v: unknown): string => String(v);
export const iso = (d: Date | undefined | null): string => (d ?? new Date(0)).toISOString();
export const opt = <T>(v: T | null | undefined): T | undefined => (v === null || v === undefined ? undefined : v);
