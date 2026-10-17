import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderUi } from '@/test/utils';
import { OrdersTable } from './OrdersTable';
import { SETTINGS, makeOrder, pageOfOrders } from './testkit';

vi.mock('@/context/SettingsContext', () => ({ useSettings: () => SETTINGS }));

const base = { refreshing: false, onRetry: vi.fn(), filtered: false, unseenSince: null, selected: new Set<string>(), onSelectedChange: vi.fn(), page: 1, onPageChange: vi.fn(), onOpen: vi.fn() };

describe('OrdersTable states', () => {
  it('shows skeleton rows while loading the first time', () => {
    renderUi(<OrdersTable {...base} data={undefined} loading error={undefined} />);
    expect(screen.getByRole('table', { name: 'Orders' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText('GL-1001')).not.toBeInTheDocument();
  });
  it('shows an empty state, worded for filters', () => {
    const { unmount } = renderUi(<OrdersTable {...base} data={pageOfOrders([])} loading={false} error={undefined} />);
    expect(screen.getByText('No orders yet')).toBeInTheDocument();
    unmount();
    renderUi(<OrdersTable {...base} data={pageOfOrders([])} loading={false} error={undefined} filtered />);
    expect(screen.getByText('No orders match these filters')).toBeInTheDocument();
  });
  it('shows an error with retry when there is nothing to show', async () => {
    const onRetry = vi.fn();
    renderUi(<OrdersTable {...base} data={undefined} loading={false} error={new Error('x')} onRetry={onRetry} />);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });
  it('keeps the rows and warns when a background refresh fails', () => {
    renderUi(<OrdersTable {...base} data={pageOfOrders([makeOrder()])} loading={false} error={new Error('x')} />);
    expect(screen.getByRole('button', { name: 'Open order GL-1001' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Could not refresh');
  });
  it('keeps rows (no skeleton) during a background refresh', () => {
    renderUi(<OrdersTable {...base} data={pageOfOrders([makeOrder()])} loading={false} refreshing error={undefined} />);
    expect(screen.getByRole('button', { name: 'Open order GL-1001' })).toBeInTheDocument();
  });
  it('renders the columns and opens an order from its button', async () => {
    const onOpen = vi.fn();
    renderUi(<OrdersTable {...base} onOpen={onOpen} data={pageOfOrders([makeOrder()])} loading={false} error={undefined} />);
    const row = screen.getByRole('button', { name: 'Open order GL-1001' }).closest('[role="row"]') as HTMLElement;
    expect(within(row).getByText('Ada Lovelace')).toBeInTheDocument();
    expect(within(row).getByText('2 × Dal')).toBeInTheDocument();
    expect(within(row).getByText('$18.00')).toBeInTheDocument();
    expect(within(row).getByText('Pending')).toBeInTheDocument();
    await userEvent.click(within(row).getByRole('button', { name: 'Open order GL-1001' }));
    expect(onOpen).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000011');
  });
  it('marks unseen orders with an accessible "New" label', () => {
    renderUi(<OrdersTable {...base} unseenSince="2026-10-15T09:00:00Z" data={pageOfOrders([makeOrder(), makeOrder({ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', orderNumber: 'GL-1000', createdAt: '2026-10-15T08:00:00Z' })])} loading={false} error={undefined} />);
    const fresh = screen.getByRole('button', { name: 'Open order GL-1001' }).closest('[role="row"]') as HTMLElement;
    const old = screen.getByRole('button', { name: 'Open order GL-1000' }).closest('[role="row"]') as HTMLElement;
    expect(fresh.textContent).toContain('New');
    expect(within(fresh).getAllByText('New').some((el) => el.classList.contains('sr-only'))).toBe(true);
    expect(old.textContent).not.toContain('New');
  });
});
