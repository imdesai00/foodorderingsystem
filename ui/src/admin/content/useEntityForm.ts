import { useState } from 'react';
import type { z } from 'zod';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { ApiHttpError, messageFor } from '@/lib/errors';
import { friendlyIssue, focusFirstInvalid } from '@/lib/form';
import type { ContentKind } from './useManagedList';

/** Validate with the shared schema, then POST (new) or PATCH (existing). Field errors from Zod or the server land in `errors`. */
export function useEntityForm<T extends { id: string }>(kind: ContentKind, noun: string, schema: z.ZodType, existingId: string | undefined, labels: Record<string, string>, onSaved: (item: T) => void) {
  const toast = useToast();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const submit = async (body: Record<string, unknown>) => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      const out: Record<string, string> = {};
      for (const i of parsed.error.issues) out[i.path.join('.') || '_form'] ??= friendlyIssue(i, labels[String(i.path[0])]);
      setErrors(out);
      setTimeout(() => focusFirstInvalid(null), 0);
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const saved = existingId ? await api.patch<T>(`/api/admin/${kind}/${existingId}`, body) : await api.post<T>(`/api/admin/${kind}`, body);
      toast.success(existingId ? `${noun} saved.` : `${noun} created.`);
      onSaved(saved);
    } catch (e) {
      if (e instanceof ApiHttpError && Object.keys(e.fieldErrors).length > 0) { setErrors(e.fieldErrors); setTimeout(() => focusFirstInvalid(null), 0); }
      else if (e instanceof ApiHttpError && e.code === 'CONFLICT') setErrors({ slug: 'That address is already used by another service.' });
      toast.error(messageFor(e));
    } finally { setSaving(false); }
  };
  return { errors, saving, submit };
}
