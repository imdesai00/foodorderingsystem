import { LIMITS, normalizePostalCode, req } from '@gl/shared';
import { friendlyIssue } from '@/lib/form';
import type { Dto, MediaRef } from '@/lib/types';

export type SettingsDoc = Omit<Dto<'AdminSettingsDto'>, 'updatedAt'>;
/** Form state: the editable document plus the resolved image references the pickers need (not sent to the API). */
export interface SettingsForm extends SettingsDoc { logo: MediaRef | null; ogImage: MediaRef | null }
export type WeeklyHour = SettingsDoc['weeklyHours'][number];
export type Zone = SettingsDoc['deliveryZones'][number];
export type Closure = SettingsDoc['closures'][number];

export const toForm = (s: Dto<'AdminSettingsDto'>, refs: Record<string, MediaRef>): SettingsForm => {
  const { updatedAt: _u, ...doc } = s;
  void _u;
  return { ...doc, logo: s.logoMediaId ? refs[s.logoMediaId] ?? null : null, ogImage: s.seo.ogImageMediaId ? refs[s.seo.ogImageMediaId] ?? null : null };
};

/** The API-shaped document inside a form (drops the resolved image references). */
export const toDoc = (f: SettingsForm): SettingsDoc => {
  const { logo: _l, ogImage: _o, ...doc } = f;
  void _l; void _o;
  return doc;
};

export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** Top-level API fields. Nested objects (seo, pickupSlots, announcementBanner) are always sent whole, as the API requires. */
const FIELDS = [
  'businessName', 'logoMediaId', 'currency', 'locale', 'timezone', 'phone', 'email', 'address', 'socialLinks', 'weeklyHours', 'closures',
  'deliveryZones', 'pickupMinOrderCents', 'taxRateBps', 'taxDeliveryFee', 'pickupSlots', 'ordersOpen', 'closedMessage', 'announcementBanner', 'seo',
] as const satisfies readonly (keyof SettingsDoc)[];

export type SettingsPatch = Partial<Pick<SettingsDoc, (typeof FIELDS)[number]>>;

/** Only the fields that differ from `original`, ready for PATCH /api/admin/settings. Empty object when nothing changed. */
export function diffToPatch(original: SettingsDoc, current: SettingsDoc): SettingsPatch {
  const patch: Record<string, unknown> = {};
  for (const k of FIELDS) {
    if (!deepEqual(original[k], current[k])) patch[k] = current[k];
  }
  return patch as SettingsPatch;
}

/** `seo.ogImageMediaId` is the API's write shape; the stored doc already uses it. Kept as a function for symmetry/tests. */
export const isDirty = (original: SettingsDoc, current: SettingsDoc): boolean => Object.keys(diffToPatch(original, current)).length > 0;

/** Validates a patch with the shared schema, returning errors keyed by dotted path ("weeklyHours.2.close"). Empty when valid. */
export function validatePatch(patch: SettingsPatch): Record<string, string> {
  const parsed = req.SettingsPatchBody.safeParse(patch);
  if (parsed.success) return {};
  const out: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path.join('.') || '_form';
    out[key] ??= friendlyIssue(issue, LABELS[issue.path[issue.path.length - 1] as string]);
  }
  return out;
}

const LABELS: Record<string, string> = {
  businessName: 'Business name', phone: 'Phone', email: 'Email', address: 'Address', name: 'Name', platform: 'Platform', url: 'URL',
  postalCodes: 'Postal codes', feeCents: 'Fee', minOrderCents: 'Minimum order', pickupMinOrderCents: 'Pickup minimum', taxRateBps: 'Tax rate',
  slotLengthMinutes: 'Slot length', leadTimeMinutes: 'Lead time', daysAhead: 'Days ahead', capacityPerSlot: 'Capacity per slot',
  closedMessage: 'Closed message', text: 'Banner text', defaultTitle: 'Default title', defaultDescription: 'Default description', timezone: 'Timezone',
  currency: 'Currency', locale: 'Locale', open: 'Opening time', close: 'Closing time', date: 'Date', reason: 'Reason',
};

// ---------- percentage <-> basis points ----------

/** 825 -> "8.25", 800 -> "8", 0 -> "0". */
export const bpsToPercent = (bps: number): string => String(Math.round(bps) / 100);

/** "8.25" -> 825. Accepts up to two decimals and 0..100; anything else is NaN. Empty is NaN too. */
export function percentToBps(text: string): number {
  const t = text.trim().replace(/%$/, '').trim().replace(',', '.');
  if (!/^(\d+(\.\d{1,2})?|\.\d{1,2})$/.test(t)) return NaN;
  const n = Math.round(Number(t) * 100);
  return n >= 0 && n <= 10_000 ? n : NaN;
}

// ---------- money inputs ----------

/** "12.5" with 2 digits -> 1250. Empty -> NaN. More decimals than the currency allows -> NaN. */
export function toMinor(text: string, digits: number): number {
  const t = text.replace(/[\s,]/g, '');
  const m = /^(\d*)(?:\.(\d*))?$/.exec(t);
  if (!m || (!m[1] && !m[2])) return NaN;
  const frac = m[2] ?? '';
  if (frac.length > digits) return NaN;
  const n = Number(`${m[1] || '0'}${frac.padEnd(digits, '0')}`);
  return Number.isSafeInteger(n) ? n : NaN;
}
export const fromMinor = (cents: number, digits: number): string => (cents / 10 ** digits).toFixed(digits);

// ---------- weekly hours ----------

/** Display order: Monday first. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

export const copyHoursToAll = (hours: readonly WeeklyHour[], fromDay: number): WeeklyHour[] => {
  const src = hours.find((h) => h.day === fromDay);
  return src ? hours.map((h) => ({ day: h.day, open: src.open, close: src.close, closed: src.closed })) : [...hours];
};

/** Open days need valid HH:mm times with close after open. Errors keyed like the API's: "weeklyHours.<index>.close". */
export function validateHours(hours: readonly WeeklyHour[]): Record<string, string> {
  const out: Record<string, string> = {};
  hours.forEach((h, i) => {
    if (h.closed) return;
    const re = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (!re.test(h.open)) out[`weeklyHours.${i}.open`] = 'Enter an opening time.';
    if (!re.test(h.close)) out[`weeklyHours.${i}.close`] = 'Enter a closing time.';
    else if (re.test(h.open) && h.close <= h.open) out[`weeklyHours.${i}.close`] = 'Closing time must be after opening time.';
  });
  return out;
}

// ---------- delivery zone postal codes ----------

export interface ParsedCodes { codes: string[]; rejected: string[] }

/**
 * Splits pasted/typed text on commas, semicolons and line breaks (NOT spaces: "SW1A 1AA" is one code), normalizes each
 * (upper-case, no whitespace), drops duplicates (also against `existing`) and rejects entries outside 2..20 characters.
 */
export function parsePostalCodes(input: string, existing: readonly string[] = []): ParsedCodes {
  const seen = new Set(existing);
  const codes: string[] = [];
  const rejected: string[] = [];
  for (const raw of input.split(/[,;\n\r]+/)) {
    const code = normalizePostalCode(raw);
    if (!code) continue;
    if (code.length < 2 || code.length > 20) { rejected.push(raw.trim()); continue; }
    if (seen.has(code)) continue;
    seen.add(code);
    codes.push(code);
  }
  return { codes, rejected };
}

// ---------- closures ----------

const iso = (d: Date) => d.toISOString().slice(0, 10);
const parse = (s: string) => new Date(`${s}T00:00:00Z`);
const valid = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parse(s).getTime()) && iso(parse(s)) === s;

/** Every date from `from` to `to` inclusive (just `from` when `to` is empty). Invalid or reversed input gives []. */
export function expandRange(from: string, to?: string): string[] {
  const end = to || from;
  if (!valid(from) || !valid(end) || end < from) return [];
  const out: string[] = [];
  for (let d = parse(from); iso(d) <= end && out.length <= LIMITS.maxClosures; d = new Date(d.getTime() + 86_400_000)) out.push(iso(d));
  return out;
}

/** Adds the range with one reason; an existing date keeps a single entry (the new reason wins). Sorted by date. */
export function addClosures(list: readonly Closure[], from: string, to: string | undefined, reason: string): Closure[] {
  const dates = expandRange(from, to);
  const map = new Map(list.map((c) => [c.date, c]));
  const r = reason.trim();
  for (const date of dates) map.set(date, r ? { date, reason: r } : { date });
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export interface ClosureGroup { from: string; to: string; reason: string; dates: string[] }

/** Consecutive dates with the same reason shown as one range. */
export function groupClosures(list: readonly Closure[]): ClosureGroup[] {
  const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
  const groups: ClosureGroup[] = [];
  for (const c of sorted) {
    const last = groups[groups.length - 1];
    const next = last && iso(new Date(parse(last.to).getTime() + 86_400_000));
    if (last && next === c.date && last.reason === (c.reason ?? '')) { last.to = c.date; last.dates.push(c.date); }
    else groups.push({ from: c.date, to: c.date, reason: c.reason ?? '', dates: [c.date] });
  }
  return groups;
}

export const removeClosureDates = (list: readonly Closure[], dates: readonly string[]): Closure[] => list.filter((c) => !dates.includes(c.date));
