import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderUi } from '@/test/utils';
import { Board, placeOrders } from './Board';
import { SETTINGS, makeOrder, pageOfOrders, stubApi } from './testkit';

vi.mock('@/context/SettingsContext', () => ({ useSettings: () => SETTINGS }));
vi.mock('@/admin/AdminContext', () => ({ useAdmin: () => ({ unseenSince: null }) }));
afterEach(() => vi.unstubAllGlobals());

const filters = { status: 'all', q: '', from: '', to: '', fulfillment: '', source: '' };
const pending = makeOrder();
const ready = makeOrder({ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', orderNumber: 'GL-1002', status: 'ready' });

const listFor = (url: URL) => {
  const st = url.searchParams.get('status');
  return { data: pageOfOrders([pending, ready].filter((o) => o.status === st)) };
};

describe('placeOrders', () => {
  const cols = { pending: pageOfOrders([pending]), confirmed: pageOfOrders([]), ready: pageOfOrders([ready]), completed: pageOfOrders([]), cancelled: pageOfOrders([]) };
  it('groups by status and applies overrides', () => {
    expect(placeOrders(cols, {}).pending.map((o) => o.orderNumber)).toEqual(['GL-1001']);
    const moved = placeOrders(cols, { [pending.id]: { order: { ...pending, status: 'confirmed' }, pending: true } });
    expect(moved.pending).toEqual([]);
    expect(moved.confirmed.map((o) => o.orderNumber)).toEqual(['GL-1001']);
  });
  it('is empty before data arrives', () => {
    expect(Object.values(placeOrders(undefined, {})).every((c) => c.length === 0)).toBe(true);
  });
});

describe('Board', () => {
  it('fetches one page per status column and shows each order in its column', async () => {
    const { calls } = stubApi((url) => (url.pathname === '/api/admin/orders' ? listFor(url) : undefined));
    renderUi(<Board filters={filters} version={0} onOpen={vi.fn()} onChanged={vi.fn()} />, { toaster: true });
    const readyCol = await screen.findByRole('region', { name: /Ready/ });
    expect(await within(readyCol).findByText('GL-1002')).toBeInTheDocument();
    expect(new Set(calls.map((c) => new URLSearchParams(c.search).get('status')))).toEqual(new Set(['pending', 'confirmed', 'ready', 'completed', 'cancelled']));
  });

  it('moves optimistically and keeps the move on success', async () => {
    let moved = false;
    const { calls } = stubApi((url, init) => {
      if (url.pathname === '/api/admin/orders') {
        const st = url.searchParams.get('status');
        const now = moved ? makeOrder({ status: 'confirmed' }) : pending;
        return { data: pageOfOrders([now, ready].filter((o) => o.status === st)) };
      }
      if (init.method === 'PATCH') { moved = true; return { data: makeOrder({ status: 'confirmed' }) }; }
      return undefined;
    });
    renderUi(<Board filters={filters} version={0} onOpen={vi.fn()} onChanged={vi.fn()} />, { toaster: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Move order GL-1001 to confirmed' }));
    const confirmed = screen.getByRole('region', { name: /Confirmed/ });
    expect(await within(confirmed).findByText('GL-1001')).toBeInTheDocument();
    expect(await screen.findByText('Order GL-1001 moved to confirmed.')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ status: 'confirmed' });
  });

  it('rolls the card back and explains when the server refuses', async () => {
    stubApi((url, init) => {
      if (url.pathname === '/api/admin/orders') return listFor(url);
      if (init.method === 'PATCH') return { status: 409, code: 'ORDER_INVALID_TRANSITION' };
      return undefined;
    });
    renderUi(<Board filters={filters} version={0} onOpen={vi.fn()} onChanged={vi.fn()} />, { toaster: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Move order GL-1001 to confirmed' }));
    expect(await screen.findByText(/Could not move order GL-1001: That change is not possible/)).toBeInTheDocument();
    const col = screen.getByRole('region', { name: /Pending/ });
    await waitFor(() => expect(within(col).getByText('GL-1001')).toBeInTheDocument());
    expect(within(screen.getByRole('region', { name: /Confirmed/ })).queryByText('GL-1001')).not.toBeInTheDocument();
  });

  it('offers no forward move for a ready order other than completed', async () => {
    stubApi((url) => (url.pathname === '/api/admin/orders' ? listFor(url) : undefined));
    renderUi(<Board filters={filters} version={0} onOpen={vi.fn()} onChanged={vi.fn()} />, { toaster: true });
    expect(await screen.findByRole('button', { name: 'Move order GL-1002 to completed' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Move order GL-1002 to confirmed' })).not.toBeInTheDocument();
  });

  it('exposes a keyboard-operable drag handle per card', async () => {
    stubApi((url) => (url.pathname === '/api/admin/orders' ? listFor(url) : undefined));
    renderUi(<Board filters={filters} version={0} onOpen={vi.fn()} onChanged={vi.fn()} />, { toaster: true });
    const handle = await screen.findByRole('button', { name: 'Drag order GL-1001' });
    expect(handle).toHaveAttribute('tabindex', '0');
    expect(handle).toHaveAttribute('aria-roledescription', 'draggable');
  });

  it('shows an error with retry when the board cannot load', async () => {
    stubApi(() => ({ status: 500, code: 'INTERNAL_ERROR' }));
    renderUi(<Board filters={filters} version={0} onOpen={vi.fn()} onChanged={vi.fn()} />, { toaster: true });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
