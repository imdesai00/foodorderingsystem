import { Link } from 'react-router';
import { PageHeader } from '@/components/PageHeader';
import { buttonClasses, EmptyState, ErrorState, ImageWithPlaceholder, Skeleton, SparkleIcon } from '@/components/ui';
import { usePageMeta } from '@/hooks/usePageMeta';
import { useQuery } from '@/hooks/useQuery';
import { Reveal } from '@/motion/Reveal';
import { api } from '@/lib/api';
import { messageFor } from '@/lib/errors';
import { cx } from '@/lib/format';
import type { ServiceSummary } from '@/lib/types';

export default function Services() {
  usePageMeta({ title: 'Services' });
  const q = useQuery((signal) => api.get<ServiceSummary[]>('/api/public/services', { signal }), []);
  return (
    <>
      <PageHeader title="Services" subtitle="More ways to enjoy our food." />
      <div className="container-page py-12">
        {q.error && !q.data ? <ErrorState message={messageFor(q.error)} onRetry={q.refetch} />
          : q.loading && !q.data ? <div className="space-y-6">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-56" />)}</div>
          : (q.data?.length ?? 0) === 0 ? <EmptyState icon={<SparkleIcon size={32} />} title="Services are coming soon" description="Check back shortly, or get in touch to ask what we can do for you." />
          : (
            // An index, not a card grid: numbered rows set large, the photo pinned on alternating sides
            <Reveal as="ol">
              {q.data!.map((s, i) => (
                <li key={s.id} className="grid items-center gap-8 border-b border-text/25 py-10 md:grid-cols-12 lg:py-14">
                  <div className={cx('md:col-span-7', i % 2 === 1 && 'md:order-2 md:col-start-6')}>
                    <p aria-hidden="true" className="label-mono mb-3 text-text-muted">No. {String(i + 1).padStart(2, '0')}</p>
                    <h2 className="text-6xl"><Link to={`/services/${s.slug}`} className="text-text no-underline hover:underline">{s.title}</Link></h2>
                    <p className="mt-4 max-w-xl text-lg text-text-muted">{s.summary}</p>
                    <Link to={`/services/${s.slug}`} className={cx(buttonClasses('secondary'), 'mt-6 no-underline hover:no-underline')}>Learn more<span className="sr-only"> about {s.title}</span></Link>
                  </div>
                  {s.image && <div className={cx('md:col-span-5', i % 2 ? 'md:order-1 md:col-start-1' : '')}><ImageWithPlaceholder media={s.image} alt="" sizes="(min-width: 768px) 40vw, 100vw" className={cx('pinned aspect-[4/3] w-full', i % 2 ? '[--tilt:-2deg]' : '[--tilt:2deg]')} /></div>}
                </li>
              ))}
            </Reveal>
          )}
      </div>
    </>
  );
}
