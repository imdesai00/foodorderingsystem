import { lazy, Suspense, type ComponentProps } from 'react';
import type ReactMarkdown from 'react-markdown';

const Impl = lazy(() => import('./MarkdownImpl'));

/** Renders markdown, loading the parser on demand. Until it arrives the plain text is shown, so content never blinks out. */
export function Markdown({ children, gfm, components }: { children: string; gfm?: boolean; components?: ComponentProps<typeof ReactMarkdown>['components'] }) {
  return (
    <Suspense fallback={<p className="whitespace-pre-line">{children}</p>}>
      <Impl gfm={gfm} components={components}>{children}</Impl>
    </Suspense>
  );
}
