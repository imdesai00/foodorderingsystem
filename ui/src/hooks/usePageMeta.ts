import { useEffect } from 'react';
import { useSettingsState } from '@/context/SettingsContext';
import { assetUrl } from '@/lib/api';

interface Meta { title?: string; description?: string; image?: string | null; noindex?: boolean }

function setMeta(attr: 'name' | 'property', key: string, content: string | undefined) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!content) { el?.remove(); return; }
  if (!el) { el = document.createElement('meta'); el.setAttribute(attr, key); document.head.appendChild(el); }
  el.setAttribute('content', content);
}

function setLink(rel: string, href: string | undefined) {
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!href) { el?.remove(); return; }
  if (!el) { el = document.createElement('link'); el.setAttribute('rel', rel); document.head.appendChild(el); }
  el.setAttribute('href', href);
}

interface Entry { id: number; meta: Meta; fallback: boolean; settings: ReturnType<typeof useSettingsState>['settings'] }
const entries: Entry[] = [];
let nextId = 1;

function apply(): void {
  // The active page's own call wins over the layout's fallback, whatever order React runs their effects in.
  const e = [...entries].reverse().find((x) => !x.fallback) ?? entries[entries.length - 1];
  if (!e) return;
  const { title, description, image, noindex } = e.meta;
  const settings = e.settings;
  const name = settings?.businessName ?? '';
  const defaultTitle = settings?.seo.defaultTitle || name;
  const fullTitle = title ? (name ? `${title} · ${name}` : title) : defaultTitle || 'Loading…';
  const desc = description || settings?.seo.defaultDescription || '';
  const img = image ?? (settings?.seo.ogImage ? settings.seo.ogImage.url : null);
  document.title = fullTitle;
  setMeta('name', 'description', desc);
  setMeta('property', 'og:title', fullTitle);
  setMeta('property', 'og:description', desc);
  setMeta('property', 'og:type', 'website');
  setMeta('property', 'og:site_name', name);
  setMeta('property', 'og:image', img ? assetUrl(img) : undefined);
  setMeta('name', 'twitter:card', img ? 'summary_large_image' : 'summary');
  setMeta('name', 'robots', noindex ? 'noindex, nofollow' : undefined);
  // Indexable pages name their own address (query string dropped, so filters and ?dish= do not create duplicate URLs); private pages have none.
  const canonical = noindex ? undefined : `${window.location.origin}${window.location.pathname}`;
  setLink('canonical', canonical);
  setMeta('property', 'og:url', canonical);
}

/**
 * Per-route title + description + Open Graph + robots + canonical, falling back to the SEO defaults from settings.
 * `fallback` marks the layout's own call: it only applies when the page below it makes none (a page's call always wins).
 */
export function usePageMeta({ title, description, image, noindex }: Meta = {}, fallback = false): void {
  const { settings } = useSettingsState();
  useEffect(() => {
    const entry: Entry = { id: nextId++, meta: { title, description, image, noindex }, fallback, settings };
    entries.push(entry);
    apply();
    return () => { entries.splice(entries.indexOf(entry), 1); apply(); };
  }, [settings, title, description, image, noindex, fallback]);
}
