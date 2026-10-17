import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { cx } from '@/lib/format';
import { ChevronDownIcon, ChevronUpIcon } from './icons';
import { Checkbox } from './controls';
import { ErrorState, EmptyState, Skeleton } from './display';
import { Pagination } from './navigation';

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  sortable?: boolean;
  align?: 'left' | 'right' | 'center';
  /** Hide this column in the stacked-card layout on small screens. */
  hideOnMobile?: boolean;
  className?: string;
}
export interface SortState { key: string; dir: 'asc' | 'desc' }

export interface DataTableProps<T> {
  /** Accessible name, rendered as a visually hidden caption. */
  caption: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  empty?: ReactNode;
  sort?: SortState;
  onSortChange?: (s: SortState) => void;
  selectable?: boolean;
  selected?: ReadonlySet<string>;
  onSelectedChange?: (s: Set<string>) => void;
  onRowActivate?: (row: T) => void;
  page?: number;
  pageCount?: number;
  onPageChange?: (p: number) => void;
  skeletonRows?: number;
  rowClassName?: (row: T) => string | undefined;
}

const ALIGN = { left: 'text-left', right: 'text-right', center: 'text-center' };

/**
 * Sortable, selectable, paginated table with keyboard navigation (Up/Down/Home/End between rows, Enter to open, Space to select).
 * One DOM: on small screens CSS turns each row into a labelled card (explicit ARIA roles keep table semantics).
 */
export function DataTable<T>({ caption, columns, rows, rowKey, loading, error, onRetry, empty, sort, onSortChange, selectable, selected, onSelectedChange, onRowActivate, page, pageCount, onPageChange, skeletonRows = 5, rowClassName }: DataTableProps<T>) {
  const body = useRef<HTMLDivElement>(null);
  const sel = selected ?? new Set<string>();
  const allSelected = rows.length > 0 && rows.every((r) => sel.has(rowKey(r)));

  if (error) return <ErrorState message={error} onRetry={onRetry} />;
  if (!loading && rows.length === 0) return <>{empty ?? <EmptyState title="Nothing here yet" />}</>;

  const toggle = (k: string) => { const n = new Set(sel); if (n.has(k)) n.delete(k); else n.add(k); onSelectedChange?.(n); };
  const toggleAll = () => onSelectedChange?.(allSelected ? new Set() : new Set(rows.map(rowKey)));

  const onRowKey = (e: KeyboardEvent<HTMLElement>, row: T) => {
    const rowsEls = [...(body.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [])];
    const i = rowsEls.indexOf(e.currentTarget);
    const focus = (n: number) => { e.preventDefault(); rowsEls[Math.max(0, Math.min(rowsEls.length - 1, n))]?.focus(); };
    if (e.target !== e.currentTarget) return; // let inner controls handle their own keys
    if (e.key === 'ArrowDown') focus(i + 1); else if (e.key === 'ArrowUp') focus(i - 1);
    else if (e.key === 'Home') focus(0); else if (e.key === 'End') focus(rowsEls.length - 1);
    else if (e.key === 'Enter' && onRowActivate) { e.preventDefault(); onRowActivate(row); }
    else if (e.key === ' ' && selectable) { e.preventDefault(); toggle(rowKey(row)); }
  };

  const cell = 'px-4 py-3 align-middle max-md:flex max-md:items-start max-md:justify-between max-md:gap-4 max-md:px-0 max-md:py-1.5';
  return (
    <div>
      <div className="relative md:overflow-x-auto"><div role="table" aria-label={caption} aria-busy={loading || undefined} aria-rowcount={rows.length + 1} className="block w-full rounded-md border border-border bg-surface-raised md:table md:min-w-full">
        <div role="rowgroup" className="max-md:sr-only md:table-header-group">
          <div role="row" className="border-b-2 border-text bg-surface font-mono text-xs uppercase tracking-[0.08em] text-text-muted md:table-row">
            {selectable && <div role="columnheader" className="w-12 px-4 py-3 md:table-cell"><Checkbox label={<span className="sr-only">Select all rows</span>} checked={allSelected} onChange={toggleAll} className="min-h-0 py-0" /></div>}
            {columns.map((c) => {
              const active = sort?.key === c.key;
              return (
                <div key={c.key} role="columnheader" aria-sort={c.sortable ? (active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : 'none') : undefined} className={cx('px-4 py-3 font-medium md:table-cell', ALIGN[c.align ?? 'left'], c.className)}>
                  {c.sortable ? (
                    <button type="button" className="inline-flex min-h-touch items-center gap-1 font-medium hover:text-text" onClick={() => onSortChange?.({ key: c.key, dir: active && sort!.dir === 'asc' ? 'desc' : 'asc' })}>
                      {c.header}{active ? (sort!.dir === 'asc' ? <ChevronUpIcon size={16} /> : <ChevronDownIcon size={16} />) : <ChevronDownIcon size={16} className="opacity-30" />}
                    </button>
                  ) : c.header}
                </div>
              );
            })}
          </div>
        </div>
        <div role="rowgroup" ref={body} className="max-md:space-y-3 max-md:p-3 md:table-row-group">
          {loading
            ? Array.from({ length: skeletonRows }, (_, i) => (
                <div role="row" key={i} className="border-b border-border last:border-0 max-md:rounded-md max-md:border md:table-row">
                  {selectable && <div role="cell" className="px-4 py-3 md:table-cell max-md:hidden"><Skeleton className="h-5 w-5" /></div>}
                  {columns.map((c) => <div role="cell" key={c.key} className={cx(cell, 'md:table-cell', c.hideOnMobile && 'max-md:hidden')}><Skeleton className="h-5 w-full max-w-40" /></div>)}
                </div>
              ))
            : rows.map((row) => {
                const k = rowKey(row);
                const isSel = sel.has(k);
                return (
                  <div role="row" key={k} data-row tabIndex={0} aria-selected={selectable ? isSel : undefined} onKeyDown={(e) => onRowKey(e, row)} onDoubleClick={() => onRowActivate?.(row)}
                    className={cx('border-b border-border outline-offset-[-3px] last:border-0 max-md:rounded-md max-md:border max-md:p-4 md:table-row', isSel && 'bg-primary/5', onRowActivate && 'cursor-pointer hover:bg-surface', rowClassName?.(row))}
                    onClick={(e) => { if (onRowActivate && !(e.target as HTMLElement).closest('button, a, input, label, select')) onRowActivate(row); }}>
                    {selectable && <div role="cell" className="w-12 px-4 py-3 md:table-cell max-md:mb-2 max-md:px-0"><Checkbox label={<span className="sr-only">Select row</span>} checked={isSel} onChange={() => toggle(k)} className="min-h-0 py-0" /></div>}
                    {columns.map((c) => (
                      <div role="cell" key={c.key} data-label={c.header} className={cx(cell, 'md:table-cell', ALIGN[c.align ?? 'left'], c.hideOnMobile && 'max-md:hidden', c.className)}>
                        <span className="text-sm text-text-muted md:hidden" aria-hidden="true">{c.header}</span>
                        <span className="min-w-0 max-md:text-right">{c.cell(row)}</span>
                      </div>
                    ))}
                  </div>
                );
              })}
        </div>
      </div></div>
      {page !== undefined && pageCount !== undefined && onPageChange && <Pagination page={page} pageCount={pageCount} onPageChange={onPageChange} className="mt-4" />}
    </div>
  );
}
