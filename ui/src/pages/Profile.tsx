import { useState, type FormEvent } from 'react';
import { req } from '@gl/shared';
import { useAuth } from '@/auth/AuthContext';
import { PageHeader } from '@/components/PageHeader';
import { Badge, Button, Card, ConfirmDialog, FormField, Input, Modal, Textarea } from '@/components/ui';
import { useToast } from '@/context/ToastContext';
import { usePageMeta } from '@/hooks/usePageMeta';
import { api } from '@/lib/api';
import { ApiHttpError, messageFor } from '@/lib/errors';
import { focusFirstInvalid, issuesToErrors } from '@/lib/form';
import type { Address, User } from '@/lib/types';
import { PasswordField } from './auth/AuthShell';

function DetailsForm({ user }: { user: User }) {
  const { refreshUser } = useAuth();
  const toast = useToast();
  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(user.phone ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const parsed = req.ProfileBody.safeParse({ name: name.trim(), phone: phone.trim() });
    if (!parsed.success) { setErrors(issuesToErrors(parsed.error.issues, { name: { field: 'name', label: 'Name' }, phone: { field: 'phone', label: 'Phone' } })); setTimeout(() => focusFirstInvalid(e.currentTarget), 0); return; }
    setErrors({}); setBusy(true);
    try { await api.patch('/api/auth/profile', parsed.data); await refreshUser(); toast.success('Profile saved'); }
    catch (err) { toast.error(messageFor(err)); if (err instanceof ApiHttpError) setErrors(err.fieldErrors); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="space-y-4" aria-label="Your details">
      <FormField label="Name" required error={errors.name}>{(p) => <Input {...p} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />}</FormField>
      <FormField label="Phone" error={errors.phone}>{(p) => <Input {...p} type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />}</FormField>
      <FormField label="Email" hint="To change your email, please contact us.">{(p) => <Input {...p} value={user.email} readOnly />}</FormField>
      <Button type="submit" loading={busy} loadingLabel="Saving">Save changes</Button>
    </form>
  );
}

function AddressModal({ address, onClose, onSaved }: { address: Address | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [v, setV] = useState({ label: address?.label ?? '', line1: address?.line1 ?? '', line2: address?.line2 ?? '', city: address?.city ?? '', postalCode: address?.postalCode ?? '', notes: address?.notes ?? '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const body = { label: v.label.trim(), line1: v.line1.trim(), ...(v.line2.trim() ? { line2: v.line2.trim() } : {}), city: v.city.trim(), postalCode: v.postalCode.trim(), ...(v.notes.trim() ? { notes: v.notes.trim() } : {}) };
    const parsed = req.AddressBody.safeParse(body);
    if (!parsed.success) { setErrors(issuesToErrors(parsed.error.issues, { label: { field: 'label', label: 'Label' }, line1: { field: 'line1', label: 'Street address' }, city: { field: 'city', label: 'City' }, postalCode: { field: 'postalCode', label: 'Postal code' } })); setTimeout(() => focusFirstInvalid(e.currentTarget), 0); return; }
    setBusy(true);
    try { if (address) await api.patch(`/api/auth/me/addresses/${address.id}`, parsed.data); else await api.post('/api/auth/me/addresses', parsed.data); toast.success('Address saved'); onSaved(); }
    catch (err) { toast.error(messageFor(err)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={address ? 'Edit address' : 'Add an address'}
      footer={<div className="flex justify-end gap-3"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="address-form" loading={busy} loadingLabel="Saving">Save address</Button></div>}>
      <form id="address-form" onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
        <FormField label="Label" required hint="Home, Work…" error={errors.label}>{(p) => <Input {...p} value={v.label} onChange={set('label')} />}</FormField>
        <FormField label="Street address" required error={errors.line1}>{(p) => <Input {...p} autoComplete="address-line1" value={v.line1} onChange={set('line1')} />}</FormField>
        <FormField label="Apartment, suite, etc.">{(p) => <Input {...p} autoComplete="address-line2" value={v.line2} onChange={set('line2')} />}</FormField>
        <div className="grid gap-4 sm:grid-cols-2"><FormField label="City" required error={errors.city}>{(p) => <Input {...p} autoComplete="address-level2" value={v.city} onChange={set('city')} />}</FormField><FormField label="Postal code" required error={errors.postalCode}>{(p) => <Input {...p} autoComplete="postal-code" value={v.postalCode} onChange={set('postalCode')} />}</FormField></div>
        <FormField label="Delivery notes">{(p) => <Textarea {...p} rows={2} value={v.notes} onChange={set('notes')} />}</FormField>
      </form>
    </Modal>
  );
}

function Addresses({ user }: { user: User }) {
  const { refreshUser } = useAuth();
  const toast = useToast();
  const [editing, setEditing] = useState<Address | 'new' | null>(null);
  const [removing, setRemoving] = useState<Address | null>(null);
  const [busy, setBusy] = useState(false);
  const remove = async () => { if (!removing) return; setBusy(true); try { await api.delete(`/api/auth/me/addresses/${removing.id}`); await refreshUser(); toast.success('Address removed'); } catch (e) { toast.error(messageFor(e)); } finally { setBusy(false); setRemoving(null); } };
  return (
    <div className="space-y-4">
      {user.savedAddresses.length === 0 ? <p className="text-text-muted">No saved addresses yet. Save one to check out faster.</p> : (
        <ul className="grid gap-3 sm:grid-cols-2">{user.savedAddresses.map((a) => (
          <li key={a.id}><Card className="space-y-2 p-4"><p className="font-semibold">{a.label}</p><p className="text-text-muted">{a.line1}{a.line2 ? `, ${a.line2}` : ''}<br />{a.city} {a.postalCode}</p><div className="flex gap-2"><Button size="sm" variant="secondary" onClick={() => setEditing(a)}>Edit<span className="sr-only"> {a.label}</span></Button><Button size="sm" variant="ghost" onClick={() => setRemoving(a)}>Remove<span className="sr-only"> {a.label}</span></Button></div></Card></li>
        ))}</ul>
      )}
      {user.savedAddresses.length < 10 && <Button variant="secondary" onClick={() => setEditing('new')}>Add an address</Button>}
      {editing && <AddressModal address={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void refreshUser(); }} />}
      <ConfirmDialog open={!!removing} title="Remove this address?" message={removing ? `${removing.label}: ${removing.line1}` : ''} confirmLabel="Remove" loading={busy} onConfirm={() => void remove()} onCancel={() => setRemoving(null)} />
    </div>
  );
}

function PasswordForm() {
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const parsed = req.ChangePasswordBody.safeParse({ currentPassword: current, newPassword: next });
    if (!parsed.success) { setErrors(issuesToErrors(parsed.error.issues, { currentPassword: { field: 'current', label: 'Current password' }, newPassword: { field: 'next', label: 'New password' } })); setTimeout(() => focusFirstInvalid(e.currentTarget), 0); return; }
    setErrors({}); setBusy(true);
    try { await api.post('/api/auth/change-password', parsed.data); setCurrent(''); setNext(''); toast.success('Password changed. Other devices were signed out.'); }
    catch (err) { if (err instanceof ApiHttpError && err.code === 'AUTH_INVALID_CREDENTIALS') setErrors({ current: 'That is not your current password.' }); else toast.error(messageFor(err)); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="max-w-md space-y-4" aria-label="Change password">
      <PasswordField label="Current password" value={current} onChange={setCurrent} error={errors.current} autoComplete="current-password" />
      <PasswordField label="New password" value={next} onChange={setNext} error={errors.next} autoComplete="new-password" meter hint="8 to 72 characters." />
      <Button type="submit" loading={busy} loadingLabel="Changing">Change password</Button>
    </form>
  );
}

export default function Profile() {
  usePageMeta({ title: 'Profile', noindex: true });
  const { user } = useAuth();
  const toast = useToast();
  const [sending, setSending] = useState(false);
  if (!user) return null;
  const resend = async () => { setSending(true); try { await api.post('/api/auth/resend-verification'); toast.success('We sent you a new verification email.'); } catch (e) { toast.error(messageFor(e)); } finally { setSending(false); } };
  return (
    <>
      <PageHeader title="Your profile" />
      <div className="container-page max-w-3xl space-y-12 py-10">
        <section aria-labelledby="p-details" className="space-y-4 border-t-2 border-text pt-8"><h2 id="p-details" className="text-4xl">Your details</h2><DetailsForm user={user} /></section>
        <section aria-labelledby="p-verify" className="space-y-3 border-t-2 border-text pt-8"><h2 id="p-verify" className="text-4xl">Email verification</h2>
          {user.emailVerified ? <p className="flex items-center gap-2"><Badge tone="success">Verified</Badge>{user.email} is verified.</p>
            : <div className="space-y-3"><p className="flex items-center gap-2"><Badge tone="warning">Not verified</Badge>Verify {user.email} to see your order history.</p><Button variant="secondary" onClick={() => void resend()} loading={sending} loadingLabel="Sending">Resend verification email</Button></div>}
        </section>
        <section aria-labelledby="p-addr" className="space-y-4 border-t-2 border-text pt-8"><h2 id="p-addr" className="text-4xl">Saved addresses</h2><Addresses user={user} /></section>
        <section aria-labelledby="p-pw" className="space-y-4 border-t-2 border-text pt-8"><h2 id="p-pw" className="text-4xl">Password</h2><PasswordForm /></section>
      </div>
    </>
  );
}
