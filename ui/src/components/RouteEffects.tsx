import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigationType } from 'react-router';

const KEY = 'gl.scroll';
const read = (): Record<string, number> => { try { return JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as Record<string, number>; } catch { return {}; } };
const write = (v: Record<string, number>) => { try { sessionStorage.setItem(KEY, JSON.stringify(v)); } catch { /* storage blocked */ } };

/**
 * On navigation: restore the saved scroll position for back/forward, jump to top otherwise (or to a #hash), move focus to
 * <main> so keyboard and screen-reader users start at the new content, and announce the new page title politely.
 */
export function RouteEffects() {
  const location = useLocation();
  const type = useNavigationType();
  const positions = useRef<Record<string, number>>(read());
  const first = useRef(true);
  const prevKey = useRef(location.key);
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; }, []);
  useEffect(() => {
    const save = () => { positions.current[prevKey.current] = window.scrollY; write(positions.current); };
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  }, []);

  useEffect(() => {
    positions.current[prevKey.current] = window.scrollY;
    prevKey.current = location.key;
    if (first.current) { first.current = false; return; }
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
    else if (type === 'POP') window.scrollTo(0, positions.current[location.key] ?? 0);
    else window.scrollTo(0, 0);
    const main = document.getElementById('main');
    if (main && !location.hash) main.focus({ preventScroll: true });
    // let the page set its own <title> before announcing it
    const t = setTimeout(() => setAnnouncement(document.title), 150);
    return () => clearTimeout(t);
  }, [location, type]);

  return <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">{announcement}</div>;
}
