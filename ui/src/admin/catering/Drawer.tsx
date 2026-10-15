import { useState, type FormEvent } from 'react';
import { minorUnitDigits, req } from '@gl/shared';
import { Badge, Button, Drawer, ErrorState, FormField, Input, Select, Skeleton, Textarea } from '@/components/ui';
import { Detail } from '@/admin/components';
import { RepliesList, ReplyForm } from '@/admin/inbox/Replies';
import { useSettings } from '@/context/SettingsContext';
import { useToast } from '@/context/ToastContext';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/lib/api';
import { ApiHttpError, messageFor } from '@/lib/errors';
import { formatDate, formatDateTime, money } from '@/lib/format';
import { focusFirstInvalid, issuesToErrors } from '@/lib/form';
import { fromMinorUnits, STATUS_LABEL, STATUS_OPTIONS, STATUS_TONE, toMinorUnits, type CateringRequest } from './logic';

const FIELDS = { status: { field: 'status', label: 'Status' }, quotedAmountCents: { field: 'quote', label: 'Quote' }, adminNotes: { field: 'notes', label: 'Internal notes' } };

function EditForm({ item, onSaved }: { item: CateringRequest; onSaved: (c: CateringRequest) => void }) {
  const s = useSettings();
  const toast = useToast();
  const digits = minorUnitDigits(s.currency, s.locale);
  const [status, setStatus] = useState<string>(item.status);
  const [quote, setQuote] = useState(fromMinorUnits(item.quotedAmountCents, digits));
  const [notes, setNotes] = useState(item.adminNotes);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const minor = toMinorUnits(quote, digits);
    const patch: Record<string, unknown> = {};
    if (status !== item.status) patch.status = status;
    if (notes !== item.adminNotes) patch.adminNotes = notes;
    if (!Number.isNaN(minor) && minor !== item.quotedAmountCents) patch.quotedAmountCents = minor ?? null;
    const errs: Record<string, string> = {};
    if (Number.isNaN(minor)) errs.quote = `Enter an amount like 1500 or 1500${digits ? '.' + '0'.repeat(digits) : ''}.`;
    if (Object.keys(patch).length === 0 && !errs.quote) { toast.info('Nothing to save yet'); return; }
    const parsed = req.CateringPatchBody.safeParse(patch);
    if (!parsed.success) Object.assign(errs, issuesToErrors(parsed.error.issues, FIELDS));
    if (Object.keys(errs).length) { setErrors(errs); setTimeout(() => focusFirstInvalid(form), 0); return; }
    setErrors({}); setBusy(true);
    try {
      const updated = await api.patch<CateringRequest>(`/api/admin/catering/${item.id}`, parsed.data);
      toast.success('Request updated');
      onSaved(updated);
    } catch (err) {
      if (err instanceof ApiHttpError && Object.keys(err.fieldErrors).length) setErrors(err.fieldErrors);
      toast.error(messageFor(err));
    } finally { setBusy(false); }
  };

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="space-y-3" aria-label="Manage request">
      <FormField label="Status" error={errors.status}>{(p) => <Select {...p} value={status} onChange={(e) => setStatus(e.target.value)} options={STATUS_OPTIONS} />}</FormField>
      <FormField label={`Quote amount (${s.currency})`} hint="Leave empty for no quote" error={errors.quote}>{(p) => <Input {...p} inputMode="decimal" value={quote} onChange={(e) => setQuote(e.target.value)} />}</FormField>
      <FormField label="Internal notes" hint="Only staff see these" error={errors.notes}>{(p) => <Textarea {...p} rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} />}</FormField>
      <Button type="submit" loading={busy} loadingLabel="Saving">Save changes</Button>
    </form>
  );
}

export function CateringDrawer({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
  const s = useSettings();
  const q = useQuery<CateringRequest>((signal) => api.get(`/api/admin/catering/${id}`, { signal }), [id], { enabled: !!id });
  const [local, setLocal] = useState<CateringRequest | null>(null);
  const item = local && local.id === id ? local : q.data?.id === id ? q.data : undefined;
  const saved = (c: CateringRequest) => { setLocal(c); onChanged(); };

  return (
    <Drawer open={!!id} onClose={onClose} title={item ? `Catering: ${item.name}` : 'Catering request'} description={item ? `Received ${formatDateTime(item.createdAt, s.locale)}` : undefined}>
      {q.error && !item ? <ErrorState message={messageFor(q.error)} onRetry={q.refetch} />
        : !item ? <div className="space-y-3" aria-busy="true"><Skeleton className="h-6 w-1/2" /><Skeleton className="h-24" /><Skeleton className="h-40" /></div>
        : (
          <div className="space-y-6">
            <p><Badge tone={STATUS_TONE[item.status]}>{STATUS_LABEL[item.status]}</Badge></p>
            <dl className="grid gap-3 sm:grid-cols-2">
              <Detail label="Name">{item.name}</Detail>
              <Detail label="Event date">{formatDate(item.eventDate, s.locale)}</Detail>
              <Detail label="Email"><a href={`mailto:${item.email}`}>{item.email}</a></Detail>
              <Detail label="Phone"><a href={`tel:${item.phone}`}>{item.phone}</a></Detail>
              <Detail label="Event type">{item.eventType || 'Not given'}</Detail>
              <Detail label="Guests">{item.guests}</Detail>
              <Detail label="Budget">{item.budgetCents === undefined ? 'Not given' : money(item.budgetCents, s.currency, s.locale)}</Detail>
              <Detail label="Quoted">{item.quotedAmountCents === undefined ? 'Not quoted' : money(item.quotedAmountCents, s.currency, s.locale)}</Detail>
              <Detail label="Preferences" className="sm:col-span-2"><span className="whitespace-pre-wrap">{item.preferences || 'None'}</span></Detail>
              <Detail label="Message" className="sm:col-span-2"><span className="whitespace-pre-wrap">{item.message}</span></Detail>
            </dl>
            <EditForm key={item.updatedAt} item={item} onSaved={saved} />
            <section aria-labelledby="cat-replies" className="space-y-3">
              <h3 id="cat-replies" className="text-lg">Replies</h3>
              <RepliesList replies={item.replies} />
              <ReplyForm<CateringRequest> key={item.id} path={`/api/admin/catering/${item.id}`} recipient={item.email} withSubject onSent={saved} />
            </section>
          </div>
        )}
    </Drawer>
  );
}
