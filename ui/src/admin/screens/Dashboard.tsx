import { useEffect, useMemo, useState } from 'react';
import { DateRangePicker, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { useAuth } from '@/auth/AuthContext';
import { useSettings } from '@/context/SettingsContext';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/lib/api';
import { messageFor } from '@/lib/errors';
import { formatDate, money } from '@/lib/format';
import { isAdmin } from '@/lib/roles';
import { AdminPage, FilterBar } from '@/admin/components';
import { useAdmin } from '@/admin/AdminContext';
import { usePolledQuery, useUrlState } from '@/admin/hooks';
import { RevenueChart, RevenueTable, SPLIT_LABEL, SplitDonut, splitColor, StatusChart, STATUS_COLOR } from '@/admin/dashboard/Charts';
import { AttentionList, KpiCard, OnboardingCard, Panel, RecentOrders, TopDishes } from '@/admin/dashboard/Widgets';
import { needsAttention, revenueSeries, splitSeries, statusSeries, type Onboarding, type Stats } from '@/admin/dashboard/stats';
import { statusLabel } from '@/components/OrderParts';

const RANGES = [
  { value: 'today', label: 'Today' }, { value: '7d', label: 'Last 7 days' }, { value: '30d', label: 'Last 30 days' }, { value: 'custom', label: 'Custom range' },
];

function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

function DashboardSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading dashboard">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}</div>
      <Skeleton className="h-72" />
      <div className="grid gap-4 lg:grid-cols-2"><Skeleton className="h-64" /><Skeleton className="h-64" /></div>
    </div>
  );
}

export default function Dashboard() {
  const s = useSettings();
  const { user } = useAuth();
  const { unseenSince } = useAdmin();
  const [f, setF] = useUrlState({ range: '7d', from: '', to: '' });
  const range = RANGES.some((r) => r.value === f.range) ? f.range : '7d';
  const customReady = range !== 'custom' || (!!f.from && !!f.to && f.from <= f.to);
  const now = useNow(30_000);

  const stats = usePolledQuery<Stats>((signal) => api.get('/api/admin/stats', { query: { range, from: range === 'custom' ? f.from : undefined, to: range === 'custom' ? f.to : undefined }, signal }), [range, f.from, f.to], { enabled: customReady });
  const onboarding = useQuery<Onboarding>((signal) => api.get('/api/admin/onboarding', { signal }), []);

  const d = stats.data;
  const revenue = useMemo(() => (d ? revenueSeries(d.revenueByDay, (date) => formatDate(date, s.locale, { month: 'short', day: 'numeric' })) : []), [d, s.locale]);
  const byStatus = useMemo(() => (d ? statusSeries(d.ordersByStatus) : []), [d]);
  const split = useMemo(() => (d ? splitSeries(d.fulfillmentSplit) : []), [d]);
  const attention = useMemo(() => (d ? needsAttention(d, now) : []), [d, now]);
  const showOnboarding = !!onboarding.data && !onboarding.data.complete;

  return (
    <AdminPage title="Dashboard" description="How the kitchen is doing.">
      <FilterBar selects={[{ label: 'Date range', value: range, onChange: (v) => setF({ range: v, from: '', to: '' }), options: RANGES }]}>
        {range === 'custom' && (
          <div className="block text-sm"><span className="mb-1 block text-text-muted">Dates</span>
            <DateRangePicker value={{ start: f.from, end: f.to }} onChange={(r) => setF({ from: r.start, to: r.end })} locale={s.locale} />
          </div>
        )}
      </FilterBar>

      {showOnboarding && <OnboardingCard data={onboarding.data!} canEdit={isAdmin(user?.role)} />}

      <div aria-live="polite" className="space-y-5">
        {!customReady ? <EmptyState title="Choose a start and end date" description="Pick both dates to see the numbers for that range." />
          : stats.error && !d ? <ErrorState message={messageFor(stats.error)} onRetry={stats.refetch} />
          : stats.loading || !d ? <DashboardSkeleton />
          : (
            <>
              {stats.error && <ErrorState title="Could not refresh" message={messageFor(stats.error)} onRetry={stats.refetch} />}
              <section aria-label="Key figures" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <KpiCard label="Revenue" value={money(d.kpis.revenueCents.value, d.currency, s.locale)} current={d.kpis.revenueCents.value} previous={d.kpis.revenueCents.previous} />
                <KpiCard label="Orders" value={String(d.kpis.orders.value)} current={d.kpis.orders.value} previous={d.kpis.orders.previous} />
                <KpiCard label="Average order value" value={money(d.kpis.averageOrderValueCents.value, d.currency, s.locale)} current={d.kpis.averageOrderValueCents.value} previous={d.kpis.averageOrderValueCents.previous} />
                <KpiCard label="New customers" value={String(d.kpis.newCustomers.value)} current={d.kpis.newCustomers.value} previous={d.kpis.newCustomers.previous} />
              </section>

              <Panel title="Revenue over time" id="rev-h">
                {revenue.length === 0 ? <p className="text-text-muted">No revenue in this period.</p> : <><RevenueChart data={revenue} /><RevenueTable data={revenue} /></>}
                <p className="mt-2 text-sm text-text-muted">Total {money(d.kpis.revenueCents.value, d.currency, s.locale)} across {d.kpis.orders.value} {d.kpis.orders.value === 1 ? 'order' : 'orders'}, cancelled orders excluded.</p>
              </Panel>

              <div className="grid gap-5 lg:grid-cols-2">
                <Panel title="Orders by status" id="status-h">
                  <StatusChart data={byStatus} />
                  <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                    {byStatus.map((p) => <li key={p.status} className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm" style={{ background: STATUS_COLOR[p.status] }} aria-hidden="true" />{statusLabel(p.status)}: {p.count}</li>)}
                  </ul>
                </Panel>
                <Panel title="Pickup vs delivery" id="split-h">
                  <SplitDonut data={split} />
                  <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                    {split.map((p) => <li key={p.fulfillment} className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm" style={{ background: splitColor(p.fulfillment) }} aria-hidden="true" />{SPLIT_LABEL[p.fulfillment]}: {p.count} ({p.share}%), {money(p.revenueCents, d.currency, s.locale)}</li>)}
                  </ul>
                </Panel>
              </div>

              <div className="grid gap-5 lg:grid-cols-2">
                <Panel title="Top dishes" id="top-h"><TopDishes dishes={d.topDishes} currency={d.currency} locale={s.locale} /></Panel>
                <Panel title="Needs attention" id="attn-h"><AttentionList items={attention} /></Panel>
              </div>

              <Panel title="Recent orders" id="recent-h"><RecentOrders orders={d.recentOrders} unseenSince={unseenSince} /></Panel>
            </>
          )}
      </div>
    </AdminPage>
  );
}
