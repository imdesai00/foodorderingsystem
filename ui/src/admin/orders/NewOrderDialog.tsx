import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, Checkbox, Combobox, DatePicker, FormField, Input, Modal, QuantityStepper, Radio, Select, Skeleton, Textarea, TrashIcon } from '@/components/ui';
import { useSettings } from '@/context/SettingsContext';
import { useToast } from '@/context/ToastContext';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/lib/api';
import { ApiHttpError, messageFor } from '@/lib/errors';
import { focusFirstInvalid } from '@/lib/form';
import { formatTime, money } from '@/lib/format';
import type { CartQuote, MenuItem, Page, Slots } from '@/lib/types';
import type { AdminOrder } from './logic';
import { newIdempotencyKey } from './logic';
import { addLine, bodyFingerprint, emptyValues, serverFieldErrors, validate, type NewOrderValues } from './newOrder';

/** All pages of the public menu (available dishes only), 100 per request. */
async function fetchMenu(signal: AbortSignal): Promise<MenuItem[]> {
  const first = await api.get<Page<MenuItem>>('/api/menu/items', { query: { limit: 100, page: 1, sort: 'newest' }, signal });
  const rest = await Promise.all(Array.from({ length: Math.max(0, first.totalPages - 1) }, (_, i) => api.get<Page<MenuItem>>('/api/menu/items', { query: { limit: 100, page: i + 2, sort: 'newest' }, signal })));
  return [first, ...rest].flatMap((p) => p.items);
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

const today = (tz: string): string => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export function NewOrderDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (order: AdminOrder) => void }) {
  const s = useSettings();
  const toast = useToast();
  const [v, setV] = useState<NewOrderValues>(emptyValues);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [dish, setDish] = useState('');
  const formRef = useRef<HTMLFormElement>(null);
  // One idempotency key per form session; a changed body after a failed attempt needs a fresh key (same key + new body is rejected).
  const attempt = useRef<{ fingerprint: string; key: string }>({ fingerprint: '', key: newIdempotencyKey() });
  const set = <K extends keyof NewOrderValues>(k: K, val: NewOrderValues[K]) => { setV((p) => ({ ...p, [k]: val })); setErrors((e) => { const { [k as string]: _x, ...rest } = e; void _x; return rest; }); };

  const menu = useQuery(fetchMenu, []);
  const slots = useQuery((signal) => api.get<Slots>('/api/fulfillment/slots', { query: { date: v.date }, signal }), [v.date], { enabled: v.fulfillment === 'pickup' && !!v.date });
  const slotList = slots.data?.date === v.date ? slots.data : undefined;

  const postal = useDebounced(v.postalCode.trim(), 500);
  const quoteBody = v.lines.length > 0 && (v.fulfillment === 'pickup' || postal.length >= 2)
    ? { items: v.lines.map((l) => ({ dishId: l.dishId, quantity: l.quantity })), fulfillment: v.fulfillment, ...(v.fulfillment === 'delivery' ? { postalCode: postal } : {}) } : null;
  const quote = useQuery((signal) => api.post<CartQuote>('/api/cart/quote', quoteBody, { signal }), [JSON.stringify(quoteBody)], { enabled: quoteBody !== null });
  const quoteFresh = quoteBody !== null && quote.data ? quote.data : undefined;
  const quoteError = quoteBody !== null && quote.error instanceof ApiHttpError ? (quote.error.code === 'ORDER_OUT_OF_DELIVERY_ZONE' ? 'We do not deliver to that postal code.' : messageFor(quote.error)) : '';

  const options = (menu.data ?? []).map((d) => ({ value: d.id, label: `${d.name} · ${money(d.priceCents, d.currency, s.locale)}` }));
  const addDish = (id: string) => {
    const d = menu.data?.find((x) => x.id === id);
    if (!d) return;
    set('lines', addLine(v.lines, { dishId: d.id, name: d.name, unitPriceCents: d.priceCents }));
    setDish('');
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    const { errors: errs, body } = validate(v);
    if (Object.keys(errs).length) { setErrors(errs); setTimeout(() => focusFirstInvalid(formRef.current), 0); return; }
    const fp = bodyFingerprint(body);
    if (attempt.current.fingerprint !== fp) attempt.current = { fingerprint: fp, key: newIdempotencyKey() };
    setBusy(true);
    try {
      const order = await api.post<AdminOrder>('/api/admin/orders', body, { headers: { 'Idempotency-Key': attempt.current.key } });
      toast.success(`Order ${order.orderNumber} created.`);
      onCreated(order);
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiHttpError) {
        const fe = serverFieldErrors(err.fieldErrors);
        if (Object.keys(fe).length) { setErrors(fe); setTimeout(() => focusFirstInvalid(formRef.current), 0); }
        setFormError(messageFor(err));
      } else setFormError(messageFor(err));
    }
  };

  const m = (c: number) => money(c, quoteFresh?.currency ?? s.currency, s.locale);
  const open = slotList?.slots ?? [];
  return (
    <Modal open onClose={busy ? () => undefined : onClose} title="New phone / walk-in order" size="lg" closeOnBackdrop={false}
      footer={<div className="flex items-center justify-between gap-3"><p className="text-sm text-text-muted" aria-live="polite">{quoteFresh ? `Total ${m(quoteFresh.totalCents)}` : ''}</p><div className="flex gap-3"><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" form="new-order-form" loading={busy}>Create order</Button></div></div>}>
      <form id="new-order-form" ref={formRef} noValidate onSubmit={(e) => { void submit(e); }} className="space-y-6">
        {formError && <p role="alert" className="rounded border border-error/40 bg-error/10 px-3 py-2 text-sm font-medium text-error-ink">{formError}</p>}

        <fieldset className="space-y-2"><legend className="text-lg">Order taken by</legend>
          <div className="flex flex-wrap gap-x-6">
            <Radio name="origin" label="Phone" checked={v.origin === 'phone'} onChange={() => set('origin', 'phone')} />
            <Radio name="origin" label="Walk-in" checked={v.origin === 'walk-in'} onChange={() => set('origin', 'walk-in')} />
          </div>
        </fieldset>

        <fieldset className="space-y-3"><legend className="text-lg">Customer</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Name" required error={errors.name}>{(p) => <Input {...p} value={v.name} autoComplete="off" onChange={(e) => set('name', e.target.value)} />}</FormField>
            <FormField label="Phone" required error={errors.phone}>{(p) => <Input {...p} type="tel" value={v.phone} autoComplete="off" onChange={(e) => set('phone', e.target.value)} />}</FormField>
            <FormField label="Email" required error={errors.email} className="sm:col-span-2">{(p) => <Input {...p} type="email" value={v.email} autoComplete="off" onChange={(e) => set('email', e.target.value)} />}</FormField>
          </div>
        </fieldset>

        <fieldset className="space-y-3"><legend className="text-lg">Dishes</legend>
          <FormField label="Add a dish" error={errors.lines}>
            {(p) => menu.loading ? <Skeleton className="h-11 w-full" /> : menu.error ? <p className="text-sm text-error">Could not load the menu. <button type="button" className="underline" onClick={menu.refetch}>Retry</button></p>
              : <Combobox {...p} options={options} value={dish} onChange={addDish} placeholder="Search the menu" emptyText="No matching dish" />}
          </FormField>
          {v.lines.length > 0 && (
            <ul className="divide-y divide-border rounded-lg border border-border" aria-label="Order lines">
              {v.lines.map((l) => (
                <li key={l.dishId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2">
                  <span className="min-w-0 flex-1">{l.name} <span className="text-sm text-text-muted">{money(l.unitPriceCents, s.currency, s.locale)}</span></span>
                  <QuantityStepper label={`Quantity of ${l.name}`} value={l.quantity} min={1} max={99} onChange={(n) => set('lines', v.lines.map((x) => (x.dishId === l.dishId ? { ...x, quantity: n } : x)))} />
                  <Button size="sm" variant="ghost" aria-label={`Remove ${l.name}`} onClick={() => set('lines', v.lines.filter((x) => x.dishId !== l.dishId))}><TrashIcon size={16} /></Button>
                </li>
              ))}
            </ul>
          )}
        </fieldset>

        <fieldset className="space-y-3"><legend className="text-lg">Fulfillment</legend>
          <div className="flex flex-wrap gap-x-6">
            <Radio name="fulfillment" label="Pickup" checked={v.fulfillment === 'pickup'} onChange={() => set('fulfillment', 'pickup')} />
            <Radio name="fulfillment" label="Delivery" checked={v.fulfillment === 'delivery'} onChange={() => set('fulfillment', 'delivery')} />
          </div>
          {v.fulfillment === 'pickup' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Pickup date" required error={errors.date}>{(p) => <DatePicker {...p} value={v.date} min={today(s.timezone)} locale={s.locale} onChange={(d) => { setV((q) => ({ ...q, date: d, slot: '' })); setErrors((e) => { const { date: _d, ...rest } = e; void _d; return rest; }); }} />}</FormField>
              <FormField label="Pickup time" required error={errors.slot} hint={v.date && slotList && open.length === 0 ? (slotList.closedReason ? 'No pickup is possible on that day.' : 'No times are available on that day.') : undefined}>
                {(p) => <Select {...p} value={v.slot} disabled={!v.date || slots.loading || open.length === 0} placeholder={!v.date ? 'Choose a date first' : slots.loading ? 'Loading times…' : 'Choose a time'}
                  options={open.map((sl) => ({ value: sl.start, label: `${formatTime(sl.start, s.locale)} – ${formatTime(sl.end, s.locale)}${sl.remaining === 0 ? ' (full)' : ` (${sl.remaining} left)`}`, disabled: sl.remaining === 0 && !v.skipAvailabilityChecks }))}
                  onChange={(e) => set('slot', e.target.value)} />}
              </FormField>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Address line 1" required error={errors.line1} className="sm:col-span-2">{(p) => <Input {...p} value={v.line1} onChange={(e) => set('line1', e.target.value)} />}</FormField>
              <FormField label="Address line 2">{(p) => <Input {...p} value={v.line2} onChange={(e) => set('line2', e.target.value)} />}</FormField>
              <FormField label="City" required error={errors.city}>{(p) => <Input {...p} value={v.city} onChange={(e) => set('city', e.target.value)} />}</FormField>
              <FormField label="Postal code" required error={errors.postalCode || quoteError || undefined}>{(p) => <Input {...p} value={v.postalCode} onChange={(e) => set('postalCode', e.target.value)} />}</FormField>
              {quoteFresh?.zoneName && <p className="self-end pb-2 text-sm text-success" role="status">Delivers to zone {quoteFresh.zoneName}. Fee {m(quoteFresh.deliveryFeeCents)}.</p>}
            </div>
          )}
          <FormField label={v.fulfillment === 'delivery' ? 'Delivery notes' : 'Customer notes'} error={errors.addressNotes}>{(p) => <Textarea {...p} rows={2} value={v.addressNotes} onChange={(e) => set('addressNotes', e.target.value)} />}</FormField>
          <Checkbox label="Walk-in override" description="Skip opening hours, lead time and slot capacity checks (the change is audited)." checked={v.skipAvailabilityChecks} onChange={(e) => set('skipAvailabilityChecks', e.target.checked)} />
        </fieldset>

        <fieldset className="space-y-3"><legend className="text-lg">Details</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Starting status">{(p) => <Select {...p} value={v.initialStatus} options={[{ value: 'confirmed', label: 'Confirmed' }, { value: 'pending', label: 'Pending' }]} onChange={(e) => set('initialStatus', e.target.value as NewOrderValues['initialStatus'])} />}</FormField>
            <Checkbox label="Email the customer a confirmation" checked={v.sendEmail} onChange={(e) => set('sendEmail', e.target.checked)} />
          </div>
          <FormField label="Internal notes">{(p) => <Textarea {...p} rows={2} value={v.internalNotes} onChange={(e) => set('internalNotes', e.target.value)} />}</FormField>
        </fieldset>

        {(quoteFresh || quoteError) && (
          <section aria-label="Price" aria-live="polite" className="rounded-lg bg-surface p-4 text-sm">
            {quoteFresh && (
              <dl className="space-y-1">
                <div className="flex justify-between"><dt className="text-text-muted">Subtotal</dt><dd className="tabular-nums">{m(quoteFresh.subtotalCents)}</dd></div>
                {v.fulfillment === 'delivery' && <div className="flex justify-between"><dt className="text-text-muted">Delivery</dt><dd className="tabular-nums">{m(quoteFresh.deliveryFeeCents)}</dd></div>}
                <div className="flex justify-between"><dt className="text-text-muted">Tax</dt><dd className="tabular-nums">{m(quoteFresh.taxCents)}</dd></div>
                <div className="flex justify-between text-base font-semibold"><dt>Total</dt><dd className="tabular-nums">{m(quoteFresh.totalCents)}</dd></div>
                {!quoteFresh.minimum.met && <p className="pt-1 text-warning">Below the minimum order of {m(quoteFresh.minimum.requiredCents)}.</p>}
                {quoteFresh.hasProblems && <p className="pt-1 text-error">Some dishes are unavailable.</p>}
              </dl>
            )}
            {quoteError && <p className="text-error">{quoteError}</p>}
          </section>
        )}
      </form>
    </Modal>
  );
}
