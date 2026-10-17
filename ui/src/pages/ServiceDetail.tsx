import { Markdown } from '@/components/Markdown';
import { Link, useParams } from 'react-router';
import { PageHeader } from '@/components/PageHeader';
import { buttonClasses, EmptyState, ErrorState, ImageWithPlaceholder, Skeleton } from '@/components/ui';
import { usePageMeta } from '@/hooks/usePageMeta';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/lib/api';
import { isCode, messageFor } from '@/lib/errors';
import { cx } from '@/lib/format';
import type { Service } from '@/lib/types';

export default function ServiceDetail() {
  const { slug = '' } = useParams();
  const q = useQuery((signal) => api.get<Service>(`/api/public/services/${encodeURIComponent(slug)}`, { signal }), [slug]);
  const s = q.data;
  usePageMeta(s ? { title: s.title, description: s.summary, image: s.image?.url } : { title: 'Service' });
  if (isCode(q.error, 'NOT_FOUND')) return <div className="container-page py-16"><EmptyState title="We could not find that service" action={<Link to="/services" className={cx(buttonClasses('secondary'), 'no-underline hover:no-underline')}>See all services</Link>} /></div>;
  if (q.error && !s) return <div className="container-page py-16"><ErrorState message={messageFor(q.error)} onRetry={q.refetch} /></div>;
  if (!s) return <div className="container-page space-y-4 py-16" aria-busy="true"><Skeleton className="h-10 w-1/2" /><Skeleton className="h-64 w-full" /></div>;
  return (
    <>
      <PageHeader title={s.title} subtitle={s.summary} crumbs={[{ label: 'Home', to: '/' }, { label: 'Services', to: '/services' }, { label: s.title }]} />
      <div className="container-page grid gap-12 py-12 lg:grid-cols-12">
        <article className="prose prose-lg max-w-none prose-headings:font-display prose-headings:font-normal prose-h2:text-4xl prose-a:decoration-primary lg:col-span-7">{s.body ? <Markdown>{s.body}</Markdown> : <p>{s.summary}</p>}</article>
        <aside className="space-y-8 lg:col-span-4 lg:col-start-9">
          <div className="space-y-8 lg:sticky lg:top-28">
            {s.image && <ImageWithPlaceholder media={s.image} alt="" sizes="(min-width: 1024px) 30vw, 100vw" className="pinned aspect-[4/5] w-full [--tilt:2deg]" />}
            <Link to="/contact" className={cx(buttonClasses('primary', 'lg', true), 'no-underline hover:no-underline')}>Ask about this service</Link>
          </div>
        </aside>
      </div>
    </>
  );
}
