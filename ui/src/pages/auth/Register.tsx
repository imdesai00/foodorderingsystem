import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { req } from '@gl/shared';
import { useAuth } from '@/auth/AuthContext';
import { Button, FormField, Input } from '@/components/ui';
import { useToast } from '@/context/ToastContext';
import { ApiHttpError, messageFor } from '@/lib/errors';
import { focusFirstInvalid, issuesToErrors } from '@/lib/form';
import { AuthShell, PasswordField, safeNext } from './AuthShell';

const FIELDS = { name: { field: 'name', label: 'Name' }, email: { field: 'email', label: 'Email' }, password: { field: 'password', label: 'Password' }, phone: { field: 'phone', label: 'Phone' } };

export default function Register() {
  const { register, user, ready } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const next = safeNext((location.state as { from?: string } | null)?.from);
  const [v, setV] = useState({ name: '', email: '', phone: '', password: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));

  if (ready && user && !busy) return <Navigate to={next} replace />;

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const body = { name: v.name.trim(), email: v.email.trim(), password: v.password, ...(v.phone.trim() ? { phone: v.phone.trim() } : {}) };
    const parsed = req.RegisterBody.safeParse(body);
    if (!parsed.success) { setErrors(issuesToErrors(parsed.error.issues, FIELDS)); setTimeout(() => focusFirstInvalid(e.currentTarget), 0); return; }
    setErrors({}); setFailure(''); setBusy(true);
    try {
      await register(parsed.data);
      toast.success('Account created. Check your email to verify it.');
      navigate(next, { replace: true });
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiHttpError && err.code === 'EMAIL_TAKEN') setErrors({ email: 'An account with this email already exists. Try logging in.' });
      else { setFailure(messageFor(err)); if (err instanceof ApiHttpError) setErrors(err.fieldErrors); }
    }
  };

  return (
    <AuthShell title="Create your account" subtitle="Track orders, reorder favourites and check out in a few taps." title_meta="Register">
      <form onSubmit={(e) => void submit(e)} noValidate className="space-y-5">
        <FormField label="Full name" required error={errors.name}>{(p) => <Input {...p} autoComplete="name" value={v.name} onChange={set('name')} />}</FormField>
        <FormField label="Email" required error={errors.email}>{(p) => <Input {...p} type="email" autoComplete="email" value={v.email} onChange={set('email')} />}</FormField>
        <FormField label="Phone" hint="Optional. Helps us reach you about an order." error={errors.phone}>{(p) => <Input {...p} type="tel" autoComplete="tel" value={v.phone} onChange={set('phone')} />}</FormField>
        <PasswordField label="Password" value={v.password} onChange={(x) => setV((y) => ({ ...y, password: x }))} error={errors.password} autoComplete="new-password" meter hint="8 to 72 characters. Longer is stronger." />
        {failure && <p role="alert" className="rounded border border-error/40 bg-error/5 p-3 text-error-ink">{failure}</p>}
        <p className="text-sm text-text-muted">You will get an email to verify your address. Verifying lets you see your order history; you can order as soon as you sign up.</p>
        <Button type="submit" size="lg" fullWidth loading={busy} loadingLabel="Creating account">Create account</Button>
        <p className="text-sm">Already have an account? <Link to="/login" state={location.state}>Log in</Link></p>
      </form>
    </AuthShell>
  );
}
