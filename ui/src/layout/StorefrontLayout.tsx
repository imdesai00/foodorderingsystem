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

export function StorefrontLayout() {
  usePageMeta();
  // The Services link only appears when there is at least one published service.
  const services = useQuery((signal) => api.get<ServiceSummary[]>('/api/public/services', { signal }), []);
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only-focusable fixed left-4 top-4 z-[70] rounded-full bg-primary px-5 py-3 font-medium text-primary-foreground">Skip to main content</a>
      <OfflineBanner />
      <AnnouncementBanner />
      <Header showServices={(services.data?.length ?? 0) > 0} />
      <main id="main" tabIndex={-1} className="flex-1 outline-none"><Outlet /></main>
      <Footer />
      <CartDrawer />
      <Assistant />
    </div>
  );
}
