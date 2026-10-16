import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { addDays, weekdayOf, zonedParts } from '@gl/shared';
import { useAuth } from '@/auth/AuthContext';
import { CartLineRow, STALE_COPY, TotalsList } from '@/cart/CartDrawer';
import { useCart, useQuote } from '@/cart/CartContext';
import { PageHeader } from '@/components/PageHeader';
import { Badge, Button, buttonClasses, CartIcon, CheckIcon, DatePicker, EmptyState, ErrorState, FormField, Input, Radio, Select, Skeleton, Stepper, Textarea } from '@/components/ui';
import { useSettings } from '@/context/SettingsContext';
import { usePageMeta } from '@/hooks/usePageMeta';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/lib/api';
import { bodyFingerprint, emptyCheckout, firstErrorField, validateCheckout, type CheckoutValues } from '@/lib/checkout';
import { ApiHttpError, isCode, messageFor } from '@/lib/errors';
import { focusFirstInvalid } from '@/lib/form';
import { cx, formatTime, money } from '@/lib/format';
import { rememberOrder } from '@/lib/lastOrder';
import type { DeliveryCheck, OrderCreated, Slots } from '@/lib/types';

const STEPS = ['Cart', 'Details', 'Review'];
type Check = { status: 'idle' } | { status: 'checking' } | { status: 'ok'; info: DeliveryCheck } | { status: 'error'; message: string };

export default function Checkout() {
  usePageMeta({ title: 'Checkout', noindex: true });
  const s = useSettings();
  const cart = useCart();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [v, setV] = useState<CheckoutValues>(emptyCheckout);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [check, setCheck] = useState<Check>({ status: 'idle' });
  const [placing, setPlacing] = useState(false);
  const [failure, setFailure] = useState('');
  const [summaryOpen, setSummaryOpen] = useState(false);
  const attempt = useRef<{ fingerprint: string; key: string } | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const set = <K extends keyof CheckoutValues>(k: K, val: CheckoutValues[K]) => { setV((x) => ({ ...x, [k]: val })); setErrors((e) => { if (!e[k]) return e; const { [k]: _gone, ...rest } = e; void _gone; return rest; }); };

  // Prefill from the account once, without overwriting what the person already typed.
  useEffect(() => { if (user) setV((x) => ({ ...x, name: x.name || user.name, email: x.email || user.email, phone: x.phone || user.phone || '' })); }, [user]);

  const delivery = v.fulfillment === 'delivery';
  const quoteFulfillment = delivery && check.status === 'ok' ? 'delivery' : 'pickup';
  const quoteState = useQuote(cart.lines, { fulfillment: quoteFulfillment, postalCode: quoteFulfillment === 'delivery' ? v.postalCode.trim() : undefined, trigger: step });
  const { quote } = quoteState;
  const stale = quote?.lines.filter((l) => l.status !== 'ok') ?? [];

  // ---- pickup slots ----
  const today = zonedParts(new Date(), s.timezone).date;
  const lastDay = addDays(today, s.pickupSlots.daysAhead);
  const dayClosed = (d: string) => s.closures.some((c) => c.date === d) || !!s.weeklyHours.find((h) => h.day === weekdayOf(d))?.closed;
  const slots = useQuery((signal) => api.get<Slots>('/api/fulfillment/slots', { signal, query: { date: v.slotDate } }), [v.slotDate], { enabled: !delivery && !!v.slotDate });

  useEffect(() => { headingRef.current?.focus(); }, [step]);

  // ---- delivery zone check ----
  const runCheck = async (postal = v.postalCode) => {
    const code = postal.trim();
    if (!code) { setErrors((e) => ({ ...e, postalCode: 'Enter your postal code.' })); return; }
    setCheck({ status: 'checking' });
    try { setCheck({ status: 'ok', info: await api.post<DeliveryCheck>('/api/fulfillment/check-delivery', { postalCode: code }) }); setErrors((e) => { const { postalCode: _p, ...rest } = e; void _p; return rest; }); }
    catch (err) { setCheck({ status: 'error', message: messageFor(err) }); }
  };
  const saved = user?.savedAddresses ?? [];
  const applySaved = (id: string) => {
    const a = saved.find((x) => x.id === id);
    if (!a) return;
    setV((x) => ({ ...x, line1: a.line1, line2: a.line2 ?? '', city: a.city, postalCode: a.postalCode }));
    void runCheck(a.postalCode);
  };

  // ---- navigation between steps ----
  const minimumMet = !quote || quote.minimum.met;
  const canLeaveCart = cart.lines.length > 0 && !!quote && stale.length === 0 && minimumMet && s.ordersOpen;
  const toDetails = () => { setFailure(''); setStep(1); };
  const validate = () => {
    if (delivery && check.status !== 'ok') { setErrors({ postalCode: 'Check that we deliver to your postal code.' }); setTimeout(() => focusFirstInvalid(), 0); return false; }
    const r = validateCheckout(v, cart.lines);
    if (!r.ok) { setErrors(r.errors); setTimeout(() => focusFirstInvalid(), 0); return false; }
    setErrors({});
    return true;
  };
  const toReview = () => { if (validate()) { setFailure(''); setStep(2); } };

  const place = async () => {
    const r = validateCheckout(v, cart.lines);
    if (!r.ok) { setErrors(r.errors); setStep(1); return; }
    // One Idempotency-Key per distinct order: a retry of the SAME order (flaky network, double click) reuses it.
    const fingerprint = bodyFingerprint(r.body);
    if (attempt.current?.fingerprint !== fingerprint) attempt.current = { fingerprint, key: crypto.randomUUID() };
    setPlacing(true); setFailure('');
    try {
      const res = await api.post<OrderCreated>('/api/orders', r.body, { headers: { 'Idempotency-Key': attempt.current.key } });
      rememberOrder({ orderNumber: res.order.orderNumber, id: res.order.id, token: res.guestAccessToken });
      cart.clear();
      navigate(`/order/confirmation/${res.order.orderNumber}`, { replace: true, state: { order: res.order, token: res.guestAccessToken } });
    } catch (err) {
      setPlacing(false);
      setFailure(messageFor(err));
      if (!(err instanceof ApiHttpError)) return;
      if (err.code === 'IDEMPOTENCY_KEY_REUSED') attempt.current = null;
      if (err.code === 'ORDER_SLOT_UNAVAILABLE') { set('slotStart', ''); setErrors({ slotStart: 'That time was just taken. Please choose another.' }); setStep(1); slots.refetch(); }
      else if (err.code === 'ORDER_OUT_OF_DELIVERY_ZONE') { setCheck({ status: 'error', message: messageFor(err) }); setStep(1); }
      else if (isCode(err, 'ORDER_UNKNOWN_DISH', 'ORDER_DISH_UNAVAILABLE', 'ORDER_BELOW_MINIMUM')) { quoteState.refresh(); setStep(0); }
    }
  };

  const fieldProps = (k: keyof CheckoutValues) => ({ value: v[k], onChange: (e: { target: { value: string } }) => set(k, e.target.value as never) });

  if (cart.lines.length === 0) {
    return (<><PageHeader title="Checkout" /><div className="container-page py-16"><EmptyState icon={<CartIcon size={32} />} title="Your cart is empty" description="Add a few dishes and come back to check out." action={<Link to="/menu" className={cx(buttonClasses('primary'), 'no-underline hover:no-underline')}>Browse the menu</Link>} /></div></>);
  }

  const summary = (
    <div className="space-y-4">
      <h2 className="label-mono font-sans text-text-muted">Order summary</h2>
      {!quote ? <Skeleton className="h-32 w-full" /> : (
        <>
          <ul className="space-y-1.5 font-mono text-sm">{quote.lines.filter((l) => l.status === 'ok').map((l) => <li key={l.dishId} className="flex gap-2"><span className="tabular text-text-muted">{l.quantity}×</span><span>{l.name}</span><span aria-hidden="true" className="leader" /><span className="tabular">{money(l.lineTotalCents ?? 0, quote.currency, s.locale)}</span></li>)}</ul>
          <hr className="perforation" />
          <TotalsList quote={quote} locale={s.locale} />
          {delivery && check.status !== 'ok' && <p className="text-sm text-text-muted">Delivery fee is added once we check your postal code.</p>}
          {!quote.minimum.met && <p className="text-sm text-warning-ink">Minimum order: {money(quote.minimum.requiredCents, quote.currency, s.locale)}.</p>}
        </>
      )}
    </div>
  );

  return (
    <>
      <PageHeader title="Checkout" crumbs={[{ label: 'Home', to: '/' }, { label: 'Menu', to: '/menu' }, { label: 'Checkout' }]} />
      <div className="container-page grid gap-10 py-8 pb-32 lg:grid-cols-[1fr_24rem] lg:pb-12">
        <div className="min-w-0 space-y-8">
          <Stepper steps={STEPS} current={step} />
          <h2 ref={headingRef} tabIndex={-1} className="text-5xl outline-none">{step === 0 ? 'Review your cart' : step === 1 ? 'Your details' : 'Review and place your order'}</h2>
          {!s.ordersOpen && <p role="alert" className="rounded-sm border-2 border-warning/50 bg-warning/10 p-4 font-medium text-warning-ink">{s.closedMessage || 'We are not taking orders right now.'}</p>}
          {failure && <p role="alert" className="rounded-sm border-2 border-error/50 bg-error/5 p-4 font-medium text-error-ink">{failure}</p>}

          {step === 0 && (
            <section aria-label="Cart review">
              {quoteState.error && !quote ? <ErrorState message={messageFor(quoteState.error)} onRetry={quoteState.refresh} />
                : !quote ? <Skeleton className="h-48 w-full" />
                : (
                  <>
                    <div className="ticket-lift"><ul className="ticket ticket-edge-y scheme-paper divide-y divide-dashed divide-border px-5 sm:px-8">
                      {quote.lines.map((l) => <CartLineRow key={l.dishId} line={l} qty={cart.lines.find((x) => x.dishId === l.dishId)?.quantity ?? l.quantity} locale={s.locale} currency={quote.currency} onQty={(n) => cart.setQuantity(l.dishId, n)} onRemove={() => cart.remove(l.dishId)} />)}
                    </ul></div>
                    {stale.length > 0 && <div role="alert" className="mt-4 space-y-2 rounded-sm border-2 border-error/50 bg-error/5 p-4"><p className="font-medium text-error-ink">{stale.length === 1 ? 'One item in your cart needs attention' : `${stale.length} items in your cart need attention`}</p><ul className="text-sm">{stale.map((l) => <li key={l.dishId}>{l.name ?? 'A dish'}: {STALE_COPY[l.status]}</li>)}</ul><Button variant="secondary" size="sm" onClick={() => cart.replace(cart.lines.filter((l) => !stale.some((x) => x.dishId === l.dishId)), { undoable: true })}>Remove {stale.length === 1 ? 'it' : 'them'} and continue</Button></div>}
                    {!minimumMet && quote && <p role="alert" className="mt-4 text-warning-ink">The minimum order is {money(quote.minimum.requiredCents, quote.currency, s.locale)}. Add a little more to continue.</p>}
                  </>
                )}
              <div className="mt-6 flex flex-wrap justify-between gap-3"><Link to="/menu" className="inline-flex min-h-touch items-center font-medium">Add more dishes</Link><Button size="lg" disabled={!canLeaveCart} onClick={toDetails}>Continue to details</Button></div>
            </section>
          )}

          {step === 1 && (
            <form noValidate onSubmit={(e) => { e.preventDefault(); toReview(); }} className="space-y-8" aria-label="Order details">
              <fieldset className="space-y-4"><legend className="mb-2 font-display text-3xl">Contact</legend>
                {!user && <p className="text-sm text-text-muted">Have an account? <Link to="/login" state={{ from: '/order' }}>Log in</Link> to use your saved details. You can also check out as a guest.</p>}
                <FormField label="Full name" required error={errors.name}>{(p) => <Input {...p} autoComplete="name" {...fieldProps('name')} />}</FormField>
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField label="Email" required error={errors.email} hint="We send your confirmation and tracking link here.">{(p) => <Input {...p} type="email" autoComplete="email" {...fieldProps('email')} />}</FormField>
                  <FormField label="Phone" required error={errors.phone}>{(p) => <Input {...p} type="tel" autoComplete="tel" {...fieldProps('phone')} />}</FormField>
                </div>
              </fieldset>

              <fieldset className="space-y-4"><legend className="mb-2 font-display text-3xl">How would you like to get your order?</legend>
                <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Fulfillment">
                  {(['pickup', 'delivery'] as const).map((f) => (
                    <label key={f} className={cx('flex min-h-touch cursor-pointer items-center gap-3 rounded-sm border-2 p-4 transition-colors duration-fast', v.fulfillment === f ? 'border-text bg-text/[0.05] shadow-stamp-sm' : 'border-border-strong bg-surface-raised hover:border-text')}>
                      <input type="radio" name="fulfillment" value={f} checked={v.fulfillment === f} onChange={() => { set('fulfillment', f); setErrors({}); }} className="h-5 w-5 border-border-strong text-primary focus:ring-0" />
                      <span><span className="block font-mono font-semibold uppercase tracking-[0.08em]">{f === 'pickup' ? 'Pickup' : 'Delivery'}</span><span className="text-sm text-text-muted">{f === 'pickup' ? 'Collect it from us' : 'Brought to your door'}</span></span>
                    </label>
                  ))}
                </div>
              </fieldset>

              {!delivery ? (
                <fieldset className="space-y-4"><legend className="mb-2 font-display text-3xl">Pickup time</legend>
                  <FormField label="Date" required error={errors.slotDate}>{(p) => <DatePicker {...p} value={v.slotDate} onChange={(d) => { setV((x) => ({ ...x, slotDate: d, slotStart: '' })); setErrors({}); }} min={today} max={lastDay} isDisabled={dayClosed} locale={s.locale} placeholder="Choose a pickup date" />}</FormField>
                  {v.slotDate && (
                    <div>
                      <p id="slot-label" className="mb-2 text-sm font-medium">Time{<span aria-hidden="true" className="ml-0.5 text-error">*</span>}</p>
                      {slots.loading && !slots.data ? <Skeleton className="h-24 w-full" /> : slots.error ? <ErrorState message={messageFor(slots.error)} onRetry={slots.refetch} />
                        : (slots.data?.slots.length ?? 0) === 0 ? <p role="status" className="rounded-sm bg-surface p-4 text-text-muted">{slots.data?.closedReason === 'ORDERS_CLOSED' ? 'We are not taking orders right now.' : 'There are no pickup times left on this day. Please pick another date.'}</p>
                        : (
                          <div role="radiogroup" aria-labelledby="slot-label" aria-invalid={errors.slotStart ? true : undefined} tabIndex={-1} className="grid gap-2 sm:grid-cols-2">
                            {slots.data!.slots.map((sl) => (
                              <Radio key={sl.start} name="slot" disabled={sl.remaining === 0} checked={v.slotStart === sl.start} onChange={() => set('slotStart', sl.start)} className="rounded-sm border border-border-strong bg-surface-raised px-3 font-mono [&:has(:checked)]:border-text [&:has(:checked)]:shadow-stamp-sm"
                                label={<>{formatTime(sl.start, s.locale)} – {formatTime(sl.end, s.locale)}<span className="block text-sm text-text-muted">{sl.remaining === 0 ? 'Fully booked' : sl.remaining <= 2 ? `Only ${sl.remaining} left` : `${sl.remaining} available`}</span></>} />
                            ))}
                          </div>
                        )}
                      {errors.slotStart && <p role="alert" className="mt-2 text-sm font-medium text-error-ink">{errors.slotStart}</p>}
                    </div>
                  )}
                  {s.address && <p className="text-sm text-text-muted">Pickup address: {s.address}</p>}
                </fieldset>
              ) : (
                <fieldset className="space-y-4"><legend className="mb-2 font-display text-3xl">Delivery address</legend>
                  {saved.length > 0 && <FormField label="Use a saved address">{(p) => <Select {...p} value="" onChange={(e) => applySaved(e.target.value)} placeholder="Choose…" options={saved.map((a) => ({ value: a.id, label: `${a.label}: ${a.line1}, ${a.city}` }))} />}</FormField>}
                  <div className="flex items-end gap-3">
                    <FormField label="Postal code" required error={errors.postalCode} className="flex-1">{(p) => <Input {...p} autoComplete="postal-code" value={v.postalCode} onChange={(e) => { set('postalCode', e.target.value); if (check.status !== 'idle') setCheck({ status: 'idle' }); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void runCheck(); } }} />}</FormField>
                    <Button variant="secondary" loading={check.status === 'checking'} loadingLabel="Checking" onClick={() => void runCheck()}>Check</Button>
                  </div>
                  <div aria-live="polite">
                    {check.status === 'ok' && <p className="flex flex-wrap items-center gap-2 rounded-sm bg-success/10 p-3 text-success-ink"><CheckIcon size={18} />We deliver to {check.info.zoneName}. Delivery {money(check.info.feeCents, check.info.currency, s.locale)}, minimum order {money(check.info.minOrderCents, check.info.currency, s.locale)}.</p>}
                    {check.status === 'error' && <p role="alert" className="rounded-sm bg-error/5 p-3 text-error-ink">{check.message}</p>}
                  </div>
                  {check.status === 'ok' && (
                    <>
                      <FormField label="Street address" required error={errors.line1}>{(p) => <Input {...p} autoComplete="address-line1" {...fieldProps('line1')} />}</FormField>
                      <FormField label="Apartment, suite, etc." error={errors.line2}>{(p) => <Input {...p} autoComplete="address-line2" {...fieldProps('line2')} />}</FormField>
                      <FormField label="City" required error={errors.city}>{(p) => <Input {...p} autoComplete="address-level2" {...fieldProps('city')} />}</FormField>
                    </>
                  )}
                </fieldset>
              )}

              <FormField label="Notes for the kitchen or driver" hint="Allergies, gate codes, how to find you…" error={errors.notes}>{(p) => <Textarea {...p} rows={3} maxLength={2000} {...fieldProps('notes')} />}</FormField>
              <div className="flex flex-wrap justify-between gap-3"><Button variant="ghost" onClick={() => setStep(0)}>Back to cart</Button><Button type="submit" size="lg" disabled={!s.ordersOpen}>Continue to review</Button></div>
              {firstErrorField(errors) && <p className="sr-only" role="alert">Please fix the highlighted fields.</p>}
            </form>
          )}

          {step === 2 && (
            <section aria-label="Review" className="space-y-6">
              <div className="ticket-lift"><dl className="ticket ticket-edge-y scheme-paper grid gap-4 px-6 [overflow-wrap:anywhere] sm:grid-cols-2">
                <div><dt className="label-mono mb-1 text-text-muted">Contact</dt><dd>{v.name}<br />{v.email}<br />{v.phone}</dd></div>
                <div><dt className="label-mono mb-1 text-text-muted">{delivery ? 'Delivery to' : 'Pickup'}</dt><dd>{delivery ? <>{v.line1}{v.line2 ? `, ${v.line2}` : ''}<br />{v.city} {v.postalCode}</> : <>{new Intl.DateTimeFormat(s.locale, { dateStyle: 'full', timeZone: 'UTC' }).format(new Date(`${v.slotDate}T00:00:00Z`))}<br />{formatTime(v.slotStart, s.locale)}{slots.data?.slots.find((x) => x.start === v.slotStart) ? ` – ${formatTime(slots.data.slots.find((x) => x.start === v.slotStart)!.end, s.locale)}` : ''}</>}</dd></div>
                {v.notes && <div className="sm:col-span-2"><dt className="label-mono mb-1 text-text-muted">Notes</dt><dd className="whitespace-pre-wrap">{v.notes}</dd></div>}
              </dl></div>
              <p className="text-sm text-text-muted">By placing your order you agree to pay on {delivery ? 'delivery' : 'pickup'}. You will get a confirmation email{user ? '' : ' with a link to track your order'}.</p>
              <div className="flex flex-wrap justify-between gap-3"><Button variant="ghost" onClick={() => setStep(1)} disabled={placing}>Edit details</Button><Button size="lg" loading={placing} loadingLabel="Placing your order" disabled={!s.ordersOpen || !quote || stale.length > 0} onClick={() => void place()}>Place order{quote ? ` · ${money(quote.totalCents, quote.currency, s.locale)}` : ''}</Button></div>
            </section>
          )}
        </div>

        <aside className="hidden lg:block" aria-label="Order summary"><div className="ticket-lift sticky top-28"><div className="ticket ticket-edge-y scheme-paper px-6">{summary}</div></div></aside>
      </div>

      {/* Mobile: collapsible summary above a sticky total bar */}
      <div className="fixed inset-x-0 bottom-0 z-sticky border-t-2 border-text bg-background lg:hidden">
        {summaryOpen && <div id="mobile-summary" className="max-h-[50dvh] overflow-y-auto border-b border-border p-4">{summary}</div>}
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <button type="button" aria-expanded={summaryOpen} aria-controls="mobile-summary" onClick={() => setSummaryOpen((o) => !o)} className="min-h-touch text-left"><span className="block text-xs text-text-muted">{summaryOpen ? 'Hide summary' : 'Show summary'}</span><span className="text-lg font-semibold tabular-nums">{quote ? money(quote.totalCents, quote.currency, s.locale) : '…'}</span></button>
          <Badge tone="neutral">{cart.count} {cart.count === 1 ? 'item' : 'items'}</Badge>
        </div>
      </div>
    </>
  );
}
