import { useEffect, useRef, useState } from 'react';
import { Outlet } from 'react-router';
import { Assistant } from '@/assistant/Assistant';
import { CartDrawer } from '@/cart/CartDrawer';
import { OfflineBanner } from '@/components/OfflineBanner';
import { api } from '@/lib/api';
import type { ServiceSummary } from '@/lib/types';
import { useQuery } from '@/hooks/useQuery';
import { AnnouncementBanner } from './AnnouncementBanner';
import { Footer } from './Footer';
import { Header } from './Header';
import { usePageMeta } from '@/hooks/usePageMeta';

/**
 * While a page is still loading, its content is shorter than the screen and the footer would sit in view, then get shoved off
 * the bottom as sections arrive: a large layout shift. The footer therefore stays invisible (still occupying its space, so nothing
 * moves when it appears) until the page is at least a screen tall, or has settled for a moment (genuinely short pages).
 */
function useFooterReady(main: React.RefObject<HTMLElement | null>): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const el = main.current;
    if (!el) return;
    const check = () => { if (el.offsetHeight + el.getBoundingClientRect().top >= window.innerHeight) setReady(true); };
    const ro = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(check);
    ro?.observe(el);
    check();
    const t = setTimeout(() => setReady(true), 2500);
    return () => { ro?.disconnect(); clearTimeout(t); };
  }, [main]);
  return ready;
}

export function StorefrontLayout() {
  const main = useRef<HTMLElement>(null);
  const footerReady = useFooterReady(main);
  usePageMeta({}, true);
  // The Services link only appears when there is at least one published service.
  const services = useQuery((signal) => api.get<ServiceSummary[]>('/api/public/services', { signal }), []);
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only-focusable fixed left-4 top-4 z-[70] rounded-full bg-primary px-5 py-3 font-medium text-primary-foreground">Skip to main content</a>
      <OfflineBanner />
      <AnnouncementBanner />
      <Header showServices={(services.data?.length ?? 0) > 0} />
      <main ref={main} id="main" tabIndex={-1} className="flex-1 outline-none"><Outlet /></main>
      <div className={footerReady ? 'mt-auto' : 'invisible mt-auto'}><Footer /></div>
      <CartDrawer />
      <Assistant />
    </div>
  );
}
