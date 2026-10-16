import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useAuth } from '@/auth/AuthContext';
import { AlertIcon, Button, CheckIcon, Spinner } from '@/components/ui';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { isCode, messageFor } from '@/lib/errors';
import { AuthShell } from './AuthShell';

export default function VerifyEmail() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { user, refreshUser } = useAuth();
  const toast = useToast();
  const [state, setState] = useState<'working' | 'ok' | 'invalid' | 'error'>(token ? 'working' : 'invalid');
  const [resending, setResending] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return; // verification tokens are single use: never fire twice (StrictMode)
    started.current = true;
    api.post('/api/auth/verify-email', { token }).then(
      () => { setState('ok'); void refreshUser(); },
      (e: unknown) => setState(isCode(e, 'TOKEN_INVALID') ? 'invalid' : 'error'),
    );
  }, [token, refreshUser]);

  const resend = async () => {
    setResending(true);
    try { await api.post('/api/auth/resend-verification'); toast.success('We sent you a new verification email.'); }
    catch (e) { toast.error(messageFor(e)); }
    finally { setResending(false); }
  };

  return (
    <AuthShell title={state === 'ok' ? 'Email verified' : state === 'working' ? 'Verifying your email' : 'We could not verify that link'} title_meta="Verify email">
      {state === 'working' && <div className="flex items-center gap-3" aria-busy="true"><Spinner label="Verifying" /><p>One moment…</p></div>}
      {state === 'ok' && <div role="status" className="space-y-4"><span className="flex h-12 w-12 items-center justify-center rounded-sm bg-success text-background"><CheckIcon /></span><p>Thank you. You can now see your order history.</p><Link to="/orders" className="inline-flex min-h-touch items-center rounded-full bg-primary px-6 font-medium text-primary-foreground no-underline hover:bg-primary-hover hover:no-underline">View my orders</Link></div>}
      {(state === 'invalid' || state === 'error') && (
        <div role="alert" className="space-y-4">
          <span className="flex h-12 w-12 items-center justify-center rounded-sm bg-error text-background"><AlertIcon /></span>
          <p>{state === 'invalid' ? 'This verification link is invalid, has expired, or was already used.' : 'Something went wrong while verifying. Please try the link again.'}</p>
          {user ? <Button onClick={() => void resend()} loading={resending}>Send me a new link</Button> : <Link to="/login" state={{ from: '/profile' }} className="font-medium underline">Log in to request a new link</Link>}
        </div>
      )}
    </AuthShell>
  );
}
