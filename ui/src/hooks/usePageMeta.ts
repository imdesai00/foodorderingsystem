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

/** Per-route title + description + Open Graph, falling back to the SEO defaults from settings. */
export function usePageMeta({ title, description, image, noindex }: Meta = {}): void {
  const { settings } = useSettingsState();
  useEffect(() => {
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
  }, [settings, title, description, image, noindex]);
}
