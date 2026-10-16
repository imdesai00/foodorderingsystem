/** Single source of truth for field limits; used by the database schema (server/src/db/schema.ts) and the Zod schemas. */
export const LIMITS = {
  name: 120,
  shortText: 200,
  label: 60,
  slug: 120,
  description: 2000,
  freeText: 2000,
  markdown: 20000,
  url: 2048,
  email: 254,
  phone: 40,
  passwordMin: 8,
  passwordMax: 72,
  maxLineQuantity: 99,
  maxOrderLines: 50,
  maxImagesPerDish: 10,
  maxIngredients: 60,
  maxTrustItems: 8,
  maxHowItWorks: 6,
  maxWhyUs: 8,
  maxClosures: 400,
  maxDeliveryZones: 50,
  maxPostalCodesPerZone: 500,
  maxSocialLinks: 12,
  maxSavedAddresses: 10,
  maxStatusHistory: 20,
} as const;

export const PATTERNS = {
  slug: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
  /** YYYY-MM-DD (shape only; calendar validity is checked by isValidDateString) */
  date: /^\d{4}-\d{2}-\d{2}$/,
  /** HH:mm, 24h */
  time: /^([01]\d|2[0-3]):[0-5]\d$/,
  iconKey: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
  currency: /^[A-Z]{3}$/,
  orderNumber: /^GL-\d{6,}$/,
} as const;

export const ORDER_NUMBER_PREFIX = 'GL-';
export const ORDER_NUMBER_PAD = 6;
