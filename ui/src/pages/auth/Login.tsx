import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router';
import { req } from '@gl/shared';
import { useAuth } from '@/auth/AuthContext';
import { Button, FormField, Input } from '@/components/ui';
import { ApiHttpError, messageFor } from '@/lib/errors';
import { isStaff } from '@/lib/roles';
import { focusFirstInvalid, issuesToErrors } from '@/lib/form';
import { AuthShell, PasswordField, safeNext } from './AuthShell';

export default function Login() {
  const { login, user, ready } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const requested = (location.state as { from?: string } | null)?.from ?? params.get('next');
  /** Where to go after signing in: the page they asked for, else the admin panel for staff, else the storefront. */
  const destination = (role: string | undefined) => (requested ? safeNext(requested) : isStaff(role as never) ? '/admin' : '/');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);

  if (ready && user && !busy) return <Navigate to={destination(user.role)} replace />;

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const parsed = req.LoginBody.safeParse({ email: email.trim(), password });
    if (!parsed.success) { setErrors(issuesToErrors(parsed.error.issues, { email: { field: 'email', label: 'Email' }, password: { field: 'password', label: 'Password' } })); setTimeout(() => focusFirstInvalid(e.currentTarget), 0); return; }
    setErrors({}); setFailure(''); setBusy(true);
    try { const u = await login(parsed.data.email, password); navigate(destination(u.role), { replace: true }); }
    catch (err) { setBusy(false); setFailure(messageFor(err)); if (err instanceof ApiHttpError && err.code === 'AUTH_INVALID_CREDENTIALS') setPassword(''); }
  };

  return (
    <AuthShell title="Welcome back" subtitle="Log in to see your orders and check out faster." title_meta="Log in">
      <form onSubmit={(e) => void submit(e)} noValidate className="space-y-5">
        <FormField label="Email" required error={errors.email}>{(p) => <Input {...p} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />}</FormField>
        <PasswordField label="Password" value={password} onChange={setPassword} error={errors.password} autoComplete="current-password" />
        {failure && <p role="alert" className="rounded border border-error/40 bg-error/5 p-3 text-error-ink">{failure}</p>}
        <Button type="submit" size="lg" fullWidth loading={busy} loadingLabel="Logging in">Log in</Button>
        <p className="flex justify-between text-sm"><Link to="/forgot-password">Forgot your password?</Link><span>New here? <Link to="/register" state={location.state}>Create an account</Link></span></p>
      </form>
    </AuthShell>
  );
}
