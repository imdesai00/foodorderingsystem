import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { cx } from '@/lib/format';
import { CheckIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from './icons';

// ---------------- Tabs ----------------
export interface TabItem { id: string; label: string; badge?: ReactNode; content: ReactNode; disabled?: boolean }
export interface TabsProps { tabs: TabItem[]; value?: string; defaultValue?: string; onValueChange?: (id: string) => void; label: string; className?: string }

/** WAI-ARIA tabs with automatic activation: arrows/Home/End move and select; only the active tab is in the tab order. */
export function Tabs({ tabs, value, defaultValue, onValueChange, label, className }: TabsProps) {
  const base = useId();
  const [inner, setInner] = useState(defaultValue ?? tabs[0]?.id ?? '');
  const current = value ?? inner;
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const enabled = tabs.filter((t) => !t.disabled);
  const select = (id: string) => { if (value === undefined) setInner(id); onValueChange?.(id); refs.current[id]?.focus(); };
  const onKey = (e: KeyboardEvent) => {
    const i = enabled.findIndex((t) => t.id === current);
    const go = (n: number) => { e.preventDefault(); select(enabled[(n + enabled.length) % enabled.length]!.id); };
    if (e.key === 'ArrowRight') go(i + 1); else if (e.key === 'ArrowLeft') go(i - 1);
    else if (e.key === 'Home') go(0); else if (e.key === 'End') go(enabled.length - 1);
  };
  return (
    <div className={className}>
      <div role="tablist" aria-label={label} onKeyDown={onKey} className="relative flex gap-1 overflow-x-auto border-b border-border">
        {tabs.map((t) => (
          <button key={t.id} ref={(el) => { refs.current[t.id] = el; }} role="tab" type="button" id={`${base}-tab-${t.id}`} aria-selected={t.id === current} aria-controls={`${base}-panel-${t.id}`}
            tabIndex={t.id === current ? 0 : -1} disabled={t.disabled} onClick={() => select(t.id)}
            className={cx('-mb-px inline-flex min-h-touch items-center gap-2 whitespace-nowrap border-b-2 px-4 text-base font-medium transition-colors disabled:opacity-50', t.id === current ? 'border-text text-text' : 'border-transparent text-text-muted hover:text-text')}>
            {t.label}{t.badge}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div key={t.id} role="tabpanel" id={`${base}-panel-${t.id}`} aria-labelledby={`${base}-tab-${t.id}`} hidden={t.id !== current} tabIndex={0} className="pt-4">
          {t.id === current && t.content}
        </div>
      ))}
    </div>
  );
}

// ---------------- Accordion ----------------
export interface AccordionItem { id: string; title: string; content: ReactNode }
export function Accordion({ items, multiple = false, defaultOpen = [], className }: { items: AccordionItem[]; multiple?: boolean; defaultOpen?: string[]; className?: string }) {
  const base = useId();
  const [open, setOpen] = useState<string[]>(defaultOpen);
  const toggle = (id: string) => setOpen((o) => (o.includes(id) ? o.filter((x) => x !== id) : multiple ? [...o, id] : [id]));
  return (
    <div className={cx('divide-y divide-border border-y-2 border-text', className)}>
      {items.map((it) => {
        const isOpen = open.includes(it.id);
        return (
          <div key={it.id}>
            <h3 className="font-sans text-base">
              <button type="button" id={`${base}-h-${it.id}`} aria-expanded={isOpen} aria-controls={`${base}-p-${it.id}`} onClick={() => toggle(it.id)}
                className="flex min-h-touch w-full items-center justify-between gap-4 px-1 py-5 text-left text-lg font-medium text-text hover:bg-text/[0.04]">
                {it.title}
                <ChevronDownIcon className={cx('shrink-0 text-text-muted transition-transform motion-reduce:transition-none', isOpen && 'rotate-180')} />
              </button>
            </h3>
            <div id={`${base}-p-${it.id}`} role="region" aria-labelledby={`${base}-h-${it.id}`} hidden={!isOpen} className="px-1 pb-6 text-text-muted">{isOpen && it.content}</div>
          </div>
        );
      })}
    </div>
  );
}

// ---------------- Breadcrumbs ----------------
export interface Crumb { label: string; to?: string }
export function Breadcrumbs({ items, className }: { items: Crumb[]; className?: string }) {
  return (
    <nav aria-label="Breadcrumb" className={className}>
      <ol className="flex flex-wrap items-center gap-1 text-text-muted">
        {items.map((c, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${c.label}-${i}`} className="flex items-center gap-1">
              {c.to && !last ? <Link to={c.to} className="rounded px-1 py-3 text-text-muted no-underline underline-offset-4 hover:text-text hover:underline">{c.label}</Link> : <span aria-current={last ? 'page' : undefined} className={cx('px-1', last && 'font-medium text-text')}>{c.label}</span>}
              {!last && <ChevronRightIcon size={14} aria-hidden="true" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

// ---------------- Pagination ----------------
export function pageWindow(page: number, total: number): (number | 'gap')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const set = new Set([1, total, page - 1, page, page + 1]);
  if (page <= 3) { set.add(2); set.add(3); set.add(4); }
  if (page >= total - 2) { set.add(total - 1); set.add(total - 2); set.add(total - 3); }
  const nums = [...set].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
  const out: (number | 'gap')[] = [];
  nums.forEach((n, i) => { if (i > 0 && n - nums[i - 1]! > 1) out.push('gap'); out.push(n); });
  return out;
}
export function Pagination({ page, pageCount, onPageChange, className }: { page: number; pageCount: number; onPageChange: (p: number) => void; className?: string }) {
  if (pageCount <= 1) return null;
  const btn = 'inline-flex h-11 min-w-11 items-center justify-center rounded px-3 text-sm font-medium transition-colors disabled:opacity-40';
  return (
    <nav aria-label="Pagination" className={cx('flex flex-wrap items-center justify-center gap-1', className)}>
      <button type="button" className={cx(btn, 'hover:bg-surface')} disabled={page <= 1} onClick={() => onPageChange(page - 1)} aria-label="Previous page"><ChevronLeftIcon size={18} /></button>
      {pageWindow(page, pageCount).map((p, i) => p === 'gap'
        ? <span key={`g${i}`} aria-hidden="true" className="px-1 text-text-muted">…</span>
        : <button key={p} type="button" onClick={() => onPageChange(p)} aria-label={`Page ${p}`} aria-current={p === page ? 'page' : undefined} className={cx(btn, p === page ? 'bg-primary text-primary-foreground' : 'hover:bg-surface')}>{p}</button>)}
      <button type="button" className={cx(btn, 'hover:bg-surface')} disabled={page >= pageCount} onClick={() => onPageChange(page + 1)} aria-label="Next page"><ChevronRightIcon size={18} /></button>
    </nav>
  );
}

// ---------------- Stepper ----------------
export function Stepper({ steps, current, className }: { steps: string[]; current: number; className?: string }) {
  return (
    <ol className={cx('flex items-center gap-2', className)} aria-label="Progress">
      {steps.map((label, i) => {
        const state = i < current ? 'complete' : i === current ? 'current' : 'upcoming';
        return (
          <li key={label} aria-current={state === 'current' ? 'step' : undefined} className="flex flex-1 items-center gap-2 last:flex-none">
            <span className={cx('inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border-2 font-mono text-sm font-semibold', state === 'complete' && 'border-text bg-text text-background', state === 'current' && 'border-text text-text shadow-stamp-sm', state === 'upcoming' && 'border-border-strong text-text-muted')}>
              {state === 'complete' ? <CheckIcon size={16} /> : i + 1}
              <span className="sr-only">{state === 'complete' ? ' (completed)' : state === 'current' ? ' (current step)' : ''}</span>
            </span>
            <span className={cx('font-mono text-xs font-semibold uppercase tracking-[0.08em]', state === 'upcoming' ? 'text-text-muted' : 'text-text', i !== current && 'hidden sm:inline')}>{label}</span>
            {i < steps.length - 1 && <span aria-hidden="true" className={cx('h-0.5 flex-1', i < current ? 'bg-text' : 'border-t-2 border-dashed border-border-strong')} />}
          </li>
        );
      })}
    </ol>
  );
}

// ---------------- QuantityStepper ----------------
export interface QuantityStepperProps { value: number; onChange: (n: number) => void; min?: number; max?: number; label: string; className?: string }
export function QuantityStepper({ value, onChange, min = 1, max = 99, label, className }: QuantityStepperProps) {
  const b = 'inline-flex h-11 w-11 items-center justify-center rounded text-text transition-colors hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40';
  return (
    <div role="group" aria-label={label} className={cx('inline-flex items-center rounded border border-border-strong bg-surface-raised', className)}>
      <button type="button" className={b} aria-label={`Decrease ${label}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}>−</button>
      <output aria-live="polite" aria-label={`${label}: ${value}`} className="min-w-8 text-center font-mono text-base font-semibold tabular-nums">{value}</output>
      <button type="button" className={b} aria-label={`Increase ${label}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}>+</button>
    </div>
  );
}

// ---------------- DropdownMenu ----------------
export interface MenuEntry { label: string; onSelect?: () => void; to?: string; icon?: ReactNode; danger?: boolean; disabled?: boolean }
export function DropdownMenu({ trigger, items, align = 'right', label }: { trigger: (p: { 'aria-haspopup': 'menu'; 'aria-expanded': boolean; 'aria-controls': string; onClick: () => void; ref: (el: HTMLElement | null) => void }) => ReactNode; items: MenuEntry[]; align?: 'left' | 'right'; label: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [triggerEl, setTriggerEl] = useState<HTMLElement | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLElement | null)[]>([]);
  const enabled = items.map((it, i) => (it.disabled ? -1 : i)).filter((i) => i >= 0);

  const close = (returnFocus = true) => { setOpen(false); if (returnFocus) triggerEl?.focus(); };
  useEffect(() => { if (open) itemRefs.current[active]?.focus(); }, [open, active]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node) && !triggerEl?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open, triggerEl]);

  const move = (delta: number) => { const pos = enabled.indexOf(active); setActive(enabled[(pos + delta + enabled.length) % enabled.length]!); };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(enabled[0]!); }
    else if (e.key === 'End') { e.preventDefault(); setActive(enabled[enabled.length - 1]!); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Tab') setOpen(false);
    else if (e.key.length === 1) { const k = e.key.toLowerCase(); const hit = enabled.find((i) => items[i]!.label.toLowerCase().startsWith(k)); if (hit !== undefined) setActive(hit); }
  };
  const choose = (it: MenuEntry) => { if (it.disabled) return; setOpen(false); it.onSelect?.(); };

  return (
    <div className="relative inline-block">
      {trigger({ 'aria-haspopup': 'menu', 'aria-expanded': open, 'aria-controls': id, onClick: () => { setActive(enabled[0] ?? 0); setOpen((o) => !o); }, ref: setTriggerEl })}
      {open && (
        <div ref={menuRef} id={id} role="menu" aria-label={label} onKeyDown={onKey} className={cx('absolute z-40 mt-2 min-w-48 rounded-md border border-text bg-surface-raised py-1 shadow-3', align === 'right' ? 'right-0' : 'left-0')}>
          {items.map((it, i) => {
            const cls = cx('flex min-h-touch w-full items-center gap-3 px-4 py-2 text-left text-base focus:bg-surface', it.danger ? 'text-error' : 'text-text', it.disabled && 'cursor-not-allowed opacity-50');
            return it.to ? (
              <Link key={it.label} to={it.to} role="menuitem" ref={(el) => { itemRefs.current[i] = el; }} tabIndex={-1} className={cx(cls, 'no-underline hover:no-underline')} onClick={() => setOpen(false)}>{it.icon}{it.label}</Link>
            ) : (
              <button key={it.label} type="button" role="menuitem" ref={(el) => { itemRefs.current[i] = el; }} tabIndex={-1} disabled={it.disabled} className={cls} onClick={() => choose(it)}>{it.icon}{it.label}</button>
            );
          })}
        </div>
      )}
    </div>
  );
}
