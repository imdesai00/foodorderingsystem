import { useState } from 'react';
import { Button, FormField, IconButton, Input, PlusIcon, TrashIcon } from '@/components/ui';
import { formatDate } from '@/lib/format';
import { LIMITS } from '@gl/shared';
import { addClosures, expandRange, groupClosures, removeClosureDates, type Closure } from './logic';

export function ClosuresEditor({ closures, onChange, locale, error }: { closures: Closure[]; onChange: (c: Closure[]) => void; locale: string; error?: string }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [localError, setLocalError] = useState<string>();
  const groups = groupClosures(closures);
  const fmt = (d: string) => { try { return formatDate(d, locale); } catch { return formatDate(d); } };

  const add = () => {
    const days = expandRange(from, to);
    if (!from) return setLocalError('Choose the first day of the closure.');
    if (days.length === 0) return setLocalError('The last day must be on or after the first day.');
    if (closures.length + days.length > LIMITS.maxClosures) return setLocalError(`You can have at most ${LIMITS.maxClosures} closed days.`);
    setLocalError(undefined);
    onChange(addClosures(closures, from, to || undefined, reason));
    setFrom(''); setTo(''); setReason('');
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_2fr_auto] xl:items-end">
        <FormField label="From">{({ required: _r, ...p }) => <Input {...p} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}</FormField>
        <FormField label="To (optional)">{({ required: _r, ...p }) => <Input {...p} type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />}</FormField>
        <FormField label="Reason (optional)">{({ required: _r, ...p }) => <Input {...p} value={reason} maxLength={LIMITS.shortText} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Public holiday" />}</FormField>
        <Button variant="secondary" leadingIcon={<PlusIcon size={18} />} onClick={add}>Add closure</Button>
      </div>
      {(localError || error) && <p role="alert" className="text-sm font-medium text-error">{localError ?? error}</p>}
      {groups.length === 0 ? <p className="text-text-muted">No closures. Add public holidays or holidays when you will not take orders.</p> : (
        <ul className="divide-y divide-border rounded border border-border">
          {groups.map((g) => {
            const label = g.from === g.to ? fmt(g.from) : `${fmt(g.from)} to ${fmt(g.to)}`;
            return (
              <li key={g.from} className="flex items-center justify-between gap-3 px-3 py-1.5">
                <span><span className="font-medium">{label}</span>{g.reason && <span className="text-text-muted"> - {g.reason}</span>}{g.dates.length > 1 && <span className="text-text-muted"> ({g.dates.length} days)</span>}</span>
                <IconButton label={`Remove closure ${label}`} size="sm" onClick={() => onChange(removeClosureDates(closures, g.dates))}><TrashIcon size={18} /></IconButton>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
