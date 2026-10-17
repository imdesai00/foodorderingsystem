import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderUi } from '@/test/utils';
import { DiffView } from '@/admin/audit/DiffView';
import { ApiHttpError } from '@/lib/errors';

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<typeof import('@/lib/api')>()), api: apiMock }));
const auth = vi.hoisted(() => ({ user: { id: 'me', role: 'admin', name: 'Me' } as { id: string; role: string; name: string } }));
vi.mock('@/auth/AuthContext', () => ({ useAuth: () => ({ user: auth.user, ready: true }) }));
vi.mock('@/context/SettingsContext', () => ({ useSettings: () => ({ currency: 'USD', locale: 'en-US', timezone: 'UTC', businessName: 'Test' }) }));
const refreshSummary = vi.hoisted(() => vi.fn());
vi.mock('@/admin/AdminContext', () => ({ useAdmin: () => ({ unseenSince: null, refreshSummary, summary: null }) }));

import Dashboard from './Dashboard';
import Users from './Users';
import Inbox from './Inbox';

const iso = (minsAgo: number) => new Date(Date.now() - minsAgo * 60_000).toISOString();
const order = (id: string, status: string, minsAgo: number) => ({
  id, orderNumber: `GL-${id}`, customerName: 'Ada', customerEmail: 'a@x.io', customerPhone: '1', fulfillment: 'pickup', addressNotes: '', items: [], subtotalCents: 1000, deliveryFeeCents: 0, taxCents: 0, totalCents: 1000,
  currency: 'USD', status, statusHistory: [], createdAt: iso(minsAgo), updatedAt: iso(minsAgo), internalNotes: '', source: 'web',
});
const stats = (over: Record<string, unknown> = {}) => ({
  range: { from: iso(0), to: iso(0), previousFrom: iso(0), previousTo: iso(0), timezone: 'UTC' }, currency: 'USD',
  kpis: { revenueCents: { value: 15000, previous: 10000 }, orders: { value: 12, previous: 0 }, averageOrderValueCents: { value: 1250, previous: 1250 }, newCustomers: { value: 2, previous: 4 } },
  revenueByDay: [{ date: '2026-01-01', revenueCents: 5000, orders: 4 }, { date: '2026-01-02', revenueCents: 10000, orders: 8 }],
  ordersByStatus: [{ status: 'pending', count: 1 }], fulfillmentSplit: [{ fulfillment: 'pickup', count: 3, revenueCents: 3000 }],
  topDishes: [{ dishId: 'd1', name: 'Dal Makhani', quantity: 7, revenueCents: 7000 }], pendingCatering: 1, unreadContact: 0, recentOrders: [order('o1', 'pending', 30)], ...over,
});

function route(map: Record<string, unknown | (() => unknown)>) {
  apiMock.get.mockImplementation((path: string, opts?: { query?: Record<string, unknown> }) => {
    const hit = Object.entries(map).find(([k]) => path === k || path.startsWith(`${k}?`));
    if (!hit) return Promise.reject(new Error(`unexpected GET ${path} ${JSON.stringify(opts?.query)}`));
    const v = typeof hit[1] === 'function' ? (hit[1] as (q?: unknown) => unknown)(opts?.query) : hit[1];
    return v instanceof Error ? Promise.reject(v) : Promise.resolve(v);
  });
}

beforeEach(() => { vi.clearAllMocks(); auth.user = { id: 'me', role: 'admin', name: 'Me' }; });

describe('Dashboard', () => {
  it('shows a skeleton, then KPIs with change vs previous period and accessible text', async () => {
    route({ '/api/admin/stats': stats(), '/api/admin/onboarding': { steps: [], complete: true } });
    renderUi(<Dashboard />);
    expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.getByLabelText('Loading dashboard')).toBeInTheDocument();
    const orders = await screen.findByRole('region', { name: 'Orders' });
    expect(within(orders).getByText('12')).toBeInTheDocument();
    expect(within(orders).getByText(/nothing to compare/)).toBeInTheDocument(); // previous = 0
    expect(within(screen.getByRole('region', { name: 'Revenue' })).getByText(/up 50 percent/)).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'New customers' })).getByText(/down 50 percent/)).toBeInTheDocument();
    expect(screen.getByRole('table', { name: /revenue and orders by day/i, hidden: true })).toBeInTheDocument();
    expect(screen.getByText('Dal Makhani')).toBeInTheDocument();
    for (const l of screen.getAllByRole('link', { name: /GL-o1/ })) expect(l).toHaveAttribute('href', '/admin/orders?order=o1');
    expect(screen.getByText(/waiting 30 min/)).toBeInTheDocument();
    expect(screen.getByText(/1 new catering request/)).toBeInTheDocument();
    expect(screen.queryByText('Get your shop ready')).not.toBeInTheDocument();
  });

  it('shows the onboarding checklist with links for admins and plain state for staff', async () => {
    const onboarding = { complete: false, steps: [{ key: 'categories', done: true }, { key: 'dishes', done: false }, { key: 'heroImage', done: false }] };
    route({ '/api/admin/stats': stats(), '/api/admin/onboarding': onboarding });
    const { unmount } = renderUi(<Dashboard />);
    const link = await screen.findByRole('link', { name: /Add your first dishes/ });
    expect(link).toHaveAttribute('href', '/admin/menu');
    expect(screen.getByRole('link', { name: /hero image/ })).toHaveAttribute('href', '/admin/content');
    unmount();
    auth.user = { id: 's', role: 'staff', name: 'S' };
    renderUi(<Dashboard />);
    await screen.findByText('Get your shop ready');
    expect(screen.queryByRole('link', { name: /Add your first dishes/ })).not.toBeInTheDocument();
  });

  it('shows an error with retry', async () => {
    route({ '/api/admin/stats': new ApiHttpError(500, 'INTERNAL_ERROR'), '/api/admin/onboarding': { steps: [], complete: true } });
    renderUi(<Dashboard />);
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});

const user = (over: Record<string, unknown>) => ({ id: 'u', name: 'U', email: 'u@x.io', role: 'staff', emailVerified: true, isVip: false, savedAddresses: [], createdAt: iso(0), isActive: true, lastLoginAt: null, ...over });
const page = (items: unknown[]) => ({ items, page: 1, limit: 20, total: items.length, totalPages: 1 });

describe('Users guards', () => {
  const users = [user({ id: 'me', name: 'Me Admin', role: 'admin', email: 'me@x.io' }), user({ id: 's1', name: 'Sam Staff', email: 's@x.io' })];
  it('disables self role change and deactivation with an explanation', async () => {
    route({ '/api/admin/users': (q: unknown) => ((q as { limit: number }).limit === 1 ? { ...page([users[0]]), total: 2 } : page(users)) });
    renderUi(<Users />);
    const self = await screen.findByRole('combobox', { name: 'Role for Me Admin' });
    expect(self).toBeDisabled();
    expect(screen.getByText('You cannot change your own role.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Deactivate Me Admin' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Role for Sam Staff' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Deactivate Sam Staff' })).toBeEnabled();
  });

  it('disables demoting the last active admin', async () => {
    const other = user({ id: 'a2', name: 'Solo Admin', role: 'admin' });
    route({ '/api/admin/users': (q: unknown) => ((q as { limit: number }).limit === 1 ? { ...page([other]), total: 1 } : page([other])) });
    renderUi(<Users />);
    await screen.findByText('Solo Admin');
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Role for Solo Admin' })).toBeDisabled());
    expect(screen.getAllByText(/only active admin/i).length).toBeGreaterThan(0);
  });

  it('confirms a deactivation and surfaces the server refusal', async () => {
    route({ '/api/admin/users': (q: unknown) => ((q as { limit: number }).limit === 1 ? { ...page([users[0]]), total: 2 } : page(users)) });
    apiMock.patch.mockRejectedValue(new ApiHttpError(409, 'LAST_ADMIN'));
    renderUi(<Users />, { toaster: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Deactivate Sam Staff' }));
    const dlg = await screen.findByRole('dialog', { name: 'Deactivate this account?' });
    await userEvent.click(within(dlg).getByRole('button', { name: 'Deactivate' }));
    expect(apiMock.patch).toHaveBeenCalledWith('/api/admin/users/s1', { isActive: false });
    expect(await screen.findByText('There must always be at least one active admin.')).toBeInTheDocument();
  });

  it('creates a staff member with inline validation and EMAIL_TAKEN handling', async () => {
    route({ '/api/admin/users': page(users) });
    apiMock.post.mockRejectedValueOnce(new ApiHttpError(409, 'EMAIL_TAKEN'));
    renderUi(<Users />, { toaster: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Add staff member' }));
    const dlg = await screen.findByRole('dialog', { name: 'Add staff member' });
    await userEvent.click(within(dlg).getByRole('button', { name: 'Send invite' }));
    expect(await within(dlg).findAllByText(/required|valid email/i)).not.toHaveLength(0);
    expect(apiMock.post).not.toHaveBeenCalled();
    await userEvent.type(within(dlg).getByLabelText(/^Name/), 'New Person');
    await userEvent.type(within(dlg).getByLabelText(/^Email/), 'new@x.io');
    await userEvent.click(within(dlg).getByRole('button', { name: 'Send invite' }));
    expect(apiMock.post).toHaveBeenCalledWith('/api/admin/users', { name: 'New Person', email: 'new@x.io', role: 'staff' });
    expect(await within(dlg).findByText('An account with that email already exists.')).toBeInTheDocument();
  });
});

describe('Inbox', () => {
  const msg = (over: Record<string, unknown>) => ({ id: 'm1', name: 'Grace', email: 'g@x.io', message: 'Do you cater parties?', status: 'new', replies: [], createdAt: iso(5), ...over });
  it('opens a message (GET marks it read), refreshes counters, and URL-syncs the selection', async () => {
    let status = 'new';
    route({
      '/api/admin/contact': (q: unknown) => ((q as { status?: string }).status === 'new' && (q as { limit: number }).limit === 1 ? { ...page([]), total: status === 'new' ? 1 : 0 } : page([msg({ status })])),
      '/api/admin/contact/m1': () => { status = 'read'; return msg({ status: 'read', readAt: iso(0) }); },
    });
    renderUi(<Inbox />);
    const row = await screen.findByRole('button', { name: /Grace/ });
    expect(row).toHaveTextContent('Unread');
    await userEvent.click(row);
    const detail = await screen.findByRole('region', { name: 'Message' });
    expect(within(detail).getByText('Do you cater parties?')).toBeInTheDocument();
    expect(apiMock.get).toHaveBeenCalledWith('/api/admin/contact/m1', expect.anything());
    await waitFor(() => expect(refreshSummary).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('button', { name: /Grace/ })).not.toHaveTextContent('(unread)'));
    expect(screen.getByRole('button', { name: /Grace/ })).toHaveAttribute('aria-current', 'true');
  });

  it('sends a quick reply', async () => {
    route({ '/api/admin/contact': page([msg({ status: 'read' })]), '/api/admin/contact/m1': msg({ status: 'read' }) });
    apiMock.post.mockResolvedValue(msg({ status: 'replied', replies: [{ id: 'r1', body: 'Yes we do', sentAt: iso(0), byUserId: 'me' }] }));
    renderUi(<Routes><Route path="/" element={<Inbox />} /></Routes>, { route: '/?id=m1', toaster: true });
    await userEvent.type(await screen.findByRole('textbox', { name: /^Reply/ }), 'Yes we do');
    await userEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    expect(apiMock.post).toHaveBeenCalledWith('/api/admin/contact/m1/reply', { body: 'Yes we do' });
    expect(await screen.findByText('Yes we do')).toBeInTheDocument();
  });
});

describe('Audit DiffView', () => {
  it('renders changed, added and removed rows as text, hiding unchanged until asked', async () => {
    renderUi(<DiffView before={{ role: 'staff', name: '<b>x</b>', gone: 1, same: 1 }} after={{ role: 'admin', name: '<b>x</b>', fresh: 2, same: 1 }} />);
    const rows = screen.getAllByRole('row').slice(1);
    const kinds = Object.fromEntries(rows.map((r) => [within(r).getByRole('rowheader').textContent, r.getAttribute('data-kind')]));
    expect(kinds).toEqual({ role: 'changed', gone: 'removed', fresh: 'added' });
    await userEvent.click(screen.getByRole('checkbox', { name: /unchanged/ }));
    expect(screen.getAllByText('<b>x</b>', { selector: 'td' })).toHaveLength(2);
    expect(document.querySelector('b')).toBeNull();
  });
  it('handles entries with no changes', () => {
    renderUi(<DiffView before={undefined} after={undefined} />);
    expect(screen.getByText(/No recorded changes/)).toBeInTheDocument();
  });
});
