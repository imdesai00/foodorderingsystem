import { useState, type ReactNode } from 'react';
import { FormField, Input } from '@/components/ui';
import { cx } from '@/lib/format';
import { bpsToPercent, fromMinor, percentToBps, toMinor } from './logic';

/**
 * A text input bound to a number. Typing is free-form; the parsed value goes up on every keystroke (NaN while the text is not
 * a valid number, which the schema then rejects). When the value changes from outside the text follows it.
 */
export function NumericField({ label, value, onChange, format, parse, invalidMessage, hint, error, suffix, inputMode = 'decimal', className, disabled }: {
  label: string; value: number; onChange: (n: number) => void; format: (n: number) => string; parse: (s: string) => number;
  invalidMessage: string; hint?: string; error?: string; suffix?: string; inputMode?: 'decimal' | 'numeric'; className?: string; disabled?: boolean;
}) {
  const [text, setText] = useState(() => (Number.isNaN(value) ? '' : format(value)));
  const [seen, setSeen] = useState(value);
  if (!Object.is(value, seen)) {
    setSeen(value);
    if (!Object.is(parse(text), value)) setText(Number.isNaN(value) ? '' : format(value));
  }
  const invalid = Number.isNaN(value);
  return (
    <FormField label={label} hint={hint} error={error ?? (invalid ? invalidMessage : undefined)} className={className}>
      {({ required: _r, ...p }) => (
        <div className="relative">
          <Input {...p} inputMode={inputMode} value={text} disabled={disabled} className={suffix ? 'pr-12' : undefined}
            onChange={(e) => { const t = e.target.value; setText(t); const n = parse(t); setSeen(n); onChange(n); }} />
          {suffix && <span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-text-muted">{suffix}</span>}
        </div>
      )}
    </FormField>
  );
}

export function MoneyField({ label, cents, onChange, digits, currency, error, hint, className }: {
  label: string; cents: number; onChange: (c: number) => void; digits: number; currency: string; error?: string; hint?: string; className?: string;
}) {
  return (
    <NumericField label={label} value={cents} onChange={onChange} format={(n) => fromMinor(n, digits)} parse={(s) => toMinor(s, digits)}
      invalidMessage={digits === 0 ? 'Enter a whole amount.' : `Enter an amount like 12.${'5'.padEnd(digits, '0')}.`} suffix={currency} error={error} hint={hint} className={className} />
  );
}

export function PercentField({ label, bps, onChange, error, hint, className }: { label: string; bps: number; onChange: (b: number) => void; error?: string; hint?: string; className?: string }) {
  return (
    <NumericField label={label} value={bps} onChange={onChange} format={bpsToPercent} parse={percentToBps} suffix="%"
      invalidMessage="Enter a percentage between 0 and 100, with up to two decimals." error={error} hint={hint} className={className} />
  );
}

export function IntField({ label, value, onChange, error, hint, suffix, className }: { label: string; value: number; onChange: (n: number) => void; error?: string; hint?: string; suffix?: string; className?: string }) {
  return (
    <NumericField label={label} value={value} onChange={onChange} format={String} parse={(s) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : NaN)}
      invalidMessage="Enter a whole number." inputMode="numeric" suffix={suffix} error={error} hint={hint} className={className} />
  );
}

export function Section({ id, title, description, children, className }: { id: string; title: string; description?: string; children: ReactNode; className?: string }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className={cx('scroll-mt-24 space-y-4 rounded-lg border border-border bg-surface-raised p-5', className)}>
      <div>
        <h2 id={`${id}-h`} className="text-xl">{title}</h2>
        {description && <p className="mt-1 text-sm text-text-muted">{description}</p>}
      </div>
      {children}
    </section>
  );
}
