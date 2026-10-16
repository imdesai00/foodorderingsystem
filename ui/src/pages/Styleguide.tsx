import { useRef, useState } from 'react';
import { useToast } from '@/context/ToastContext';
import {
  Accordion, Avatar, Badge, Breadcrumbs, Button, buttonClasses, Calendar, Card, Checkbox, Combobox, ConfirmDialog, DataTable, DatePicker, DateRangePicker, Drawer, DropdownMenu, EmptyState, ErrorState, FormField,
  IconButton, ImageWithPlaceholder, Input, Modal, Pagination, QuantityStepper, Radio, Select, Sheet, Skeleton, SkeletonText, Spinner, Stepper, Switch, Tabs, Textarea, Tooltip, type Column,
  CartIcon, CheckIcon, CloseIcon, SearchIcon, ICON_BY_KEY, KeyIcon,
} from '@/components/ui';

const COLORS = ['background', 'surface', 'surface-raised', 'text', 'text-muted', 'border', 'border-strong', 'primary', 'primary-hover', 'primary-foreground', 'secondary', 'secondary-foreground', 'accent', 'accent-foreground', 'success', 'warning', 'error', 'info'] as const;
const TYPE = [['text-mega', 'Mega'], ['text-7xl', 'Display 7xl'], ['text-6xl', 'Display 6xl'], ['text-5xl', 'Display 5xl'], ['text-4xl', 'Heading 4xl'], ['text-3xl', 'Heading 3xl'], ['text-2xl', 'Heading 2xl'], ['text-xl', 'Heading xl'], ['text-lg', 'Large lg'], ['text-base', 'Body base'], ['text-sm', 'Small sm'], ['text-xs', 'Caption xs']] as const;
const SAMPLE = { url: '', alt: 'Sample image', width: 600, height: 400, blurDataUrl: '', variants: [] };

interface Row { id: string; name: string; total: string }
const ROWS: Row[] = [{ id: '1', name: 'Sample customer', total: '$24.00' }, { id: '2', name: 'Another customer', total: '$18.50' }];
const COLUMNS: Column<Row>[] = [{ key: 'name', header: 'Customer', cell: (r) => r.name, sortable: true }, { key: 'total', header: 'Total', cell: (r) => r.total, align: 'right' }];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="space-y-4 border-t border-border pt-8"><h2 className="text-2xl">{title}</h2>{children}</section>;
}
function Row_({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="space-y-2"><p className="text-sm font-medium text-text-muted">{label}</p><div className="flex flex-wrap items-center gap-3">{children}</div></div>;
}

function Components() {
  const toast = useToast();
  const [modal, setModal] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [sw, setSw] = useState(true);
  const [qty, setQty] = useState(2);
  const [combo, setCombo] = useState('b');
  const [date, setDate] = useState('2026-07-15');
  const [range, setRange] = useState({ start: '2026-07-10', end: '2026-07-14' });
  const [page, setPage] = useState(3);
  const [sel, setSel] = useState<Set<string>>(new Set(['1']));
  const initial = useRef<HTMLButtonElement>(null);

  return (
    <div className="space-y-8">
      <Section title="Buttons">
        <Row_ label="Variants"><Button>Primary</Button><Button variant="secondary">Secondary</Button><Button variant="ghost">Ghost</Button><Button variant="danger">Danger</Button></Row_>
        <Row_ label="Sizes"><Button size="sm">Small</Button><Button size="md">Medium</Button><Button size="lg">Large</Button></Row_>
        <Row_ label="States"><Button disabled>Disabled</Button><Button loading>Saving</Button><Button leadingIcon={<CartIcon size={18} />}>With icon</Button></Row_>
        <Row_ label="Icon buttons"><IconButton label="Search"><SearchIcon /></IconButton><IconButton label="Close" variant="secondary"><CloseIcon /></IconButton><IconButton label="Confirm" variant="primary"><CheckIcon /></IconButton></Row_>
      </Section>
      <Section title="Form controls">
        <div className="grid gap-4 md:grid-cols-2">
          <FormField label="Default" hint="Helpful hint text">{(p) => <Input placeholder="Placeholder" {...p} />}</FormField>
          <FormField label="Error" error="This field is required" required>{(p) => <Input defaultValue="bad value" {...p} />}</FormField>
          <FormField label="Disabled">{(p) => <Input disabled defaultValue="Disabled" {...p} />}</FormField>
          <FormField label="Textarea">{(p) => <Textarea {...p} />}</FormField>
          <FormField label="Select">{(p) => <Select options={[{ value: 'a', label: 'Option A' }, { value: 'b', label: 'Option B' }]} placeholder="Choose" {...p} />}</FormField>
          <FormField label="Combobox">{(p) => <Combobox options={[{ value: 'a', label: 'Apple' }, { value: 'b', label: 'Banana' }, { value: 'c', label: 'Cherry' }]} value={combo} onChange={setCombo} {...p} />}</FormField>
          <div><Checkbox label="Checkbox" description="With a description" defaultChecked /><Checkbox label="Disabled checkbox" disabled /></div>
          <div><Radio name="sg" label="Radio one" defaultChecked /><Radio name="sg" label="Radio two" /></div>
        </div>
        <Row_ label="Switch"><Switch label="Accepting orders" checked={sw} onCheckedChange={setSw} /><span className="text-sm">{sw ? 'On' : 'Off'}</span></Row_>
        <Row_ label="Quantity stepper"><QuantityStepper label="Dish quantity" value={qty} onChange={setQty} /></Row_>
        <div className="grid gap-4 md:grid-cols-2">
          <FormField label="Date picker">{(p) => <DatePicker value={date} onChange={setDate} {...p} />}</FormField>
          <FormField label="Date range picker">{(p) => <DateRangePicker value={range} onChange={setRange} {...p} />}</FormField>
        </div>
        <Row_ label="Calendar (static)"><Card className="p-3"><Calendar month="2026-07-01" selected="2026-07-15" onSelect={() => undefined} /></Card></Row_>
      </Section>
      <Section title="Feedback and loading">
        <Row_ label="Badges"><Badge>Neutral</Badge><Badge tone="primary">Primary</Badge><Badge tone="success">Success</Badge><Badge tone="warning">Warning</Badge><Badge tone="error">Error</Badge><Badge tone="info">Info</Badge><Badge tone="accent">Accent</Badge></Row_>
        <Row_ label="Spinner and skeletons"><Spinner label="Loading sample" /><Skeleton className="h-10 w-40" /><SkeletonText lines={2} className="w-60" /></Row_>
        <Row_ label="Toasts"><Button variant="secondary" onClick={() => toast.success('Saved your changes')}>Success</Button><Button variant="secondary" onClick={() => toast.error('Something failed')}>Error</Button><Button variant="secondary" onClick={() => toast.info('Added to cart', { action: { label: 'Undo', onClick: () => toast.info('Undone') } })}>With undo</Button></Row_>
        <div className="grid gap-4 md:grid-cols-2"><EmptyState title="Nothing here yet" description="Empty states explain what will appear and what to do." action={<Button variant="secondary">Do something</Button>} /><ErrorState message="We could not load this." onRetry={() => toast.info('Retrying')} /></div>
      </Section>
      <Section title="Display">
        <Row_ label="Card, avatar, tooltip, image"><Card interactive className="w-60 p-4">Interactive card (hover lifts)</Card><Avatar name="Ada Lovelace" /><Tooltip content="Helpful tooltip"><Button variant="secondary">Hover or focus me</Button></Tooltip><ImageWithPlaceholder media={SAMPLE} alt="" className="h-24 w-36 rounded" fallback={<span className="text-xs">No image</span>} /></Row_>
        <Row_ label="Dropdown menu"><DropdownMenu label="Sample menu" items={[{ label: 'Profile' }, { label: 'Disabled', disabled: true }, { label: 'Delete', danger: true }]} trigger={(p) => <Button variant="secondary" {...p}>Menu</Button>} /></Row_>
      </Section>
      <Section title="Navigation">
        <Breadcrumbs items={[{ label: 'Home', to: '/' }, { label: 'Menu', to: '/menu' }, { label: 'Dish' }]} />
        <Stepper steps={['Cart', 'Details', 'Review']} current={1} />
        <Pagination page={page} pageCount={9} onPageChange={setPage} />
        <Tabs label="Sample tabs" tabs={[{ id: 'a', label: 'First', content: 'First panel' }, { id: 'b', label: 'Second', content: 'Second panel' }]} />
        <Accordion items={[{ id: '1', title: 'Accordion item', content: 'Panel content' }, { id: '2', title: 'Another item', content: 'More content' }]} />
      </Section>
      <Section title="Data table">
        <DataTable caption="Sample table" columns={COLUMNS} rows={ROWS} rowKey={(r) => r.id} selectable selected={sel} onSelectedChange={setSel} sort={{ key: 'name', dir: 'asc' }} onSortChange={() => undefined} />
        <DataTable caption="Loading table" columns={COLUMNS} rows={[]} rowKey={(r) => r.id} loading skeletonRows={2} />
      </Section>
      <Section title="Overlays">
        <Row_ label="Dialogs"><Button variant="secondary" onClick={() => setModal(true)}>Modal</Button><Button variant="secondary" onClick={() => setDrawer(true)}>Drawer</Button><Button variant="secondary" onClick={() => setSheet(true)}>Sheet</Button><Button variant="danger" onClick={() => setConfirm(true)}>Confirm dialog</Button></Row_>
        <Modal open={modal} onClose={() => setModal(false)} title="Modal" description="A centered dialog" footer={<Button onClick={() => setModal(false)}>Done</Button>}><Input aria-label="Example field" placeholder="Focus lands here" /></Modal>
        <Drawer open={drawer} onClose={() => setDrawer(false)} title="Drawer">Side panel content</Drawer>
        <Sheet open={sheet} onClose={() => setSheet(false)} title="Sheet">Bottom sheet for small screens</Sheet>
        <ConfirmDialog open={confirm} title="Delete this?" message="You can undo this afterwards." confirmLabel="Delete" onConfirm={() => setConfirm(false)} onCancel={() => setConfirm(false)} />
        <button ref={initial} className="sr-only" tabIndex={-1}>focus sentinel</button>
      </Section>
      <Section title="Icons">
        <div className="flex flex-wrap gap-4">{Object.keys(ICON_BY_KEY).map((k) => <div key={k} className="flex w-20 flex-col items-center gap-1 text-xs text-text-muted"><KeyIcon name={k} size={24} className="text-text" />{k}</div>)}</div>
      </Section>
    </div>
  );
}

function Foundations() {
  return (
    <div className="space-y-8">
      <Section title="Colour tokens">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {COLORS.map((c) => <div key={c} className="overflow-hidden rounded border border-border"><div className="h-12" style={{ background: `rgb(var(--color-${c}))` }} /><p className="px-2 py-1 text-xs">{c}</p></div>)}
        </div>
        <Row_ label="Status colours as text"><span className="text-success">Success</span><span className="text-warning">Warning</span><span className="text-error">Error</span><span className="text-info">Info</span><a href="#top">Link</a></Row_>
      </Section>
      <Section title="Typography">
        <div className="space-y-2">{TYPE.map(([cls, label]) => <p key={cls} className={`${cls} font-display`}>{label}</p>)}<p className="font-mono">JetBrains Mono for prices, labels and order numbers: 12.50 · GL-000041</p><p className="font-sans">Body text uses Inter at a fluid size. <strong>Bold</strong> and <em>italic</em> work.</p></div>
      </Section>
      <Section title="Kitchen ticket elements">
        <p className="label-mono text-text-muted">.label-mono: the receipt voice</p>
        <div className="ticket-lift max-w-sm"><div className="ticket ticket-edge-y scheme-paper space-y-3 px-5">
          <p className="label-mono flex justify-between"><span>.ticket .ticket-edge-y</span><span>12:00</span></p>
          <hr className="perforation" />
          <p className="flex gap-2 font-mono text-sm"><span>1× Sample dish</span><span aria-hidden="true" className="leader" /><span>$9.00</span></p>
        </div></div>
        <div className="flex flex-wrap items-center gap-6"><span className="stamp text-primary-ink">.stamp</span><span className="pinned inline-block h-16 w-24 bg-surface" /><div className="rule-double w-32" /></div>
        <div className="scheme-invert p-4">.scheme-invert: the opposite of the page</div>
        <a href="#top" className={buttonClasses('primary')}>buttonClasses() on a link</a>
      </Section>
      <Section title="Radius, elevation, spacing">
        <div className="flex flex-wrap items-end gap-4">
          {(['rounded-sm', 'rounded-md', 'rounded-lg', 'rounded-full'] as const).map((r) => <div key={r} className={`flex h-16 w-24 items-center justify-center border border-border-strong bg-surface text-xs ${r}`}>{r}</div>)}
          {(['shadow-1', 'shadow-2', 'shadow-3', 'shadow-stamp'] as const).map((s) => <div key={s} className={`flex h-16 w-24 items-center justify-center rounded-lg bg-surface-raised text-xs ${s}`}>{s}</div>)}
        </div>
        <div className="flex items-end gap-2">{[1, 2, 4, 6, 8, 12, 16].map((n) => <div key={n} className="bg-primary" style={{ width: n * 4, height: n * 4 }} title={`${n * 4}px`} />)}</div>
        <p className="text-sm text-text-muted">Spacing scale in 4 px steps. Focus ring: tab to any control (one style everywhere).</p>
      </Section>
    </div>
  );
}

/** Dev-only. Every token, type style and component, in both themes side by side. Pages may only use what appears here. */
export default function Styleguide() {
  return (
    <div id="top" className="container-page space-y-12 py-10">
      <header><h1>Style guide</h1><p className="mt-2 max-w-prose text-text-muted">Foundations and components, shown in the light and dark themes. Dev only.</p></header>
      <div className="grid gap-8 xl:grid-cols-2">
        {(['light', 'dark'] as const).map((theme) => (
          <div key={theme} data-theme={theme} className="space-y-8 rounded-lg border border-border bg-background p-6 text-text" data-testid={`theme-${theme}`}>
            <h2 className="text-3xl capitalize">{theme} theme</h2>
            <Foundations />
            <Components />
          </div>
        ))}
      </div>
    </div>
  );
}
