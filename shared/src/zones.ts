export interface DeliveryZone { name: string; postalCodes: string[]; feeCents: number; minOrderCents: number }

/** Canonical postal code form used for storage and comparison: upper-case, no whitespace. */
export const normalizePostalCode = (s: string): string => s.replace(/\s+/g, '').toUpperCase();

export function findDeliveryZone<Z extends DeliveryZone>(zones: readonly Z[], postalCode: string): Z | undefined {
  const pc = normalizePostalCode(postalCode);
  return pc ? zones.find((z) => z.postalCodes.includes(pc)) : undefined;
}
