import ReactMarkdown from 'react-markdown';
import { FormField, Tabs, Textarea } from '@/components/ui';

/** Markdown textarea with a Write / Preview switch (raw HTML is not rendered, matching the storefront). */
export function MarkdownField({ label, value, onChange, error, maxLength, rows = 8, hint }: { label: string; value: string; onChange: (v: string) => void; error?: string; maxLength?: number; rows?: number; hint?: string }) {
  return (
    <FormField label={label} error={error} hint={hint ?? 'Markdown is supported: **bold**, lists, links.'}>
      {({ required: _r, ...p }) => (
        <Tabs label={`${label} editor`} tabs={[
          { id: 'write', label: 'Write', content: <Textarea {...p} rows={rows} value={value} maxLength={maxLength} onChange={(e) => onChange(e.target.value)} /> },
          { id: 'preview', label: 'Preview', content: <div className="prose max-w-none rounded border border-border bg-surface p-4 text-text prose-a:text-primary" aria-label={`${label} preview`}>{value.trim() ? <ReactMarkdown>{value}</ReactMarkdown> : <p className="text-text-muted">Nothing to preview yet.</p>}</div> },
        ]} />
      )}
    </FormField>
  );
}
