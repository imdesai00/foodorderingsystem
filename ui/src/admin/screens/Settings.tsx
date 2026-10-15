import { AdminPage } from '@/admin/components';
import { resolveMediaRefsSafe } from '@/admin/content/mediaRefs';
import { SettingsFormView } from '@/admin/settings/SettingsForm';
import { ErrorState, Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/lib/api';
import { messageFor } from '@/lib/errors';
import type { Dto } from '@/lib/types';

export default function Settings() {
  const q = useQuery(async (signal) => {
    const settings = await api.get<Dto<'AdminSettingsDto'>>('/api/admin/settings', { signal });
    const refs = await resolveMediaRefsSafe([settings.logoMediaId, settings.seo.ogImageMediaId], signal);
    return { settings, refs };
  }, []);

  return (
    <AdminPage title="Settings" description="Business details, opening hours, delivery and ordering rules.">
      {q.error && !q.data ? <ErrorState message={messageFor(q.error)} onRetry={q.refetch} /> : !q.data ? (
        <div className="space-y-4" aria-busy="true" aria-label="Loading settings"><Skeleton className="h-28 w-full" /><Skeleton className="h-64 w-full" /><Skeleton className="h-64 w-full" /></div>
      ) : <SettingsFormView initial={q.data.settings} refs={q.data.refs} />}
    </AdminPage>
  );
}
