import { useState, type FormEvent } from 'react';
import { req } from '@gl/shared';
import { Button, FormField, Input, Modal, Select } from '@/components/ui';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { ApiHttpError, isCode, messageFor } from '@/lib/errors';
import { focusFirstInvalid, issuesToErrors } from '@/lib/form';
import type { AdminUser } from './guards';

const FIELDS = { name: { field: 'name', label: 'Name' }, email: { field: 'email', label: 'Email' }, role: { field: 'role', label: 'Role' } };

function Form({ onClose, onCreated }: { onClose: () => void; onCreated: (u: AdminUser) => void }) {
  const toast = useToast();
  const [v, setV] = useState({ name: '', email: '', role: 'staff' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const parsed = req.CreateStaffBody.safeParse({ name: v.name, email: v.email, role: v.role });
    if (!parsed.success) { setErrors(issuesToErrors(parsed.error.issues, FIELDS)); setTimeout(() => focusFirstInvalid(form), 0); return; }
    setErrors({}); setBusy(true);
    try {
      const u = await api.post<AdminUser>('/api/admin/users', parsed.data);
      toast.success(`Invite sent to ${u.email}`);
      onCreated(u);
    } catch (err) {
      if (isCode(err, 'EMAIL_TAKEN')) { setErrors({ email: messageFor(err) }); setTimeout(() => focusFirstInvalid(form), 0); }
      else if (err instanceof ApiHttpError && Object.keys(err.fieldErrors).length) { setErrors(err.fieldErrors); setTimeout(() => focusFirstInvalid(form), 0); }
      else toast.error(messageFor(err));
    } finally { setBusy(false); }
  };

  return (
    <form id="create-staff-form" onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
      <p className="text-sm text-text-muted">They get an email with a link to set their own password.</p>
      <FormField label="Name" error={errors.name} required>{(p) => <Input {...p} autoComplete="off" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />}</FormField>
      <FormField label="Email" error={errors.email} required>{(p) => <Input {...p} type="email" autoComplete="off" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} />}</FormField>
      <FormField label="Role" error={errors.role}>{(p) => <Select {...p} value={v.role} onChange={(e) => setV({ ...v, role: e.target.value })} options={[{ value: 'staff', label: 'Staff' }, { value: 'admin', label: 'Admin' }]} />}</FormField>
      <div className="flex justify-end gap-3 pt-2">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" loading={busy} loadingLabel="Sending invite">Send invite</Button>
      </div>
    </form>
  );
}

export function CreateStaffDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (u: AdminUser) => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Add staff member" size="sm">
      <Form onClose={onClose} onCreated={onCreated} />
    </Modal>
  );
}
