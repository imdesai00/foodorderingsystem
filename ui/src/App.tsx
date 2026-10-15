import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AuthProvider } from '@/auth/AuthContext';
import { useAuth } from '@/auth/AuthContext';
import { RequireAuth } from '@/auth/RequireAuth';
import { isStaff } from '@/lib/roles';
import { RequireRole } from '@/admin/RequireRole';
import { CartProvider } from '@/cart/CartContext';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { RouteEffects } from '@/components/RouteEffects';
import { ErrorState, Skeleton, Toaster } from '@/components/ui';
import { SettingsProvider, useSettingsState } from '@/context/SettingsContext';
import { ThemeProvider } from '@/context/ThemeContext';
import { ToastProvider } from '@/context/ToastContext';
import { StorefrontLayout } from '@/layout/StorefrontLayout';

const Home = lazy(() => import('@/pages/Home'));
const Menu = lazy(() => import('@/pages/Menu'));
const Services = lazy(() => import('@/pages/Services'));
const ServiceDetail = lazy(() => import('@/pages/ServiceDetail'));
const Catering = lazy(() => import('@/pages/Catering'));
const Contact = lazy(() => import('@/pages/Contact'));
const Checkout = lazy(() => import('@/pages/Checkout'));
const Confirmation = lazy(() => import('@/pages/Confirmation'));
const Track = lazy(() => import('@/pages/Track'));
const Orders = lazy(() => import('@/pages/Orders'));
const OrderDetail = lazy(() => import('@/pages/OrderDetail'));
const Profile = lazy(() => import('@/pages/Profile'));
const Login = lazy(() => import('@/pages/auth/Login'));
const Register = lazy(() => import('@/pages/auth/Register'));
const ForgotPassword = lazy(() => import('@/pages/auth/ForgotPassword'));
const ResetPassword = lazy(() => import('@/pages/auth/ResetPassword'));
const VerifyEmail = lazy(() => import('@/pages/auth/VerifyEmail'));
const AdminApp = lazy(() => import('@/admin/AdminApp'));
const Setup = lazy(() => import('@/pages/Setup'));
const NotFound = lazy(() => import('@/pages/NotFound'));
const Styleguide = import.meta.env.DEV ? lazy(() => import('@/pages/Styleguide')) : null;

const PageFallback = () => <div className="container-page space-y-4 py-16" aria-busy="true"><Skeleton className="h-10 w-1/3" /><Skeleton className="h-64 w-full" /></div>;
const Lazy = ({ children }: { children: ReactNode }) => <Suspense fallback={<PageFallback />}>{children}</Suspense>;

/** Decides what the whole app can show before settings exist (first run), or fail to load. */
function Gate() {
  const { status, reload } = useSettingsState();
  const { user } = useAuth();
  if (status === 'loading') return <div className="container-page py-24"><PageFallback /></div>;
  if (status === 'error') return <div className="container-page flex min-h-dvh items-center justify-center py-16"><ErrorState title="We could not load the site" message="Check your connection and try again." onRetry={() => void reload()} /></div>;
  if (status === 'needs-setup') {
    return <Lazy><Routes><Route path="/setup" element={<Setup />} /><Route path="*" element={<Navigate to="/setup" replace />} /></Routes></Lazy>;
  }
  return (
    <Lazy>
      <Routes>
        <Route path="/setup" element={<Navigate to={isStaff(user?.role) ? '/admin' : '/'} replace />} />
        {Styleguide && <Route path="/styleguide" element={<Styleguide />} />}
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/admin/*" element={<RequireRole role="staff"><AdminApp /></RequireRole>} />
        <Route element={<StorefrontLayout />}>
          <Route index element={<Home />} />
          <Route path="menu" element={<Menu />} />
          <Route path="services" element={<Services />} />
          <Route path="services/:slug" element={<ServiceDetail />} />
          <Route path="catering" element={<Catering />} />
          <Route path="contact" element={<Contact />} />
          <Route path="order" element={<Checkout />} />
          <Route path="order/confirmation/:orderNumber" element={<Confirmation />} />
          <Route path="track/:orderNumber" element={<Track />} />
          <Route path="orders" element={<RequireAuth><Orders /></RequireAuth>} />
          <Route path="orders/:id" element={<RequireAuth><OrderDetail /></RequireAuth>} />
          <Route path="profile" element={<RequireAuth><Profile /></RequireAuth>} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </Lazy>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <ToastProvider>
          <SettingsProvider>
            <AuthProvider>
              <CartProvider>
                <BrowserRouter>
                  <RouteEffects />
                  <Gate />
                  <Toaster />
                </BrowserRouter>
              </CartProvider>
            </AuthProvider>
          </SettingsProvider>
        </ToastProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
