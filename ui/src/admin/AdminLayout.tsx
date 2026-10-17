import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import type { Role } from '@gl/shared';
import { useAuth } from '@/auth/AuthContext';
import { Badge, BellIcon, CalendarIcon, ChevronLeftIcon, ChevronRightIcon, DashboardIcon, DropdownMenu, ExternalIcon, FilterIcon, HelpIcon, HistoryIcon, ImageIcon, InboxIcon, LogoutIcon, MenuIcon, Modal, MoonIcon, ReceiptIcon, SearchIcon, SettingsIcon, Spinner, SunIcon, UsersIcon, UtensilsIcon, UserIcon, SparkleIcon, Drawer, Skeleton, type IconProps } from '@/components/ui';
import { useSettings } from '@/context/SettingsContext';
import { LadleMark } from '@/layout/Brand';
import { useTheme } from '@/context/ThemeContext';
import { useToast } from '@/context/ToastContext';
import { useDebounced } from '@/hooks/useDebounced';
import { usePageMeta } from '@/hooks/usePageMeta';
import { api } from '@/lib/api';
import { messageFor } from '@/lib/errors';
import { cx, money } from '@/lib/format';
import { isAdmin } from '@/lib/roles';
import type { Dto } from '@/lib/types';
import { AdminProvider, useAdmin } from './AdminContext';
import { useShortcuts } from './hooks';

interface NavItem { to: string; label: string; icon: (p: IconProps) => ReactNode; role: Role; end?: boolean; shortcut?: string; badge?: 'orders' | 'catering' | 'contact' }

export const NAV: NavItem[] = [
  { to: '/admin', label: 'Dashboard', icon: DashboardIcon, role: 'staff', end: true, shortcut: 'g d' },
  { to: '/admin/orders', label: 'Orders', icon: ReceiptIcon, role: 'staff', shortcut: 'g o', badge: 'orders' },
  { to: '/admin/menu', label: 'Menu', icon: UtensilsIcon, role: 'admin', shortcut: 'g m' },
  { to: '/admin/taxonomy', label: 'Categories & Tags', icon: FilterIcon, role: 'admin' },
  { to: '/admin/media', label: 'Media', icon: ImageIcon, role: 'admin' },
  { to: '/admin/content', label: 'Content', icon: SparkleIcon, role: 'admin', shortcut: 'g c' },
  { to: '/admin/catering', label: 'Catering', icon: CalendarIcon, role: 'staff', badge: 'catering' },
  { to: '/admin/inbox', label: 'Inbox', icon: InboxIcon, role: 'staff', shortcut: 'g i', badge: 'contact' },
  { to: '/admin/customers', label: 'Customers', icon: UserIcon, role: 'staff' },
  { to: '/admin/users', label: 'Users', icon: UsersIcon, role: 'admin', shortcut: 'g u' },
  { to: '/admin/settings', label: 'Settings', icon: SettingsIcon, role: 'admin', shortcut: 'g s' },
  { to: '/admin/audit', label: 'Audit log', icon: HistoryIcon, role: 'admin' },
];

const COLLAPSE_KEY = 'gl.admin.collapsed';

function Sidebar({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const { user } = useAuth();
  const { summary } = useAdmin();
  const s = useSettings();
  const counts = { orders: summary?.pendingOrders ?? 0, catering: summary?.newCatering ?? 0, contact: summary?.newContact ?? 0 };
  const items = NAV.filter((n) => n.role === 'staff' || isAdmin(user?.role));
  return (
    <nav aria-label="Admin" className="flex h-full flex-col gap-1 overflow-y-auto p-3">
      <Link to="/admin" onClick={onNavigate} className={cx('mb-4 flex min-h-touch items-center gap-2.5 px-2 text-text no-underline hover:no-underline', collapsed && 'justify-center px-0')} title={s.businessName}>
        <LadleMark size={28} className="shrink-0 text-text" />{!collapsed && <span className="truncate font-display text-2xl leading-none">{s.businessName}</span>}
      </Link>
      {items.map((n) => {
        const count = n.badge ? counts[n.badge] : 0;
        return (
          <NavLink key={n.to} to={n.to} end={n.end} onClick={onNavigate} title={collapsed ? n.label : undefined}
            className={({ isActive }) => cx('relative flex min-h-touch items-center gap-3 rounded-sm px-3 font-mono text-xs font-medium uppercase tracking-[0.1em] no-underline hover:no-underline', collapsed && 'justify-center px-0', isActive ? 'bg-text/[0.08] text-text before:absolute before:inset-y-2 before:left-0 before:w-1 before:bg-primary' : 'text-text-muted hover:bg-text/[0.05] hover:text-text')}>
            <n.icon size={20} className="shrink-0" />
            {!collapsed && <span className="flex-1 truncate">{n.label}</span>}
            {count > 0 && (collapsed ? <span className="h-2 w-2 rounded-full bg-primary" aria-hidden="true" /> : <Badge tone="primary">{count > 99 ? '99+' : count}</Badge>)}
            {count > 0 && <span className="sr-only">{count} new</span>}
          </NavLink>
        );
      })}
    </nav>
  );
}

type SearchResults = Dto<'SearchDto'>;

/** Global search over orders, customers and dishes. "/" focuses it from anywhere. */
function GlobalSearch({ inputRef }: { inputRef: React.RefObject<HTMLInputElement | null> }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const s = useSettings();
  const listId = useId();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const debounced = useDebounced(q.trim(), 250);
  const [res, setRes] = useState<{ q: string; data?: SearchResults; failed?: boolean }>({ q: '' });
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (debounced.length < 2) return;
    const ctrl = new AbortController();
    api.get<SearchResults>('/api/admin/search', { query: { q: debounced }, signal: ctrl.signal }).then(
      (data) => { if (!ctrl.signal.aborted) setRes({ q: debounced, data }); },
      (e: unknown) => { if (!ctrl.signal.aborted && (e as Error).name !== 'AbortError') setRes({ q: debounced, failed: true }); },
    );
    return () => ctrl.abort();
  }, [debounced]);
  useEffect(() => {
    const away = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, []);

  const current = res.q === debounced && debounced.length >= 2 ? res : undefined;
  const go = (to: string) => { setOpen(false); setQ(''); navigate(to); };
  const rows: { key: string; label: string; hint: string; to: string }[] = current?.data ? [
    ...current.data.orders.map((o) => ({ key: `o${o.id}`, label: `${o.orderNumber} · ${o.customerName}`, hint: money(o.totalCents, o.currency, s.locale), to: `/admin/orders?order=${o.id}` })),
    ...current.data.customers.map((c) => ({ key: `c${c.key}`, label: c.name, hint: c.email, to: `/admin/customers/${encodeURIComponent(c.key)}` })),
    ...(isAdmin(user?.role) ? current.data.dishes.map((d) => ({ key: `d${d.id}`, label: d.name, hint: 'Dish', to: `/admin/menu?dish=${d.id}` })) : []),
  ] : [];
  const busy = debounced.length >= 2 && !current;

  return (
    <div ref={wrap} className="relative w-full max-w-md" role="search">
      <label className="relative block">
        <span className="sr-only">Search orders, customers and dishes</span>
        <SearchIcon size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
        <input ref={inputRef} type="search" value={q} role="combobox" aria-expanded={open && q.trim().length >= 2} aria-controls={listId} aria-autocomplete="list"
          onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
          onKeyDown={(e) => { if (e.key === 'Escape') { setOpen(false); e.currentTarget.blur(); } if (e.key === 'Enter' && rows[0]) go(rows[0].to); }}
          placeholder="Search orders, customers, dishes   ( / )" className="min-h-touch w-full rounded-sm border border-border-strong bg-surface-raised pl-9 pr-4 text-sm text-text placeholder:text-text-muted focus:border-text focus:ring-0" />
      </label>
      {open && q.trim().length >= 2 && (
        <div id={listId} role="listbox" aria-label="Search results" className="absolute z-dropdown mt-2 max-h-96 w-full overflow-y-auto rounded-md border border-text bg-surface-raised p-1 shadow-stamp">
          {busy && <p className="flex items-center gap-2 p-3 text-sm text-text-muted"><Spinner size={16} />Searching</p>}
          {current?.failed && <p className="p-3 text-sm text-error">Search failed. Try again.</p>}
          {current?.data && rows.length === 0 && <p className="p-3 text-sm text-text-muted">Nothing matches &ldquo;{debounced}&rdquo;.</p>}
          {rows.map((r) => (
            <button key={r.key} type="button" role="option" aria-selected="false" onClick={() => go(r.to)} className="flex min-h-touch w-full items-center justify-between gap-3 rounded-md px-3 text-left text-sm hover:bg-surface">
              <span className="truncate font-medium">{r.label}</span><span className="shrink-0 text-text-muted">{r.hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Bell() {
  const { summary, markSeen, soundOn, setSoundOn } = useAdmin();
  const toast = useToast();
  const navigate = useNavigate();
  const total = (summary?.newOrders ?? 0) + (summary?.newCatering ?? 0) + (summary?.newContact ?? 0);
  const seen = async () => { try { await markSeen(); } catch (e) { toast.error(messageFor(e)); } };
  return (
    <DropdownMenu label="Notifications" items={[
      { label: `${summary?.newOrders ?? 0} new orders`, onSelect: () => navigate('/admin/orders'), icon: <ReceiptIcon size={16} /> },
      { label: `${summary?.pendingOrders ?? 0} orders waiting`, onSelect: () => navigate('/admin/orders?status=pending'), icon: <ReceiptIcon size={16} /> },
      { label: `${summary?.newCatering ?? 0} new catering requests`, onSelect: () => navigate('/admin/catering'), icon: <CalendarIcon size={16} /> },
      { label: `${summary?.newContact ?? 0} new messages`, onSelect: () => navigate('/admin/inbox'), icon: <InboxIcon size={16} /> },
      { label: 'Mark everything as seen', onSelect: () => void seen() },
      { label: soundOn ? 'Turn off new-order sound' : 'Turn on new-order sound', onSelect: () => setSoundOn(!soundOn) },
    ]} trigger={(p) => (
      <button type="button" {...p} aria-label={total ? `Notifications, ${total} new` : 'Notifications'} className="relative inline-flex min-h-touch min-w-touch items-center justify-center rounded hover:bg-text/[0.06]">
        <BellIcon />{total > 0 && <span className="absolute right-1.5 top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-xs font-semibold text-primary-foreground" aria-hidden="true">{total > 99 ? '99+' : total}</span>}
      </button>
    )} />
  );
}

const HELP: [string, string][] = [['/', 'Focus the search'], ['g d', 'Dashboard'], ['g o', 'Orders'], ['g m', 'Menu (admins)'], ['g c', 'Content (admins)'], ['g i', 'Inbox'], ['g u', 'Users (admins)'], ['g s', 'Settings (admins)'], ['?', 'This help']];

function Shell() {
  const { user, logout } = useAuth();
  const { resolved, cycle } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { return false; } });
  const [drawer, setDrawer] = useState(false);
  const [help, setHelp] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const main = useRef<HTMLElement>(null);
  const admin = isAdmin(user?.role);
  usePageMeta({ title: 'Admin', noindex: true });

  const toggle = () => setCollapsed((c) => { try { localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1'); } catch { /* private mode */ } return !c; });
  useShortcuts({
    '/': () => search.current?.focus(),
    '?': () => setHelp(true),
    'g d': () => navigate('/admin'), 'g o': () => navigate('/admin/orders'), 'g i': () => navigate('/admin/inbox'),
    ...(admin ? { 'g m': () => navigate('/admin/menu'), 'g c': () => navigate('/admin/content'), 'g u': () => navigate('/admin/users'), 'g s': () => navigate('/admin/settings') } : {}),
  });
  // Move focus to the page on navigation so keyboard and screen-reader users start at the top of the new screen.
  useEffect(() => { main.current?.focus({ preventScroll: true }); }, [location.pathname]);

  return (
    <div className="flex min-h-dvh bg-background text-text">
      <a href="#admin-main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground">Skip to content</a>
      <aside className={cx('scheme-ink sticky top-0 hidden h-dvh shrink-0 border-r border-border transition-[width] lg:block', collapsed ? 'w-16' : 'w-64')}>
        <Sidebar collapsed={collapsed} />
      </aside>
      <Drawer open={drawer} onClose={() => setDrawer(false)} title="Navigation" side="left" className="scheme-ink"><Sidebar collapsed={false} onNavigate={() => setDrawer(false)} /></Drawer>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-header flex items-center gap-2 border-b-2 border-text bg-background px-3 sm:px-5">
          <button type="button" className="inline-flex min-h-touch min-w-touch items-center justify-center rounded hover:bg-text/[0.06] lg:hidden" aria-label="Open navigation" onClick={() => setDrawer(true)}><MenuIcon /></button>
          <button type="button" className="hidden min-h-touch min-w-touch items-center justify-center rounded hover:bg-text/[0.06] lg:inline-flex" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-pressed={collapsed} onClick={toggle}>{collapsed ? <ChevronRightIcon /> : <ChevronLeftIcon />}</button>
          <div className="flex flex-1 justify-center py-2"><GlobalSearch inputRef={search} /></div>
          <Link to="/" target="_blank" rel="noreferrer" className="hidden min-h-touch items-center gap-1.5 rounded px-3 font-mono text-xs font-medium uppercase tracking-[0.1em] text-text no-underline hover:bg-text/[0.06] hover:no-underline md:inline-flex">View storefront<ExternalIcon size={14} /><span className="sr-only">(opens in a new tab)</span></Link>
          <Bell />
          <button type="button" className="inline-flex min-h-touch min-w-touch items-center justify-center rounded hover:bg-text/[0.06]" aria-label={resolved === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'} onClick={cycle}>{resolved === 'dark' ? <SunIcon /> : <MoonIcon />}</button>
          <DropdownMenu label="Account" items={[
            { label: 'View storefront', to: '/', icon: <ExternalIcon size={16} /> },
            { label: 'Keyboard shortcuts', onSelect: () => setHelp(true), icon: <HelpIcon size={16} /> },
            { label: 'Log out', danger: true, icon: <LogoutIcon size={16} />, onSelect: () => { void logout().then(() => navigate('/login')); } },
          ]} trigger={(p) => (
            <button type="button" {...p} className="inline-flex min-h-touch items-center gap-2 rounded-full px-2 hover:bg-surface" aria-label={`${user?.name ?? ''}, account menu`}>
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-primary-foreground" aria-hidden="true"><UserIcon size={18} /></span>
              <span className="hidden text-sm font-medium sm:inline">{user?.name}</span>
            </button>
          )} />
        </header>
        <main id="admin-main" ref={main} tabIndex={-1} className="min-w-0 flex-1 p-4 outline-none sm:p-6 lg:p-8"><Outlet /></main>
      </div>

      <Modal open={help} onClose={() => setHelp(false)} title="Keyboard shortcuts" size="sm">
        <dl className="divide-y divide-border">{HELP.map(([k, d]) => <div key={k} className="flex items-center justify-between py-2"><dt>{d}</dt><dd className="flex gap-1">{k.split(' ').map((c) => <kbd key={c} className="rounded border border-border-strong bg-surface px-2 py-0.5 font-mono text-sm">{c}</kbd>)}</dd></div>)}</dl>
        <p className="mt-3 text-sm text-text-muted">Shortcuts are off while you are typing in a field.</p>
      </Modal>
    </div>
  );
}

export function AdminLayout() {
  return <AdminProvider><Shell /></AdminProvider>;
}

export function AdminFallback() {
  return <div className="space-y-4" aria-busy="true"><Skeleton className="h-9 w-48" /><Skeleton className="h-64 w-full" /></div>;
}
