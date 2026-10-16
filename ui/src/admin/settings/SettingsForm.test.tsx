import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderUi } from '@/test/utils';
import { ApiHttpError } from '@/lib/errors';
import { SettingsFormView } from './SettingsForm';
import { doc } from './logic.test';

const patch = vi.fn();
const reload = vi.fn();
vi.mock('@/lib/api', () => ({ api: { patch: (...a: unknown[]) => patch(...a), get: vi.fn() } }));
vi.mock('@/context/SettingsContext', () => ({ useSettingsState: () => ({ reload }) }));

const initial = () => ({ ...doc(), updatedAt: '2026-01-01T00:00:00.000Z' });

beforeEach(() => { patch.mockReset(); reload.mockReset(); reload.mockResolvedValue(undefined); });

describe('SettingsFormView', () => {
  it('shows the save bar only when dirty, and Discard resets the field', async () => {
    const user = userEvent.setup();
    renderUi(<SettingsFormView initial={initial()} refs={{}} />);
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    const name = screen.getByLabelText(/Business name/);
    await user.clear(name);
    await user.type(name, 'Renamed');
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    expect(name).toHaveValue('Test Kitchen');
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('PATCHes only the changed fields, then refreshes public settings and clears the bar', async () => {
    const user = userEvent.setup();
    patch.mockImplementation(async (_p: string, body: object) => ({ ...initial(), ...body }));
    renderUi(<SettingsFormView initial={initial()} refs={{}} />, { toaster: true });
    await user.click(screen.getByRole('switch', { name: 'Accepting orders' }));
    const tax = screen.getByLabelText('Tax rate');
    await user.clear(tax);
    await user.type(tax, '9.5');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    expect(patch).toHaveBeenCalledWith('/api/admin/settings', { ordersOpen: false, taxRateBps: 950 });
    await waitFor(() => expect(reload).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save' })).toBeNull());
    expect(screen.getByRole('switch', { name: 'Accepting orders' })).toHaveAttribute('aria-checked', 'false');
  });

  it('blocks an invalid save client-side and shows the error next to the control', async () => {
    const user = userEvent.setup();
    renderUi(<SettingsFormView initial={initial()} refs={{}} />);
    const email = screen.getByLabelText('Email');
    await user.clear(email);
    await user.type(email, 'nope');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(patch).not.toHaveBeenCalled();
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    expect(email).toHaveAttribute('aria-invalid', 'true');
  });

  it('shows server field errors against the right control and keeps the bar', async () => {
    const user = userEvent.setup();
    patch.mockRejectedValue(new ApiHttpError(422, 'VALIDATION_ERROR', [{ path: ['phone'], message: 'Phone number is not valid' }]));
    renderUi(<SettingsFormView initial={initial()} refs={{}} />, { toaster: true });
    const phone = screen.getByLabelText('Phone');
    await user.clear(phone);
    await user.type(phone, '+1 555 0123');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Phone number is not valid')).toBeInTheDocument();
    expect(phone).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });

  it('hours editor: copy to all days marks the form dirty and validates close after open', async () => {
    const user = userEvent.setup();
    renderUi(<SettingsFormView initial={initial()} refs={{}} />);
    const close = screen.getByLabelText('Monday closing time');
    await user.clear(close);
    await user.type(close, '08:00');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Closing time must be after opening time.')).toBeInTheDocument();
    expect(patch).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Copy to all days: Tuesday hours' }));
    expect(screen.getByLabelText('Monday closing time')).toHaveValue('17:00');
  });
});
