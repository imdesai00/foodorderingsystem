import type { ReactNode } from 'react';
import { Breadcrumbs, type Crumb } from '@/components/ui';

export function PageHeader({ title, subtitle, crumbs, children }: { title: string; subtitle?: string; crumbs?: Crumb[]; children?: ReactNode }) {
  return (
    <div className="border-b border-border bg-surface">
      <div className="container-page space-y-3 py-10">
        {crumbs && <Breadcrumbs items={crumbs} />}
        <h1>{title}</h1>
        {subtitle && <p className="max-w-prose text-lg text-text-muted">{subtitle}</p>}
        {children}
      </div>
    </div>
  );
}
