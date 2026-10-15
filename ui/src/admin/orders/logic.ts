import { ORDER_STATUSES, ORDER_TRANSITIONS, canTransition, type OrderStatus } from '@gl/shared';
import type { Dto } from '@/lib/types';

export type AdminOrder = Dto<'OrderAdminDto'>;
export type BulkResult = { updated: string[]; failed: { id: string; code: string; message: string }[] };

export const PAGE_SIZE = 20;
export const BOARD_COLUMN_LIMIT = 30;

/** Lower-case status used in labels such as "Mark as confirmed". */
export const STATUS_WORD: Record<OrderStatus, string> = { pending: 'pending', confirmed: 'confirmed', ready: 'ready', completed: 'completed', cancelled: 'cancelled' };
/** Admin-facing names (the customer-facing copy says "Received" for pending). */
export const STATUS_TITLE: Record<OrderStatus, string> = { pending: 'Pending', confirmed: 'Confirmed', ready: 'Ready', completed: 'Completed', cancelled: 'Cancelled' };

/** The forward step from the shared transition table: the first allowed target that is not a cancellation. */
export function nextStatus(from: OrderStatus): OrderStatus | undefined {
  return ORDER_TRANSITIONS[from].find((s) => s !== 'cancelled');
}
export const canCancel = (from: OrderStatus): boolean => canTransition(from, 'cancelled');

export type MoveResolution =
  | { kind: 'noop' }
  | { kind: 'move'; to: OrderStatus }
  | { kind: 'cancel' }
  | { kind: 'invalid'; message: string };

/** What dropping an order card on a column means. Only transitions in the shared table are accepted. */
export function resolveMove(from: OrderStatus, to: OrderStatus): MoveResolution {
  if (from === to) return { kind: 'noop' };
  if (!canTransition(from, to)) {
    const allowed = ORDER_TRANSITIONS[from];
    const why = allowed.length === 0 ? `A ${from} order cannot be changed.` : `A ${from} order can only move to ${allowed.join(' or ')}.`;
    return { kind: 'invalid', message: `Cannot move to ${to}. ${why}` };
  }
  return to === 'cancelled' ? { kind: 'cancel' } : { kind: 'move', to };
}

export interface OrderFilters {
  status: string; q: string; from: string; to: string; fulfillment: string; source: string;
}
export const FILTER_DEFAULTS: Record<'status' | 'q' | 'from' | 'to' | 'fulfillment' | 'source' | 'view' | 'page' | 'order', string> = { status: 'all', q: '', from: '', to: '', fulfillment: '', source: '', view: 'list', page: '1', order: '' };

const isStatus = (s: string): s is OrderStatus => (ORDER_STATUSES as readonly string[]).includes(s);

/** Filters shared by the list, the tab counts and the CSV export (never includes paging). */
export function buildFilterQuery(f: OrderFilters, opts: { withStatus?: boolean } = {}): Record<string, string> {
  const out: Record<string, string> = {};
  if ((opts.withStatus ?? true) && isStatus(f.status)) out.status = f.status;
  if (f.q.trim()) out.q = f.q.trim();
  if (f.from) out.from = f.from;
  if (f.to) out.to = f.to;
  if (f.fulfillment) out.fulfillment = f.fulfillment;
  if (f.source) out.source = f.source;
  return out;
}
export const buildListQuery = (f: OrderFilters, page: number): Record<string, string | number> => ({ ...buildFilterQuery(f), page, limit: PAGE_SIZE });
/** The export uses the same filters as the list but no paging. */
export const buildExportQuery = (f: OrderFilters): Record<string, string> => buildFilterQuery(f);

export const hasActiveFilters = (f: OrderFilters): boolean => Object.keys(buildFilterQuery(f)).length > 0;

export function itemsSummary(items: AdminOrder['items'], max = 2): string {
  const parts = items.slice(0, max).map((i) => `${i.quantity} × ${i.name}`);
  const more = items.length - max;
  return more > 0 ? `${parts.join(', ')} +${more} more` : parts.join(', ');
}

export const isUnseen = (createdAt: string, unseenSince: string | null): boolean => !!unseenSince && new Date(createdAt).getTime() > new Date(unseenSince).getTime();

/** Customer key used by /api/admin/customers/:key. */
export const customerKeyOf = (o: Pick<AdminOrder, 'userId' | 'customerEmail'>): string => (o.userId ? `user:${o.userId}` : `guest:${o.customerEmail}`);

export interface BulkSummary { updatedCount: number; failures: { id: string; label: string; message: string }[] }
/** Turns the bulk endpoint's per-order outcome into counts plus labelled failures (order numbers where known). */
export function summarizeBulk(result: BulkResult, labels: ReadonlyMap<string, string>): BulkSummary {
  return {
    updatedCount: result.updated.length,
    failures: result.failed.map((f) => ({ id: f.id, label: labels.get(f.id) ?? f.id, message: f.message })),
  };
}
export function bulkToastMessage(s: BulkSummary, status: OrderStatus): { tone: 'success' | 'error' | 'info'; text: string } {
  const noun = (n: number) => `${n} order${n === 1 ? '' : 's'}`;
  if (s.failures.length === 0) return { tone: 'success', text: `${noun(s.updatedCount)} marked ${STATUS_WORD[status]}.` };
  if (s.updatedCount === 0) return { tone: 'error', text: `No orders were updated. ${noun(s.failures.length)} failed.` };
  return { tone: 'info', text: `${noun(s.updatedCount)} marked ${STATUS_WORD[status]}; ${s.failures.length} failed.` };
}

/** Bulk targets that are valid for at least one selected order (so the picker never offers a no-op). */
export function bulkTargets(selected: readonly Pick<AdminOrder, 'status'>[]): OrderStatus[] {
  return ORDER_STATUSES.filter((t) => selected.some((o) => canTransition(o.status, t)));
}

export const newIdempotencyKey = (): string => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);
