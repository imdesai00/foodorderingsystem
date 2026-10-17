import type { ReactNode } from 'react';
import { Breadcrumbs, type Crumb } from '@/components/ui';
import { KitchenStatusLine } from '@/layout/Brand';

/**
 * The masthead every secondary page shares: a mono crumb line over an ink rule, the title set large in the display serif, and a
 * ledger double rule closing it. No tinted band: the page is paper, the rules do the separating.
 */
export function PageHeader({ title, subtitle, crumbs, children }: { title: string; subtitle?: string; crumbs?: Crumb[]; children?: ReactNode }) {
  return (
    <div className="container-page pt-8 lg:pt-12">
      <div className="flex min-h-touch items-center border-b-2 border-text pb-1 font-mono text-xs uppercase tracking-[0.1em]">{crumbs ? <Breadcrumbs items={crumbs} /> : <KitchenStatusLine className="min-h-touch text-text-muted" />}</div>
      <div className="space-y-4 pb-8 pt-6 lg:pb-12">
        <h1 className="text-balance text-6xl">{title}</h1>
        {subtitle && <p className="max-w-2xl text-xl text-text-muted">{subtitle}</p>}
        {children}
      </div>
      <div aria-hidden="true" className="rule-double" />
    </div>
  );
}
