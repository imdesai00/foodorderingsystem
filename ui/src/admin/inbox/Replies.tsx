import { useState, type FormEvent } from 'react';
import { req } from '@gl/shared';
import { Button, FormField, Input, Textarea } from '@/components/ui';
import { useToast } from '@/context/ToastContext';
import { useSettings } from '@/context/SettingsContext';
import { api } from '@/lib/api';
import { ApiHttpError, messageFor } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { focusFirstInvalid, issuesToErrors } from '@/lib/form';

export interface ReplyEntry { id: string; body: string; sentAt: string; byUserId: string }

export function RepliesList({ replies }: { replies: ReplyEntry[] }) {
  const s = useSettings();
  if (replies.length === 0) return <p className="text-text-muted">No replies sent yet.</p>;
  return (
    <ol className="space-y-3">
      {replies.map((r) => (
        <li key={r.id} className="rounded-md border border-border bg-surface p-3">
          <p className="text-sm text-text-muted"><time dateTime={r.sentAt}>{formatDateTime(r.sentAt, s.locale)}</time></p>
          <p className="mt-1 whitespace-pre-wrap break-words">{r.body}</p>
        </li>
      ))}
    </ol>
  );
}

const FIELDS = { body: { field: 'body', label: 'Reply' }, subject: { field: 'subject', label: 'Subject' } };

/** Sends an email reply (POST `${path}/reply`); the API stores it in `replies` and returns the updated record. */
export function ReplyForm<T>({ path, recipient, withSubject, onSent }: { path: string; recipient: string; withSubject?: boolean; onSent: (updated: T) => void }) {
  const toast = useToast();
  const [body, setBody] = useState('');
  const [subject, setSubject] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const parsed = req.ReplyBody.safeParse({ body, ...(subject.trim() ? { subject } : {}) });
    if (!parsed.success) { setErrors(issuesToErrors(parsed.error.issues, FIELDS)); setTimeout(() => focusFirstInvalid(form), 0); return; }
    setErrors({}); setBusy(true);
    try {
      const updated = await api.post<T>(`${path}/reply`, parsed.data);
      toast.success(`Reply sent to ${recipient}`);
      setBody(''); setSubject('');
      onSent(updated);
    } catch (err) {
      if (err instanceof ApiHttpError && Object.keys(err.fieldErrors).length) { setErrors(err.fieldErrors); setTimeout(() => focusFirstInvalid(form), 0); }
      toast.error(messageFor(err));
    } finally { setBusy(false); }
  };

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="space-y-3" aria-label="Reply by email">
      {withSubject && <FormField label="Subject" hint="Optional" error={errors.subject}>{(p) => <Input {...p} value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={150} />}</FormField>}
      <FormField label="Reply" hint={`Sent by email to ${recipient}`} error={errors.body} required>{(p) => <Textarea {...p} rows={5} value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} />}</FormField>
      <Button type="submit" loading={busy} loadingLabel="Sending reply" disabled={!body.trim()}>Send reply</Button>
    </form>
  );
}
