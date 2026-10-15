import { CATERING_STATUSES } from '@gl/shared';
import type { BadgeTone } from '@/components/ui';
import type { Dto } from '@/lib/types';

export type CateringRequest = Dto<'CateringAdminDto'>;
export type CateringStatus = (typeof CATERING_STATUSES)[number];

export const STATUS_LABEL: Record<CateringStatus, string> = { new: 'New', contacted: 'Contacted', quoted: 'Quoted', booked: 'Booked', declined: 'Declined' };
export const STATUS_TONE: Record<CateringStatus, BadgeTone> = { new: 'primary', contacted: 'info', quoted: 'warning', booked: 'success', declined: 'neutral' };
export const STATUS_OPTIONS = CATERING_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }));
export const isCateringStatus = (v: string): v is CateringStatus => (CATERING_STATUSES as readonly string[]).includes(v);

/** One page of a status column as the API returned it, plus how many exist in total. */
export interface ColumnData { items: CateringRequest[]; total: number }
export type BoardData = Record<CateringStatus, ColumnData>;

export interface BoardColumn { status: CateringStatus; items: CateringRequest[]; /** Requests in this column that were not loaded (use the list view). */ hidden: number }

/**
 * Groups requests into board columns. `overrides` replaces requests by id (optimistic moves), so a card that was dragged
 * shows in its new column immediately; the "hidden" count is the server total minus what was loaded, adjusted for moves.
 */
export function buildColumns(data: BoardData, overrides: Readonly<Record<string, CateringRequest>> = {}): BoardColumn[] {
  const seen = new Set<string>();
  const all: CateringRequest[] = [];
  for (const s of CATERING_STATUSES) for (const it of data[s].items) if (!seen.has(it.id)) { seen.add(it.id); all.push(overrides[it.id] ?? it); }
  return CATERING_STATUSES.map((status) => {
    const items = all.filter((i) => i.status === status);
    const loaded = data[status].items.length;
    return { status, items, hidden: Math.max(0, data[status].total - loaded) };
  });
}

/** "1,500.50" -> 150050. undefined for blank, NaN for junk. */
export function toMinorUnits(input: string, digits: number): number | undefined {
  const t = input.replace(/[\s,]/g, '');
  if (!t) return undefined;
  if (!/^\d+(\.\d+)?$/.test(t)) return NaN;
  const [, frac = ''] = t.split('.');
  if (frac.length > digits) return NaN;
  return Math.round(Number(t) * 10 ** digits);
}
export const fromMinorUnits = (cents: number | undefined, digits: number): string => (cents === undefined ? '' : (cents / 10 ** digits).toFixed(digits));
