import { useState } from 'react';
import { CATERING_STATUSES } from '@gl/shared';
import { Badge, Button, DataTable, EmptyState, ErrorState, GridIcon, ListIcon, Skeleton, type Column } from '@/components/ui';
import { AdminPage, FilterBar } from '@/admin/components';
import { pageOf, useUrlState } from '@/admin/hooks';
import { Board } from '@/admin/catering/Board';
import { CateringDrawer } from '@/admin/catering/Drawer';
import { buildColumns, isCateringStatus, STATUS_LABEL, STATUS_OPTIONS, STATUS_TONE, type BoardData, type CateringRequest, type CateringStatus } from '@/admin/catering/logic';
import { useSettings } from '@/context/SettingsContext';
import { useToast } from '@/context/ToastContext';
import { useDebounced } from '@/hooks/useDebounced';
import { usePolledQuery } from '@/admin/hooks';
import { api } from '@/lib/api';
import { messageFor } from '@/lib/errors';
import { cx, formatDate, formatDateTime, money } from '@/lib/format';
import type { Page } from '@/lib/types';

const BOARD_LIMIT = 50;
const LIMIT = 20;

export default function Catering() {
  const s = useSettings();
  const toast = useToast();
  const [f, setF] = useUrlState({ view: 'board', q: '', status: '', page: '1', id: '' });
  const view = f.view === 'list' ? 'list' : 'board';
  const status = isCateringStatus(f.status) ? f.status : '';
  const page = pageOf(f.page);
  const q = useDebounced(f.q.trim(), 300);
  const [patch, setPatch] = useState<{ base: unknown; items: Record<string, CateringRequest> } | null>(null);

  const board = usePolledQuery<BoardData>(async (signal) => {
    const rows = await Promise.all(CATERING_STATUSES.map((st) => api.get<Page<CateringRequest>>('/api/admin/catering', { query: { status: st, q, limit: BOARD_LIMIT }, signal })));
    return Object.fromEntries(CATERING_STATUSES.map((st, i) => [st, { items: rows[i]!.items, total: rows[i]!.total }])) as BoardData;
  }, ['board', q], { enabled: view === 'board' });
  const list = usePolledQuery<Page<CateringRequest>>((signal) => api.get('/api/admin/catering', { query: { status, q, page, limit: LIMIT }, signal }), ['list', status, q, page], { enabled: view === 'list' });

  const overrides = board.data && patch?.base === board.data ? patch.items : {};
  const columns = board.data ? buildColumns(board.data, overrides) : [];
  const open = (id: string) => setF({ id, page: f.page });
  const refetchAll = () => { board.refetch(); list.refetch(); };

  const move = async (item: CateringRequest, to: CateringStatus) => {
    const base = board.data;
    if (base) setPatch((p) => ({ base, items: { ...(p?.base === base ? p.items : {}), [item.id]: { ...item, status: to } } }));
    try {
      await api.patch<CateringRequest>(`/api/admin/catering/${item.id}`, { status: to });
      toast.success(`${item.name} moved to ${STATUS_LABEL[to]}`);
    } catch (e) {
      setPatch((p) => { if (!p) return p; const { [item.id]: _gone, ...rest } = p.items; void _gone; return { ...p, items: rest }; });
      toast.error(messageFor(e));
    }
    refetchAll();
  };

  const columnsDef: Column<CateringRequest>[] = [
    { key: 'name', header: 'Name', cell: (r) => <span className="font-medium">{r.name}</span> },
    { key: 'eventDate', header: 'Event date', cell: (r) => formatDate(r.eventDate, s.locale) },
    { key: 'eventType', header: 'Type', hideOnMobile: true, cell: (r) => r.eventType || '-' },
    { key: 'guests', header: 'Guests', align: 'right', cell: (r) => r.guests },
    { key: 'budget', header: 'Budget', align: 'right', hideOnMobile: true, cell: (r) => (r.budgetCents === undefined ? '-' : money(r.budgetCents, s.currency, s.locale)) },
    { key: 'quote', header: 'Quote', align: 'right', hideOnMobile: true, cell: (r) => (r.quotedAmountCents === undefined ? '-' : money(r.quotedAmountCents, s.currency, s.locale)) },
    { key: 'status', header: 'Status', cell: (r) => <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge> },
    { key: 'createdAt', header: 'Received', hideOnMobile: true, cell: (r) => formatDateTime(r.createdAt, s.locale) },
  ];

  const filtered = !!(f.q || status);
  const boardEmpty = board.data && CATERING_STATUSES.every((st) => board.data![st].total === 0);

  return (
    <AdminPage title="Catering" description="Event requests, quotes and replies."
      actions={(
        <div className="flex gap-1" role="group" aria-label="View">
          <Button variant={view === 'board' ? 'primary' : 'secondary'} size="sm" aria-pressed={view === 'board'} leadingIcon={<GridIcon size={16} />} onClick={() => setF({ view: 'board' })}>Board</Button>
          <Button variant={view === 'list' ? 'primary' : 'secondary'} size="sm" aria-pressed={view === 'list'} leadingIcon={<ListIcon size={16} />} onClick={() => setF({ view: 'list' })}>List</Button>
        </div>
      )}>
      <FilterBar search={f.q} onSearch={(v) => setF({ q: v })} searchLabel="Search requests"
        selects={view === 'list' ? [{ label: 'Status', value: status, onChange: (v) => setF({ status: v }), options: [{ value: '', label: 'All statuses' }, ...STATUS_OPTIONS] }] : undefined}
        dirty={filtered} onClear={() => setF({ q: '', status: '' })} />

      <div aria-live="polite">
        {view === 'board' ? (
          board.error && !board.data ? <ErrorState message={messageFor(board.error)} onRetry={board.refetch} />
            : board.loading || !board.data ? <div className="flex gap-4 overflow-hidden" aria-busy="true">{CATERING_STATUSES.map((st) => <Skeleton key={st} className="h-64 w-72 shrink-0" />)}</div>
            : boardEmpty ? <EmptyState title={q ? 'No requests match your search' : 'No catering requests yet'} description={q ? 'Try a different name, email or phrase.' : 'Requests from the catering form appear here.'} />
            : <Board columns={columns} onOpen={open} onMove={(i, st) => void move(i, st)} />
        ) : (
          <DataTable<CateringRequest> caption="Catering requests" columns={columnsDef} rows={list.data?.items ?? []} rowKey={(r) => r.id}
            loading={list.loading} error={list.error && !list.data ? messageFor(list.error) : null} onRetry={list.refetch}
            onRowActivate={(r) => open(r.id)} page={page} pageCount={list.data?.totalPages ?? 1} onPageChange={(p) => setF({ page: String(p) })}
            empty={<EmptyState title={filtered ? 'No requests match these filters' : 'No catering requests yet'} description={filtered ? 'Clear the filters to see everything.' : 'Requests from the catering form appear here.'} action={filtered ? <Button variant="secondary" onClick={() => setF({ q: '', status: '' })}>Clear filters</Button> : undefined} />}
            rowClassName={(r) => cx(r.status === 'new' && 'font-medium')} />
        )}
      </div>

      <CateringDrawer id={f.id || null} onClose={() => setF({ id: '', page: f.page })} onChanged={refetchAll} />
    </AdminPage>
  );
}
