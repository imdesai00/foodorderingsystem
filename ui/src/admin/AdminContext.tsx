import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import type { Dto } from '@/lib/types';
import { usePolling } from './hooks';

export type NotificationSummary = Dto<'NotificationSummaryDto'>;

interface AdminValue {
  summary: NotificationSummary | null;
  /** Orders created after this instant have not been looked at yet; lists highlight them. */
  unseenSince: string | null;
  refreshSummary(): Promise<void>;
  markSeen(): Promise<void>;
  soundOn: boolean;
  setSoundOn(on: boolean): void;
}
const Ctx = createContext<AdminValue | null>(null);
const SOUND_KEY = 'gl.admin.sound';

function beep() {
  try {
    const ac = new AudioContext();
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = 'sine'; osc.frequency.value = 880; gain.gain.value = 0.08;
    osc.connect(gain); gain.connect(ac.destination);
    osc.start(); osc.stop(ac.currentTime + 0.18);
    osc.onended = () => { void ac.close(); };
  } catch { /* autoplay policy or no audio device: the toast is enough */ }
}

/** Polls the notification counts every 30 s while visible, and announces new orders with a toast (and optionally a sound). */
export function AdminProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const [summary, setSummary] = useState<NotificationSummary | null>(null);
  const [soundOn, setSoundState] = useState(() => { try { return localStorage.getItem(SOUND_KEY) === '1'; } catch { return false; } });
  const lastNew = useRef<number | null>(null);
  const soundRef = useRef(soundOn);
  useEffect(() => { soundRef.current = soundOn; });

  const refreshSummary = useCallback(async () => {
    try {
      const next = await api.get<NotificationSummary>('/api/admin/notifications/summary');
      const prev = lastNew.current;
      lastNew.current = next.newOrders;
      if (prev !== null && next.newOrders > prev) {
        const n = next.newOrders - prev;
        toast.info(n === 1 ? 'New order received' : `${n} new orders received`);
        if (soundRef.current) beep();
      }
      setSummary(next);
    } catch { /* a missed poll is retried in 30 s; the shell stays usable */ }
  }, [toast]);

  useEffect(() => {
    let cancelled = false;
    api.get<NotificationSummary>('/api/admin/notifications/summary').then((s) => { if (!cancelled) { lastNew.current = s.newOrders; setSummary(s); } }, () => undefined);
    return () => { cancelled = true; };
  }, []);
  usePolling(() => { void refreshSummary(); });

  const markSeen = useCallback(async () => {
    await api.post('/api/admin/notifications/seen');
    lastNew.current = 0;
    const s = await api.get<NotificationSummary>('/api/admin/notifications/summary');
    setSummary(s);
  }, []);

  const value = useMemo<AdminValue>(() => ({
    summary, unseenSince: summary?.since ?? null, refreshSummary, markSeen, soundOn,
    setSoundOn: (on) => { setSoundState(on); try { localStorage.setItem(SOUND_KEY, on ? '1' : '0'); } catch { /* private mode */ } },
  }), [summary, refreshSummary, markSeen, soundOn]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAdmin(): AdminValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAdmin must be used inside <AdminProvider>');
  return v;
}
