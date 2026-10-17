import { DataTable, EmptyState, ErrorState, ReceiptIcon, type Column } from '@/components/ui';
import { useSettings } from '@/context/SettingsContext';
import { messageFor } from '@/lib/errors';
import { formatDate, formatTime, money } from '@/lib/format';
import type { Page } from '@/lib/types';
import { age } from '@/admin/components';
import { StatusPill } from './parts';
import { isUnseen, itemsSummary, type AdminOrder } from './logic';

interface Props {
  data: Page<AdminOrder> | undefined;
  loading: boolean;
  refreshing: boolean;
  error: unknown;
  onRetry: () => void;
  filtered: boolean;
  unseenSince: string | null;
  selected: ReadonlySet<string>;
  onSelectedChange: (s: Set<string>) => void;
  page: number;
  onPageChange: (p: number) => void;
  onOpen: (id: string) => void;
}

/** The order list. Background refreshes keep the rows on screen; only the first load shows skeletons. */
export function OrdersTable({ data, loading, refreshing, error, onRetry, filtered, unseenSince, selected, onSelectedChange, page, onPageChange, onOpen }: Props) {
  const s = useSettings();
  const columns: Column<AdminOrder>[] = [
    { key: 'orderNumber', header: 'Order', cell: (o) => (
      <span className="inline-flex items-center gap-2">
        <button type="button" aria-label={`Open order ${o.orderNumber}`} onClick={() => onOpen(o.id)} className="inline-flex min-h-touch items-center whitespace-nowrap font-mono font-semibold text-text underline decoration-primary decoration-2 underline-offset-4">{o.orderNumber}</button>
        {isUnseen(o.createdAt, unseenSince) && <><span className="rounded-sm bg-accent px-1.5 font-mono text-[0.6875rem] font-semibold uppercase text-accent-foreground" aria-hidden="true">New</span><span className="sr-only">New</span></>}
      </span>) },
    { key: 'customer', header: 'Customer', cell: (o) => <span className="whitespace-nowrap">{o.customerName}<span className="block text-sm text-text-muted">{o.customerPhone}</span></span> },
    { key: 'items', header: 'Items', hideOnMobile: true, cell: (o) => <span className="text-sm">{itemsSummary(o.items)}</span> },
    { key: 'total', header: 'Total', align: 'right', cell: (o) => <span className="whitespace-nowrap font-mono tabular-nums">{money(o.totalCents, o.currency, s.locale)}</span> },
    { key: 'fulfillment', header: 'Fulfillment', cell: (o) => <span className="capitalize">{o.fulfillment}</span> },
    { key: 'slot', header: 'Slot', hideOnMobile: true, cell: (o) => o.pickupSlot ? <span className="whitespace-nowrap text-sm">{formatDate(o.pickupSlot.date, s.locale, { dateStyle: 'medium' })}<span className="block text-text-muted">{formatTime(o.pickupSlot.start, s.locale)}</span></span> : <span aria-label="No slot">–</span> },
    { key: 'status', header: 'Status', cell: (o) => <StatusPill status={o.status} /> },
    { key: 'age', header: 'Age', align: 'right', cell: (o) => <span className="whitespace-nowrap text-sm text-text-muted" title={new Date(o.createdAt).toLocaleString(s.locale)}>{age(o.createdAt)}</span> },
  ];

  if (error && !data) return <ErrorState message={messageFor(error)} onRetry={onRetry} />;
  return (
    <div aria-busy={refreshing || undefined}>
      {!!error && !!data && <p role="alert" className="mb-3 rounded border border-warning/40 bg-warning/10 px-3 py-2 text-sm">Could not refresh the list; showing the last loaded orders. <button type="button" className="font-medium underline" onClick={onRetry}>Retry</button></p>}
      <DataTable<AdminOrder> caption="Orders" columns={columns} rows={data?.items ?? []} rowKey={(o) => o.id} loading={loading}
        selectable selected={selected} onSelectedChange={onSelectedChange} onRowActivate={(o) => onOpen(o.id)}
        page={page} pageCount={data?.totalPages ?? 1} onPageChange={onPageChange}
        rowClassName={(o) => (isUnseen(o.createdAt, unseenSince) ? 'bg-warning/10' : undefined)}
        empty={<EmptyState icon={<ReceiptIcon size={32} />} title={filtered ? 'No orders match these filters' : 'No orders yet'} description={filtered ? 'Try a different status, date range or search.' : 'New orders from the website, and phone or walk-in orders you add, appear here.'} />} />
      <p className="mt-2 text-sm text-text-muted" aria-live="polite">{data ? `${data.total} order${data.total === 1 ? '' : 's'}` : ''}</p>
    </div>
  );
}
