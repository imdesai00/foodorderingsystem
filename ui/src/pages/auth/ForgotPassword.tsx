import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { req } from '@gl/shared';
import { Button, CheckIcon, FormField, Input } from '@/components/ui';
import { api } from '@/lib/api';
import { messageFor } from '@/lib/errors';
import { focusFirstInvalid, issuesToErrors } from '@/lib/form';
import { AuthShell } from './AuthShell';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [failure, setFailure] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const parsed = req.ForgotPasswordBody.safeParse({ email: email.trim() });
    if (!parsed.success) { setError(issuesToErrors(parsed.error.issues, { email: { field: 'email', label: 'Email' } }).email ?? 'Enter a valid email address.'); setTimeout(() => focusFirstInvalid(e.currentTarget), 0); return; }
    setError(''); setFailure(''); setState('sending');
    try { await api.post('/api/auth/forgot-password', parsed.data); setState('sent'); }
    catch (err) { setState('idle'); setFailure(messageFor(err)); }
  };

  if (state === 'sent') {
    return (
      <AuthShell title="Check your email" title_meta="Reset password">
        <div role="status" className="space-y-4">
          <span className="flex h-12 w-12 items-center justify-center rounded-sm bg-success text-background"><CheckIcon /></span>
          <p>If an account exists for <strong>{email.trim()}</strong>, a reset link is on its way. It expires in 30 minutes and works once.</p>
          <p className="text-text-muted">Nothing arrived? Check your spam folder, or try again in a minute.</p>
          <Link to="/login" className="font-medium underline">Back to log in</Link>
        </div>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Forgot your password?" subtitle="Enter your email and we will send you a link to choose a new one." title_meta="Reset password">
      <form onSubmit={(e) => void submit(e)} noValidate className="space-y-5">
        <FormField label="Email" required error={error}>{(p) => <Input {...p} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />}</FormField>
        {failure && <p role="alert" className="rounded border border-error/40 bg-error/5 p-3 text-error-ink">{failure}</p>}
        <Button type="submit" size="lg" fullWidth loading={state === 'sending'} loadingLabel="Sending">Send reset link</Button>
        <p className="text-sm"><Link to="/login">Back to log in</Link></p>
      </form>
    </AuthShell>
  );
}
