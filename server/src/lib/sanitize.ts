import sanitizeHtml from 'sanitize-html';
import { LIMITS } from '@gl/shared';

/** Plain text: all tags removed, entities decoded, trimmed, capped. */
export function sanitizeText(input: unknown, max: number = LIMITS.freeText): string {
  if (typeof input !== 'string') return '';
  const stripped = sanitizeHtml(input, { allowedTags: [], allowedAttributes: {}, disallowedTagsMode: 'discard' });
  const decoded = stripped.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  return decoded.trim().slice(0, max);
}

/** Markdown: raw HTML is removed (Markdown syntax is kept); the renderer must also not enable raw HTML. */
export function sanitizeMarkdown(input: unknown, max: number = LIMITS.markdown): string {
  if (typeof input !== 'string') return '';
  return sanitizeHtml(input, { allowedTags: [], allowedAttributes: {}, disallowedTagsMode: 'discard' })
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim()
    .slice(0, max);
}

export const text = (max: number = LIMITS.freeText) => (v: unknown) => sanitizeText(v, max);
export const markdown = (max: number = LIMITS.markdown) => (v: unknown) => sanitizeMarkdown(v, max);
