import type { ReactNode } from 'react';
import { cx } from '@/lib/format';
import { Button, Input, SearchIcon, Select } from '@/components/ui';

/** Standard screen header: title, optional description, right-aligned actions. Every admin screen starts with one h1. */
export function AdminPage({ title, description, actions, children, className }: { title: string; description?: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cx('space-y-6', className)}>
      <div className="flex flex-wrap items-end justify-between gap-3 border-b-2 border-text pb-4">
        <div className="min-w-0">
          <h1 className="text-5xl">{title}</h1>
          {description && <p className="label-mono mt-2 text-text-muted">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

/** A row of filters. `search` and `select` cover the common cases; anything else goes in `children`. */
export function FilterBar({ search, onSearch, searchLabel = 'Search', selects, onClear, dirty, children }: {
  search?: string; onSearch?: (v: string) => void; searchLabel?: string;
  selects?: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }[];
  onClear?: () => void; dirty?: boolean; children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end gap-3" role="search" aria-label="Filters">
      {onSearch && (
        <label className="relative block min-w-52 flex-1 sm:max-w-sm">
          <span className="sr-only">{searchLabel}</span>
          <SearchIcon size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <Input type="search" value={search ?? ''} onChange={(e) => onSearch(e.target.value)} placeholder={searchLabel} className="pl-9" />
        </label>
      )}
      {selects?.map((s) => (
        <label key={s.label} className="block text-sm">
          <span className="mb-1 block text-text-muted">{s.label}</span>
          <Select value={s.value} onChange={(e) => s.onChange(e.target.value)} options={s.options} />
        </label>
      ))}
      {children}
      {dirty && onClear && <Button variant="ghost" size="sm" onClick={onClear}>Clear filters</Button>}
    </div>
  );
}

/** Key/value pair for detail panes. */
export function Detail({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return <div className={className}><dt className="text-sm text-text-muted">{label}</dt><dd className="mt-0.5 break-words">{children}</dd></div>;
}

/** A relative age such as "5 min", "3 h", "2 d", for order lists. */
export function age(iso: string, now = Date.now()): string {
  const mins = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins} min`;
  if (mins < 60 * 48) return `${Math.round(mins / 60)} h`;
  return `${Math.round(mins / 1440)} d`;
}
