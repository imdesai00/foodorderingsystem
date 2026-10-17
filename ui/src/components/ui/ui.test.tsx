import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useToast } from '@/context/ToastContext';
import { renderUi } from '@/test/utils';
import {
  Accordion, Avatar, Badge, Breadcrumbs, Button, Calendar, Card, Checkbox, Combobox, ConfirmDialog, DataTable, DatePicker, DateRangePicker, DropdownMenu, EmptyState, ErrorState, FormField,
  IconButton, ImageWithPlaceholder, Input, Modal, Drawer, Sheet, Pagination, QuantityStepper, Radio, Select, Skeleton, Spinner, Stepper, Switch, Tabs, Textarea, Tooltip, pageWindow, type Column,
} from '.';

describe('Button / IconButton', () => {
  it('renders variants and sizes, is a real button, and defaults to type=button', () => {
    renderUi(<Button variant="danger" size="lg">Delete</Button>);
    const b = screen.getByRole('button', { name: 'Delete' });
    expect(b).toHaveAttribute('type', 'button');
    expect(b.className).toContain('bg-error');
    expect(b.className).toContain('min-h-[56px]');
  });
  it('loading disables the button, sets aria-busy and announces a status', async () => {
    const onClick = vi.fn();
    renderUi(<Button loading loadingLabel="Saving" onClick={onClick}>Save</Button>);
    const b = screen.getByRole('button', { name: /save/i });
    expect(b).toBeDisabled();
    expect(b).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('Saving');
    await userEvent.click(b);
    expect(onClick).not.toHaveBeenCalled();
  });
  it('IconButton exposes its label as the accessible name and meets the 44px target', () => {
    renderUi(<IconButton label="Close dialog"><span aria-hidden>x</span></IconButton>);
    const b = screen.getByRole('button', { name: 'Close dialog' });
    expect(b.className).toContain('h-11');
    expect(b.className).toContain('w-11');
  });
});

describe('FormField + controls', () => {
  it('connects label, hint and error to the control', () => {
    renderUi(<FormField label="Email" hint="We never share it" error="Enter a valid email" required>{(p) => <Input {...p} />}</FormField>);
    const input = screen.getByLabelText(/email/i);
    expect(input).toBeRequired();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Enter a valid email');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid email');
    expect(screen.queryByText('We never share it')).not.toBeInTheDocument(); // the error replaces the hint
  });
  it('shows the hint when valid and can hide the label visually', () => {
    renderUi(<FormField label="Search" hint="Type a dish" hideLabel>{(p) => <Input {...p} />}</FormField>);
    expect(screen.getByLabelText('Search')).toHaveAccessibleDescription('Type a dish');
    expect(screen.getByText('Search')).toHaveClass('sr-only');
  });
  it('Textarea, Select, Checkbox and Radio work with labels', async () => {
    const onChange = vi.fn();
    renderUi(<><Textarea aria-label="Notes" /><Select aria-label="Size" options={[{ value: 's', label: 'Small' }, { value: 'l', label: 'Large' }]} placeholder="Pick" onChange={onChange} /><Checkbox label="Remember me" description="On this device" /><Radio name="r" label="Pickup" /></>);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Size' }), 'l');
    expect(onChange).toHaveBeenCalled();
    await userEvent.click(screen.getByLabelText(/remember me/i));
    expect(screen.getByLabelText(/remember me/i)).toBeChecked();
    expect(screen.getByLabelText(/remember me/i)).toHaveAccessibleDescription('On this device');
    await userEvent.click(screen.getByLabelText('Pickup'));
    expect(screen.getByRole('radio', { name: 'Pickup' })).toBeChecked();
    await userEvent.type(screen.getByRole('textbox', { name: 'Notes' }), 'extra spicy');
    expect(screen.getByRole('textbox', { name: 'Notes' })).toHaveValue('extra spicy');
  });
  it('Switch is a role=switch toggled by click and keyboard', async () => {
    const Demo = () => { const [v, setV] = useState(false); return <Switch label="Accepting orders" checked={v} onCheckedChange={setV} />; };
    renderUi(<Demo />);
    const sw = screen.getByRole('switch', { name: 'Accepting orders' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'true');
    sw.focus();
    await userEvent.keyboard('{Enter}');
    expect(sw).toHaveAttribute('aria-checked', 'false');
    await userEvent.keyboard(' ');
    expect(sw).toHaveAttribute('aria-checked', 'true');
  });
});

describe('Combobox', () => {
  const options = [{ value: 'a', label: 'Apple' }, { value: 'b', label: 'Banana' }, { value: 'c', label: 'Cherry', disabled: true }];
  const Demo = ({ onChange = vi.fn() }) => { const [v, setV] = useState(''); return <Combobox aria-label="Fruit" options={options} value={v} onChange={(x) => { setV(x); onChange(x); }} />; };
  it('implements the ARIA combobox pattern: filter, arrows, Enter, Escape', async () => {
    const onChange = vi.fn();
    renderUi(<Demo onChange={onChange} />);
    const box = screen.getByRole('combobox', { name: 'Fruit' });
    expect(box).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(box);
    expect(box).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByRole('option')).toHaveLength(3);
    await userEvent.keyboard('an');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Banana']);
    await userEvent.keyboard('{ArrowDown}');
    expect(box).toHaveAttribute('aria-activedescendant', screen.getByRole('option', { name: 'Banana' }).id);
    await userEvent.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith('b');
    expect(box).toHaveValue('Banana');
    expect(box).toHaveAttribute('aria-expanded', 'false');
  });
  it('Escape closes and restores the selected label; disabled options cannot be chosen; empty state', async () => {
    const onChange = vi.fn();
    renderUi(<Demo onChange={onChange} />);
    const box = screen.getByRole('combobox');
    await userEvent.click(box);
    await userEvent.click(screen.getByRole('option', { name: 'Cherry' }));
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.type(box, 'zzz');
    expect(screen.getByText('No matches')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(box).toHaveValue('');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});

describe('Dialog family (Modal, Drawer, Sheet)', () => {
  function Demo({ variant }: { variant: 'modal' | 'drawer' | 'sheet' }) {
    const [open, setOpen] = useState(false);
    const P = variant === 'modal' ? Modal : variant === 'drawer' ? Drawer : Sheet;
    return (<><button onClick={() => setOpen(true)}>Open</button><P open={open} onClose={() => setOpen(false)} title="Edit dish" description="Change the details"><input aria-label="first" /><button>Inner</button></P></>);
  }
  const check = async (variant: 'modal' | 'drawer' | 'sheet') => {
    renderUi(<Demo variant={variant} />);
    const opener = screen.getByRole('button', { name: 'Open' });
    await userEvent.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Edit dish' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleDescription('Change the details');
    expect(document.getElementById('root')).toHaveAttribute('inert');
    expect(document.documentElement.style.overflow).toBe('hidden');
    expect(within(dialog).getByLabelText('first')).toHaveFocus();
    await userEvent.tab(); await userEvent.tab(); await userEvent.tab(); await userEvent.tab();
    expect(dialog.contains(document.activeElement)).toBe(true); // focus can never leave the dialog
    await userEvent.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.getElementById('root')).not.toHaveAttribute('inert');
    expect(document.documentElement.style.overflow).toBe('');
    expect(opener).toHaveFocus();
  };
  it('Modal is a labelled modal dialog that traps focus and returns it on Escape', () => check('modal'));
  it('Drawer is a labelled modal dialog that traps focus and returns it on Escape', () => check('drawer'));
  it('Sheet is a labelled modal dialog that traps focus and returns it on Escape', () => check('sheet'));
  it('closes from the backdrop and the close button', async () => {
    renderUi(<Demo variant="modal" />);
    await userEvent.click(screen.getByText('Open'));
    await userEvent.click(screen.getByTestId('dialog-backdrop'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await userEvent.click(screen.getByText('Open'));
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('Tab from the last element wraps to the first, Shift+Tab from the first wraps to the last', async () => {
    renderUi(<Demo variant="modal" />);
    await userEvent.click(screen.getByText('Open'));
    const dialog = screen.getByRole('dialog');
    const order = [...dialog.querySelectorAll<HTMLElement>('button, input')];
    order[order.length - 1]!.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(order[0]);
    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(order[order.length - 1]);
  });
  it('nested overlays keep the page inert until the last one closes', async () => {
    function Nested() {
      const [a, setA] = useState(true); const [b, setB] = useState(true);
      return (<><Modal open={a} onClose={() => setA(false)} title="Outer"><button>x</button></Modal><Modal open={b} onClose={() => setB(false)} title="Inner"><button>y</button></Modal></>);
    }
    renderUi(<Nested />);
    expect(document.getElementById('root')).toHaveAttribute('inert');
    await userEvent.keyboard('{Escape}');
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(document.getElementById('root')).toHaveAttribute('inert');
    await userEvent.keyboard('{Escape}');
    expect(document.getElementById('root')).not.toHaveAttribute('inert');
  });
});

describe('ConfirmDialog', () => {
  it('starts focus on Cancel so Enter never destroys by accident', async () => {
    const onConfirm = vi.fn(); const onCancel = vi.fn();
    renderUi(<ConfirmDialog open title="Delete dish?" message="This can be undone." confirmLabel="Delete" onConfirm={onConfirm} onCancel={onCancel} />);
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(onCancel).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});

describe('Toast', () => {
  function Demo() { const t = useToast(); return (<><button onClick={() => t.success('Saved')}>ok</button><button onClick={() => t.error('Failed')}>bad</button><button onClick={() => t.info('Added', { action: { label: 'Undo', onClick: () => t.info('Undone') } })}>undo</button></>); }
  it('announces successes politely and errors assertively', async () => {
    renderUi(<Demo />, { toaster: true });
    await userEvent.click(screen.getByText('ok'));
    await userEvent.click(screen.getByText('bad'));
    expect(within(screen.getByRole('status')).getByText('Saved')).toBeInTheDocument();
    expect(within(screen.getByRole('alert')).getByText('Failed')).toBeInTheDocument();
  });
  it('runs the action (Undo) and dismisses the toast; dismiss button works; auto-dismisses', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderUi(<Demo />, { toaster: true });
    await userEvent.click(screen.getByText('undo'));
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByText('Undone')).toBeInTheDocument();
    expect(screen.queryByText('Added')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(screen.queryByText('Undone')).not.toBeInTheDocument();
    await userEvent.click(screen.getByText('ok'));
    act(() => { vi.advanceTimersByTime(5100); });
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
    vi.useRealTimers();
  });
});

describe('feedback & display', () => {
  it('Spinner is a status with a label; Skeleton is hidden from assistive tech', () => {
    renderUi(<><Spinner label="Loading menu" /><Skeleton data-testid="sk" /></>);
    expect(screen.getByRole('status')).toHaveTextContent('Loading menu');
    expect(screen.getByTestId('sk')).toHaveAttribute('aria-hidden', 'true');
  });
  it('EmptyState shows copy and an action; ErrorState is an alert with working retry', async () => {
    const retry = vi.fn();
    renderUi(<><EmptyState title="No dishes" description="Check back soon" action={<Button>Browse</Button>} /><ErrorState message="Could not load" onRetry={retry} /></>);
    expect(screen.getByRole('heading', { name: 'No dishes' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledOnce();
  });
  it('Badge, Card and Avatar render', () => {
    renderUi(<><Badge tone="success">Ready</Badge><Card interactive data-testid="card">x</Card><Avatar name="Ada Lovelace" /></>);
    expect(screen.getByText('Ready').className).toContain('text-success');
    expect(screen.getByTestId('card').className).toContain('hover:shadow-stamp');
    expect(screen.getByText('AL')).toBeInTheDocument();
  });
  it('Avatar falls back to initials when the image fails', () => {
    const { container } = renderUi(<Avatar name="Sam Cook" src="/broken.png" />);
    fireEvent.error(container.querySelector('img')!);
    expect(screen.getByText('SC')).toBeInTheDocument();
  });
  it('Tooltip shows on focus, describes the control, and Escape dismisses it', async () => {
    renderUi(<Tooltip content="Remove from cart" delayMs={0}><button>Trash</button></Tooltip>);
    await userEvent.tab();
    const tip = await screen.findByRole('tooltip');
    expect(tip).toHaveTextContent('Remove from cart');
    expect(screen.getByRole('button', { name: 'Trash' })).toHaveAccessibleDescription('Remove from cart');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });
});

describe('ImageWithPlaceholder', () => {
  const media = { url: '/uploads/a.webp', alt: 'A bowl of dal', width: 1200, height: 800, blurDataUrl: 'data:image/webp;base64,AAAA', variants: [{ format: 'avif' as const, width: 400, url: '/uploads/a-400.avif' }, { format: 'avif' as const, width: 800, url: '/uploads/a-800.avif' }, { format: 'webp' as const, width: 400, url: '/uploads/a-400.webp' }] };
  it('renders responsive sources, intrinsic size, alt from media and a blur placeholder', () => {
    const { container } = renderUi(<ImageWithPlaceholder media={media} sizes="(min-width: 768px) 33vw, 100vw" />);
    const img = screen.getByRole('img', { name: 'A bowl of dal' });
    expect(img).toHaveAttribute('width', '1200');
    expect(img).toHaveAttribute('height', '800');
    expect(img).toHaveAttribute('loading', 'lazy');
    expect(container.querySelector('source[type="image/avif"]')!.getAttribute('srcset')).toContain('a-400.avif 400w, http://localhost:4000/uploads/a-800.avif 800w');
    expect(container.querySelector('source[type="image/webp"]')).toBeTruthy();
    expect(container.firstElementChild!.getAttribute('style')).toContain('data:image/webp;base64,AAAA');
    expect(img.className).toContain('opacity-0');
    fireEvent.load(img);
    expect(img.className).toContain('opacity-100');
  });
  it('priority images load eagerly; alt can be overridden or emptied for decorative use', () => {
    renderUi(<ImageWithPlaceholder media={media} priority alt="" />);
    const img = document.querySelector('img')!;
    expect(img).toHaveAttribute('loading', 'eager');
    expect(img).toHaveAttribute('alt', '');
  });
  it('shows the fallback when there is no image or it fails to load', () => {
    const { rerender } = renderUi(<ImageWithPlaceholder media={null} fallback={<span>No photo</span>} />);
    expect(screen.getByText('No photo')).toBeInTheDocument();
    rerender(<ImageWithPlaceholder media={media} fallback={<span>Broken</span>} />);
    fireEvent.error(document.querySelector('img')!);
    expect(screen.getByText('Broken')).toBeInTheDocument();
  });
});

describe('Tabs', () => {
  const tabs = [{ id: 'a', label: 'Pending', content: 'A panel' }, { id: 'b', label: 'Ready', content: 'B panel' }, { id: 'c', label: 'Done', content: 'C panel', disabled: true }];
  it('exposes tab roles, roving tabindex, and arrow/Home/End navigation that skips disabled tabs', async () => {
    renderUi(<Tabs label="Orders" tabs={tabs} />);
    const [a, b] = screen.getAllByRole('tab');
    expect(screen.getByRole('tablist', { name: 'Orders' })).toBeInTheDocument();
    expect(a).toHaveAttribute('aria-selected', 'true');
    expect(a).toHaveAttribute('tabindex', '0');
    expect(b).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('A panel');
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('Pending');
    a!.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(b).toHaveAttribute('aria-selected', 'true');
    expect(b).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}'); // wraps past the disabled tab
    expect(a).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{End}');
    expect(b).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{Home}');
    expect(a).toHaveAttribute('aria-selected', 'true');
  });
  it('can be controlled', async () => {
    const onValueChange = vi.fn();
    renderUi(<Tabs label="x" tabs={tabs} value="a" onValueChange={onValueChange} />);
    await userEvent.click(screen.getByRole('tab', { name: 'Ready' }));
    expect(onValueChange).toHaveBeenCalledWith('b');
    expect(screen.getByRole('tab', { name: 'Pending' })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('Accordion', () => {
  const items = [{ id: '1', title: 'Do you deliver?', content: 'Yes' }, { id: '2', title: 'Allergies?', content: 'Ask us' }];
  it('toggles with aria-expanded / aria-controls and is single-open by default', async () => {
    renderUi(<Accordion items={items} />);
    const first = screen.getByRole('button', { name: 'Do you deliver?' });
    expect(first).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(first);
    expect(first).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('region', { name: 'Do you deliver?' })).toHaveTextContent('Yes');
    expect(document.getElementById(first.getAttribute('aria-controls')!)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Allergies?' }));
    expect(first).toHaveAttribute('aria-expanded', 'false');
  });
  it('supports multiple open panels and keyboard activation', async () => {
    renderUi(<Accordion items={items} multiple />);
    screen.getByRole('button', { name: 'Do you deliver?' }).focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.tab();
    await userEvent.keyboard(' ');
    expect(screen.getAllByRole('region')).toHaveLength(2);
  });
});

describe('Breadcrumbs / Pagination / Stepper / QuantityStepper', () => {
  it('Breadcrumbs: nav landmark with the current page marked', () => {
    renderUi(<Breadcrumbs items={[{ label: 'Home', to: '/' }, { label: 'Menu', to: '/menu' }, { label: 'Dal' }]} />);
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Menu' })).toHaveAttribute('href', '/menu');
    expect(screen.getByText('Dal')).toHaveAttribute('aria-current', 'page');
  });
  it('pageWindow keeps first/last/neighbours with gaps', () => {
    expect(pageWindow(1, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(pageWindow(10, 20)).toEqual([1, 'gap', 9, 10, 11, 'gap', 20]);
    expect(pageWindow(2, 20)).toEqual([1, 2, 3, 4, 'gap', 20]);
    expect(pageWindow(19, 20)).toEqual([1, 'gap', 17, 18, 19, 20]);
  });
  it('Pagination: current page, prev/next disabled at the ends, hides itself for one page', async () => {
    const onPageChange = vi.fn();
    const { rerender } = renderUi(<Pagination page={1} pageCount={5} onPageChange={onPageChange} />);
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page');
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(onPageChange).toHaveBeenCalledWith(2);
    await userEvent.click(screen.getByRole('button', { name: 'Page 4' }));
    expect(onPageChange).toHaveBeenCalledWith(4);
    rerender(<Pagination page={1} pageCount={1} onPageChange={onPageChange} />);
    expect(screen.queryByRole('navigation', { name: 'Pagination' })).not.toBeInTheDocument();
  });
  it('Stepper marks the current step and announces completed ones', () => {
    renderUi(<Stepper steps={['Cart', 'Details', 'Review']} current={1} />);
    const items = screen.getAllByRole('listitem');
    expect(items[1]).toHaveAttribute('aria-current', 'step');
    expect(items[0]).toHaveTextContent('(completed)');
    expect(items[1]).toHaveTextContent('(current step)');
    expect(items[2]).not.toHaveAttribute('aria-current');
  });
  it('QuantityStepper respects min/max and labels its buttons by what they change', async () => {
    const Demo = () => { const [q, setQ] = useState(1); return <QuantityStepper label="Dal Tadka quantity" value={q} onChange={setQ} max={3} />; };
    renderUi(<Demo />);
    const dec = screen.getByRole('button', { name: 'Decrease Dal Tadka quantity' });
    const inc = screen.getByRole('button', { name: 'Increase Dal Tadka quantity' });
    expect(dec).toBeDisabled();
    await userEvent.click(inc); await userEvent.click(inc);
    expect(screen.getByRole('group', { name: 'Dal Tadka quantity' })).toHaveTextContent('3');
    expect(inc).toBeDisabled();
    await userEvent.click(dec);
    expect(screen.getByText('2')).toBeInTheDocument();
  });
});

describe('DropdownMenu', () => {
  const setup = (onSelect = vi.fn()) => renderUi(
    <DropdownMenu label="Account" items={[{ label: 'Profile', to: '/profile' }, { label: 'Settings', disabled: true }, { label: 'Logout', onSelect, danger: true }]}
      trigger={(p) => <button {...p}>Account</button>} />,
  );
  it('opens with the button, moves with arrows (skipping disabled), selects with Enter, and returns focus', async () => {
    const onSelect = vi.fn();
    setup(onSelect);
    const trigger = screen.getByRole('button', { name: 'Account' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menu', { name: 'Account' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Profile' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Logout' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Profile' })).toHaveFocus();
    await userEvent.keyboard('{End}{Enter}');
    expect(onSelect).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
  it('Escape closes and returns focus to the trigger; typeahead jumps to a matching item', async () => {
    setup();
    const trigger = screen.getByRole('button', { name: 'Account' });
    await userEvent.click(trigger);
    await userEvent.keyboard('l');
    expect(screen.getByRole('menuitem', { name: 'Logout' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
  it('closes on outside click and renders link items', async () => {
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'Account' }));
    expect(screen.getByRole('menuitem', { name: 'Profile' })).toHaveAttribute('href', '/profile');
    await userEvent.click(document.body);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});

describe('Calendar / DatePicker / DateRangePicker', () => {
  it('Calendar grid: selects, navigates months, disables out-of-range days', async () => {
    const onSelect = vi.fn();
    renderUi(<Calendar month="2026-07-01" selected="2026-07-15" min="2026-07-10" max="2026-07-20" onSelect={onSelect} locale="en-US" />);
    expect(screen.getByRole('grid')).toHaveAccessibleName('July 2026');
    expect(screen.getByRole('button', { name: /July 15, 2026/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /July 9, 2026/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /July 21, 2026/ })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: /July 12, 2026/ }));
    expect(onSelect).toHaveBeenCalledWith('2026-07-12');
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByRole('grid')).toHaveAccessibleName('August 2026');
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByRole('grid')).toHaveAccessibleName('June 2026');
  });
  it('Calendar keyboard: arrows move by day/week, PageDown by month; only one day is tabbable', async () => {
    renderUi(<Calendar month="2026-07-01" selected="2026-07-15" onSelect={vi.fn()} locale="en-US" autoFocus />);
    expect(document.querySelectorAll('[role=gridcell] button[tabindex="0"]')).toHaveLength(1);
    await userEvent.keyboard('{ArrowRight}');
    await waitFor(() => expect(screen.getByRole('button', { name: /July 16, 2026/ })).toHaveFocus());
    await userEvent.keyboard('{ArrowDown}');
    await waitFor(() => expect(screen.getByRole('button', { name: /July 23, 2026/ })).toHaveFocus());
    await userEvent.keyboard('{PageDown}');
    await waitFor(() => expect(screen.getByRole('button', { name: /August 23, 2026/ })).toHaveFocus());
  });
  it('DatePicker opens a dialog, picks a date, closes and returns focus; Escape cancels', async () => {
    const onChange = vi.fn();
    const Demo = () => { const [v, setV] = useState('2026-07-15'); return <DatePicker value={v} onChange={(d) => { setV(d); onChange(d); }} locale="en-US" />; };
    renderUi(<Demo />);
    const trigger = screen.getByRole('button', { name: /Jul 15, 2026/ });
    await userEvent.click(trigger);
    expect(screen.getByRole('dialog', { name: 'Choose date' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /July 20, 2026/ }));
    expect(onChange).toHaveBeenCalledWith('2026-07-20');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    await userEvent.click(trigger);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('DateRangePicker takes two clicks and orders the range', async () => {
    const onChange = vi.fn();
    renderUi(<DateRangePicker value={{ start: '', end: '' }} onChange={onChange} min="2026-07-01" locale="en-US" />);
    await userEvent.click(screen.getByRole('button', { name: /Choose dates/ }));
    expect(screen.getByText('Choose the start date')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /July 20, 2026/ }));
    expect(screen.getByText('Now choose the end date')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /July 10, 2026/ }));
    expect(onChange).toHaveBeenCalledWith({ start: '2026-07-10', end: '2026-07-20' });
  });
});

describe('DataTable', () => {
  interface Row { id: string; name: string; total: number }
  const rows: Row[] = [{ id: '1', name: 'Ann', total: 1500 }, { id: '2', name: 'Bob', total: 900 }, { id: '3', name: 'Cy', total: 2300 }];
  const columns: Column<Row>[] = [
    { key: 'name', header: 'Customer', cell: (r) => r.name, sortable: true },
    { key: 'total', header: 'Total', cell: (r) => `$${r.total / 100}`, sortable: true, align: 'right' },
  ];
  const base = { caption: 'Orders', columns, rows, rowKey: (r: Row) => r.id };

  it('renders a table with named columns and cells', () => {
    renderUi(<DataTable {...base} />);
    expect(screen.getByRole('table', { name: 'Orders' })).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Customer', 'Total']);
    expect(screen.getAllByRole('row')).toHaveLength(4);
    expect(screen.getByRole('cell', { name: /Ann/ })).toBeInTheDocument();
  });
  it('sorting: headers are buttons, aria-sort reflects the state and toggles direction', async () => {
    const onSortChange = vi.fn();
    const { rerender } = renderUi(<DataTable {...base} sort={{ key: 'name', dir: 'asc' }} onSortChange={onSortChange} />);
    expect(screen.getByRole('columnheader', { name: /Customer/ })).toHaveAttribute('aria-sort', 'ascending');
    expect(screen.getByRole('columnheader', { name: /Total/ })).toHaveAttribute('aria-sort', 'none');
    await userEvent.click(screen.getByRole('button', { name: /Customer/ }));
    expect(onSortChange).toHaveBeenCalledWith({ key: 'name', dir: 'desc' });
    await userEvent.click(screen.getByRole('button', { name: /Total/ }));
    expect(onSortChange).toHaveBeenCalledWith({ key: 'total', dir: 'asc' });
    rerender(<DataTable {...base} sort={{ key: 'name', dir: 'desc' }} onSortChange={onSortChange} />);
    expect(screen.getByRole('columnheader', { name: /Customer/ })).toHaveAttribute('aria-sort', 'descending');
  });
  it('selection: per-row, select-all, and Space on a focused row', async () => {
    const Demo = () => { const [s, setS] = useState<Set<string>>(new Set()); return <><DataTable {...base} selectable selected={s} onSelectedChange={setS} /><output data-testid="n">{s.size}</output></>; };
    renderUi(<Demo />);
    await userEvent.click(screen.getAllByRole('checkbox', { name: 'Select row' })[0]!);
    expect(screen.getByTestId('n')).toHaveTextContent('1');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all rows' }));
    expect(screen.getByTestId('n')).toHaveTextContent('3');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all rows' }));
    expect(screen.getByTestId('n')).toHaveTextContent('0');
    const row2 = screen.getAllByRole('row')[2]!;
    row2.focus();
    await userEvent.keyboard(' ');
    expect(screen.getByTestId('n')).toHaveTextContent('1');
    expect(row2).toHaveAttribute('aria-selected', 'true');
  });
  it('keyboard navigation: arrows/Home/End move between rows, Enter opens', async () => {
    const onRowActivate = vi.fn();
    renderUi(<DataTable {...base} onRowActivate={onRowActivate} />);
    const dataRows = screen.getAllByRole('row').slice(1);
    dataRows[0]!.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(dataRows[1]).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(dataRows[2]).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}');
    expect(dataRows[0]).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(onRowActivate).toHaveBeenCalledWith(rows[0]);
  });
  it('loading shows skeleton rows (busy), empty shows the empty state, error shows retry', async () => {
    const onRetry = vi.fn();
    const { rerender } = renderUi(<DataTable {...base} rows={[]} loading skeletonRows={3} />);
    expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getAllByRole('row')).toHaveLength(4);
    rerender(<DataTable {...base} rows={[]} empty={<EmptyState title="No orders yet" />} />);
    expect(screen.getByRole('heading', { name: 'No orders yet' })).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    rerender(<DataTable {...base} error="Could not load orders" onRetry={onRetry} />);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });
  it('paginates', async () => {
    const onPageChange = vi.fn();
    renderUi(<DataTable {...base} page={2} pageCount={4} onPageChange={onPageChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(onPageChange).toHaveBeenCalledWith(3);
  });
  it('small screens: the same DOM restyles into labelled cards (mobile-only labels are hidden from assistive tech)', () => {
    renderUi(<DataTable {...base} />);
    const cell = screen.getAllByRole('cell')[0]!;
    expect(cell.className).toContain('max-md:flex');
    expect(cell.querySelector('span[aria-hidden="true"]')).toHaveTextContent('Customer');
    expect(screen.getByRole('table').className).toContain('md:table');
  });
});
