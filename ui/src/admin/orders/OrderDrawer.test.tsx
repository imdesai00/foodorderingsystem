import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderUi } from '@/test/utils';
import { OrderDrawer } from './OrderDrawer';
import { SETTINGS, makeOrder, stubApi } from './testkit';

vi.mock('@/context/SettingsContext', () => ({ useSettings: () => SETTINGS }));
afterEach(() => vi.unstubAllGlobals());

const order = makeOrder();
const mount = (onChanged = vi.fn()) => renderUi(<OrderDrawer orderId={order.id} onClose={vi.fn()} onChanged={onChanged} onOpenOrder={vi.fn()} />, { toaster: true });

function api(overrides: Parameters<typeof stubApi>[0] = () => undefined) {
  return stubApi((url, init) => {
    const custom = overrides(url, init);
    if (custom) return custom;
    if (url.pathname === `/api/admin/orders/${order.id}` && init.method === 'GET') return { data: order };
    if (url.pathname.startsWith('/api/admin/customers/')) return { data: { customer: {}, orders: [order, makeOrder({ id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', orderNumber: 'GL-0999', status: 'completed' })], savedAddresses: [] } };
    return undefined;
  });
}

describe('OrderDrawer', () => {
  it('shows contact links, items and the other orders of the customer', async () => {
    api();
    mount();
    expect(await screen.findByRole('dialog', { name: 'Order GL-1001' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /555 0100/ })).toHaveAttribute('href', 'tel:+15550100');
    expect(screen.getByRole('link', { name: /ada@example.com/ })).toHaveAttribute('href', 'mailto:ada@example.com');
    expect(screen.getByText('2 × Dal')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Open order GL-0999' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open order GL-1001' })).not.toBeInTheDocument();
  });

  it('labels the one-click action with the target status and applies it', async () => {
    const onChanged = vi.fn();
    const { calls } = api((url, init) => url.pathname.endsWith('/status') && init.method === 'PATCH' ? { data: makeOrder({ status: 'confirmed' }) } : undefined);
    mount(onChanged);
    await userEvent.click(await screen.findByRole('button', { name: 'Mark as confirmed' }));
    expect(await screen.findByRole('button', { name: 'Mark as ready' })).toBeInTheDocument();
    const patch = calls.find((c) => c.method === 'PATCH')!;
    expect(patch.path).toBe(`/api/admin/orders/${order.id}/status`);
    expect(patch.body).toEqual({ status: 'confirmed' });
    expect(onChanged).toHaveBeenCalled();
    expect(await screen.findByText('Order GL-1001 marked confirmed.')).toBeInTheDocument();
  });

  it('reports a failed transition without changing the order', async () => {
    api((url, init) => url.pathname.endsWith('/status') && init.method === 'PATCH' ? { status: 409, code: 'ORDER_INVALID_TRANSITION' } : undefined);
    mount();
    await userEvent.click(await screen.findByRole('button', { name: 'Mark as confirmed' }));
    expect(await screen.findByText('That change is not possible for this order.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mark as confirmed' })).toBeInTheDocument();
  });

  it('requires a reason to cancel, then sends it', async () => {
    const { calls } = api((url, init) => url.pathname.endsWith('/status') && init.method === 'PATCH' ? { data: makeOrder({ status: 'cancelled', cancelReason: 'Out of stock' }) } : undefined);
    mount();
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel order' }));
    const dialog = await screen.findByRole('dialog', { name: 'Cancel order GL-1001' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm cancellation' }));
    expect(await within(dialog).findByText('Enter a reason.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Reason for cancelling/ }), 'Out of stock');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm cancellation' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Cancel order GL-1001' })).not.toBeInTheDocument());
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ status: 'cancelled', cancelReason: 'Out of stock' });
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument();
    expect(screen.getByText('Cancelled: Out of stock')).toBeInTheDocument();
  });

  it('offers no actions for a completed order', async () => {
    api((url, init) => url.pathname === `/api/admin/orders/${order.id}` && init.method === 'GET' ? { data: makeOrder({ status: 'completed' }) } : undefined);
    mount();
    await screen.findByRole('dialog', { name: 'Order GL-1001' });
    expect(screen.queryByRole('button', { name: /Mark as/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument();
  });

  it('saves internal notes through PATCH notes', async () => {
    const { calls } = api((url, init) => url.pathname.endsWith('/notes') && init.method === 'PATCH' ? { data: makeOrder({ internalNotes: 'Allergy: nuts' }) } : undefined);
    mount();
    const save = await screen.findByRole('button', { name: 'Save notes' });
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByRole('textbox', { name: 'Internal notes' }), 'Allergy: nuts');
    await userEvent.click(save);
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ internalNotes: 'Allergy: nuts' }));
    expect(await screen.findByText('Notes saved.')).toBeInTheDocument();
  });

  it('shows an error state with retry when the order cannot load', async () => {
    api((url) => url.pathname === `/api/admin/orders/${order.id}` ? { status: 404, code: 'NOT_FOUND' } : undefined);
    mount();
    expect(await screen.findByText('We could not find that.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('opens the kitchen ticket with a print button and a print-only copy', async () => {
    api();
    mount();
    await userEvent.click(await screen.findByRole('button', { name: 'Kitchen ticket' }));
    expect(await screen.findByRole('dialog', { name: 'Kitchen ticket GL-1001' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Print ticket' })).toBeInTheDocument();
    expect(screen.getByTestId('kitchen-ticket-print').querySelector('style')?.textContent).toContain('@media print');
  });
});
