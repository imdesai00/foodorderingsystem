import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderUi } from '@/test/utils';
import Orders from '@/admin/screens/Orders';
import { SETTINGS, makeOrder, pageOfOrders, stubApi } from './testkit';

vi.mock('@/context/SettingsContext', () => ({ useSettings: () => SETTINGS }));
vi.mock('@/admin/AdminContext', () => ({ useAdmin: () => ({ unseenSince: null, refreshSummary: vi.fn(async () => undefined) }) }));
afterEach(() => vi.unstubAllGlobals());

const a = makeOrder();
const b = makeOrder({ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', orderNumber: 'GL-1002', customerName: 'Grace Hopper' });
const totals: Record<string, number> = { pending: 2, confirmed: 1, ready: 0, completed: 4, cancelled: 3 };

const listApi = (extra: Parameters<typeof stubApi>[0] = () => undefined) => stubApi((url, init) => {
  const r = extra(url, init);
  if (r) return r;
  if (url.pathname === '/api/admin/orders' && init.method === 'GET') {
    const limit = url.searchParams.get('limit');
    if (limit === '1') return { data: { ...pageOfOrders([a]), statusCounts: totals } };
    return { data: { ...pageOfOrders([a, b], 2), statusCounts: totals } };
  }
  return undefined;
});

describe('Orders screen', () => {
  it('lists orders and shows the per-status counts on the tabs', async () => {
    listApi();
    renderUi(<Orders />, { route: '/admin/orders' });
    expect(await screen.findByRole('button', { name: 'Open order GL-1001' })).toBeInTheDocument();
    const pendingTab = await screen.findByRole('tab', { name: /Pending/ });
    await waitFor(() => expect(pendingTab).toHaveTextContent('2'));
    expect(screen.getByRole('tab', { name: /All/ })).toHaveTextContent('10');
  });

  it('reads filters from the URL and passes them to the API', async () => {
    const { calls } = listApi();
    renderUi(<Orders />, { route: '/admin/orders?status=pending&fulfillment=delivery&q=ada&from=2026-10-01&to=2026-10-15&source=admin' });
    await screen.findByRole('button', { name: 'Open order GL-1001' });
    const list = calls.find((c) => c.path === '/api/admin/orders' && new URLSearchParams(c.search).get('limit') === '20')!;
    expect(Object.fromEntries(new URLSearchParams(list.search))).toMatchObject({ status: 'pending', fulfillment: 'delivery', q: 'ada', from: '2026-10-01', to: '2026-10-15', source: 'admin', page: '1' });
    expect(screen.getByRole('tab', { name: /Pending/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('switching tabs filters by status', async () => {
    const { calls } = listApi();
    renderUi(<Orders />, { route: '/admin/orders' });
    await screen.findByRole('button', { name: 'Open order GL-1001' });
    await userEvent.click(screen.getByRole('tab', { name: /Ready/ }));
    await waitFor(() => expect(calls.some((c) => c.path === '/api/admin/orders' && new URLSearchParams(c.search).get('status') === 'ready' && new URLSearchParams(c.search).get('limit') === '20')).toBe(true));
  });

  it('opens the drawer for ?order=<id>', async () => {
    listApi((url, init) => url.pathname === `/api/admin/orders/${a.id}` && init.method === 'GET' ? { data: a } : url.pathname.startsWith('/api/admin/customers/') ? { data: { customer: {}, orders: [a], savedAddresses: [] } } : undefined);
    renderUi(<Orders />, { route: `/admin/orders?order=${a.id}` });
    expect(await screen.findByRole('dialog', { name: 'Order GL-1001' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('bulk updates and lists per-order failures from the result', async () => {
    const { calls } = listApi((url, init) => url.pathname === '/api/admin/orders/bulk-status' && init.method === 'POST'
      ? { data: { updated: [a.id], failed: [{ id: b.id, code: 'ORDER_INVALID_TRANSITION', message: 'Not allowed from pending' }] } } : undefined);
    renderUi(<Orders />, { route: '/admin/orders', toaster: true });
    await screen.findByRole('button', { name: 'Open order GL-1001' });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all rows' }));
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Set status to' }), 'confirmed');
    await userEvent.click(screen.getByRole('button', { name: 'Update status' }));
    const alert = await screen.findByText('1 order could not be updated');
    expect(within(alert.closest('[role="alert"]') as HTMLElement).getByText(/GL-1002/)).toBeInTheDocument();
    expect(await screen.findByText('1 order marked confirmed; 1 failed.')).toBeInTheDocument();
    expect(calls.find((c) => c.path.endsWith('/bulk-status'))!.body).toEqual({ ids: [a.id, b.id], status: 'confirmed' });
  });

  it('shows a toast when the CSV export fails', async () => {
    listApi();
    renderUi(<Orders />, { route: '/admin/orders?status=ready', toaster: true });
    await screen.findByRole('button', { name: 'Open order GL-1001' });
    const base = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => String(input).includes('export.csv') ? new Response('{}', { status: 500 }) : base(input, init)));
    await userEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    expect(await screen.findByText('The export failed. Please try again.')).toBeInTheDocument();
  });

  it('switches to the board with view=board', async () => {
    listApi();
    renderUi(<Orders />, { route: '/admin/orders?view=board' });
    expect(await screen.findByRole('region', { name: /Confirmed/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Board view' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows an error state with retry when the list fails', async () => {
    listApi(() => ({ status: 500, code: 'INTERNAL_ERROR' }));
    renderUi(<Orders />, { route: '/admin/orders' });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
