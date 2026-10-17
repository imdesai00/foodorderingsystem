import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderUi } from '@/test/utils';
import { NewOrderDialog } from './NewOrderDialog';
import { SETTINGS, makeOrder, pageOfOrders, stubApi } from './testkit';

vi.mock('@/context/SettingsContext', () => ({ useSettings: () => SETTINGS }));
afterEach(() => vi.unstubAllGlobals());

const dishId = '00000000-0000-4000-8000-000000000012';
const dish = { id: dishId, slug: 'dal', name: 'Dal', description: '', priceCents: 900, currency: 'USD', category: { id: 'c', name: 'Mains', slug: 'mains' }, tags: [], allergens: [], ingredients: [], images: [], available: true, featured: false };
const quote = { currency: 'USD', lines: [{ dishId, quantity: 1, status: 'ok' }], subtotalCents: 900, deliveryFeeCents: 300, taxCents: 0, totalCents: 1200, fulfillment: 'delivery', zoneName: 'Central', minimum: { requiredCents: 0, met: true }, ordersOpen: true, hasProblems: false };

const handler = (extra: Parameters<typeof stubApi>[0]) => stubApi((url, init) => {
  const r = extra(url, init);
  if (r) return r;
  if (url.pathname === '/api/menu/items') return { data: { ...pageOfOrders([]), items: [dish] } };
  if (url.pathname === '/api/cart/quote') return { data: quote };
  return undefined;
});

async function fillDelivery() {
  await userEvent.type(screen.getByLabelText(/^Name/), 'Ada');
  await userEvent.type(screen.getByRole('textbox', { name: /^Phone/ }), '+1 555 0100');
  await userEvent.type(screen.getByRole('textbox', { name: 'Email' }), 'ada@example.com');
  await userEvent.click(await screen.findByRole('combobox', { name: 'Add a dish' }));
  await userEvent.click(await screen.findByRole('option', { name: /Dal/ }));
  await userEvent.click(screen.getByRole('radio', { name: 'Delivery' }));
  await userEvent.type(screen.getByLabelText(/^Address line 1/), '1 Main St');
  await userEvent.type(screen.getByLabelText(/^City/), 'Town');
  await userEvent.type(screen.getByLabelText(/^Postal code/), '12345');
}

describe('NewOrderDialog', () => {
  it('shows inline errors and sends nothing when the form is empty', async () => {
    const { calls } = handler(() => undefined);
    renderUi(<NewOrderDialog onClose={vi.fn()} onCreated={vi.fn()} />, { toaster: true });
    await userEvent.click(screen.getByRole('button', { name: 'Create order' }));
    expect(await screen.findByText('Add at least one dish.')).toBeInTheDocument();
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(1);
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/admin/orders')).toBe(false);
  });

  it('quotes the cart, creates the order with an Idempotency-Key and reports it', async () => {
    const created = makeOrder({ fulfillment: 'delivery', pickupSlot: undefined, source: 'admin' });
    const onCreated = vi.fn();
    const { calls } = handler((url, init) => url.pathname === '/api/admin/orders' && init.method === 'POST' ? { status: 201, data: created } : undefined);
    renderUi(<NewOrderDialog onClose={vi.fn()} onCreated={onCreated} />, { toaster: true });
    await fillDelivery();
    expect(await screen.findByText(/Delivers to zone Central/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create order' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(created));
    const post = calls.find((c) => c.path === '/api/admin/orders' && c.method === 'POST')!;
    expect(post.headers['Idempotency-Key']).toMatch(/.{8,}/);
    expect(post.body).toMatchObject({ customer: { name: 'Ada', phone: '+1 555 0100', email: 'ada@example.com' }, fulfillment: 'delivery', delivery: { line1: '1 Main St', city: 'Town', postalCode: '12345' }, items: [{ dishId, quantity: 1 }], internalNotes: 'Phone order' });
  });

  it('surfaces server errors inline and reuses the key for an unchanged retry', async () => {
    let n = 0;
    const { calls } = handler((url, init) => {
      if (url.pathname === '/api/admin/orders' && init.method === 'POST') return ++n === 1 ? { status: 422, code: 'ORDER_OUT_OF_DELIVERY_ZONE' } : { status: 500, code: 'INTERNAL_ERROR' };
      return undefined;
    });
    renderUi(<NewOrderDialog onClose={vi.fn()} onCreated={vi.fn()} />, { toaster: true });
    await fillDelivery();
    await userEvent.click(screen.getByRole('button', { name: 'Create order' }));
    const dlg = screen.getByRole('dialog');
    expect(await within(dlg).findByText(/do not deliver to that postal code/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create order' }));
    await waitFor(() => expect(calls.filter((c) => c.path === '/api/admin/orders' && c.method === 'POST')).toHaveLength(2));
    const keys = calls.filter((c) => c.path === '/api/admin/orders' && c.method === 'POST').map((c) => c.headers['Idempotency-Key']);
    expect(keys[0]).toBe(keys[1]);
  });
});
