import { useState } from 'react';
import { Button, Drawer, ErrorState, FormField, MailIcon, PhoneIcon, PrintIcon, Skeleton, Textarea } from '@/components/ui';
import { useToast } from '@/context/ToastContext';
import { useSettings } from '@/context/SettingsContext';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/lib/api';
import { messageFor } from '@/lib/errors';
import { formatDate, formatDateTime, formatTime, money } from '@/lib/format';
import type { Dto } from '@/lib/types';
import { OrderTimeline } from '@/components/OrderParts';
import { Detail } from '@/admin/components';
import { KitchenTicketDialog } from './KitchenTicket';
import { CancelDialog, StatusPill } from './parts';
import { canCancel, customerKeyOf, nextStatus, STATUS_WORD, type AdminOrder } from './logic';

export const patchStatus = (id: string, status: AdminOrder['status'], cancelReason?: string) =>
  api.patch<AdminOrder>(`/api/admin/orders/${id}/status`, { status, ...(cancelReason ? { cancelReason } : {}) });

interface Props {
  orderId: string;
  onClose: () => void;
  /** Called after any change so the list, counts and bell refresh. */
  onChanged: () => void;
  onOpenOrder: (id: string) => void;
}

export function OrderDrawer({ orderId, onClose, onChanged, onOpenOrder }: Props) {
  const q = useQuery((signal) => api.get<AdminOrder>(`/api/admin/orders/${orderId}`, { signal }), [orderId]);
  // Responses to our own changes replace what we show immediately; the parent is told so the list refreshes.
  const [local, setLocal] = useState<AdminOrder | null>(null);
  const order = local && local.id === orderId ? local : q.data?.id === orderId ? q.data : undefined;

  return (
    <Drawer open onClose={onClose} title={order ? `Order ${order.orderNumber}` : 'Order details'} className="sm:max-w-xl">
      {q.error && !order ? <ErrorState message={messageFor(q.error)} onRetry={q.refetch} />
        : !order ? <div className="space-y-3" aria-busy="true" aria-label="Loading order"><Skeleton className="h-8 w-40" /><Skeleton className="h-24 w-full" /><Skeleton className="h-32 w-full" /></div>
        : <DrawerBody order={order} onUpdated={(o) => { setLocal(o); onChanged(); }} onOpenOrder={onOpenOrder} />}
    </Drawer>
  );
}

function DrawerBody({ order, onUpdated, onOpenOrder }: { order: AdminOrder; onUpdated: (o: AdminOrder) => void; onOpenOrder: (id: string) => void }) {
  const s = useSettings();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [ticketOpen, setTicketOpen] = useState(false);
  const next = nextStatus(order.status);
  const m = (c: number) => money(c, order.currency, s.locale);

  const advance = async () => {
    if (!next) return;
    setBusy(true);
    try {
      onUpdated(await patchStatus(order.id, next));
      toast.success(`Order ${order.orderNumber} marked ${STATUS_WORD[next]}.`);
    } catch (e) { toast.error(messageFor(e)); } finally { setBusy(false); }
  };
  const cancel = async (reason: string) => {
    try { onUpdated(await patchStatus(order.id, 'cancelled', reason)); } catch (e) { throw new Error(messageFor(e), { cause: e }); }
    setCancelOpen(false);
    toast.success(`Order ${order.orderNumber} cancelled.`);
  };

  const addr = order.deliveryAddress;
  return (
    <div className="space-y-6">
      <section aria-label="Status" className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <StatusPill status={order.status} />
          <span className="text-sm text-text-muted">Placed {formatDateTime(order.createdAt, s.locale)} · {order.source === 'admin' ? 'phone / walk-in' : order.source}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {next && <Button loading={busy} onClick={() => { void advance(); }}>{`Mark as ${STATUS_WORD[next]}`}</Button>}
          {canCancel(order.status) && <Button variant="secondary" disabled={busy} onClick={() => setCancelOpen(true)}>Cancel order</Button>}
          <Button variant="ghost" leadingIcon={<PrintIcon size={18} />} onClick={() => setTicketOpen(true)}>Kitchen ticket</Button>
        </div>
        {order.status === 'cancelled' && order.cancelReason && <p className="text-sm text-error">Cancelled: {order.cancelReason}</p>}
      </section>

      <section aria-labelledby="od-items" className="space-y-2">
        <h3 id="od-items" className="label-mono font-sans text-text-muted">Items</h3>
        <ul className="divide-y divide-border rounded-lg border border-border">
          {order.items.map((l) => <li key={l.dishId} className="flex justify-between gap-4 px-4 py-2"><span>{l.quantity} × {l.name}</span><span className="tabular-nums">{m(l.lineTotalCents)}</span></li>)}
        </ul>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between"><dt className="text-text-muted">Subtotal</dt><dd className="tabular-nums">{m(order.subtotalCents)}</dd></div>
          {order.fulfillment === 'delivery' && <div className="flex justify-between"><dt className="text-text-muted">Delivery{order.deliveryZoneName ? ` (${order.deliveryZoneName})` : ''}</dt><dd className="tabular-nums">{m(order.deliveryFeeCents)}</dd></div>}
          <div className="flex justify-between"><dt className="text-text-muted">Tax</dt><dd className="tabular-nums">{m(order.taxCents)}</dd></div>
          <div className="flex justify-between text-base font-semibold"><dt>Total</dt><dd className="tabular-nums">{m(order.totalCents)}</dd></div>
        </dl>
      </section>

      <section aria-labelledby="od-contact" className="space-y-2">
        <h3 id="od-contact" className="label-mono font-sans text-text-muted">Contact and fulfillment</h3>
        <dl className="grid gap-4 rounded-lg bg-surface p-4 sm:grid-cols-2">
          <Detail label="Customer">{order.customerName}</Detail>
          <Detail label="Phone"><a className="inline-flex min-h-touch items-center gap-1.5 text-primary underline" href={`tel:${order.customerPhone.replace(/[^+\d]/g, '')}`}><PhoneIcon size={16} />{order.customerPhone}</a></Detail>
          {order.customerEmail && <Detail label="Email"><a className="inline-flex min-h-touch items-center gap-1.5 break-all text-primary underline" href={`mailto:${order.customerEmail}`}><MailIcon size={16} />{order.customerEmail}</a></Detail>}
          <Detail label={order.fulfillment === 'pickup' ? 'Pickup' : 'Delivery'}>
            {order.pickupSlot ? `${formatDate(order.pickupSlot.date, s.locale, { dateStyle: 'full' })}, ${formatTime(order.pickupSlot.start, s.locale)} – ${formatTime(order.pickupSlot.end, s.locale)}` : 'Delivery'}
          </Detail>
          {addr && <Detail label="Address" className="sm:col-span-2">{[addr.line1, addr.line2].filter(Boolean).join(', ')}<br />{addr.city} {addr.postalCode}</Detail>}
          {order.addressNotes && <Detail label="Customer notes" className="sm:col-span-2"><span className="whitespace-pre-wrap">{order.addressNotes}</span></Detail>}
        </dl>
      </section>

      <section aria-labelledby="od-timeline" className="space-y-2">
        <h3 id="od-timeline" className="label-mono font-sans text-text-muted">Status timeline</h3>
        <OrderTimeline order={order} />
      </section>

      <NotesEditor key={order.id} order={order} onUpdated={onUpdated} />
      <OtherOrders order={order} onOpenOrder={onOpenOrder} />

      {cancelOpen && <CancelDialog subject={`order ${order.orderNumber}`} onClose={() => setCancelOpen(false)} onConfirm={cancel} />}
      {ticketOpen && <KitchenTicketDialog order={order} onClose={() => setTicketOpen(false)} />}
    </div>
  );
}

function NotesEditor({ order, onUpdated }: { order: AdminOrder; onUpdated: (o: AdminOrder) => void }) {
  const toast = useToast();
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const value = draft ?? order.internalNotes;
  const dirty = value !== order.internalNotes;
  const save = async () => {
    setSaving(true);
    try {
      onUpdated(await api.patch<AdminOrder>(`/api/admin/orders/${order.id}/notes`, { internalNotes: value }));
      setDraft(null);
      toast.success('Notes saved.');
    } catch (e) { toast.error(messageFor(e)); } finally { setSaving(false); }
  };
  return (
    <section aria-labelledby="od-notes" className="space-y-2">
      <h3 id="od-notes" className="label-mono font-sans text-text-muted">Internal notes</h3>
      <FormField label="Internal notes" hideLabel hint="Only staff see these.">
        {(p) => <Textarea {...p} value={value} maxLength={2000} rows={3} onChange={(e) => setDraft(e.target.value)} />}
      </FormField>
      <Button size="sm" variant="secondary" disabled={!dirty} loading={saving} onClick={() => { void save(); }}>Save notes</Button>
    </section>
  );
}

function OtherOrders({ order, onOpenOrder }: { order: AdminOrder; onOpenOrder: (id: string) => void }) {
  const s = useSettings();
  const key = customerKeyOf(order);
  const q = useQuery((signal) => api.get<Dto<'CustomerDetailDto'>>(`/api/admin/customers/${encodeURIComponent(key)}`, { signal }), [key]);
  const others = (q.data?.orders ?? []).filter((o) => o.id !== order.id);
  return (
    <section aria-labelledby="od-others" className="space-y-2">
      <h3 id="od-others" className="label-mono font-sans text-text-muted">Customer’s other orders</h3>
      {q.error ? <p className="text-sm text-text-muted">Could not load the customer’s other orders. <button type="button" className="text-primary underline" onClick={q.refetch}>Retry</button></p>
        : !q.data ? <Skeleton className="h-12 w-full" />
        : others.length === 0 ? <p className="text-sm text-text-muted">This is their only order.</p>
        : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {others.slice(0, 10).map((o) => (
              <li key={o.id}>
                <button type="button" className="flex min-h-touch w-full items-center justify-between gap-3 px-4 py-2 text-left hover:bg-surface" aria-label={`Open order ${o.orderNumber}`} onClick={() => onOpenOrder(o.id)}>
                  <span><span className="font-medium">{o.orderNumber}</span> <span className="text-sm text-text-muted">{formatDate(o.createdAt, s.locale)}</span></span>
                  <span className="flex items-center gap-3"><span className="tabular-nums">{money(o.totalCents, o.currency, s.locale)}</span><StatusPill status={o.status} /></span>
                </button>
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}

