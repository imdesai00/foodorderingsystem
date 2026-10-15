import type { ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { hasRole, type Role } from '@gl/shared';
import { EmptyState, ShieldIcon, Skeleton } from '@/components/ui';
import { useAuth } from '@/auth/AuthContext';

/**
 * Route guard. Signed out -> /login (and back afterwards). Signed in without the role -> a 403 page, never a silent redirect.
 * The API enforces roles regardless; this only decides what the UI offers.
 */
export function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <div className="p-8" aria-busy="true"><Skeleton className="h-10 w-1/3" /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  if (!hasRole(user.role, role)) return <Forbidden />;
  return <>{children}</>;
}

export function Forbidden() {
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-xl items-center px-4">
      <EmptyState icon={<ShieldIcon size={32} />} title="You do not have access to this page" description="This area is for staff. If you think that is a mistake, ask an administrator to change your role." action={<Link to="/" className="font-medium">Back to the storefront</Link>} />
    </main>
  );
}
