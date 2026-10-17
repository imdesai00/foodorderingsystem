import { useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { EyeIcon, EyeOffIcon, FormField, IconButton, ImageWithPlaceholder, Input } from '@/components/ui';
import { useSettings } from '@/context/SettingsContext';
import { usePageMeta } from '@/hooks/usePageMeta';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { passwordStrength } from '@/lib/form';
import type { HomeContent } from '@/lib/types';
import { ThemeToggle } from '@/layout/Header';
import { Brand, KitchenStatusLine } from '@/layout/Brand';

/** Only same-site paths are valid redirect targets (never //host or absolute URLs). */
export function safeNext(value: string | null | undefined): string {
  return value && value.startsWith('/') && !value.startsWith('//') && !value.includes('\\') ? value : '/';
}

export function AuthShell({ title, subtitle, children, title_meta }: { title: string; subtitle?: string; children: ReactNode; title_meta?: string }) {
  usePageMeta({ title: title_meta ?? title, noindex: true });
  const s = useSettings();
  const home = useQuery((signal) => api.get<HomeContent>('/api/public/home', { signal }), []);
  const img = home.data?.hero.image;
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      {/* The chalkboard half: the house name, its own description, and the hero photo pinned to the board */}
      <aside className="scheme-invert relative hidden overflow-hidden lg:block">
        <div className="relative flex h-full flex-col justify-between gap-10 p-12">
          <Link to="/" className="flex min-h-touch items-center text-text no-underline hover:no-underline"><Brand /></Link>
          {img && <ImageWithPlaceholder media={img} alt="" sizes="30vw" className="pinned mx-auto aspect-[4/3] w-3/4 max-w-md [--tilt:-3deg]" />}
          <div className="space-y-6">
            {s.seo.defaultDescription && <p className="max-w-lg font-display text-3xl leading-tight">{s.seo.defaultDescription}</p>}
            <KitchenStatusLine className="text-text-muted" />
          </div>
        </div>
      </aside>
      <main id="main" tabIndex={-1} className="flex flex-col outline-none">
        <div className="flex items-center justify-between p-4 sm:p-6"><Link to="/" className="flex min-h-touch items-center text-text no-underline hover:no-underline lg:invisible"><Brand /></Link><ThemeToggle /></div>
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 pb-16 sm:px-6">
          <h1 className="text-5xl">{title}</h1>
          {subtitle && <p className="mt-2 text-text-muted">{subtitle}</p>}
          <div className="mt-8">{children}</div>
        </div>
      </main>
    </div>
  );
}

export function PasswordField({ label, value, onChange, error, autoComplete, meter, hint }: { label: string; value: string; onChange: (v: string) => void; error?: string; autoComplete: 'current-password' | 'new-password'; meter?: boolean; hint?: string }) {
  const [shown, setShown] = useState(false);
  const meterId = useId();
  const strength = passwordStrength(value);
  return (
    <div>
      <FormField label={label} required error={error} hint={hint}>{(p) => (
        <div className="relative">
          <Input {...p} type={shown ? 'text' : 'password'} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} className="pr-12" aria-describedby={[p['aria-describedby'], meter && value ? meterId : undefined].filter(Boolean).join(' ') || undefined} />
          <IconButton label={shown ? 'Hide password' : 'Show password'} size="sm" aria-pressed={shown} onClick={() => setShown((x) => !x)} className="absolute right-1.5 top-1/2 -translate-y-1/2">{shown ? <EyeOffIcon size={18} /> : <EyeIcon size={18} />}</IconButton>
        </div>
      )}</FormField>
      {meter && value && (
        <div id={meterId} className="mt-2" aria-live="polite">
          <div className="flex gap-1" aria-hidden="true">{[1, 2, 3, 4].map((n) => <span key={n} className={cx('h-1.5 flex-1 rounded-sm', n <= strength.score ? (strength.score <= 1 ? 'bg-error' : strength.score === 2 ? 'bg-warning' : 'bg-success') : 'bg-border')} />)}</div>
          <p className="mt-1 text-sm text-text-muted">Password strength: <span className="font-medium text-text">{strength.label}</span></p>
        </div>
      )}
    </div>
  );
}
