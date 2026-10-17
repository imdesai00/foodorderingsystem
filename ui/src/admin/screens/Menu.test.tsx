import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderUi } from '@/test/utils';
import { ApiHttpError } from '@/lib/errors';
import type { Dish } from '@/admin/menu/logic';
import Menu from './Menu';

const m = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<typeof import('@/lib/api')>()), api: m }));
vi.mock('@/context/SettingsContext', () => ({ useSettings: () => ({ currency: 'USD', locale: 'en-US' }) }));

const CAT = '00000000-0000-4000-8000-000000000011';
const dish = (id: string, name: string, over: Partial<Dish> = {}): Dish => ({
  id, slug: name.toLowerCase().replace(/\W+/g, '-'), name, description: '', priceCents: 1250, currency: 'USD', category: { id: CAT, name: 'Mains', slug: 'mains' },
  tags: [], allergens: [], ingredients: [], images: [], available: true, featured: false, sortOrder: 0, orderCount: 0, deletedAt: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', ...over,
});
const page = (items: Dish[]) => ({ items, page: 1, limit: 20, total: items.length, totalPages: 1 });
const category = { id: CAT, name: 'Mains', slug: 'mains', sortOrder: 0, isActive: true, dishCount: 3, deletedAt: null };

let rows: Dish[];
function routes() {
  m.get.mockImplementation(async (path: string) => {
    if (path === '/api/admin/menu') return page(rows);
    if (path === '/api/admin/categories') return [category];
    if (path === '/api/admin/tags') return [];
    throw new Error(`unexpected GET ${path}`);
  });
}

beforeEach(() => {
  Object.values(m).forEach((f) => f.mockReset());
  rows = [dish('a1', 'Jollof rice'), dish('b2', 'Egusi soup'), dish('c3', 'Suya')];
  routes();
});

describe('Menu list states', () => {
  it('shows a loading status, then dishes with prices and switches', async () => {
    renderUi(<Menu />, { route: '/admin/menu', toaster: true });
    expect(screen.getByRole('status', { name: 'Loading dishes' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Jollof rice' })).toBeInTheDocument();
    expect(screen.getAllByText('$12.50')).toHaveLength(3);
    expect(screen.getByRole('switch', { name: 'Available: Jollof rice' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Featured: Suya' })).not.toBeChecked();
  });

  it('switches to the card view from the URL', async () => {
    renderUi(<Menu />, { route: '/admin/menu?view=cards', toaster: true });
    expect(await screen.findByRole('list', { name: 'Dishes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Card view' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows an empty state with a way to add the first dish', async () => {
    rows = [];
    renderUi(<Menu />, { route: '/admin/menu', toaster: true });
    expect(await screen.findByText('No dishes yet')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'New dish' }).length).toBeGreaterThan(0);
  });

  it('shows an error with a retry that refetches', async () => {
    const user = userEvent.setup();
    m.get.mockImplementation(async (path: string) => {
      if (path === '/api/admin/menu') throw new ApiHttpError(500, 'INTERNAL_ERROR');
      return path === '/api/admin/categories' ? [category] : [];
    });
    renderUi(<Menu />, { route: '/admin/menu', toaster: true });
    expect(await screen.findByText('Something went wrong on our side. Please try again.')).toBeInTheDocument();
    routes();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Egusi soup' })).toBeInTheDocument();
  });

  it('explains why reordering needs a category, and enables it once one is chosen', async () => {
    renderUi(<Menu />, { route: '/admin/menu', toaster: true });
    await screen.findByRole('button', { name: 'Suya' });
    expect(screen.getByText(/Choose a category to reorder dishes/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Move Suya up' })).not.toBeInTheDocument();
  });
});

describe('availability switch', () => {
  it('flips immediately and keeps the new value on success', async () => {
    const user = userEvent.setup();
    let release!: () => void;
    m.patch.mockImplementation(() => new Promise((r) => { release = () => r({}); }));
    renderUi(<Menu />, { route: '/admin/menu', toaster: true });
    const sw = await screen.findByRole('switch', { name: 'Available: Jollof rice' });
    await user.click(sw);
    expect(screen.getByRole('switch', { name: 'Available: Jollof rice' })).not.toBeChecked(); // optimistic, request still pending
    expect(m.patch).toHaveBeenCalledWith('/api/admin/menu/a1/availability', { available: false });
    rows = [dish('a1', 'Jollof rice', { available: false }), rows[1]!, rows[2]!];
    release();
    expect(await screen.findByText('Jollof rice is now unavailable.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Available: Jollof rice' })).not.toBeChecked());
  });

  it('rolls back and explains when the API fails', async () => {
    const user = userEvent.setup();
    m.patch.mockRejectedValue(new ApiHttpError(500, 'INTERNAL_ERROR'));
    renderUi(<Menu />, { route: '/admin/menu', toaster: true });
    await user.click(await screen.findByRole('switch', { name: 'Available: Egusi soup' }));
    expect(await screen.findByText(/Could not update Egusi soup/)).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Available: Egusi soup' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Available: Egusi soup' })).toBeEnabled();
  });
});

describe('delete and undo', () => {
  it('confirms, deletes, then restores from the Undo action', async () => {
    const user = userEvent.setup();
    m.delete.mockResolvedValue({ message: 'ok' });
    m.post.mockResolvedValue(dish('c3', 'Suya'));
    renderUi(<Menu />, { route: '/admin/menu', toaster: true });
    await user.click(await screen.findByRole('button', { name: 'Delete Suya' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete this dish?' });
    expect(m.delete).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Delete dish' }));
    await waitFor(() => expect(m.delete).toHaveBeenCalledWith('/api/admin/menu/c3'));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(m.post).toHaveBeenCalledWith('/api/admin/menu/c3/restore'));
    expect(await screen.findByText('Restored Suya.')).toBeInTheDocument();
  });

  it('lists deleted dishes with a Restore action when the filter is on', async () => {
    const user = userEvent.setup();
    rows = [dish('z9', 'Old special', { deletedAt: '2026-02-01T00:00:00.000Z' })];
    m.post.mockResolvedValue(rows[0]);
    renderUi(<Menu />, { route: '/admin/menu?deleted=true', toaster: true });
    expect(await screen.findByText('Deleted')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Available: Old special' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Restore Old special' }));
    await waitFor(() => expect(m.post).toHaveBeenCalledWith('/api/admin/menu/z9/restore'));
  });
});

describe('reorder within a category', () => {
  it('saves the full category order with hidden dishes keeping their slots', async () => {
    const user = userEvent.setup();
    m.patch.mockResolvedValue({ message: 'ok' });
    m.get.mockImplementation(async (path: string, opts?: { query?: Record<string, unknown> }) => {
      if (path === '/api/admin/menu') return opts?.query?.limit === 100 ? page([dish('a1', 'A'), dish('x0', 'Hidden'), dish('b2', 'B'), dish('c3', 'C')]) : page(rows.slice(0, 3));
      if (path === '/api/admin/categories') return [category];
      return [];
    });
    rows = [dish('a1', 'A'), dish('b2', 'B'), dish('c3', 'C')];
    renderUi(<Menu />, { route: `/admin/menu?category=${CAT}&q=x`, toaster: true });
    await user.click(await screen.findByRole('button', { name: 'Move A down' }));
    await waitFor(() => expect(m.patch).toHaveBeenCalledWith('/api/admin/menu/reorder', { ids: ['b2', 'x0', 'a1', 'c3'] }));
    expect(screen.getByText(/dishes hidden by the filters keep their places/)).toBeInTheDocument();
  });
});
