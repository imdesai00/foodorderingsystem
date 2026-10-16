import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { req } from '@gl/shared';
import { AlertIcon, Button, CheckIcon } from '@/components/ui';
import { api } from '@/lib/api';
import { isCode, messageFor } from '@/lib/errors';
import { focusFirstInvalid, issuesToErrors } from '@/lib/form';
import { AuthShell, PasswordField } from './AuthShell';

export default function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [pw, setPw] = useState('');
  const [error, setError] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'invalid'>(token ? 'idle' : 'invalid');
  const [failure, setFailure] = useState('');

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const parsed = req.ResetPasswordBody.safeParse({ token, newPassword: pw });
    if (!parsed.success) { setError(issuesToErrors(parsed.error.issues, { newPassword: { field: 'pw', label: 'Password' }, token: { field: 't', label: 'Link' } }).pw ?? 'This link looks incomplete.'); setTimeout(() => focusFirstInvalid(e.currentTarget), 0); return; }
    setError(''); setFailure(''); setState('sending');
    try { await api.post('/api/auth/reset-password', parsed.data); setState('done'); }
    catch (err) { if (isCode(err, 'TOKEN_INVALID')) setState('invalid'); else { setState('idle'); setFailure(messageFor(err)); } }
  };

  if (state === 'done') {
    return (
      <AuthShell title="Password updated" title_meta="Reset password">
        <div role="status" className="space-y-4"><span className="flex h-12 w-12 items-center justify-center rounded-full bg-success text-background"><CheckIcon /></span><p>Your password has been changed and any other devices were signed out.</p><Link to="/login" className="inline-flex min-h-touch items-center rounded-full bg-primary px-6 font-medium text-primary-foreground no-underline hover:bg-primary-hover hover:no-underline">Log in</Link></div>
      </AuthShell>
    );
  }
  if (state === 'invalid') {
    return (
      <AuthShell title="This link has expired" title_meta="Reset password">
        <div role="alert" className="space-y-4"><span className="flex h-12 w-12 items-center justify-center rounded-full bg-error text-background"><AlertIcon /></span><p>Reset links work once and expire after 30 minutes. Request a new one and we will email it right away.</p><Link to="/forgot-password" className="inline-flex min-h-touch items-center rounded-full bg-primary px-6 font-medium text-primary-foreground no-underline hover:bg-primary-hover hover:no-underline">Send a new link</Link></div>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Choose a new password" title_meta="Reset password">
      <form onSubmit={(e) => void submit(e)} noValidate className="space-y-5">
        <PasswordField label="New password" value={pw} onChange={setPw} error={error} autoComplete="new-password" meter hint="8 to 72 characters." />
        {failure && <p role="alert" className="rounded border border-error/40 bg-error/5 p-3 text-error-ink">{failure}</p>}
        <Button type="submit" size="lg" fullWidth loading={state === 'sending'} loadingLabel="Saving">Update password</Button>
      </form>
    </AuthShell>
  );
}
