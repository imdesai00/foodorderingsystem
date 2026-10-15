import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderUi } from '@/test/utils';
import { ApiHttpError } from '@/lib/errors';
import FaqsPanel from './Faqs';

const get = vi.fn();
const patch = vi.fn();
const del = vi.fn();
vi.mock('@/lib/api', () => ({ api: { get: (...a: unknown[]) => get(...a), patch: (...a: unknown[]) => patch(...a), delete: (...a: unknown[]) => del(...a), post: vi.fn() } }));
vi.mock('@/admin/ImagePicker', () => ({ ImagePicker: () => null }));

const faq = (id: string, q: string, sortOrder: number, published = true) => ({ id, question: q, answer: `a-${id}`, published, sortOrder });
const rows = () => screen.getAllByTestId('content-row').map((r) => within(r).getAllByText(/^Q\d$/)[0]!.textContent);

beforeEach(() => {
  get.mockReset(); patch.mockReset(); del.mockReset();
  get.mockResolvedValue([faq('b', 'Q2', 10), faq('a', 'Q1', 0), faq('c', 'Q3', 20, false)]);
});

describe('FaqsPanel', () => {
  it('lists items in sortOrder with skeleton first and publish state', async () => {
    renderUi(<FaqsPanel />);
    expect(screen.getByLabelText('Loading questions')).toBeInTheDocument();
    await screen.findByRole('list', { name: 'Questions' });
    expect(rows()).toEqual(['Q1', 'Q2', 'Q3']);
    expect(screen.getByRole('switch', { name: 'Published: Q3' })).toHaveAttribute('aria-checked', 'false');
  });

  it('reorders with the move buttons and sends the full id order', async () => {
    const user = userEvent.setup();
    patch.mockResolvedValue({ message: 'ok' });
    renderUi(<FaqsPanel />);
    await screen.findByRole('list', { name: 'Questions' });
    await user.click(screen.getByRole('button', { name: 'Move Q1 down' }));
    expect(rows()).toEqual(['Q2', 'Q1', 'Q3']);
    expect(patch).toHaveBeenCalledWith('/api/admin/faqs/reorder', { ids: ['b', 'a', 'c'] });
  });

  it('rolls the order back when the reorder request fails', async () => {
    const user = userEvent.setup();
    patch.mockRejectedValue(new ApiHttpError(500, 'INTERNAL_ERROR'));
    renderUi(<FaqsPanel />, { toaster: true });
    await screen.findByRole('list', { name: 'Questions' });
    await user.click(screen.getByRole('button', { name: 'Move Q1 down' }));
    await waitFor(() => expect(rows()).toEqual(['Q1', 'Q2', 'Q3']));
    expect(await screen.findByText('Something went wrong on our side. Please try again.')).toBeInTheDocument();
  });

  it('publish toggle is optimistic and rolls back on failure', async () => {
    const user = userEvent.setup();
    let reject!: (e: unknown) => void;
    patch.mockReturnValue(new Promise((_, r) => { reject = r; }));
    renderUi(<FaqsPanel />, { toaster: true });
    await screen.findByRole('list', { name: 'Questions' });
    const sw = screen.getByRole('switch', { name: 'Published: Q1' });
    await user.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(patch).toHaveBeenCalledWith('/api/admin/faqs/a', { published: false });
    reject(new ApiHttpError(500, 'INTERNAL_ERROR'));
    await waitFor(() => expect(sw).toHaveAttribute('aria-checked', 'true'));
  });

  it('delete asks for confirmation first', async () => {
    const user = userEvent.setup();
    del.mockResolvedValue({ message: 'ok' });
    renderUi(<FaqsPanel />);
    await screen.findByRole('list', { name: 'Questions' });
    await user.click(screen.getByRole('button', { name: 'Delete Q2' }));
    expect(del).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(del).toHaveBeenCalledWith('/api/admin/faqs/b'));
    await waitFor(() => expect(rows()).toEqual(['Q1', 'Q3']));
  });

  it('shows the empty state and an error with retry', async () => {
    get.mockResolvedValueOnce([]);
    const { unmount } = renderUi(<FaqsPanel />);
    expect(await screen.findByText('No questions yet')).toBeInTheDocument();
    unmount();
    get.mockRejectedValueOnce(new ApiHttpError(500, 'INTERNAL_ERROR'));
    renderUi(<FaqsPanel />);
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
