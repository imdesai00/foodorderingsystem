import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router';
import { RequireRole } from './RequireRole';
import { AdminFallback, AdminLayout } from './AdminLayout';
import NotFound from '@/pages/NotFound';

const Dashboard = lazy(() => import('./screens/Dashboard'));
const Orders = lazy(() => import('./screens/Orders'));
const Menu = lazy(() => import('./screens/Menu'));
const Taxonomy = lazy(() => import('./screens/Taxonomy'));
const Media = lazy(() => import('./screens/Media'));
const Content = lazy(() => import('./screens/Content'));
const Catering = lazy(() => import('./screens/Catering'));
const Inbox = lazy(() => import('./screens/Inbox'));
const Customers = lazy(() => import('./screens/Customers'));
const CustomerDetail = lazy(() => import('./screens/CustomerDetail'));
const Users = lazy(() => import('./screens/Users'));
const Settings = lazy(() => import('./screens/Settings'));
const Audit = lazy(() => import('./screens/Audit'));

const admin = (el: React.ReactNode) => <RequireRole role="admin">{el}</RequireRole>;

/** The whole admin panel. Loaded lazily from App.tsx so none of it ships in the storefront bundle. */
export default function AdminApp() {
  return (
    <Suspense fallback={<AdminFallback />}>
        <Routes>
          <Route element={<AdminLayout />}>
            <Route index element={<Dashboard />} />
            <Route path="orders" element={<Orders />} />
            <Route path="menu" element={admin(<Menu />)} />
            <Route path="taxonomy" element={admin(<Taxonomy />)} />
            <Route path="media" element={admin(<Media />)} />
            <Route path="content" element={admin(<Content />)} />
            <Route path="catering" element={<Catering />} />
            <Route path="inbox" element={<Inbox />} />
            <Route path="customers" element={<Customers />} />
            <Route path="customers/:key" element={<CustomerDetail />} />
            <Route path="users" element={admin(<Users />)} />
            <Route path="settings" element={admin(<Settings />)} />
            <Route path="audit" element={admin(<Audit />)} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
    </Suspense>
  );
}
