import { useEffect, useId, useMemo, useRef, useState, type InputHTMLAttributes, type ReactNode, type Ref, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cx } from '@/lib/format';
import { CheckIcon, ChevronDownIcon } from './icons';

const FIELD = 'block w-full rounded-sm border border-border-strong bg-surface-raised px-3 py-2.5 text-base text-text placeholder:text-text-muted shadow-none transition-colors focus:border-text focus:ring-0 disabled:cursor-not-allowed disabled:bg-surface disabled:opacity-60 aria-[invalid=true]:border-error min-h-touch';

export function Input({ className, type = 'text', ref, ...rest }: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <input ref={ref} type={type} className={cx(FIELD, className)} {...rest} />;
}
export function Textarea({ className, rows = 4, ref, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> }) {
  return <textarea ref={ref} rows={rows} className={cx(FIELD, 'resize-y', className)} {...rest} />;
}

export interface Option { value: string; label: string; disabled?: boolean }

export function Select({ options, placeholder, className, ref, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { options: Option[]; placeholder?: string; ref?: Ref<HTMLSelectElement> }) {
  return (
    <select ref={ref} className={cx(FIELD, 'pr-10', className)} {...rest}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
    </select>
  );
}

interface ChoiceProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'children'> { label: ReactNode; description?: string; ref?: Ref<HTMLInputElement> }

export function Checkbox({ label, description, className, id, ref, ...rest }: ChoiceProps) {
  const auto = useId();
  const inputId = id ?? auto;
  return (
    <div className={cx('flex min-h-touch items-start gap-3 py-2', className)}>
      <input ref={ref} id={inputId} type="checkbox" className="mt-0.5 h-5 w-5 rounded border-border-strong bg-surface-raised text-primary focus:ring-0 focus:ring-offset-0" aria-describedby={description ? `${inputId}-d` : undefined} {...rest} />
      <label htmlFor={inputId} className="cursor-pointer text-base text-text">{label}{description && <span id={`${inputId}-d`} className="block text-sm text-text-muted">{description}</span>}</label>
    </div>
  );
}
export function Radio({ label, description, className, id, ref, ...rest }: ChoiceProps) {
  const auto = useId();
  const inputId = id ?? auto;
  return (
    <div className={cx('flex min-h-touch items-start gap-3 py-2', className)}>
      <input ref={ref} id={inputId} type="radio" className="mt-0.5 h-5 w-5 border-border-strong bg-surface-raised text-primary focus:ring-0 focus:ring-offset-0" aria-describedby={description ? `${inputId}-d` : undefined} {...rest} />
      <label htmlFor={inputId} className="cursor-pointer text-base text-text">{label}{description && <span id={`${inputId}-d`} className="block text-sm text-text-muted">{description}</span>}</label>
    </div>
  );
}

export interface SwitchProps { checked: boolean; onCheckedChange: (v: boolean) => void; label: string; disabled?: boolean; id?: string; className?: string }
export function Switch({ checked, onCheckedChange, label, disabled, id, className }: SwitchProps) {
  return (
    <button type="button" role="switch" id={id} aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onCheckedChange(!checked)}
      className={cx('relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50', checked ? 'border-primary bg-primary' : 'border-border-strong bg-surface', className)}>
      <span aria-hidden="true" className={cx('inline-block h-5 w-5 rounded-full shadow-1 transition-transform motion-reduce:transition-none', checked ? 'translate-x-6 bg-primary-foreground' : 'translate-x-1 bg-text-muted')} />
    </button>
  );
}

export interface ComboboxProps {
  options: Option[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  emptyText?: string;
  id?: string;
  disabled?: boolean;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean | 'true';
  'aria-label'?: string;
  className?: string;
}

/** ARIA 1.2 editable combobox with list autocomplete: type to filter, arrows to move, Enter to choose, Escape to close. */
export function Combobox({ options, value, onChange, placeholder, emptyText = 'No matches', id, disabled, className, ...aria }: ComboboxProps) {
  const auto = useId();
  const inputId = id ?? auto;
  const listId = `${inputId}-list`;
  const selected = options.find((o) => o.value === value);
  const [text, setText] = useState(selected?.label ?? '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);

  const [prevLabel, setPrevLabel] = useState(selected?.label);
  if (selected?.label !== prevLabel) { setPrevLabel(selected?.label); setText(selected?.label ?? ''); }

  const filtered = useMemo(() => {
    const q = text.trim().toLowerCase();
    return !q || q === selected?.label.toLowerCase() ? options : options.filter((o) => o.label.toLowerCase().includes(q));
  }, [options, text, selected?.label]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!wrapRef.current?.contains(e.target as Node)) { setOpen(false); setText(selected?.label ?? ''); } };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open, selected?.label]);

  const choose = (o: Option) => { if (o.disabled) return; onChange(o.value); setText(o.label); setOpen(false); };

  return (
    <div ref={wrapRef} className={cx('relative', className)}>
      <input
        id={inputId} role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list" aria-activedescendant={open && filtered[active] ? `${inputId}-o${active}` : undefined}
        autoComplete="off" disabled={disabled} placeholder={placeholder} value={text} className={cx(FIELD, 'pr-10')} {...aria}
        onChange={(e) => { setText(e.target.value); setOpen(true); setActive(0); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, filtered.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          else if (e.key === 'Home' && open) { e.preventDefault(); setActive(0); }
          else if (e.key === 'End' && open) { e.preventDefault(); setActive(filtered.length - 1); }
          else if (e.key === 'Enter' && open && filtered[active]) { e.preventDefault(); choose(filtered[active]!); }
          else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); setText(selected?.label ?? ''); }
        }}
      />
      <ChevronDownIcon className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-muted" />
      {open && (
        <ul id={listId} role="listbox" className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded border border-border bg-surface-raised py-1 shadow-2">
          {filtered.length === 0 && <li className="px-3 py-2 text-sm text-text-muted" role="presentation">{emptyText}</li>}
          {filtered.map((o, i) => (
            <li key={o.value} id={`${inputId}-o${i}`} role="option" aria-selected={o.value === value} aria-disabled={o.disabled || undefined}
              onMouseDown={(e) => e.preventDefault()} onClick={() => choose(o)} onMouseEnter={() => setActive(i)}
              className={cx('flex min-h-touch cursor-pointer items-center justify-between px-3 py-2 text-base', i === active && 'bg-surface', o.disabled && 'cursor-not-allowed opacity-50')}>
              {o.label}{o.value === value && <CheckIcon size={18} className="text-primary" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
