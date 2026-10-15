import { useState } from 'react';
import { useToast } from '@/context/ToastContext';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/lib/api';
import { ApiHttpError, messageFor } from '@/lib/errors';
import { focusFirstInvalid } from '@/lib/form';
import { isHomeDirty, toBody, toDraft, validateHome, type HomeAdmin, type HomeDraft } from './homeLogic';
import { resolveMediaRefsSafe } from './mediaRefs';

/** Owns the home editor state so it survives switching Content tabs and drives the unsaved-changes guard. */
export function useHomeEditor() {
  const toast = useToast();
  const query = useQuery(async (signal) => {
    const home = await api.get<HomeAdmin>('/api/admin/content/home', { signal });
    const refs = await resolveMediaRefsSafe([home.hero.imageMediaId, home.cateringBanner.imageMediaId], signal);
    return toDraft(home, refs);
  }, []);
  const [state, setState] = useState<{ original: HomeDraft; draft: HomeDraft } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  if (query.data && !state) setState({ original: query.data, draft: query.data });

  const original = state?.original;
  const draft = state?.draft;
  const dirty = !!original && !!draft && isHomeDirty(original, draft);
  const setDraft = (d: HomeDraft) => setState((s) => (s ? { ...s, draft: d } : s));

  const save = async () => {
    if (!draft) return;
    const body = toBody(draft);
    const problems = validateHome(body);
    if (Object.keys(problems).length > 0) { setErrors(problems); setTimeout(() => focusFirstInvalid(null), 0); return; }
    setErrors({});
    setSaving(true);
    try {
      const saved = await api.put<HomeAdmin>('/api/admin/content/home', body);
      const next = toDraft(saved, { ...(draft.heroImage ? { [draft.heroImage.id]: draft.heroImage } : {}), ...(draft.bannerImage ? { [draft.bannerImage.id]: draft.bannerImage } : {}) });
      setState({ original: next, draft: next });
      toast.success('Home page saved.');
    } catch (e) {
      if (e instanceof ApiHttpError && Object.keys(e.fieldErrors).length > 0) { setErrors(e.fieldErrors); setTimeout(() => focusFirstInvalid(null), 0); }
      toast.error(messageFor(e));
    } finally { setSaving(false); }
  };
  const discard = () => { if (original) setState({ original, draft: original }); setErrors({}); };

  return { query, draft, dirty, errors, saving, setDraft, save, discard };
}
export type HomeEditorState = ReturnType<typeof useHomeEditor>;
