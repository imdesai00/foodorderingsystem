import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportFilename, exportUrl, fetchOrdersCsv } from './csv';

const f = { status: 'ready', q: 'ada', from: '', to: '', fulfillment: 'pickup', source: '' };
afterEach(() => vi.unstubAllGlobals());

describe('CSV export', () => {
  it('uses the current filters and no paging in the URL', () => {
    const u = new URL(exportUrl(f));
    expect(u.pathname).toBe('/api/admin/orders/export.csv');
    expect(Object.fromEntries(u.searchParams)).toEqual({ status: 'ready', q: 'ada', fulfillment: 'pickup' });
  });
  it('fetches with credentials and returns the blob', async () => {
    const fn = vi.fn(async () => new Response('Order\r\nGL-1\r\n', { status: 200, headers: { 'Content-Type': 'text/csv' } }));
    vi.stubGlobal('fetch', fn);
    const blob = await fetchOrdersCsv(f);
    expect(await blob.text()).toContain('GL-1');
    expect((fn.mock.calls[0] as unknown as [string, RequestInit])[1].credentials).toBe('include');
  });
  it.each([[429, /Too many/], [403, /do not have access/], [500, /export failed/]])('maps HTTP %i to a readable error', async (status, msg) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status })));
    await expect(fetchOrdersCsv(f)).rejects.toThrow(msg);
  });
  it('maps a network failure to a readable error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    await expect(fetchOrdersCsv(f)).rejects.toThrow(/could not reach/);
  });
  it('names the file by date', () => {
    expect(exportFilename(new Date('2026-10-15T12:00:00Z'))).toBe('orders-2026-10-15.csv');
  });
});
