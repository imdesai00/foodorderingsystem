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

/**
 * Status timeline built from statusHistory: the kitchen pass rail. Stations are square markers on an ink rail; reached
 * stations are filled, the current one carries a small ticket. `rail` lays it out horizontally from md up (wide spaces);
 * the default is vertical (sidebars, drawers). A cancelled order shows its path and then the cancellation.
 */
export function OrderTimeline({ order, layout = 'vertical' }: { order: Pick<Order, 'status' | 'statusHistory' | 'fulfillment' | 'cancelReason'>; layout?: 'vertical' | 'rail' }) {
  const s = useSettings();
  const at = (st: string) => order.statusHistory.find((h) => h.status === st)?.at;
  const cancelled = order.status === 'cancelled';
  const reached = new Set(order.statusHistory.map((h) => h.status));
  const hint = STEP_HINT(order.fulfillment);
  const items = cancelled ? [...STEPS.filter((x) => reached.has(x)), 'cancelled' as const] : STEPS;
  const rail = layout === 'rail';
  return (
    <ol className={cx('relative', rail ? 'md:grid md:gap-4' : '')} style={rail ? { gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` } : undefined} aria-label="Order progress">
      {items.map((st, i) => {
        const done = reached.has(st);
        const current = st === order.status;
        const next = items[i + 1];
        const filled = done && !!next && reached.has(next);
        return (
          <li key={st} aria-current={current ? 'step' : undefined} className={cx('relative flex gap-4 pb-7 last:pb-0', rail && 'md:flex-col md:gap-3 md:pb-0')}>
            {next && <span aria-hidden="true" className={cx('absolute left-[13px] top-7 h-[calc(100%-1.75rem)] w-1', rail && 'md:left-7 md:top-[13px] md:h-1 md:w-[calc(100%-1.75rem+1rem)]', filled ? 'bg-text' : 'bg-border')} />}
            <span aria-hidden="true" className={cx('relative z-raised flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border-[3px] font-mono text-xs font-bold',
              st === 'cancelled' ? 'border-error bg-error text-background' : done ? 'border-text bg-text text-background' : 'border-border-strong bg-background text-text-muted')}>
              {st === 'cancelled' ? '✕' : done ? '✓' : i + 1}
            </span>
            <div className="min-w-0">
              <p className={cx('font-mono text-sm font-semibold uppercase tracking-[0.08em]', !done && 'text-text-muted', current && !cancelled && 'underline decoration-primary decoration-2 underline-offset-4')}>{LABEL[st]}{current && <span className="sr-only"> (current)</span>}</p>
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
    // The order as a printed receipt: torn edges, mono lines with leader dots, the details under a tear-off line.
    <div className="space-y-5">
      <div className="ticket-lift"><div className="ticket ticket-edge-y scheme-paper px-5 sm:px-8">
        <div className="label-mono flex flex-wrap justify-between gap-2 text-text-muted"><span>{s.businessName}</span><span>Order {order.orderNumber}</span></div>
        <p className="label-mono mt-1 text-text-muted">{formatDateTime(order.createdAt, s.locale)}</p>
        <hr className="perforation my-4" />
        <ul className="space-y-2 font-mono text-sm">
          {order.items.map((l) => <li key={l.dishId} className="flex gap-2 [align-items:last_baseline]"><span className="tabular text-text-muted">{l.quantity}×</span><span>{l.name}</span><span aria-hidden="true" className="leader" /><span className="tabular">{money(l.lineTotalCents, order.currency, s.locale)}</span></li>)}
        </ul>
        <hr className="perforation my-4" />
        <TotalsList quote={{ currency: order.currency, subtotalCents: order.subtotalCents, deliveryFeeCents: order.deliveryFeeCents, taxCents: order.taxCents, totalCents: order.totalCents, zoneName: order.deliveryZoneName }} locale={s.locale} />
        <hr className="perforation my-4" />
      <dl className="grid gap-4 text-sm [overflow-wrap:anywhere] sm:grid-cols-2">
        <div><dt className="label-mono mb-1 text-text-muted">{order.fulfillment === 'pickup' ? 'Pickup' : 'Delivery to'}</dt><dd>{order.pickupSlot ? <>{formatDate(order.pickupSlot.date, s.locale, { dateStyle: 'full' })}<br />{formatTime(order.pickupSlot.start, s.locale)} – {formatTime(order.pickupSlot.end, s.locale)}</> : order.deliveryAddress ? <>{order.deliveryAddress.line1}{order.deliveryAddress.line2 ? `, ${order.deliveryAddress.line2}` : ''}<br />{order.deliveryAddress.city} {order.deliveryAddress.postalCode}</> : null}</dd></div>
        <div><dt className="label-mono mb-1 text-text-muted">Contact</dt><dd>{order.customerName}<br />{order.customerEmail}<br />{order.customerPhone}</dd></div>
        {order.addressNotes && <div className="sm:col-span-2"><dt className="label-mono mb-1 text-text-muted">Notes</dt><dd className="whitespace-pre-wrap">{order.addressNotes}</dd></div>}
      </dl>
      </div></div>
      {children}
    </div>
  );
}
