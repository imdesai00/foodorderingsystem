import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderUi } from '@/test/utils';
import { ApiHttpError } from '@/lib/errors';
import { DishDrawer } from './DishDrawer';

const m = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }));
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<typeof import('@/lib/api')>()), api: m }));
vi.mock('@/context/SettingsContext', () => ({ useSettings: () => ({ currency: 'USD', locale: 'en-US' }) }));

const CAT = '00000000-0000-4000-8000-000000000011';
const TAG = '00000000-0000-4000-8000-000000000022';
const AL = '00000000-0000-4000-8000-000000000033';
const categories = [{ id: CAT, name: 'Mains', slug: 'mains', sortOrder: 0, isActive: true, dishCount: 1, deletedAt: null }];
const tags = [{ id: TAG, name: 'Vegan', slug: 'vegan', kind: 'dietary' as const }, { id: AL, name: 'Peanuts', slug: 'peanuts', kind: 'allergen' as const }];

function open(props: Partial<React.ComponentProps<typeof DishDrawer>> = {}) {
  const onClose = vi.fn();
  const onSaved = vi.fn();
  renderUi(<DishDrawer dishId="new" categories={categories} tags={tags} defaultCategoryId="" onClose={onClose} onSaved={onSaved} {...props} />, { toaster: true });
  return { onClose, onSaved };
}
beforeEach(() => Object.values(m).forEach((f) => f.mockReset()));

describe('DishDrawer (new dish)', () => {
  it('previews the slug from the name until it is edited', async () => {
    const user = userEvent.setup();
    open();
    await user.type(screen.getByLabelText(/^Name/), 'Pepper Soup');
    expect(screen.getByLabelText('Slug')).toHaveValue('pepper-soup');
    await user.clear(screen.getByLabelText('Slug'));
    await user.type(screen.getByLabelText('Slug'), 'custom');
    await user.type(screen.getByLabelText(/^Name/), ' Deluxe');
    expect(screen.getByLabelText('Slug')).toHaveValue('custom');
  });

  it('shows field errors and does not call the API when invalid', async () => {
    const user = userEvent.setup();
    open();
    await user.click(screen.getByRole('button', { name: 'Save dish' }));
    expect(await screen.findByText('Name is required.')).toBeInTheDocument();
    expect(screen.getByText('Enter a price.')).toBeInTheDocument();
    expect(screen.getByText('Choose a category.')).toBeInTheDocument();
    expect(m.post).not.toHaveBeenCalled();
  });

  it('posts minor units, tags, allergens and ingredients', async () => {
    const user = userEvent.setup();
    m.post.mockResolvedValue({});
    const { onSaved } = open();
    await user.type(screen.getByLabelText(/^Name/), 'Pepper soup');
    await user.type(screen.getByLabelText(/^Price/), '12.5');
    await user.selectOptions(screen.getByLabelText(/^Category/), CAT);
    await user.click(screen.getByRole('checkbox', { name: 'Vegan' }));
    await user.click(screen.getByRole('checkbox', { name: 'Peanuts' }));
    await user.type(screen.getByLabelText('Add ingredient'), 'goat{Enter}');
    expect(screen.getByRole('button', { name: 'Remove ingredient goat' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save dish' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(m.post).toHaveBeenCalledWith('/api/admin/menu', expect.objectContaining({ name: 'Pepper soup', priceCents: 1250, categoryId: CAT, tagIds: [TAG], allergenIds: [AL], ingredients: ['goat'], available: true }));
  });

  it('shows a slug conflict from the server on the slug field', async () => {
    const user = userEvent.setup();
    m.post.mockRejectedValue(new ApiHttpError(409, 'CONFLICT', undefined, 'A dish with that slug already exists'));
    open({ defaultCategoryId: CAT });
    await user.type(screen.getByLabelText(/^Name/), 'Pepper soup');
    await user.type(screen.getByLabelText(/^Price/), '9');
    await user.click(screen.getByRole('button', { name: 'Save dish' }));
    expect(await screen.findAllByText('A dish with that slug already exists')).not.toHaveLength(0);
  });

  it('warns before discarding unsaved changes', async () => {
    const user = userEvent.setup();
    const { onClose } = open();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1); // clean form closes straight away
  });

  it('asks to confirm when the form is dirty', async () => {
    const user = userEvent.setup();
    const { onClose } = open();
    await user.type(screen.getByLabelText(/^Name/), 'x');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    const confirm = await screen.findByRole('dialog', { name: 'Discard changes?' });
    expect(onClose).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: 'Keep editing' }));
    expect(onClose).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Discard changes?' })).getByRole('button', { name: 'Discard changes' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('DishDrawer (deep link)', () => {
  it('loads the dish by id and shows not-found for an unknown one', async () => {
    m.get.mockRejectedValue(new ApiHttpError(404, 'NOT_FOUND'));
    open({ dishId: '00000000-0000-4000-8000-000000000099' });
    expect(await screen.findByText('Dish not found')).toBeInTheDocument();
  });
});
