import { API_URL } from '@/lib/api';
import { buildExportQuery, type OrderFilters } from './logic';

export function exportUrl(filters: OrderFilters): string {
  const u = new URL(`${API_URL}/api/admin/orders/export.csv`);
  for (const [k, v] of Object.entries(buildExportQuery(filters))) u.searchParams.set(k, v);
  return u.toString();
}

/** Fetches the CSV with the session cookie and returns it as a Blob. Throws an Error with a displayable message. */
export async function fetchOrdersCsv(filters: OrderFilters, signal?: AbortSignal): Promise<Blob> {
  let res: Response;
  try { res = await fetch(exportUrl(filters), { credentials: 'include', headers: { Accept: 'text/csv' }, signal }); }
  catch { throw new Error('We could not reach the server. Check your connection and try again.'); }
  if (!res.ok) {
    if (res.status === 429) throw new Error('Too many exports. Please wait a few minutes and try again.');
    if (res.status === 401 || res.status === 403) throw new Error('You do not have access to export orders.');
    throw new Error('The export failed. Please try again.');
  }
  return res.blob();
}

/** Saves a blob as a file via a temporary link. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const exportFilename = (now = new Date()): string => `orders-${now.toISOString().slice(0, 10)}.csv`;
