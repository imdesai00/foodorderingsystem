import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { isCode } from '@/lib/errors';
import type { PublicSettings } from '@/lib/types';

export type SettingsStatus = 'loading' | 'ready' | 'needs-setup' | 'error';
interface Value { settings: PublicSettings | null; status: SettingsStatus; reload(): Promise<void> }
const Ctx = createContext<Value | null>(null);

/** Public settings drive the header, footer, banner, hours, currency and the order kill switch. */
export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [status, setStatus] = useState<SettingsStatus>('loading');

  const reload = useCallback(async () => {
    try {
      setSettings(await api.get<PublicSettings>('/api/public/settings'));
      setStatus('ready');
    } catch (e) {
      // 404 only happens before the setup wizard has run
      setStatus(isCode(e, 'NOT_FOUND') ? 'needs-setup' : 'error');
    }
  }, []);
  useEffect(() => {
    let cancelled = false;
    api.get<PublicSettings>('/api/public/settings').then(
      (s) => { if (!cancelled) { setSettings(s); setStatus('ready'); } },
      (e: unknown) => { if (!cancelled) setStatus(isCode(e, 'NOT_FOUND') ? 'needs-setup' : 'error'); },
    );
    return () => { cancelled = true; };
  }, []);

  const value = useMemo(() => ({ settings, status, reload }), [settings, status, reload]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSettingsState(): Value {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSettings must be used inside SettingsProvider');
  return v;
}
/** For components rendered only after settings loaded. */
export function useSettings(): PublicSettings {
  const { settings } = useSettingsState();
  if (!settings) throw new Error('Settings are not loaded');
  return settings;
}
