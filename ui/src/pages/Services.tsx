import { Link } from 'react-router';
import { PageHeader } from '@/components/PageHeader';
import { Card, EmptyState, ErrorState, ImageWithPlaceholder, Skeleton, SparkleIcon } from '@/components/ui';
import { usePageMeta } from '@/hooks/usePageMeta';
import { useQuery } from '@/hooks/useQuery';
import { Reveal } from '@/motion/Reveal';
import { api } from '@/lib/api';
import { messageFor } from '@/lib/errors';
import type { ServiceSummary } from '@/lib/types';

export default function Services() {
  usePageMeta({ title: 'Services' });
  const q = useQuery((signal) => api.get<ServiceSummary[]>('/api/public/services', { signal }), []);
  return (
    <>
      <PageHeader title="Services" subtitle="More ways to enjoy our food." />
      <div className="container-page py-12">
        {q.error && !q.data ? <ErrorState message={messageFor(q.error)} onRetry={q.refetch} />
          : q.loading && !q.data ? <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-72" />)}</div>
          : (q.data?.length ?? 0) === 0 ? <EmptyState icon={<SparkleIcon size={32} />} title="Services are coming soon" description="Check back shortly, or get in touch to ask what we can do for you." />
          : (
            <Reveal className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {q.data!.map((s) => (
                <Card key={s.id} as="article" interactive className="flex flex-col overflow-hidden">
                  {s.image && <ImageWithPlaceholder media={s.image} alt="" sizes="(min-width: 1024px) 33vw, 100vw" className="aspect-[3/2] w-full" />}
                  <div className="flex flex-1 flex-col gap-2 p-5"><h2 className="text-2xl"><Link to={`/services/${s.slug}`} className="text-text no-underline hover:text-primary hover:no-underline">{s.title}</Link></h2><p className="text-text-muted">{s.summary}</p><Link to={`/services/${s.slug}`} className="mt-auto pt-2 font-medium">Learn more<span className="sr-only"> about {s.title}</span></Link></div>
                </Card>
              ))}
            </Reveal>
          )}
      </div>
    </>
  );
}
