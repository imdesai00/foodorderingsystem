import { useMemo, useState, type FormEvent } from 'react';
import { req } from '@gl/shared';
import { useAuth } from '@/auth/AuthContext';
import { Button, Combobox, FormField, Input, UtensilsIcon } from '@/components/ui';
import { useSettingsState } from '@/context/SettingsContext';
import { usePageMeta } from '@/hooks/usePageMeta';
import { api } from '@/lib/api';
import { ApiHttpError, messageFor } from '@/lib/errors';
import { focusFirstInvalid, issuesToErrors } from '@/lib/form';
import { PasswordField } from './auth/AuthShell';

const FIELDS = {
  setupToken: { field: 'token', label: 'Setup token' }, 'admin.name': { field: 'adminName', label: 'Your name' }, 'admin.email': { field: 'adminEmail', label: 'Your email' }, 'admin.password': { field: 'password', label: 'Password' },
  'business.businessName': { field: 'businessName', label: 'Business name' }, 'business.currency': { field: 'currency', label: 'Currency' }, 'business.timezone': { field: 'timezone', label: 'Timezone' },
  'business.phone': { field: 'phone', label: 'Phone' }, 'business.email': { field: 'businessEmail', label: 'Business email' }, 'business.address': { field: 'address', label: 'Address' },
};
const supported = (kind: 'currency' | 'timeZone'): string[] => { try { return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf(kind); } catch { return []; } };

/** First-run only. Creates the first admin and the business settings; afterwards the server refuses it permanently. */
export default function Setup() {
  usePageMeta({ title: 'Set up your shop', noindex: true });
  const { reload } = useSettingsState();
  const { refreshUser } = useAuth();
  const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [v, setV] = useState({ token: '', adminName: '', adminEmail: '', password: '', businessName: '', currency: 'USD', timezone: browserTz, phone: '', businessEmail: '', address: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));

  const currencies = useMemo(() => {
    const names = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(undefined, { type: 'currency' }) : undefined;
    return supported('currency').map((c) => ({ value: c, label: `${c}${names?.of(c) ? ` · ${names.of(c)}` : ''}` }));
  }, []);
  const zones = useMemo(() => {
    const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const all = new Set<string>([browserTz, 'UTC', ...supported('timeZone')].filter(Boolean));
    return [...all].sort().map((z) => ({ value: z, label: z.replace(/_/g, ' ') }));
  }, []);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const body = {
      setupToken: v.token.trim(),
      admin: { name: v.adminName.trim(), email: v.adminEmail.trim(), password: v.password },
      business: { businessName: v.businessName.trim(), currency: v.currency, timezone: v.timezone, locale: navigator.language || 'en-US', ...(v.phone.trim() ? { phone: v.phone.trim() } : {}), ...(v.businessEmail.trim() ? { email: v.businessEmail.trim() } : {}), ...(v.address.trim() ? { address: v.address.trim() } : {}) },
    };
    const parsed = req.SetupBody.safeParse(body);
    if (!parsed.success) { setErrors(issuesToErrors(parsed.error.issues, FIELDS)); setTimeout(() => focusFirstInvalid(e.currentTarget), 0); return; }
    setErrors({}); setFailure(''); setBusy(true);
    try {
      await api.post('/api/setup', parsed.data);
      await refreshUser();
      await reload(); // the gate sees real settings now and routes to the storefront
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiHttpError && err.code === 'SETUP_TOKEN_INVALID') setErrors({ token: 'That is not the setup token from your server configuration.' });
      else { setFailure(messageFor(err)); if (err instanceof ApiHttpError) setErrors(err.fieldErrors); }
    }
  };

  return (
    <main id="main" tabIndex={-1} className="mx-auto max-w-2xl px-4 py-12 outline-none sm:px-6">
      <div className="mb-8 flex items-center gap-3"><span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground"><UtensilsIcon /></span><div><h1 className="text-3xl">Set up your shop</h1><p className="text-text-muted">One-time setup. It takes about two minutes.</p></div></div>
      <form onSubmit={(e) => void submit(e)} noValidate className="space-y-10" aria-label="Setup">
        <fieldset className="space-y-5"><legend className="mb-2 font-display text-2xl font-semibold">Access</legend>
          <FormField label="Setup token" required error={errors.token} hint="The SETUP_TOKEN value from your server configuration.">{(p) => <Input {...p} type="password" autoComplete="off" value={v.token} onChange={set('token')} />}</FormField>
        </fieldset>
        <fieldset className="space-y-5"><legend className="mb-2 font-display text-2xl font-semibold">Your admin account</legend>
          <FormField label="Your name" required error={errors.adminName}>{(p) => <Input {...p} autoComplete="name" value={v.adminName} onChange={set('adminName')} />}</FormField>
          <FormField label="Your email" required error={errors.adminEmail}>{(p) => <Input {...p} type="email" autoComplete="email" value={v.adminEmail} onChange={set('adminEmail')} />}</FormField>
          <PasswordField label="Password" value={v.password} onChange={(x) => setV((y) => ({ ...y, password: x }))} error={errors.password} autoComplete="new-password" meter hint="8 to 72 characters." />
        </fieldset>
        <fieldset className="space-y-5"><legend className="mb-2 font-display text-2xl font-semibold">Your business</legend>
          <FormField label="Business name" required error={errors.businessName}>{(p) => <Input {...p} value={v.businessName} onChange={set('businessName')} />}</FormField>
          <div className="grid gap-5 sm:grid-cols-2">
            <FormField label="Currency" required error={errors.currency}>{(p) => <Combobox {...p} options={currencies} value={v.currency} onChange={(c) => setV((x) => ({ ...x, currency: c }))} />}</FormField>
            <FormField label="Timezone" required error={errors.timezone} hint="Hours, slots and reports use this.">{(p) => <Combobox {...p} options={zones} value={v.timezone} onChange={(z) => setV((x) => ({ ...x, timezone: z }))} />}</FormField>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <FormField label="Phone" error={errors.phone}>{(p) => <Input {...p} type="tel" autoComplete="tel" value={v.phone} onChange={set('phone')} />}</FormField>
            <FormField label="Business email" error={errors.businessEmail}>{(p) => <Input {...p} type="email" value={v.businessEmail} onChange={set('businessEmail')} />}</FormField>
          </div>
          <FormField label="Address" error={errors.address}>{(p) => <Input {...p} autoComplete="street-address" value={v.address} onChange={set('address')} />}</FormField>
        </fieldset>
        {failure && <p role="alert" className="rounded border border-error/40 bg-error/5 p-3 text-error-ink">{failure}</p>}
        <p className="text-sm text-text-muted">Your shop starts closed: nobody can order until you open it from the admin panel.</p>
        <Button type="submit" size="lg" loading={busy} loadingLabel="Setting up">Create my shop</Button>
      </form>
    </main>
  );
}
