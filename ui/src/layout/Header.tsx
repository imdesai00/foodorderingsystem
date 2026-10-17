import { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router';
import { useAuth } from '@/auth/AuthContext';
import { useCart } from '@/cart/CartContext';
import { Avatar, Button, buttonClasses, CartIcon, Drawer, DropdownMenu, IconButton, LogoutIcon, MenuIcon, MoonIcon, PackageIcon, SettingsIcon, SunIcon, UserIcon } from '@/components/ui';
import { useSettings } from '@/context/SettingsContext';
import { useTheme } from '@/context/ThemeContext';
import { cx } from '@/lib/format';
import { isStaff } from '@/lib/roles';
import { useToast } from '@/context/ToastContext';
import { Brand, KitchenStatusLine } from './Brand';

interface NavItem { to: string; label: string }

export function ThemeToggle() {
  const { resolved, cycle } = useTheme();
  return (
    <IconButton label={resolved === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'} onClick={cycle}>
      {resolved === 'dark' ? <SunIcon /> : <MoonIcon />}
    </IconButton>
  );
}

function AccountMenu() {
  const { user, logout } = useAuth();
  const toast = useToast();
  if (!user) {
    return (
      <div className="hidden items-center gap-1 lg:flex">
        <Link to="/login" className="inline-flex min-h-touch items-center px-3 font-mono text-[0.8125rem] font-medium uppercase tracking-[0.1em] text-text no-underline hover:underline">Log in</Link>
      </div>
    );
  }
  return (
    <DropdownMenu
      label="Account"
      trigger={(p) => <button {...p} className="flex min-h-touch items-center gap-2 rounded px-1 pr-3 hover:bg-text/[0.07]"><Avatar name={user.name} size={32} /><span className="hidden max-w-32 truncate text-sm font-medium sm:inline">{user.name.split(' ')[0]}</span><span className="sr-only">Account menu</span></button>}
      items={[
        { label: 'My orders', to: '/orders', icon: <PackageIcon size={18} /> },
        { label: 'Profile', to: '/profile', icon: <UserIcon size={18} /> },
        ...(isStaff(user.role) ? [{ label: 'Admin panel', to: '/admin', icon: <SettingsIcon size={18} /> }] : []),
        { label: 'Log out', icon: <LogoutIcon size={18} />, onSelect: () => { void logout().then(() => toast.info('You have been logged out')); } },
      ]}
    />
  );
}

export function Header({ showServices }: { showServices: boolean }) {
  const s = useSettings();
  const { count, setOpen } = useCart();
  const { user, logout } = useAuth();
  const [scrolled, setScrolled] = useState(false);
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);

  const nav: NavItem[] = [{ to: '/menu', label: 'Menu' }, ...(showServices ? [{ to: '/services', label: 'Services' }] : []), { to: '/catering', label: 'Catering' }, { to: '/contact', label: 'Contact' }];
  // Desktop nav: numbered like the lines of a ticket; the active page gets the tomato rule under it.
  const link = ({ isActive }: { isActive: boolean }) => cx(
    'group relative inline-flex min-h-touch items-center gap-1.5 px-3 font-mono text-[0.8125rem] font-medium uppercase tracking-[0.1em] text-text no-underline hover:no-underline',
    'after:absolute after:inset-x-3 after:bottom-1.5 after:h-0.5 after:origin-left after:bg-primary after:transition-transform after:duration-base after:ease-snap',
    isActive ? 'after:scale-x-100' : 'after:scale-x-0 hover:after:scale-x-100',
  );

  return (
    <header className={cx('sticky top-0 z-header bg-background transition-shadow duration-base', scrolled && 'shadow-[0_1px_0_rgb(var(--color-text)),0_8px_24px_-12px_rgb(var(--shadow)/0.35)]')}>
      <div className="container-page flex h-16 items-center gap-2 lg:h-[4.5rem] lg:gap-6">
        <Link to="/" className="flex min-h-touch min-w-0 items-center text-text no-underline hover:no-underline" aria-label={`${s.businessName} home`}>
          <Brand />
        </Link>
        <nav aria-label="Main" className="hidden items-center lg:flex">
          {nav.map((n, i) => <NavLink key={n.to} to={n.to} className={link}><span aria-hidden="true" className="text-text-muted">{String(i + 1).padStart(2, '0')}</span>{n.label}</NavLink>)}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {/* On phones the theme switch lives in the menu drawer, so the bar fits 360px */}
          <div className="max-sm:hidden"><ThemeToggle /></div>
          <AccountMenu />
          {/* The cart is an order ticket: a stub with the line count, not an anonymous bag icon */}
          <button type="button" onClick={() => setOpen(true)} aria-label={`Open cart, ${count} ${count === 1 ? 'item' : 'items'}`}
            className="ml-1 inline-flex min-h-touch items-stretch overflow-hidden rounded border-2 border-text font-mono text-xs font-semibold uppercase tracking-[0.1em] transition-transform duration-fast ease-snap hover:-translate-y-px">
            <span className="flex items-center gap-2 px-2.5 sm:px-3"><CartIcon size={18} /><span className="hidden sm:inline">Order</span></span>
            <span aria-hidden="true" data-testid="cart-count" className={cx('flex min-w-9 items-center justify-center border-l-2 border-dashed border-text px-2 tabular-nums', count > 0 ? 'bg-accent text-accent-foreground' : '')}>{count > 99 ? '99+' : count}</span>
          </button>
          <div className="lg:hidden"><IconButton label="Open menu" aria-haspopup="dialog" onClick={() => setMenu(true)}><MenuIcon /></IconButton></div>
        </div>
      </div>
      {/* Ledger double rule under the header */}
      <div aria-hidden="true" className={cx('rule-double transition-opacity duration-base', scrolled ? 'opacity-0' : 'opacity-100')} />
      <Drawer side="right" open={menu} onClose={() => setMenu(false)} title="Menu" className="scheme-ink">
        <nav aria-label="Mobile" className="flex flex-col">
          {[{ to: '/', label: 'Home' }, ...nav].map((n, i) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} onClick={() => setMenu(false)}
              className={({ isActive }) => cx('flex min-h-touch items-baseline gap-4 border-b border-border py-3 font-display text-5xl text-text no-underline hover:no-underline', isActive && 'text-primary-ink')}>
              <span aria-hidden="true" className="label-mono text-text-muted">{String(i).padStart(2, '0')}</span>{n.label}
            </NavLink>
          ))}
          <Link to="/menu" onClick={() => setMenu(false)} className={cx(buttonClasses('primary', 'lg', true), 'mt-6 no-underline hover:no-underline')}>Order now</Link>
          <div className="mt-4 flex items-center justify-between gap-3"><KitchenStatusLine className="text-text-muted" /><ThemeToggle /></div>
          <div className="mt-6 flex flex-col">
            {user ? (
              <>
                <NavLink to="/orders" onClick={() => setMenu(false)} className={mobileSub}>My orders</NavLink>
                <NavLink to="/profile" onClick={() => setMenu(false)} className={mobileSub}>Profile</NavLink>
                {isStaff(user.role) && <NavLink to="/admin" onClick={() => setMenu(false)} className={mobileSub}>Admin panel</NavLink>}
                <Button variant="ghost" className="justify-start px-0" onClick={() => { setMenu(false); void logout(); }}>Log out</Button>
              </>
            ) : (
              <>
                <NavLink to="/login" onClick={() => setMenu(false)} className={mobileSub}>Log in</NavLink>
                <NavLink to="/register" onClick={() => setMenu(false)} className={mobileSub}>Register</NavLink>
              </>
            )}
          </div>
        </nav>
      </Drawer>
    </header>
  );
}

const mobileSub = 'inline-flex min-h-touch items-center font-mono text-sm font-medium uppercase tracking-[0.1em] text-text no-underline hover:underline';
