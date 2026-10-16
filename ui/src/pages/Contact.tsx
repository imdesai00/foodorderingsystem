import { useState, type FormEvent } from 'react';
import { req } from '@gl/shared';
import { Honeypot } from '@/components/Honeypot';
import { PageHeader } from '@/components/PageHeader';
import { Button, CheckIcon, FormField, Input, MailIcon, MapPinIcon, PhoneIcon, Textarea, ClockIcon } from '@/components/ui';
import { useSettings } from '@/context/SettingsContext';
import { usePageMeta } from '@/hooks/usePageMeta';
import { api } from '@/lib/api';
import { ApiHttpError, messageFor } from '@/lib/errors';
import { focusFirstInvalid, issuesToErrors } from '@/lib/form';
import { groupHours } from '@/layout/Footer';

const FIELDS = { name: { field: 'name', label: 'Name' }, email: { field: 'email', label: 'Email' }, phone: { field: 'phone', label: 'Phone' }, message: { field: 'message', label: 'Message' } };

export default function Contact() {
  usePageMeta({ title: 'Contact' });
  const s = useSettings();
  const [v, setV] = useState({ name: '', email: '', phone: '', message: '', website: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [failure, setFailure] = useState('');
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  const hours = groupHours(s.weeklyHours, s.locale);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const body = { name: v.name.trim(), email: v.email.trim(), ...(v.phone.trim() ? { phone: v.phone.trim() } : {}), message: v.message.trim(), website: v.website };
    const parsed = req.ContactBody.safeParse(body);
    if (!parsed.success) { setErrors(issuesToErrors(parsed.error.issues, FIELDS)); setTimeout(() => focusFirstInvalid(e.currentTarget), 0); return; }
    setErrors({}); setFailure(''); setState('sending');
    try { await api.post('/api/contact', parsed.data); setState('sent'); }
    catch (err) { setState('idle'); setFailure(messageFor(err)); if (err instanceof ApiHttpError) setErrors(err.fieldErrors); }
  };

  return (
    <>
      <PageHeader title="Contact us" subtitle="Questions, special requests or feedback? We would love to hear from you." />
      <div className="container-page grid gap-12 py-12 lg:grid-cols-12">
        <div className="lg:col-span-7">
        {state === 'sent' ? (
          <div role="status" className="ticket-lift"><div className="ticket ticket-edge-y scheme-paper flex flex-col items-start gap-4 px-8">
            <span className="stamp text-xl text-success-ink motion-safe:animate-stamp-in"><CheckIcon size={18} />Received</span>
            <h2>Thank you, we have your message</h2><p className="text-text-muted">We will reply to {v.email.trim()} as soon as we can.</p>
            <Button variant="secondary" onClick={() => { setV({ name: '', email: '', phone: '', message: '', website: '' }); setState('idle'); }}>Send another message</Button>
          </div></div>
        ) : (
          <form onSubmit={(e) => void submit(e)} noValidate className="relative space-y-5" aria-label="Contact form">
            <Honeypot value={v.website} onChange={(x) => setV((y) => ({ ...y, website: x }))} />
            <div className="grid gap-5 sm:grid-cols-2">
              <FormField label="Name" required error={errors.name}>{(p) => <Input {...p} autoComplete="name" value={v.name} onChange={set('name')} />}</FormField>
              <FormField label="Email" required error={errors.email}>{(p) => <Input {...p} type="email" autoComplete="email" value={v.email} onChange={set('email')} />}</FormField>
            </div>
            <FormField label="Phone" hint="Optional" error={errors.phone}>{(p) => <Input {...p} type="tel" autoComplete="tel" value={v.phone} onChange={set('phone')} />}</FormField>
            <FormField label="Message" required error={errors.message}>{(p) => <Textarea {...p} rows={6} value={v.message} onChange={set('message')} />}</FormField>
            {failure && <p role="alert" className="rounded-sm border-2 border-error/50 bg-error/5 p-3 text-error-ink">{failure}</p>}
            <Button type="submit" size="lg" loading={state === 'sending'} loadingLabel="Sending">Send message</Button>
          </form>
        )}
        </div>
        <aside className="lg:col-span-4 lg:col-start-9" aria-label="Contact details">
          <div className="ticket-lift lg:sticky lg:top-28"><div className="ticket ticket-edge-y scheme-paper space-y-6 px-6">
          <div className="space-y-3">
            <h2 className="text-4xl">{s.businessName}</h2>
            <ul className="space-y-2">
              {s.phone && <li><a href={`tel:${s.phone.replace(/[^+\d]/g, '')}`} className="inline-flex min-h-touch items-center gap-3 text-text"><PhoneIcon className="text-primary-ink" />{s.phone}</a></li>}
              {s.email && <li><a href={`mailto:${s.email}`} className="inline-flex min-h-touch items-center gap-3 break-all text-text"><MailIcon className="text-primary-ink" />{s.email}</a></li>}
              {s.address && <li className="flex items-start gap-3 py-2"><MapPinIcon className="mt-0.5 shrink-0 text-primary" />{s.address}</li>}
            </ul>
          </div>
          {s.weeklyHours.some((h) => !h.closed) && (
            <div><hr className="perforation mb-5" /><h2 className="label-mono mb-3 flex items-center gap-2 font-sans text-text-muted"><ClockIcon size={16} />Opening hours</h2><dl className="space-y-1.5 font-mono text-sm">{hours.map((h) => <div key={h.days} className="flex gap-2"><dt className="text-text-muted">{h.days}</dt><span aria-hidden="true" className="leader" /><dd className="tabular">{h.text}</dd></div>)}</dl></div>
          )}
          </div></div>
        </aside>
      </div>
    </>
  );
}
