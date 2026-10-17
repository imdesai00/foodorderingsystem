import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { addDays, isValidDateString } from '@gl/shared';
import { cx } from '@/lib/format';
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon } from './icons';

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const parts = (s: string) => s.split('-').map(Number) as [number, number, number];
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const weekday = (s: string) => { const [y, m, d] = parts(s); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
const addMonths = (s: string, n: number) => { const [y, m, d] = parts(s); const t = new Date(Date.UTC(y, m - 1 + n, 1)); return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, Math.min(d, daysIn(t.getUTCFullYear(), t.getUTCMonth() + 1))); };

export interface CalendarProps {
  /** Focus/anchor month, YYYY-MM-DD. */
  month: string;
  selected?: string;
  rangeStart?: string;
  rangeEnd?: string;
  min?: string;
  max?: string;
  isDisabled?: (date: string) => boolean;
  onSelect: (date: string) => void;
  locale?: string;
  autoFocus?: boolean;
}

/** Accessible month grid. Arrow keys move by day/week, PageUp/PageDown by month, Home/End to week start/end. */
export function Calendar({ month, selected, rangeStart, rangeEnd, min, max, isDisabled, onSelect, locale, autoFocus }: CalendarProps) {
  const [cursor, setCursor] = useState(selected || rangeStart || month);
  const [shown, setShown] = useState(cursor.slice(0, 7));
  const grid = useRef<HTMLDivElement>(null);
  const label = useId();
  const [y, m] = shown.split('-').map(Number) as [number, number];
  const disabled = (d: string) => (!!min && d < min) || (!!max && d > max) || !!isDisabled?.(d);

  useEffect(() => { if (autoFocus) grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus(); }, [autoFocus, cursor]);

  const cells = useMemo(() => {
    const lead = weekday(ymd(y, m, 1));
    return [...Array.from({ length: lead }, () => null), ...Array.from({ length: daysIn(y, m) }, (_, i) => ymd(y, m, i + 1))];
  }, [y, m]);

  const moveTo = (d: string) => { setCursor(d); setShown(d.slice(0, 7)); requestAnimationFrame(() => grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus()); };
  const onKey = (e: KeyboardEvent) => {
    const map: Record<string, () => string> = {
      ArrowLeft: () => addDays(cursor, -1), ArrowRight: () => addDays(cursor, 1), ArrowUp: () => addDays(cursor, -7), ArrowDown: () => addDays(cursor, 7),
      PageUp: () => addMonths(cursor, -1), PageDown: () => addMonths(cursor, 1), Home: () => addDays(cursor, -weekday(cursor)), End: () => addDays(cursor, 6 - weekday(cursor)),
    };
    const fn = map[e.key];
    if (fn) { e.preventDefault(); moveTo(fn()); }
  };
  const title = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1)));
  const dow = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 7 + i))));
  const nav = 'inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-surface';

  return (
    <div className="w-72 max-w-full">
      <div className="mb-2 flex items-center justify-between">
        <button type="button" className={nav} aria-label="Previous month" onClick={() => setShown(addMonths(`${shown}-01`, -1).slice(0, 7))}><ChevronLeftIcon size={18} /></button>
        <div id={label} aria-live="polite" className="font-medium">{title}</div>
        <button type="button" className={nav} aria-label="Next month" onClick={() => setShown(addMonths(`${shown}-01`, 1).slice(0, 7))}><ChevronRightIcon size={18} /></button>
      </div>
      <div ref={grid} role="grid" aria-labelledby={label} onKeyDown={onKey}>
        <div role="row" className="grid grid-cols-7 text-center text-xs text-text-muted">{dow.map((d) => <div key={d} role="columnheader" className="py-1">{d}</div>)}</div>
        <div role="presentation" className="grid grid-cols-7">
          {cells.map((d, i) => {
            if (!d) return <div key={`b${i}`} role="gridcell" aria-hidden="true" />;
            const isSel = d === selected || d === rangeStart || d === rangeEnd;
            const inRange = !!rangeStart && !!rangeEnd && d > rangeStart && d < rangeEnd;
            const off = disabled(d);
            const focusable = d === cursor || (!cells.includes(cursor) && d === cells.find(Boolean));
            return (
              <div key={d} role="gridcell" aria-selected={isSel} className={cx('flex justify-center', inRange && 'bg-primary/10')}>
                <button type="button" disabled={off} tabIndex={focusable ? 0 : -1} aria-pressed={isSel}
                  aria-label={new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone: 'UTC' }).format(new Date(Date.UTC(...(parts(d).map((v, k) => (k === 1 ? v - 1 : v)) as [number, number, number]))))}
                  onClick={() => { setCursor(d); onSelect(d); }}
                  className={cx('h-11 w-11 rounded-full text-sm tabular-nums transition-colors disabled:cursor-not-allowed disabled:text-text-muted/50 disabled:line-through', isSel ? 'bg-primary font-semibold text-primary-foreground' : 'hover:bg-surface')}>
                  {parts(d)[2]}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function usePopover() {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); trigger.current?.focus(); } };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  return { open, setOpen, wrap, trigger };
}

const TRIGGER = 'flex min-h-touch w-full items-center justify-between gap-3 rounded border border-border-strong bg-surface-raised px-3 py-2.5 text-left text-base text-text aria-[invalid=true]:border-error disabled:opacity-60';
const fmt = (s: string, locale?: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${s}T00:00:00Z`));

export interface DatePickerProps { value: string; onChange: (date: string) => void; min?: string; max?: string; isDisabled?: (d: string) => boolean; placeholder?: string; id?: string; disabled?: boolean; locale?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean | 'true'; /** Accepted so FormField can spread its props, but not applied: aria-required is not allowed on a button. */ 'aria-required'?: boolean; required?: boolean }
export function DatePicker({ value, onChange, min, max, isDisabled, placeholder = 'Choose a date', id, disabled, locale, 'aria-required': _ar, required: _req, ...aria }: DatePickerProps) {
  void _ar; void _req;
  const { open, setOpen, wrap, trigger } = usePopover();
  const dlg = useId();
  return (
    <div ref={wrap} className="relative">
      <button ref={trigger} type="button" id={id} disabled={disabled} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? dlg : undefined} className={TRIGGER} onClick={() => setOpen((o) => !o)} {...aria}>
        <span className={value ? '' : 'text-text-muted'}>{isValidDateString(value) ? fmt(value, locale) : placeholder}</span>
        <CalendarIcon className="text-text-muted" />
      </button>
      {open && (
        <div id={dlg} role="dialog" aria-label="Choose date" className="absolute z-40 mt-2 rounded-md border border-text bg-surface-raised p-3 shadow-stamp">
          <Calendar month={value || min || new Date().toISOString().slice(0, 10)} selected={value} min={min} max={max} isDisabled={isDisabled} locale={locale} autoFocus onSelect={(d) => { onChange(d); setOpen(false); trigger.current?.focus(); }} />
        </div>
      )}
    </div>
  );
}

export interface DateRange { start: string; end: string }
export interface DateRangePickerProps { value: DateRange; onChange: (r: DateRange) => void; min?: string; max?: string; id?: string; locale?: string; placeholder?: string }
/** Two-click range selection: first click sets the start, second sets the end (swapping if needed). */
export function DateRangePicker({ value, onChange, min, max, id, locale, placeholder = 'Choose dates' }: DateRangePickerProps) {
  const { open, setOpen, wrap, trigger } = usePopover();
  const [pending, setPending] = useState<string | null>(null);
  const dlg = useId();
  const text = value.start && value.end ? `${fmt(value.start, locale)} – ${fmt(value.end, locale)}` : placeholder;
  const pick = (d: string) => {
    if (!pending) { setPending(d); return; }
    const [s, e] = d < pending ? [d, pending] : [pending, d];
    onChange({ start: s, end: e });
    setPending(null);
    setOpen(false);
    trigger.current?.focus();
  };
  return (
    <div ref={wrap} className="relative">
      <button ref={trigger} type="button" id={id} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? dlg : undefined} className={TRIGGER} onClick={() => { setPending(null); setOpen((o) => !o); }}>
        <span className={value.start ? '' : 'text-text-muted'}>{text}</span>
        <CalendarIcon className="text-text-muted" />
      </button>
      {open && (
        <div id={dlg} role="dialog" aria-label="Choose date range" className="absolute z-40 mt-2 rounded-md border border-text bg-surface-raised p-3 shadow-stamp">
          <p className="mb-2 text-sm text-text-muted" aria-live="polite">{pending ? 'Now choose the end date' : 'Choose the start date'}</p>
          <Calendar month={value.start || min || new Date().toISOString().slice(0, 10)} rangeStart={pending ?? value.start} rangeEnd={pending ? undefined : value.end} min={min} max={max} locale={locale} autoFocus onSelect={pick} />
        </div>
      )}
    </div>
  );
}
