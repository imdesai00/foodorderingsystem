import { Button } from '@/components/ui';

/** Sticky bar that appears only while a form has unsaved changes. */
export function SaveBar({ dirty, saving, onSave, onDiscard, message, errorCount = 0 }: {
  dirty: boolean; saving: boolean; onSave: () => void; onDiscard: () => void; message?: string; errorCount?: number;
}) {
  if (!dirty) return null;
  return (
    <div role="region" aria-label="Unsaved changes" className="sticky bottom-0 z-20 -mx-4 border-t border-border bg-surface-raised px-4 py-3 shadow-3 sm:mx-0 sm:rounded-lg sm:border">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-sm font-medium text-text">
          {errorCount > 0 ? <span className="text-error">{errorCount === 1 ? '1 field needs attention.' : `${errorCount} fields need attention.`}</span> : (message ?? 'You have unsaved changes.')}
        </p>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onDiscard} disabled={saving}>Discard</Button>
          <Button onClick={onSave} loading={saving} loadingLabel="Saving">Save</Button>
        </div>
      </div>
    </div>
  );
}
