import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, resetCsrf } from '@/lib/api';
import { isCode } from '@/lib/errors';
import type { User } from '@/lib/types';

interface AuthValue {
  user: User | null;
  /** False until the first GET /api/auth/me has settled, so routes never flash the wrong state. */
  ready: boolean;
  login(email: string, password: string): Promise<User>;
  register(input: { name: string; email: string; password: string; phone?: string }): Promise<User>;
  logout(): Promise<void>;
  refreshUser(): Promise<User | null>;
}
const Ctx = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  const refreshUser = useCallback(async () => {
    try {
      const r = await api.get<{ user: User }>('/api/auth/me');
      setUser(r.user);
      return r.user;
    } catch (e) {
      if (!isCode(e, 'AUTH_REQUIRED')) { /* network/server error: treat as signed out but do not crash */ }
      setUser(null);
      return null;
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    api.get<{ user: User }>('/api/auth/me').then(
      (r) => { if (!cancelled) { setUser(r.user); setReady(true); } },
      () => { if (!cancelled) { setUser(null); setReady(true); } }, // signed out, or the server is unreachable: either way show the site
    );
    return () => { cancelled = true; };
  }, []);

  const value = useMemo<AuthValue>(() => ({
    user, ready, refreshUser,
    async login(email, password) {
      const r = await api.post<{ user: User }>('/api/auth/login', { email, password });
      setUser(r.user);
      return r.user;
    },
    async register(input) {
      const r = await api.post<{ user: User }>('/api/auth/register', input);
      setUser(r.user);
      return r.user;
    },
    async logout() {
      try { await api.post('/api/auth/logout'); } finally { setUser(null); resetCsrf(); }
    },
  }), [user, ready, refreshUser]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside AuthProvider');
  return v;
}
