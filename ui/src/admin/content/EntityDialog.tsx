import type { FormEvent, ReactNode } from 'react';
import { Button, Drawer, Modal } from '@/components/ui';

/** Create/edit dialog with a real <form> and Cancel / Save footer. */
export function EntityDialog({ variant, title, formId, saving, onClose, onSubmit, submitLabel, children, formError }: {
  variant: 'drawer' | 'modal'; title: string; formId: string; saving: boolean; onClose: () => void; onSubmit: () => void; submitLabel: string; children: ReactNode; formError?: string;
}) {
  const footer = (
    <div className="flex justify-end gap-3">
      <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
      <Button type="submit" form={formId} loading={saving} loadingLabel="Saving">{submitLabel}</Button>
    </div>
  );
  const body = (
    <form id={formId} noValidate className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); onSubmit(); }}>
      {children}
      {formError && <p role="alert" className="text-sm font-medium text-error">{formError}</p>}
    </form>
  );
  return variant === 'drawer'
    ? <Drawer open title={title} onClose={onClose} footer={footer} closeOnBackdrop={false}>{body}</Drawer>
    : <Modal open title={title} onClose={onClose} footer={footer} size="lg" closeOnBackdrop={false}>{body}</Modal>;
}
