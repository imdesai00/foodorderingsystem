import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ComponentProps } from 'react';

/** The actual renderer. Imported only through ./Markdown so the markdown stack (about 90 kB) stays out of the first-load bundle. */
export default function MarkdownImpl({ gfm, children, components }: { gfm?: boolean; children: string; components?: ComponentProps<typeof ReactMarkdown>['components'] }) {
  return <ReactMarkdown remarkPlugins={gfm ? [remarkGfm] : undefined} components={components}>{children}</ReactMarkdown>;
}
