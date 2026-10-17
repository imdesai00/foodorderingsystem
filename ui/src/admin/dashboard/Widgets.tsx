import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Badge, Card, CheckIcon } from '@/components/ui';
import { StatusBadge } from '@/components/OrderParts';
import { useSettings } from '@/context/SettingsContext';
import { cx, money } from '@/lib/format';
import { age } from '@/admin/components';
import { changeAria, changeOf, changeText, ONBOARDING_STEPS, type Attention, type Onboarding, type Stats } from './stats';

export function KpiCard({ label, value, current, previous }: { label: string; value: string; current: number; previous: number }) {
  const c = changeOf(current, previous);
  const tone = c.direction === 'up' || c.direction === 'new' ? 'text-success' : c.direction === 'down' ? 'text-error' : 'text-text-muted';
  const glyph = c.direction === 'up' || c.direction === 'new' ? '▲' : c.direction === 'down' ? '▼' : '–';
  return (
    <Card as="section" aria-label={label} className="p-4">
      <h2 className="label-mono font-sans text-text-muted">{label}</h2>
      <p className="mt-2 font-mono text-3xl font-semibold tabular-nums tracking-tight">{value}</p>
      <p className={cx('mt-1 text-sm', tone)}>
        <span aria-hidden="true">{glyph} {changeText(c)} <span className="text-text-muted">vs previous period</span></span>
        <span className="sr-only">{changeAria(c, label)}</span>
      </p>
    </Card>
  );
}

export function Panel({ title, children, className, id }: { title: string; children: ReactNode; className?: string; id?: string }) {
  return (
    <Card as="section" aria-labelledby={id} className={cx('min-w-0 p-4', className)}>
      <h2 id={id} className="label-mono mb-4 border-b border-dashed border-border-strong pb-3 font-sans text-text">{title}</h2>
      {children}
    </Card>
  );
}

export function OnboardingCard({ data, canEdit }: { data: Onboarding; canEdit: boolean }) {
  const done = data.steps.filter((s) => s.done).length;
  return (
    <Panel title="Get your shop ready" id="onboarding-h" className="border-primary/40">
      <p className="mb-3 text-sm text-text-muted">{done} of {data.steps.length} steps done.{canEdit ? '' : ' An administrator can finish the remaining steps.'}</p>
      <ol className="grid gap-2 sm:grid-cols-2">
        {data.steps.map((s) => {
          const meta = ONBOARDING_STEPS[s.key];
          const body = (
            <>
              <span className={cx('grid h-6 w-6 shrink-0 place-items-center rounded-full border', s.done ? 'border-success bg-success/10 text-success-ink' : 'border-border-strong text-transparent')} aria-hidden="true"><CheckIcon size={14} /></span>
              <span className={s.done ? 'text-text-muted line-through' : ''}>{meta.label}</span>
              <span className="sr-only">{s.done ? ', done' : ', not done yet'}</span>
            </>
          );
          return (
            <li key={s.key}>
              {canEdit && !s.done
                ? <Link to={meta.to} className="flex min-h-touch items-center gap-3 rounded-md px-2 hover:bg-surface">{body}</Link>
                : <div className="flex min-h-touch items-center gap-3 px-2">{body}</div>}
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

export function TopDishes({ dishes, currency, locale }: { dishes: Stats['topDishes']; currency: string; locale: string }) {
  if (dishes.length === 0) return <p className="text-text-muted">No dishes sold in this period.</p>;
  return (
    <ol className="divide-y divide-border">
      {dishes.map((d, i) => (
        <li key={d.dishId} className="flex items-center gap-3 py-2">
          <span className="w-5 text-text-muted" aria-hidden="true">{i + 1}</span>
          <Link to={`/admin/menu?dish=${d.dishId}`} className="min-w-0 flex-1 truncate font-medium">{d.name}</Link>
          <span className="text-sm text-text-muted">{d.quantity} sold</span>
          <span className="w-24 text-right text-sm">{money(d.revenueCents, currency, locale)}</span>
        </li>
      ))}
    </ol>
  );
}

export function AttentionList({ items }: { items: Attention[] }) {
  if (items.length === 0) return <p className="text-text-muted">Nothing needs attention right now.</p>;
  return (
    <ul className="divide-y divide-border">
      {items.map((a) => {
        const key = a.kind === 'order' ? a.id : a.kind;
        const row = a.kind === 'order'
          ? { to: `/admin/orders?order=${a.id}`, text: `Order ${a.orderNumber} from ${a.customerName} has been waiting ${a.waitingMinutes} min`, tone: 'warning' as const, tag: 'Pending' }
          : a.kind === 'catering'
            ? { to: '/admin/catering?status=new', text: `${a.count} new catering ${a.count === 1 ? 'request' : 'requests'}`, tone: 'info' as const, tag: 'Catering' }
            : { to: '/admin/inbox?status=new', text: `${a.count} unread ${a.count === 1 ? 'message' : 'messages'}`, tone: 'info' as const, tag: 'Inbox' };
        return (
          <li key={key}>
            <Link to={row.to} className="flex min-h-touch items-center gap-3 py-2 no-underline hover:bg-surface">
              <Badge tone={row.tone}>{row.tag}</Badge>
              <span className="min-w-0 flex-1">{row.text}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function RecentOrders({ orders, unseenSince }: { orders: Stats['recentOrders']; unseenSince: string | null }) {
  const s = useSettings();
  if (orders.length === 0) return <p className="text-text-muted">No orders yet.</p>;
  return (
    <ul className="divide-y divide-border">
      {orders.map((o) => {
        const unseen = !!unseenSince && o.createdAt > unseenSince;
        return (
          <li key={o.id}>
            <Link to={`/admin/orders?order=${o.id}`} className={cx('flex min-h-touch flex-wrap items-center gap-x-3 gap-y-1 px-1 py-2 no-underline hover:bg-surface', unseen && 'bg-primary/5')}>
              <span className="font-medium">{o.orderNumber}</span>
              {unseen && <Badge tone="primary">New</Badge>}
              <span className="min-w-0 flex-1 truncate text-text-muted">{o.customerName}</span>
              <StatusBadge status={o.status} />
              <span className="w-24 text-right">{money(o.totalCents, o.currency, s.locale)}</span>
              <span className="w-14 text-right text-sm text-text-muted">{age(o.createdAt)}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
