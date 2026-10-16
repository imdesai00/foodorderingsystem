import { useState, type FormEvent } from 'react';
import { minorUnitDigits, req } from '@gl/shared';
import { Honeypot } from '@/components/Honeypot';
import { PageHeader } from '@/components/PageHeader';
import { Button, CheckIcon, DatePicker, FormField, Input, Textarea } from '@/components/ui';
import { useSettings } from '@/context/SettingsContext';
import { usePageMeta } from '@/hooks/usePageMeta';
import { api } from '@/lib/api';
import { ApiHttpError, messageFor } from '@/lib/errors';
import { focusFirstInvalid, issuesToErrors } from '@/lib/form';

const FIELDS = {
  name: { field: 'name', label: 'Name' }, phone: { field: 'phone', label: 'Phone' }, email: { field: 'email', label: 'Email' }, eventDate: { field: 'eventDate', label: 'Event date' },
  eventType: { field: 'eventType', label: 'Event type' }, guests: { field: 'guests', label: 'Number of guests' }, budgetCents: { field: 'budget', label: 'Budget' }, preferences: { field: 'preferences', label: 'Preferences' }, message: { field: 'message', label: 'Message' },
};
const blank = { name: '', phone: '', email: '', eventDate: '', eventType: '', guests: '', budget: '', preferences: '', message: '', website: '' };

/** "1,500.50" -> 150050 (minor units for the shop's currency). Returns undefined for blank, NaN for junk. */
export function toMinorUnits(input: string, digits: number): number | undefined {
  const t = input.replace(/[\s,]/g, '');
  if (!t) return undefined;
  if (!/^\d+(\.\d+)?$/.test(t)) return NaN;
  return Math.round(Number(t) * 10 ** digits);
}

export default function Catering() {
  usePageMeta({ title: 'Catering', description: 'Plan a party, wedding or corporate event with home-cooked food.' });
  const s = useSettings();
  const digits = minorUnitDigits(s.currency, s.locale);
  const [v, setV] = useState(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [failure, setFailure] = useState('');
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  const today = new Date().toISOString().slice(0, 10);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const budget = toMinorUnits(v.budget, digits);
    const body = {
      name: v.name.trim(), phone: v.phone.trim(), email: v.email.trim(), eventDate: v.eventDate, ...(v.eventType.trim() ? { eventType: v.eventType.trim() } : {}),
      guests: v.guests.trim() === '' ? undefined : Number(v.guests), ...(budget !== undefined && !Number.isNaN(budget) ? { budgetCents: budget } : {}),
      ...(v.preferences.trim() ? { preferences: v.preferences.trim() } : {}), message: v.message.trim(), website: v.website,
    };
    const parsed = req.CateringBody.safeParse(body);
    const errs = parsed.success ? {} : issuesToErrors(parsed.error.issues, FIELDS);
    if (Number.isNaN(budget)) errs.budget = 'Enter an amount like 1500 or 1500.50.';
    if (!v.eventDate) errs.eventDate = 'Choose the event date.';
    if (Object.keys(errs).length || !parsed.success) { setErrors(errs); setTimeout(() => focusFirstInvalid(e.currentTarget), 0); return; }
    setErrors({}); setFailure(''); setState('sending');
    try { await api.post('/api/catering', parsed.data); setState('sent'); }
    catch (err) { setState('idle'); setFailure(messageFor(err)); if (err instanceof ApiHttpError) setErrors(err.fieldErrors); }
  };

  return (
    <>
      <PageHeader title="Catering and events" subtitle="Tell us about your event and we will get back to you with ideas and a quote." />
      <div className="container-page grid gap-12 py-12 lg:grid-cols-12">
        <aside className="space-y-6 lg:col-span-4" aria-label="Talk to us">
          <div className="lg:sticky lg:top-28 lg:space-y-6">
            <p className="label-mono text-text-muted">Prefer to talk it through?</p>
            {s.phone && <a href={`tel:${s.phone.replace(/[^+\d]/g, '')}`} className="block whitespace-nowrap font-display text-4xl text-text no-underline hover:underline xl:text-5xl">{s.phone}</a>}
            {s.email && <a href={`mailto:${s.email}`} className="mt-2 inline-flex min-h-touch items-center break-all font-mono text-sm uppercase tracking-[0.08em] text-text">{s.email}</a>}
          </div>
        </aside>
        <div className="lg:col-span-8">
        {state === 'sent' ? (
          <div role="status" className="ticket-lift"><div className="ticket ticket-edge-y scheme-paper flex flex-col items-start gap-4 px-8">
            <span className="stamp text-xl text-success-ink motion-safe:animate-stamp-in"><CheckIcon size={18} />Received</span>
            <h2>Request received</h2><p className="text-text-muted">Thank you. We will contact you at {v.email.trim()} to talk through your event.</p>
          </div></div>
        ) : (
          // The request is a catering order slip: a paper ticket with a mono header, the fields written onto it
          <div className="ticket-lift"><form onSubmit={(e) => void submit(e)} noValidate className="ticket ticket-edge-y scheme-paper relative space-y-5 px-5 sm:px-10" aria-label="Catering request">
            <div className="label-mono flex flex-wrap justify-between gap-2 text-text-muted"><span>Catering request</span><span>{s.businessName}</span></div>
            <hr className="perforation" />
            <Honeypot value={v.website} onChange={(x) => setV((y) => ({ ...y, website: x }))} />
            <div className="grid gap-5 sm:grid-cols-2">
              <FormField label="Name" required error={errors.name}>{(p) => <Input {...p} autoComplete="name" value={v.name} onChange={set('name')} />}</FormField>
              <FormField label="Phone" required error={errors.phone}>{(p) => <Input {...p} type="tel" autoComplete="tel" value={v.phone} onChange={set('phone')} />}</FormField>
            </div>
            <FormField label="Email" required error={errors.email}>{(p) => <Input {...p} type="email" autoComplete="email" value={v.email} onChange={set('email')} />}</FormField>
            <div className="grid gap-5 sm:grid-cols-2">
              <FormField label="Event date" required error={errors.eventDate}>{(p) => <DatePicker {...p} value={v.eventDate} onChange={(d) => setV((x) => ({ ...x, eventDate: d }))} min={today} locale={s.locale} />}</FormField>
              <FormField label="Event type" hint="Wedding, birthday, office lunch…" error={errors.eventType}>{(p) => <Input {...p} value={v.eventType} onChange={set('eventType')} />}</FormField>
              <FormField label="Number of guests" required error={errors.guests}>{(p) => <Input {...p} type="number" inputMode="numeric" min={1} value={v.guests} onChange={set('guests')} />}</FormField>
              <FormField label={`Budget (${s.currency})`} hint="Optional" error={errors.budget}>{(p) => <Input {...p} inputMode="decimal" value={v.budget} onChange={set('budget')} />}</FormField>
            </div>
            <FormField label="Dietary needs and preferences" hint="Optional" error={errors.preferences}>{(p) => <Textarea {...p} rows={3} value={v.preferences} onChange={set('preferences')} />}</FormField>
            <FormField label="Tell us about your event" required error={errors.message}>{(p) => <Textarea {...p} rows={5} value={v.message} onChange={set('message')} />}</FormField>
            {failure && <p role="alert" className="rounded-sm border-2 border-error/50 bg-error/5 p-3 text-error-ink">{failure}</p>}
            <hr className="perforation" />
            <Button type="submit" size="lg" loading={state === 'sending'} loadingLabel="Sending">Send request</Button>
          </form></div>
        )}
        </div>
      </div>
    </>
  );
}
