import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderUi } from '@/test/utils';
import { ApiHttpError } from '@/lib/errors';
import Taxonomy from './Taxonomy';

const m = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<typeof import('@/lib/api')>()), api: m }));

const cat = (id: string, name: string, dishCount: number) => ({ id, name, slug: name.toLowerCase(), sortOrder: 0, isActive: true, dishCount, deletedAt: null });
beforeEach(() => {
  Object.values(m).forEach((f) => f.mockReset());
  m.get.mockImplementation(async (path: string) => {
    if (path === '/api/admin/categories') return [cat('c1', 'Mains', 3), cat('c2', 'Desserts', 0)];
    if (path === '/api/admin/tags') return [{ id: 't1', name: 'Vegan', slug: 'vegan', kind: 'dietary' }];
    throw new Error(path);
  });
});

describe('Taxonomy categories', () => {
  it('lists categories with dish counts', async () => {
    renderUi(<Taxonomy />, { route: '/admin/taxonomy', toaster: true });
    expect(await screen.findByText('Mains')).toBeInTheDocument();
    expect(screen.getByText('3 dishes')).toBeInTheDocument();
    expect(screen.getByText('0 dishes')).toBeInTheDocument();
  });

  it('shows the server message when a category with dishes cannot be deleted', async () => {
    const user = userEvent.setup();
    m.delete.mockRejectedValue(new ApiHttpError(409, 'CATEGORY_IN_USE', { dishCount: 3 }, '3 dishes still use this category'));
    renderUi(<Taxonomy />, { route: '/admin/taxonomy', toaster: true });
    await user.click(await screen.findByRole('button', { name: 'Delete Mains' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Delete this category?' })).getByRole('button', { name: 'Delete category' }));
    const blocked = await screen.findByRole('dialog', { name: 'Mains cannot be deleted' });
    expect(within(blocked).getByRole('alert')).toHaveTextContent('3 dishes still use this category');
  });

  it('moves a category down and saves the order', async () => {
    const user = userEvent.setup();
    m.patch.mockResolvedValue({ message: 'ok' });
    renderUi(<Taxonomy />, { route: '/admin/taxonomy', toaster: true });
    await user.click(await screen.findByRole('button', { name: 'Move Mains down' }));
    await waitFor(() => expect(m.patch).toHaveBeenCalledWith('/api/admin/categories/reorder', { ids: ['c2', 'c1'] }));
  });

  it('validates and creates a category', async () => {
    const user = userEvent.setup();
    m.post.mockResolvedValue(cat('c3', 'Drinks', 0));
    renderUi(<Taxonomy />, { route: '/admin/taxonomy', toaster: true });
    await user.click(await screen.findByRole('button', { name: 'New category' }));
    await user.click(screen.getByRole('button', { name: 'Save category' }));
    expect(await screen.findByText('Name is required.')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^Name/), 'Drinks');
    await user.click(screen.getByRole('button', { name: 'Save category' }));
    await waitFor(() => expect(m.post).toHaveBeenCalledWith('/api/admin/categories', expect.objectContaining({ name: 'Drinks', isActive: true })));
  });
});

describe('Taxonomy tags', () => {
  it('lists tags on the tags tab and filters by kind in the query', async () => {
    renderUi(<Taxonomy />, { route: '/admin/taxonomy?tab=tags&kind=allergen', toaster: true });
    await waitFor(() => expect(m.get).toHaveBeenCalledWith('/api/admin/tags', expect.objectContaining({ query: { kind: 'allergen' } })));
    expect(await screen.findByRole('button', { name: 'New tag' })).toBeInTheDocument();
  });
});
