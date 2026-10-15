import { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router';
import { useAuth } from '@/auth/AuthContext';
import { useCart } from '@/cart/CartContext';
import { Avatar, Button, CartIcon, Drawer, DropdownMenu, IconButton, ImageWithPlaceholder, LogoutIcon, MenuIcon, MoonIcon, PackageIcon, SettingsIcon, SunIcon, UserIcon } from '@/components/ui';
import { useSettings } from '@/context/SettingsContext';
import { useTheme } from '@/context/ThemeContext';
import { cx } from '@/lib/format';
import { isStaff } from '@/lib/roles';
import { useToast } from '@/context/ToastContext';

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
        <Link to="/login" className="inline-flex min-h-touch items-center rounded-full px-4 font-medium text-text no-underline hover:bg-surface hover:no-underline">Log in</Link>
        <Link to="/register" className="inline-flex min-h-touch items-center rounded-full px-4 font-medium text-text no-underline hover:bg-surface hover:no-underline">Register</Link>
      </div>
    );
  }
  return (
    <DropdownMenu
      label="Account"
      trigger={(p) => <button {...p} className="flex min-h-touch items-center gap-2 rounded-full px-1 pr-3 hover:bg-surface"><Avatar name={user.name} size={32} /><span className="hidden max-w-32 truncate text-sm font-medium sm:inline">{user.name.split(' ')[0]}</span><span className="sr-only">Account menu</span></button>}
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
  const link = ({ isActive }: { isActive: boolean }) => cx('inline-flex min-h-touch items-center rounded-full px-4 font-medium no-underline hover:bg-surface hover:no-underline', isActive ? 'text-primary' : 'text-text');

  return (
    <header className={cx('sticky top-0 z-40 border-b transition-colors duration-200', scrolled ? 'border-border bg-background/85 backdrop-blur-md' : 'border-transparent bg-background')}>
      <div className="container-page flex h-16 items-center gap-2 sm:gap-4">
        <div className="lg:hidden"><IconButton label="Open menu" aria-haspopup="dialog" onClick={() => setMenu(true)}><MenuIcon /></IconButton></div>
        <Link to="/" className="flex min-h-touch items-center gap-2 text-text no-underline hover:no-underline" aria-label={`${s.businessName} home`}>
          {s.logo ? <ImageWithPlaceholder media={s.logo} alt="" priority sizes="40px" className="h-9 w-9 rounded-full" /> : null}
          <span className="font-display text-xl font-semibold tracking-tight">{s.businessName}</span>
        </Link>
        <nav aria-label="Main" className="ml-4 hidden items-center gap-1 lg:flex">
          {nav.map((n) => <NavLink key={n.to} to={n.to} className={link}>{n.label}</NavLink>)}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <ThemeToggle />
          <AccountMenu />
          <button type="button" onClick={() => setOpen(true)} aria-label={`Open cart, ${count} ${count === 1 ? 'item' : 'items'}`} className="relative inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-surface">
            <CartIcon />
            {count > 0 && <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-xs font-semibold text-primary-foreground" data-testid="cart-count">{count > 99 ? '99+' : count}</span>}
          </button>
          <Link to="/menu" className="ml-1 hidden min-h-touch items-center rounded-full bg-primary px-5 font-medium text-primary-foreground no-underline hover:bg-primary-hover hover:no-underline sm:inline-flex">Order now</Link>
        </div>
      </div>
      <Drawer side="left" open={menu} onClose={() => setMenu(false)} title="Menu">
        <nav aria-label="Mobile" className="flex flex-col gap-1">
          {[{ to: '/', label: 'Home' }, ...nav].map((n) => <NavLink key={n.to} to={n.to} end={n.to === '/'} onClick={() => setMenu(false)} className={(a) => cx(link(a), 'justify-start')}>{n.label}</NavLink>)}
          <Link to="/menu" onClick={() => setMenu(false)} className="mt-2 inline-flex min-h-touch items-center justify-center rounded-full bg-primary px-5 font-medium text-primary-foreground no-underline hover:bg-primary-hover hover:no-underline">Order now</Link>
          <hr className="my-3 border-border" />
          {user ? (
            <>
              <NavLink to="/orders" onClick={() => setMenu(false)} className={link}>My orders</NavLink>
              <NavLink to="/profile" onClick={() => setMenu(false)} className={link}>Profile</NavLink>
              {isStaff(user.role) && <NavLink to="/admin" onClick={() => setMenu(false)} className={link}>Admin panel</NavLink>}
              <Button variant="ghost" className="justify-start" onClick={() => { setMenu(false); void logout(); }}>Log out</Button>
            </>
          ) : (
            <>
              <NavLink to="/login" onClick={() => setMenu(false)} className={link}>Log in</NavLink>
              <NavLink to="/register" onClick={() => setMenu(false)} className={link}>Register</NavLink>
            </>
          )}
        </nav>
      </Drawer>
    </header>
  );
}
