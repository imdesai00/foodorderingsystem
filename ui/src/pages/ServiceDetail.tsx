import ReactMarkdown from 'react-markdown';
import { Link, useParams } from 'react-router';
import { PageHeader } from '@/components/PageHeader';
import { EmptyState, ErrorState, ImageWithPlaceholder, Skeleton } from '@/components/ui';
import { usePageMeta } from '@/hooks/usePageMeta';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/lib/api';
import { isCode, messageFor } from '@/lib/errors';
import type { Service } from '@/lib/types';

export default function ServiceDetail() {
  const { slug = '' } = useParams();
  const q = useQuery((signal) => api.get<Service>(`/api/public/services/${encodeURIComponent(slug)}`, { signal }), [slug]);
  const s = q.data;
  usePageMeta(s ? { title: s.title, description: s.summary, image: s.image?.url } : { title: 'Service' });
  if (isCode(q.error, 'NOT_FOUND')) return <div className="container-page py-16"><EmptyState title="We could not find that service" action={<Link to="/services" className="font-medium">See all services</Link>} /></div>;
  if (q.error && !s) return <div className="container-page py-16"><ErrorState message={messageFor(q.error)} onRetry={q.refetch} /></div>;
  if (!s) return <div className="container-page space-y-4 py-16" aria-busy="true"><Skeleton className="h-10 w-1/2" /><Skeleton className="h-64 w-full" /></div>;
  return (
    <>
      <PageHeader title={s.title} subtitle={s.summary} crumbs={[{ label: 'Home', to: '/' }, { label: 'Services', to: '/services' }, { label: s.title }]} />
      <div className="container-page grid gap-10 py-12 lg:grid-cols-[1fr_24rem]">
        <article className="prose prose-lg max-w-none prose-a:text-primary prose-headings:font-display">{s.body ? <ReactMarkdown>{s.body}</ReactMarkdown> : <p>{s.summary}</p>}</article>
        <aside className="space-y-4">
          {s.image && <ImageWithPlaceholder media={s.image} alt="" sizes="384px" className="aspect-[4/3] w-full rounded-lg" />}
          <Link to="/contact" className="inline-flex min-h-touch w-full items-center justify-center rounded-full bg-primary px-5 font-medium text-primary-foreground no-underline hover:bg-primary-hover hover:no-underline">Ask about this service</Link>
        </aside>
      </div>
    </>
  );
}
