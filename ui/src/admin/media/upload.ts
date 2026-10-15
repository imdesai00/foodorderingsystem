import { CSRF_HEADER, ERROR_CODES } from '@gl/shared';
import { API_URL } from '@/lib/api';
import { ApiHttpError } from '@/lib/errors';
import type { Dto } from '@/lib/types';

export type MediaItem = Dto<'MediaDto'>;

async function csrf(): Promise<string> {
  const res = await fetch(`${API_URL}/api/auth/csrf`, { credentials: 'include' });
  return ((await res.json()) as { data: { csrfToken: string } }).data.csrfToken;
}

/** multipart POST /api/admin/media with progress (fetch cannot report upload progress, XHR can). */
export async function uploadMedia(file: Blob, filename: string, alt: string, onProgress?: (fraction: number) => void): Promise<MediaItem> {
  let token: string;
  try { token = await csrf(); } catch { throw new ApiHttpError(0, 'NETWORK'); }
  return new Promise<MediaItem>((resolve, reject) => {
    const form = new FormData();
    form.append('alt', alt);
    form.append('file', file, filename);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_URL}/api/admin/media`);
    xhr.withCredentials = true;
    xhr.setRequestHeader(CSRF_HEADER, token);
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    xhr.onerror = () => reject(new ApiHttpError(0, 'NETWORK'));
    xhr.onload = () => {
      let payload: { success?: boolean; data?: MediaItem; code?: string; message?: string; details?: unknown } | undefined;
      try { payload = JSON.parse(xhr.responseText) as typeof payload; } catch { /* non-JSON body */ }
      if (xhr.status >= 200 && xhr.status < 300 && payload?.success && payload.data) { onProgress?.(1); resolve(payload.data); return; }
      reject(new ApiHttpError(xhr.status, (payload?.code && payload.code in ERROR_CODES ? payload.code : 'UNKNOWN') as ApiHttpError['code'], payload?.details, payload?.message));
    };
    xhr.send(form);
  });
}
