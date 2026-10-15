import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderUi } from '@/test/utils';
import type { MediaRef } from '@/lib/types';
import { ImagePicker, MultiImagePicker } from './ImagePicker';

const m = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<typeof import('@/lib/api')>()), api: m }));

const media = (id: string, alt: string): MediaRef & { mimeType: string; sizeBytes: number; uploadedBy: string; createdAt: string } => ({
  id, url: `/uploads/${id}.webp`, alt, width: 800, height: 600, blurDataUrl: '', variants: [], mimeType: 'image/webp', sizeBytes: 1000, uploadedBy: 'u', createdAt: '2026-01-01T00:00:00.000Z',
});
const items = [media('m1', 'Jollof on a plate'), media('m2', 'Market stall')];

beforeEach(() => {
  m.get.mockReset();
  m.get.mockResolvedValue({ items, page: 1, limit: 24, total: 2, totalPages: 1 });
});

function Single({ initial = null }: { initial?: MediaRef | null }) {
  const [v, setV] = useState<MediaRef | null>(initial);
  return <><ImagePicker label="Hero image" value={v} onChange={setV} aspect={16 / 9} /><output data-testid="value">{v?.id ?? 'none'}</output></>;
}
function Multi() {
  const [v, setV] = useState<MediaRef[]>([]);
  return <><MultiImagePicker label="Images" value={v} onChange={setV} max={2} /><output data-testid="value">{v.map((x) => x.id).join(',')}</output></>;
}

describe('ImagePicker', () => {
  it('opens the library tab, selects an image and closes', async () => {
    const user = userEvent.setup();
    renderUi(<Single />);
    await user.click(screen.getByRole('button', { name: 'Choose Hero image' }));
    const dialog = await screen.findByRole('dialog', { name: 'Select Hero image' });
    expect(within(dialog).getByRole('tab', { name: 'Library' })).toHaveAttribute('aria-selected', 'true');
    await user.click(await within(dialog).findByRole('button', { name: /Market stall/ }));
    expect(screen.getByTestId('value')).toHaveTextContent('m2');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change Hero image' })).toBeInTheDocument();
  });

  it('removes the current image', async () => {
    const user = userEvent.setup();
    renderUi(<Single initial={items[0]!} />);
    await user.click(screen.getByRole('button', { name: 'Remove Hero image' }));
    expect(screen.getByTestId('value')).toHaveTextContent('none');
    expect(screen.getByRole('button', { name: 'Choose Hero image' })).toBeInTheDocument();
  });

  it('has an Upload tab with a file input', async () => {
    const user = userEvent.setup();
    renderUi(<Single />);
    await user.click(screen.getByRole('button', { name: 'Choose Hero image' }));
    await user.click(await screen.findByRole('tab', { name: 'Upload' }));
    expect(await screen.findByLabelText('Image file')).toBeInTheDocument();
    expect(screen.getByText(/cropped to the shape/)).toBeInTheDocument();
  });

  it('rejects a file of the wrong type before uploading', async () => {
    const user = userEvent.setup({ applyAccept: false });
    renderUi(<Single />);
    await user.click(screen.getByRole('button', { name: 'Choose Hero image' }));
    await user.click(await screen.findByRole('tab', { name: 'Upload' }));
    await user.upload(await screen.findByLabelText('Image file'), new File(['x'], 'doc.pdf', { type: 'application/pdf' }));
    expect(await screen.findByText('Choose a JPEG, PNG or WebP image.')).toBeInTheDocument();
  });
});

describe('MultiImagePicker', () => {
  it('toggles library images, stops at max and can remove', async () => {
    const user = userEvent.setup();
    renderUi(<Multi />);
    await user.click(screen.getByRole('button', { name: 'Add Images' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add Images' });
    await user.click(await within(dialog).findByRole('button', { name: /Jollof on a plate/ }));
    expect(screen.getByTestId('value')).toHaveTextContent('m1');
    await user.click(within(dialog).getByRole('button', { name: /Market stall/ }));
    expect(screen.getByTestId('value')).toHaveTextContent('m1,m2');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); // max reached closes
    expect(screen.getByRole('button', { name: 'Add Images' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Remove Images 1' }));
    expect(screen.getByTestId('value')).toHaveTextContent('m2');
  });
});
