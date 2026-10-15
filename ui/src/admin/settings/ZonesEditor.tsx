import { useState } from 'react';
import { LIMITS } from '@gl/shared';
import { Button, ChevronDownIcon, ChevronUpIcon, CloseIcon, FormField, IconButton, Input, PlusIcon, TrashIcon } from '@/components/ui';
import { moveItem } from '@/admin/content/reorder';
import { MoneyField } from './fields';
import { parsePostalCodes, type Zone } from './logic';

function PostalCodes({ zoneName, codes, onChange, error }: { zoneName: string; codes: string[]; onChange: (c: string[]) => void; error?: string }) {
  const [text, setText] = useState('');
  const [note, setNote] = useState<string>();
  const commit = (value: string) => {
    if (!value.trim()) return;
    const { codes: added, rejected } = parsePostalCodes(value, codes);
    if (added.length) onChange([...codes, ...added]);
    setNote(rejected.length ? `Not added (2 to 20 characters): ${rejected.join(', ')}` : undefined);
    setText('');
  };
  return (
    <FormField label="Postal codes" hint="Type or paste codes separated by commas, then press Enter." error={error ?? note}>
      {({ required: _r, ...p }) => (
        <div className="space-y-2">
          {codes.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label={`Postal codes for ${zoneName || 'this zone'}`}>
              {codes.map((c) => (
                <li key={c} className="inline-flex items-center gap-1 rounded-full border border-border-strong bg-surface py-0.5 pl-3 pr-1 text-sm">
                  {c}
                  <button type="button" aria-label={`Remove postal code ${c}`} onClick={() => onChange(codes.filter((x) => x !== c))} className="inline-flex h-7 w-7 items-center justify-center rounded-full hover:bg-surface-raised"><CloseIcon size={14} /></button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <Input {...p} value={text} onChange={(e) => setText(e.target.value)} placeholder="Add postal codes"
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); commit(text); } }}
              onPaste={(e) => { const t = e.clipboardData.getData('text'); if (/[,;\n]/.test(t)) { e.preventDefault(); commit(t); } }}
              onBlur={() => commit(text)} />
            <Button variant="secondary" onClick={() => commit(text)}>Add</Button>
          </div>
        </div>
      )}
    </FormField>
  );
}

export function ZonesEditor({ zones, onChange, digits, currency, errors }: { zones: Zone[]; onChange: (z: Zone[]) => void; digits: number; currency: string; errors: Record<string, string> }) {
  const update = (i: number, patch: Partial<Zone>) => onChange(zones.map((z, k) => (k === i ? { ...z, ...patch } : z)));
  return (
    <div className="space-y-4">
      {zones.length === 0 && <p className="text-text-muted">No delivery zones. Without a zone, delivery is not offered.</p>}
      <ul className="space-y-4">
        {zones.map((z, i) => (
          <li key={i} className="space-y-3 rounded-lg border border-border bg-surface p-4" aria-label={z.name || `Zone ${i + 1}`}>
            <div className="flex flex-wrap items-end gap-3">
              <FormField label="Zone name" error={errors[`deliveryZones.${i}.name`]} className="min-w-48 flex-1">
                {({ required: _r, ...p }) => <Input {...p} value={z.name} maxLength={LIMITS.name} onChange={(e) => update(i, { name: e.target.value })} />}
              </FormField>
              <div className="flex gap-1">
                <IconButton label={`Move ${z.name || `zone ${i + 1}`} up`} disabled={i === 0} onClick={() => onChange(moveItem(zones, i, i - 1))}><ChevronUpIcon size={18} /></IconButton>
                <IconButton label={`Move ${z.name || `zone ${i + 1}`} down`} disabled={i === zones.length - 1} onClick={() => onChange(moveItem(zones, i, i + 1))}><ChevronDownIcon size={18} /></IconButton>
                <IconButton label={`Remove ${z.name || `zone ${i + 1}`}`} variant="ghost" onClick={() => onChange(zones.filter((_, k) => k !== i))}><TrashIcon size={18} /></IconButton>
              </div>
            </div>
            <PostalCodes zoneName={z.name} codes={z.postalCodes} onChange={(postalCodes) => update(i, { postalCodes })} error={errors[`deliveryZones.${i}.postalCodes`]} />
            <div className="grid gap-3 sm:grid-cols-2">
              <MoneyField label="Delivery fee" cents={z.feeCents} digits={digits} currency={currency} onChange={(feeCents) => update(i, { feeCents })} error={errors[`deliveryZones.${i}.feeCents`]} />
              <MoneyField label="Minimum order" cents={z.minOrderCents} digits={digits} currency={currency} onChange={(minOrderCents) => update(i, { minOrderCents })} error={errors[`deliveryZones.${i}.minOrderCents`]} />
            </div>
          </li>
        ))}
      </ul>
      {errors.deliveryZones && <p role="alert" className="text-sm font-medium text-error">{errors.deliveryZones}</p>}
      <Button variant="secondary" leadingIcon={<PlusIcon size={18} />} disabled={zones.length >= LIMITS.maxDeliveryZones} onClick={() => onChange([...zones, { name: '', postalCodes: [], feeCents: 0, minOrderCents: 0 }])}>Add delivery zone</Button>
      {zones.length > 1 && <p className="text-sm text-text-muted">If a postal code is in more than one zone, the first matching zone in this list applies.</p>}
    </div>
  );
}
