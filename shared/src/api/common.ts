import { z } from 'zod';
import { LIMITS, PATTERNS } from '../limits.js';
import { isValidDateString } from '../time.js';
import { named } from './registry.js';

export const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id').meta({ description: 'MongoDB ObjectId (24 hex chars)' });
export const emailSchema = z.string().trim().toLowerCase().max(LIMITS.email).pipe(z.email()).meta({ format: 'email' });
export const passwordSchema = z.string().min(LIMITS.passwordMin).max(LIMITS.passwordMax);
export const nameSchema = z.string().trim().min(1).max(LIMITS.name);
export const phoneSchema = z.string().trim().min(5).max(LIMITS.phone);
export const slugSchema = z.string().trim().toLowerCase().min(1).max(LIMITS.slug).regex(PATTERNS.slug);
export const freeText = (max: number = LIMITS.freeText) => z.string().trim().max(max);
export const dateString = z.string().refine(isValidDateString, 'Expected a real YYYY-MM-DD date').meta({ format: 'date', description: 'YYYY-MM-DD in the business timezone' });
export const timeString = z.string().regex(PATTERNS.time, 'Expected HH:mm').meta({ description: 'HH:mm, 24h' });
export const isoDate = z.iso.datetime().meta({ description: 'ISO 8601 UTC instant' });
export const cents = z.number().int().min(0).meta({ description: 'Integer minor currency units' });
export const bps = z.number().int().min(0).max(10_000).meta({ description: 'Basis points (825 = 8.25%)' });
export const currencyCode = z.string().regex(PATTERNS.currency);
export const token = z.string().min(20).max(200);
export const idParam = named('IdParam', z.object({ id: objectId }));

/** Query-string booleans arrive as text. */
export const queryBool = z.enum(['true', 'false']);

export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(100).optional(),
  sort: z.string().trim().max(40).optional().meta({ description: 'Field name, prefix with "-" for descending' }),
});

export const ok = <T extends z.ZodType>(data: T) => z.object({ success: z.literal(true), data, message: z.string().optional() });
export const pageOf = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), page: z.number().int(), limit: z.number().int(), total: z.number().int(), totalPages: z.number().int() });

export const okMessage = named('MessageData', z.object({ message: z.string() }));
export const addressInput = named(
  'AddressInput',
  z.object({
    line1: freeText(LIMITS.shortText).min(1),
    line2: freeText(LIMITS.shortText).optional(),
    city: freeText(LIMITS.name).min(1),
    postalCode: z.string().trim().min(2).max(20),
  }),
);

export const reorderBody = named('ReorderBody', z.object({ ids: z.array(objectId).min(1).max(500) }).meta({ description: 'All ids in their new order' }));
