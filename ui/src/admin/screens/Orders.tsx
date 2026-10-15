import { useEffect, useState } from 'react';
import { ORDER_STATUSES, type OrderStatus } from '@gl/shared';
import { Button, DateRangePicker, DownloadIcon, GridIcon, ListIcon, PlusIcon, Select, Tabs } from '@/components/ui';
import { useSettings } from '@/context/SettingsContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { messageFor } from '@/lib/errors';
import type { Page } from '@/lib/types';
import { useAdmin } from '@/admin/AdminContext';
import { AdminPage, FilterBar } from '@/admin/components';
import { pageOf, usePolledQuery, useUrlState } from '@/admin/hooks';
import { Board } from '@/admin/orders/Board';
import { exportFilename, fetchOrdersCsv, saveBlob } from '@/admin/orders/csv';
import { NewOrderDialog } from '@/admin/orders/NewOrderDialog';
import { OrderDrawer } from '@/admin/orders/OrderDrawer';
import { OrdersTable } from '@/admin/orders/OrdersTable';
import { CancelDialog } from '@/admin/orders/parts';
import { FILTER_DEFAULTS, STATUS_TITLE, bulkTargets, bulkToastMessage, buildFilterQuery, buildListQuery, hasActiveFilters, summarizeBulk, type AdminOrder, type BulkResult, type BulkSummary } from '@/admin/orders/logic';

type StatusCounts = Record<OrderStatus, number>;

export default function Orders() {
  const s = useSettings();
  const toast = useToast();
  const { unseenSince, refreshSummary } = useAdmin();
  const [f, set] = useUrlState({ ...FILTER_DEFAULTS });
  const filters = { status: f.status, q: f.q, from: f.from, to: f.to, fulfillment: f.fulfillment, source: f.source };
  const page = pageOf(f.page);
  const board = f.view === 'board';

  const list = usePolledQuery((signal) => api.get<Page<AdminOrder>>('/api/admin/orders', { query: buildListQuery(filters, page), signal }), [JSON.stringify(buildListQuery(filters, page))], { enabled: !board });
  // The list endpoint returns no per-status totals, so each tab count is a one-row query (limit=1) read from `total`, honouring every other filter.
  const countsKey = JSON.stringify(buildFilterQuery(filters, { withStatus: false }));
  const counts = usePolledQuery(async (signal) => {
    const totals = await Promise.all(ORDER_STATUSES.map((status) => api.get<Page<AdminOrder>>('/api/admin/orders', { query: { ...buildFilterQuery(filters, { withStatus: false }), status, page: 1, limit: 1 }, signal }).then((p) => p.total)));
    return Object.fromEntries(ORDER_STATUSES.map((st, i) => [st, totals[i]!])) as StatusCounts;
  }, [countsKey]);

  const [boardVersion, setBoardVersion] = useState(0);
  const changed = () => { list.refetch(); counts.refetch(); setBoardVersion((v) => v + 1); void refreshSummary(); };

  // Search box: typing is local, the URL follows after a short pause.
  const [qText, setQText] = useState(f.q);
  const [lastQ, setLastQ] = useState(f.q);
  if (f.q !== lastQ) { setLastQ(f.q); setQText(f.q); }
  useEffect(() => {
    if (qText === f.q) return;
    const t = setTimeout(() => set({ q: qText }), 300);
    return () => clearTimeout(t);
  }, [qText, f.q, set]);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const rows = list.data?.items ?? [];
  const selectedRows = rows.filter((o) => selected.has(o.id));
  const [bulkTarget, setBulkTarget] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkCancel, setBulkCancel] = useState(false);
  const [bulkFailures, setBulkFailures] = useState<BulkSummary['failures']>([]);
  const [creating, setCreating] = useState(false);
  const [exporting, setExporting] = useState(false);

  const targets = bulkTargets(selectedRows);
  const target = targets.find((t) => t === bulkTarget);

  const runBulk = async (status: OrderStatus, cancelReason?: string) => {
    setBulkBusy(true);
    try {
      const result = await api.post<BulkResult>('/api/admin/orders/bulk-status', { ids: selectedRows.map((o) => o.id), status, ...(cancelReason ? { cancelReason } : {}) });
      const summary = summarizeBulk(result, new Map(rows.map((o) => [o.id, o.orderNumber])));
      const t = bulkToastMessage(summary, status);
      toast[t.tone](t.text);
      setBulkFailures(summary.failures);
      setSelected(new Set(summary.failures.map((x) => x.id)));
      changed();
    } catch (e) {
      toast.error(messageFor(e));
      if (cancelReason !== undefined) throw new Error(messageFor(e), { cause: e });
    } finally { setBulkBusy(false); }
  };
  const applyBulk = () => {
    if (!target) return;
    if (target === 'cancelled') setBulkCancel(true); else void runBulk(target);
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      saveBlob(await fetchOrdersCsv(filters), exportFilename());
      toast.success('Export downloaded.');
    } catch (e) { toast.error(e instanceof Error ? e.message : messageFor(e)); } finally { setExporting(false); }
  };

  const open = (id: string) => set({ order: id, page: f.page });
  const closeDrawer = () => set({ order: '', page: f.page });
  const dirty = hasActiveFilters({ ...filters, status: 'all' });
  const tabCount = (id: string) => (counts.data ? (id === 'all' ? ORDER_STATUSES.reduce((n, st) => n + counts.data![st], 0) : counts.data[id as OrderStatus]) : undefined);

  const body = board ? <Board filters={filters} version={boardVersion} onOpen={open} onChanged={changed} /> : (
    <div className="space-y-3">
      {selectedRows.length > 0 && (
        <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-3" role="region" aria-label="Bulk actions">
          <p className="min-h-touch self-center font-medium" aria-live="polite">{selectedRows.length} selected</p>
          <label className="block text-sm"><span className="mb-1 block text-text-muted">Set status to</span>
            <Select value={target ?? ''} placeholder="Choose status" onChange={(e) => setBulkTarget(e.target.value)} options={targets.map((t) => ({ value: t, label: STATUS_TITLE[t] }))} />
          </label>
          <Button disabled={!target} loading={bulkBusy} onClick={applyBulk}>Update status</Button>
          <Button variant="ghost" onClick={() => setSelected(new Set())}>Clear selection</Button>
        </div>
      )}
      {bulkFailures.length > 0 && (
        <div role="alert" className="rounded-lg border border-error/40 bg-error/10 p-3 text-sm">
          <p className="font-medium text-error">{bulkFailures.length} order{bulkFailures.length === 1 ? '' : 's'} could not be updated</p>
          <ul className="mt-1 list-inside list-disc">{bulkFailures.map((x) => <li key={x.id}><span className="font-medium">{x.label}</span>: {x.message}</li>)}</ul>
          <Button size="sm" variant="ghost" onClick={() => setBulkFailures([])}>Dismiss</Button>
        </div>
      )}
      <OrdersTable data={list.data} loading={list.loading} refreshing={list.refreshing} error={list.error} onRetry={list.refetch} filtered={dirty || f.status !== 'all'}
        unseenSince={unseenSince} selected={selected} onSelectedChange={setSelected} page={page} onPageChange={(p) => set({ page: String(p) })} onOpen={open} />
    </div>
  );

  return (
    <AdminPage title="Orders" description="Take, prepare and hand over orders."
      actions={<>
        <div className="inline-flex rounded-full border border-border-strong" role="group" aria-label="View">
          {([['list', 'List view', ListIcon], ['board', 'Board view', GridIcon]] as const).map(([id, label, Icon]) => (
            <button key={id} type="button" aria-pressed={f.view === id} aria-label={label} onClick={() => set({ view: id })}
              className={cx('inline-flex h-11 w-11 items-center justify-center rounded-full', f.view === id ? 'bg-primary text-primary-foreground' : 'text-text hover:bg-surface')}><Icon size={18} /></button>
          ))}
        </div>
        <Button variant="secondary" leadingIcon={<DownloadIcon size={18} />} loading={exporting} onClick={() => { void exportCsv(); }}>Export CSV</Button>
        <Button leadingIcon={<PlusIcon size={18} />} onClick={() => setCreating(true)}>New phone / walk-in order</Button>
      </>}>
      <FilterBar search={qText} onSearch={setQText} searchLabel="Search orders" dirty={dirty} onClear={() => { setQText(''); set({ q: '', from: '', to: '', fulfillment: '', source: '' }); }}
        selects={[
          { label: 'Fulfillment', value: f.fulfillment, onChange: (v) => set({ fulfillment: v }), options: [{ value: '', label: 'All' }, { value: 'pickup', label: 'Pickup' }, { value: 'delivery', label: 'Delivery' }] },
          { label: 'Source', value: f.source, onChange: (v) => set({ source: v }), options: [{ value: '', label: 'All' }, { value: 'web', label: 'Website' }, { value: 'agent', label: 'AI assistant' }, { value: 'admin', label: 'Phone / walk-in' }] },
        ]}>
        <div className="block text-sm"><span className="mb-1 block text-text-muted" id="orders-dates">Placed between</span>
          <div className="min-w-56" role="group" aria-labelledby="orders-dates">
            <DateRangePicker value={{ start: f.from, end: f.to }} locale={s.locale} placeholder="Any date" onChange={(r) => set({ from: r.start, to: r.end })} />
          </div>
        </div>
        {(f.from || f.to) && <Button variant="ghost" size="sm" onClick={() => set({ from: '', to: '' })}>Clear dates</Button>}
      </FilterBar>

      {board ? body : (
        <Tabs label="Order status" value={f.status} onValueChange={(v) => { setSelected(new Set()); set({ status: v }); }}
          tabs={[{ id: 'all', label: 'All' }, ...ORDER_STATUSES.map((st) => ({ id: st, label: STATUS_TITLE[st] }))].map((t) => ({
            ...t, content: body,
            badge: <span className="rounded-full bg-surface px-2 text-sm text-text-muted" aria-label={tabCount(t.id) === undefined ? undefined : `${tabCount(t.id)} orders`}>{tabCount(t.id) ?? '–'}</span>,
          }))} />
      )}

      {f.order && <OrderDrawer key="drawer" orderId={f.order} onClose={closeDrawer} onChanged={changed} onOpenOrder={open} />}
      {creating && <NewOrderDialog onClose={() => setCreating(false)} onCreated={(o) => { setCreating(false); changed(); open(o.id); }} />}
      {bulkCancel && (
        <CancelDialog subject={`${selectedRows.length} order${selectedRows.length === 1 ? '' : 's'}`} onClose={() => setBulkCancel(false)}
          onConfirm={async (reason) => { await runBulk('cancelled', reason); setBulkCancel(false); }} />
      )}
    </AdminPage>
  );
}
