import { AdminPage } from '@/admin/components';
import { useUrlState } from '@/admin/hooks';
import { useUnsavedGuard } from '@/admin/settings/useUnsavedGuard';
import { ErrorState, Skeleton, Tabs } from '@/components/ui';
import { messageFor } from '@/lib/errors';
import { HomeEditor } from '@/admin/content/HomeEditor';
import FaqsPanel from '@/admin/content/Faqs';
import ServicesPanel from '@/admin/content/Services';
import TestimonialsPanel from '@/admin/content/Testimonials';
import { useHomeEditor } from '@/admin/content/useHomeEditor';

const TABS = ['home', 'testimonials', 'faq', 'services'] as const;

export default function Content() {
  const [{ tab }, setUrl] = useUrlState({ tab: 'home' });
  const home = useHomeEditor();
  const { dialog } = useUnsavedGuard(home.dirty, { message: 'You have unsaved changes to the home page. If you leave now they will be lost.' });
  const current = (TABS as readonly string[]).includes(tab) ? tab : 'home';

  return (
    <AdminPage title="Content" description="Edit what visitors read on the home page and the services page.">
      <Tabs label="Content sections" value={current} onValueChange={(id) => setUrl({ tab: id })} tabs={[
        {
          id: 'home', label: 'Home sections', badge: home.dirty ? <span role="img" aria-label="unsaved changes" className="h-2 w-2 rounded-full bg-warning" /> : undefined,
          content: home.draft ? <HomeEditor editor={{ ...home, draft: home.draft }} />
            : home.query.error ? <ErrorState message={messageFor(home.query.error)} onRetry={home.query.refetch} />
            : <div className="space-y-3" aria-busy="true" aria-label="Loading home content"><Skeleton className="h-40 w-full" /><Skeleton className="h-64 w-full" /></div>,
        },
        { id: 'testimonials', label: 'Testimonials', content: <TestimonialsPanel /> },
        { id: 'faq', label: 'FAQ', content: <FaqsPanel /> },
        { id: 'services', label: 'Services', content: <ServicesPanel /> },
      ]} />
      {dialog}
    </AdminPage>
  );
}
