import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { RequireRole } from './RequireRole';

const auth = vi.hoisted(() => ({ value: { user: null as null | { role: string; name: string }, ready: true } }));
vi.mock('@/auth/AuthContext', () => ({ useAuth: () => auth.value }));

function LoginProbe() {
  const loc = useLocation();
  return <p>login page, from={(loc.state as { from?: string } | null)?.from}</p>;
}
function renderAt(role: 'staff' | 'admin', ui: ReactNode = <p>secret</p>) {
  return render(
    <MemoryRouter initialEntries={['/admin/users?page=2']}>
      <Routes>
        <Route path="/login" element={<LoginProbe />} />
        <Route path="/admin/*" element={<RequireRole role={role}>{ui}</RequireRole>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('RequireRole', () => {
  it('shows a loading state until the session check settles', () => {
    auth.value = { user: null, ready: false };
    renderAt('staff');
    expect(screen.queryByText('secret')).toBeNull();
    expect(screen.queryByText(/login page/)).toBeNull();
  });
  it('sends signed-out visitors to /login and remembers where they were going', () => {
    auth.value = { user: null, ready: true };
    renderAt('staff');
    expect(screen.getByText('login page, from=/admin/users?page=2')).toBeInTheDocument();
  });
  it('shows a 403 page to customers, not a redirect', () => {
    auth.value = { user: { role: 'customer', name: 'C' }, ready: true };
    renderAt('staff');
    expect(screen.getByText('You do not have access to this page')).toBeInTheDocument();
    expect(screen.queryByText('secret')).toBeNull();
  });
  it('lets staff in to staff routes but not to admin routes', () => {
    auth.value = { user: { role: 'staff', name: 'S' }, ready: true };
    const { unmount } = renderAt('staff');
    expect(screen.getByText('secret')).toBeInTheDocument();
    unmount();
    renderAt('admin');
    expect(screen.queryByText('secret')).toBeNull();
    expect(screen.getByText('You do not have access to this page')).toBeInTheDocument();
  });
  it('lets admins into everything', () => {
    auth.value = { user: { role: 'admin', name: 'A' }, ready: true };
    renderAt('admin');
    expect(screen.getByText('secret')).toBeInTheDocument();
  });
});
