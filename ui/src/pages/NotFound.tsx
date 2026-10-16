import { Link } from 'react-router';
import { buttonClasses } from '@/components/ui';
import { usePageMeta } from '@/hooks/usePageMeta';
import { cx } from '@/lib/format';

/** A voided ticket: the 404 set huge in mono with a VOID stamp across it. */
export default function NotFound() {
  usePageMeta({ title: 'Page not found', noindex: true });
  return (
    <div className="container-page flex min-h-[60vh] flex-col items-center justify-center py-16 text-center">
      <div className="ticket-lift w-full max-w-md">
        <div className="ticket ticket-edge-y scheme-paper px-8">
          <p className="label-mono text-text-muted">Ticket not found</p>
          <div aria-hidden="true" className="relative mt-2">
            <p className="font-mono text-[7rem] font-bold leading-none tracking-tight">404</p>
            <span className="absolute inset-0 flex items-center justify-center"><span className="stamp bg-surface-raised/85 text-2xl text-primary-ink [--stamp-tilt:-14deg] motion-safe:animate-stamp-in">Void</span></span>
          </div>
          <hr className="perforation my-6" />
          <h1 className="text-4xl">We could not find that page</h1>
          <p className="mt-3 text-text-muted">The link may be old or mistyped. Let us get you back to something tasty.</p>
        </div>
      </div>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link to="/" className={cx(buttonClasses('primary'), 'no-underline hover:no-underline')}>Go home</Link>
        <Link to="/menu" className={cx(buttonClasses('secondary'), 'no-underline hover:no-underline')}>See the menu</Link>
      </div>
    </div>
  );
}
