import { useState } from 'react';
import { Badge, Button, DataTable, DateRangePicker, Drawer, EmptyState, Input, Select, type Column } from '@/components/ui';
import { AdminPage, Detail, FilterBar } from '@/admin/components';
import { pageOf, usePolledQuery, useUrlState } from '@/admin/hooks';
import { DiffView } from '@/admin/audit/DiffView';
import { useSettings } from '@/context/SettingsContext';
import { useDebounced } from '@/hooks/useDebounced';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/lib/api';
import { messageFor } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import type { Dto, Page } from '@/lib/types';

type Entry = Dto<'AuditEntryDto'>;
type AdminUser = Dto<'AdminUserDto'>;
const LIMIT = 25;

export default function Audit() {
  const s = useSettings();
  const [f, setF] = useUrlState({ q: '', actor: '', action: '', entityType: '', from: '', to: '', page: '1' });
  const page = pageOf(f.page);
  const q = useDebounced(f.q.trim(), 300);
  const action = useDebounced(f.action.trim(), 300);
  const entityType = useDebounced(f.entityType.trim(), 300);
  const rangeOk = (!f.from && !f.to) || (!!f.from && !!f.to && f.from <= f.to);
  const [open, setOpen] = useState<Entry | null>(null);

  // Actors are staff and admins; the audit filter needs their ids.
  const actors = useQuery<AdminUser[]>(async (signal) => {
    const [a, st] = await Promise.all(['admin', 'staff'].map((role) => api.get<Page<AdminUser>>('/api/admin/users', { query: { role, limit: 100 }, signal })));
    return [...a!.items, ...st!.items];
  }, []);

  const res = usePolledQuery<Page<Entry>>((signal) => api.get('/api/admin/audit', { query: { q, actor: f.actor, action, entityType, from: rangeOk ? f.from : '', to: rangeOk ? f.to : '', page, limit: LIMIT }, signal }), [q, f.actor, action, entityType, f.from, f.to, page]);

  const filtered = !!(f.q || f.actor || f.action || f.entityType || f.from || f.to);
  const clear = () => setF({ q: '', actor: '', action: '', entityType: '', from: '', to: '' });

  const columns: Column<Entry>[] = [
    { key: 'at', header: 'When', cell: (e) => <time dateTime={e.createdAt}>{formatDateTime(e.createdAt, s.locale)}</time> },
    { key: 'actor', header: 'Actor', hideOnMobile: true, cell: (e) => <span className="break-all">{e.actorEmail}</span> },
    { key: 'action', header: 'Action', cell: (e) => <Badge>{e.action}</Badge> },
    { key: 'entity', header: 'Entity', hideOnMobile: true, cell: (e) => <>{e.entityType}<span className="block break-all text-xs text-text-muted">{e.entityId}</span></> },
    { key: 'summary', header: 'Summary', cell: (e) => e.summary },
    { key: 'view', header: 'Details', cell: (e) => <Button size="sm" variant="secondary" aria-label={`View changes: ${e.summary}`} onClick={() => setOpen(e)}>View changes</Button> },
  ];

  return (
    <AdminPage title="Audit log" description="A read-only record of who changed what.">
      <FilterBar search={f.q} onSearch={(v) => setF({ q: v })} searchLabel="Search summary, actor or entity id"
        selects={[{ label: 'Actor', value: f.actor, onChange: (v) => setF({ actor: v }), options: [{ value: '', label: 'Anyone' }, ...(actors.data ?? []).map((u) => ({ value: u.id, label: `${u.name} (${u.email})` }))] }]}
        dirty={filtered} onClear={clear}>
        <label className="block text-sm"><span className="mb-1 block text-text-muted">Action</span><Input value={f.action} onChange={(e) => setF({ action: e.target.value })} placeholder="e.g. user.update" className="w-44" /></label>
        <label className="block text-sm"><span className="mb-1 block text-text-muted">Entity type</span><Input value={f.entityType} onChange={(e) => setF({ entityType: e.target.value })} placeholder="e.g. Order" className="w-36" /></label>
        <div className="block text-sm"><span className="mb-1 block text-text-muted">Dates</span><DateRangePicker value={{ start: f.from, end: f.to }} onChange={(r) => setF({ from: r.start, to: r.end })} locale={s.locale} /></div>
      </FilterBar>
      {!rangeOk && <p className="text-sm text-text-muted" role="status">Choose both a start and an end date to filter by date.</p>}

      <div aria-live="polite">
        <DataTable<Entry> caption="Audit log" columns={columns} rows={res.data?.items ?? []} rowKey={(e) => e.id}
          loading={res.loading} error={res.error && !res.data ? messageFor(res.error) : null} onRetry={res.refetch}
          onRowActivate={setOpen} page={page} pageCount={res.data?.totalPages ?? 1} onPageChange={(p) => setF({ page: String(p) })}
          empty={<EmptyState title={filtered ? 'No entries match' : 'Nothing logged yet'} description={filtered ? 'Clear the filters to see every entry.' : 'Changes made in the admin appear here.'} action={filtered ? <Button variant="secondary" onClick={clear}>Clear filters</Button> : undefined} />} />
      </div>

      <Drawer open={!!open} onClose={() => setOpen(null)} title="Audit entry" description={open?.summary} className="md:max-w-3xl">
        {open && (
          <div className="space-y-5">
            <dl className="grid gap-3 sm:grid-cols-2">
              <Detail label="When">{formatDateTime(open.createdAt, s.locale)}</Detail>
              <Detail label="Actor">{open.actorEmail}</Detail>
              <Detail label="Action">{open.action}</Detail>
              <Detail label="Entity">{open.entityType} <span className="break-all text-text-muted">{open.entityId}</span></Detail>
              {open.ip && <Detail label="IP address">{open.ip}</Detail>}
              {open.requestId && <Detail label="Request id"><span className="break-all">{open.requestId}</span></Detail>}
            </dl>
            <section aria-labelledby="diff-h"><h3 id="diff-h" className="mb-2 text-lg">Changes</h3><DiffView before={open.changes.before} after={open.changes.after} /></section>
          </div>
        )}
      </Drawer>
    </AdminPage>
  );
}
