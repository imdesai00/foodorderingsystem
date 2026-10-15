import { Link } from 'react-router';
import { usePageMeta } from '@/hooks/usePageMeta';

export default function NotFound() {
  usePageMeta({ title: 'Page not found', noindex: true });
  return (
    <div className="container-page flex min-h-[55vh] flex-col items-center justify-center gap-4 py-16 text-center">
      <p className="font-display text-7xl font-semibold text-primary" aria-hidden="true">404</p>
      <h1 className="text-3xl">We could not find that page</h1>
      <p className="max-w-prose text-text-muted">The link may be old or mistyped. Let us get you back to something tasty.</p>
      <div className="flex flex-wrap justify-center gap-3">
        <Link to="/" className="inline-flex min-h-touch items-center rounded-full bg-primary px-6 font-medium text-primary-foreground no-underline hover:bg-primary-hover hover:no-underline">Go home</Link>
        <Link to="/menu" className="inline-flex min-h-touch items-center rounded-full border border-border-strong px-6 font-medium text-text no-underline hover:bg-surface hover:no-underline">See the menu</Link>
      </div>
    </div>
  );
}
