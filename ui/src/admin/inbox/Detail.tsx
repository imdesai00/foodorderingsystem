import { useState } from 'react';
import { Badge, Button, ErrorState, Select, Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useSettings } from '@/context/SettingsContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { messageFor } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { Detail } from '@/admin/components';
import { CONTACT_LABEL, CONTACT_TONE, FILTERS, isContactStatus, type ContactMessage } from './logic';
import { RepliesList, ReplyForm } from './Replies';

const STATUS_OPTIONS = FILTERS.filter((f) => f.value);

/** Opening a message is a GET that the API treats as "mark as read"; `onOpened` lets the list and counters catch up. */
export function MessageDetail({ id, onBack, onChanged }: { id: string; onBack: () => void; onChanged: () => void }) {
  const s = useSettings();
  const toast = useToast();
  const q = useQuery<ContactMessage>(async (signal) => {
    const m = await api.get<ContactMessage>(`/api/admin/contact/${id}`, { signal });
    onChanged();
    return m;
  }, [id]);
  const [local, setLocal] = useState<ContactMessage | null>(null);
  const [busy, setBusy] = useState(false);
  const m = local && local.id === id ? local : q.data?.id === id ? q.data : undefined;

  const setStatus = async (status: string) => {
    if (!m || !isContactStatus(status) || status === m.status) return;
    setBusy(true);
    try {
      setLocal(await api.patch<ContactMessage>(`/api/admin/contact/${id}`, { status }));
      toast.success(`Marked as ${CONTACT_LABEL[status].toLowerCase()}`);
      onChanged();
    } catch (e) { toast.error(messageFor(e)); } finally { setBusy(false); }
  };
  const sent = (updated: ContactMessage) => { setLocal(updated); onChanged(); };

  return (
    <section aria-label="Message" className="rounded-lg border border-border bg-surface-raised p-4">
      <Button variant="ghost" size="sm" className="mb-3 lg:hidden" onClick={onBack}>Back to messages</Button>
      {q.error && !m ? <ErrorState message={messageFor(q.error)} onRetry={q.refetch} />
        : !m ? <div className="space-y-3" aria-busy="true"><Skeleton className="h-6 w-1/2" /><Skeleton className="h-24" /></div>
        : (
          <div className="space-y-5">
            <header className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-xl">{m.name}</h2>
                <p className="text-sm text-text-muted">Received <time dateTime={m.createdAt}>{formatDateTime(m.createdAt, s.locale)}</time></p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={CONTACT_TONE[m.status]}>{CONTACT_LABEL[m.status]}</Badge>
                <label className="text-sm"><span className="sr-only">Message status</span>
                  <Select value={m.status} disabled={busy} onChange={(e) => void setStatus(e.target.value)} options={STATUS_OPTIONS} aria-label="Message status" />
                </label>
              </div>
            </header>
            <dl className="grid gap-3 sm:grid-cols-2">
              <Detail label="Email"><a href={`mailto:${m.email}`}>{m.email}</a></Detail>
              <Detail label="Phone">{m.phone ? <a href={`tel:${m.phone}`}>{m.phone}</a> : 'Not given'}</Detail>
            </dl>
            <p className="whitespace-pre-wrap break-words rounded-md bg-surface p-3">{m.message}</p>
            <div className="space-y-3">
              <h3 className="text-lg">Replies</h3>
              <RepliesList replies={m.replies} />
              <ReplyForm<ContactMessage> key={m.id} path={`/api/admin/contact/${m.id}`} recipient={m.email} onSent={sent} />
            </div>
          </div>
        )}
    </section>
  );
}
