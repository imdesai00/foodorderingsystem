import { useState, type FormEvent } from 'react';
import type { OrderStatus } from '@gl/shared';
import { Badge, Button, FormField, Modal, Textarea, type BadgeTone } from '@/components/ui';
import { STATUS_TITLE } from './logic';

const TONE: Record<OrderStatus, BadgeTone> = { pending: 'warning', confirmed: 'info', ready: 'success', completed: 'success', cancelled: 'error' };

export function StatusPill({ status }: { status: OrderStatus }) {
  return <Badge tone={TONE[status]}>{STATUS_TITLE[status]}</Badge>;
}

interface CancelDialogProps {
  /** Short description of what is being cancelled, e.g. "Order GL-1042" or "3 orders". */
  subject: string;
  onClose: () => void;
  /** Resolves when done (the dialog then closes); throws to keep the dialog open with the message shown. */
  onConfirm: (reason: string) => Promise<void>;
}

/** Cancel with a required reason. Mount it only while open so its state starts fresh each time. */
export function CancelDialog({ subject, onClose, onConfirm }: CancelDialogProps) {
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const trimmed = reason.trim();
  const invalid = touched && trimmed.length === 0;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!trimmed) return;
    setBusy(true);
    setError('');
    try { await onConfirm(trimmed); } catch (err) { setError(err instanceof Error ? err.message : 'Could not cancel.'); setBusy(false); }
  };

  return (
    <Modal open onClose={busy ? () => undefined : onClose} title={`Cancel ${subject}`} size="sm" description="The customer is told the order was cancelled. This cannot be undone."
      footer={<div className="flex justify-end gap-3"><Button variant="secondary" onClick={onClose} disabled={busy}>Keep order</Button><Button variant="danger" type="submit" form="cancel-order-form" loading={busy}>Confirm cancellation</Button></div>}>
      <form id="cancel-order-form" onSubmit={(e) => { void submit(e); }} noValidate className="space-y-3">
        <FormField label="Reason for cancelling" required error={invalid ? 'Enter a reason.' : undefined} hint="Shown to the customer and kept in the order history.">
          {(p) => <Textarea {...p} data-autofocus value={reason} maxLength={500} rows={3} onChange={(e) => setReason(e.target.value)} onBlur={() => setTouched(true)} />}
        </FormField>
        {error && <p role="alert" className="text-sm font-medium text-error">{error}</p>}
      </form>
    </Modal>
  );
}
