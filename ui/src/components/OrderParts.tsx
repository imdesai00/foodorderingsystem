import type { ReactNode } from 'react';
import { Badge, type BadgeTone } from '@/components/ui';
import { useSettings } from '@/context/SettingsContext';
import { cx, formatDate, formatDateTime, formatTime, money } from '@/lib/format';
import type { Order } from '@/lib/types';
import { TotalsList } from '@/cart/CartDrawer';

const TONE: Record<Order['status'], BadgeTone> = { pending: 'warning', confirmed: 'info', ready: 'success', completed: 'success', cancelled: 'error' };
const LABEL: Record<Order['status'], string> = { pending: 'Received', confirmed: 'Confirmed', ready: 'Ready', completed: 'Completed', cancelled: 'Cancelled' };
export const statusLabel = (s: Order['status']): string => LABEL[s];

export function StatusBadge({ status }: { status: Order['status'] }) {
  return <Badge tone={TONE[status]}>{LABEL[status]}</Badge>;
}

const STEPS: Order['status'][] = ['pending', 'confirmed', 'ready', 'completed'];
const STEP_HINT = (fulfillment: Order['fulfillment']): Record<string, string> => ({ pending: 'We have your order', confirmed: 'We are preparing it', ready: fulfillment === 'pickup' ? 'Ready for pickup' : 'On its way to you', completed: 'All done' });

/** Status timeline built from statusHistory. A cancelled order shows its path and then the cancellation. */
export function OrderTimeline({ order }: { order: Pick<Order, 'status' | 'statusHistory' | 'fulfillment' | 'cancelReason'> }) {
  const s = useSettings();
  const at = (st: string) => order.statusHistory.find((h) => h.status === st)?.at;
  const cancelled = order.status === 'cancelled';
  const reached = new Set(order.statusHistory.map((h) => h.status));
  const hint = STEP_HINT(order.fulfillment);
  const items = cancelled ? [...STEPS.filter((x) => reached.has(x)), 'cancelled' as const] : STEPS;
  return (
    <ol className="space-y-0" aria-label="Order progress">
      {items.map((st, i) => {
        const done = reached.has(st);
        const current = st === order.status;
        return (
          <li key={st} aria-current={current ? 'step' : undefined} className="relative flex gap-4 pb-6 last:pb-0">
            {i < items.length - 1 && <span aria-hidden="true" className={cx('absolute left-[15px] top-8 h-[calc(100%-2rem)] w-0.5', done && reached.has(items[i + 1]!) ? 'bg-primary' : 'bg-border')} />}
            <span aria-hidden="true" className={cx('relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-sm font-semibold', st === 'cancelled' ? 'border-error bg-error text-background' : done ? 'border-primary bg-primary text-primary-foreground' : 'border-border-strong bg-surface-raised text-text-muted')}>{st === 'cancelled' ? '×' : done ? '✓' : i + 1}</span>
            <div className="min-w-0 pt-0.5">
              <p className={cx('font-medium', !done && 'text-text-muted')}>{LABEL[st]}{current && <span className="sr-only"> (current)</span>}</p>
              <p className="text-sm text-text-muted">{st === 'cancelled' ? (order.cancelReason ?? 'This order was cancelled') : hint[st]}{at(st) ? ` · ${formatDateTime(at(st)!, s.locale)}` : ''}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function OrderSummary({ order, children }: { order: Order; children?: ReactNode }) {
  const s = useSettings();
  return (
    <div className="space-y-5">
      <ul className="divide-y divide-border rounded-lg border border-border bg-surface-raised px-4">
        {order.items.map((l) => <li key={l.dishId} className="flex justify-between gap-4 py-3"><span>{l.quantity} × {l.name}</span><span className="tabular-nums">{money(l.lineTotalCents, order.currency, s.locale)}</span></li>)}
      </ul>
      <TotalsList quote={{ currency: order.currency, subtotalCents: order.subtotalCents, deliveryFeeCents: order.deliveryFeeCents, taxCents: order.taxCents, totalCents: order.totalCents, zoneName: order.deliveryZoneName }} locale={s.locale} className="space-y-1.5" />
      <dl className="grid gap-4 rounded-lg bg-surface p-4 sm:grid-cols-2">
        <div><dt className="text-sm text-text-muted">{order.fulfillment === 'pickup' ? 'Pickup' : 'Delivery to'}</dt><dd>{order.pickupSlot ? <>{formatDate(order.pickupSlot.date, s.locale, { dateStyle: 'full' })}<br />{formatTime(order.pickupSlot.start, s.locale)} – {formatTime(order.pickupSlot.end, s.locale)}</> : order.deliveryAddress ? <>{order.deliveryAddress.line1}{order.deliveryAddress.line2 ? `, ${order.deliveryAddress.line2}` : ''}<br />{order.deliveryAddress.city} {order.deliveryAddress.postalCode}</> : null}</dd></div>
        <div><dt className="text-sm text-text-muted">Contact</dt><dd>{order.customerName}<br />{order.customerEmail}<br />{order.customerPhone}</dd></div>
        {order.addressNotes && <div className="sm:col-span-2"><dt className="text-sm text-text-muted">Notes</dt><dd className="whitespace-pre-wrap">{order.addressNotes}</dd></div>}
      </dl>
      {children}
    </div>
  );
}
