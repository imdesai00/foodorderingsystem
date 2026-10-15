import { useState } from 'react';
import { Badge, Button, ConfirmDialog, DataTable, EmptyState, PlusIcon, Select, Switch, Tooltip, type Column } from '@/components/ui';
import { AdminPage, FilterBar } from '@/admin/components';
import { pageOf, usePolledQuery, useUrlState } from '@/admin/hooks';
import { CreateStaffDialog } from '@/admin/users/CreateStaff';
import { activeGuard, ROLE_LABEL, ROLE_OPTIONS, roleGuard, type AdminUser } from '@/admin/users/guards';
import { useAuth } from '@/auth/AuthContext';
import { useSettings } from '@/context/SettingsContext';
import { useToast } from '@/context/ToastContext';
import { useDebounced } from '@/hooks/useDebounced';
import { api } from '@/lib/api';
import { messageFor } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import type { Page } from '@/lib/types';

const LIMIT = 20;
type Pending = { user: AdminUser; patch: { role?: AdminUser['role']; isActive?: boolean }; title: string; message: string; confirm: string; danger: boolean };

export default function Users() {
  const s = useSettings();
  const toast = useToast();
  const { user: me } = useAuth();
  const [f, setF] = useUrlState({ q: '', role: '', active: '', vip: '', page: '1' });
  const page = pageOf(f.page);
  const q = useDebounced(f.q.trim(), 300);
  const role = ['customer', 'staff', 'admin'].includes(f.role) ? f.role : '';
  const active = f.active === 'true' || f.active === 'false' ? f.active : '';
  const vip = f.vip === 'true' || f.vip === 'false' ? f.vip : '';

  const res = usePolledQuery<Page<AdminUser>>((signal) => api.get('/api/admin/users', { query: { q, role, active, page, limit: LIMIT }, signal }), [q, role, active, page]);
  const admins = usePolledQuery<Page<AdminUser>>((signal) => api.get('/api/admin/users', { query: { role: 'admin', active: 'true', limit: 1 }, signal }), ['admins']);
  const activeAdmins = admins.data?.total;

  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [vipPatch, setVipPatch] = useState<{ base: unknown; map: Record<string, boolean> } | null>(null);
  const vipOverride = res.data && vipPatch?.base === res.data ? vipPatch.map : {};

  const refresh = () => { res.refetch(); admins.refetch(); };
  const apply = async (u: AdminUser, patch: Pending['patch'], okMessage: string) => {
    setBusy(true);
    try {
      await api.patch<AdminUser>(`/api/admin/users/${u.id}`, patch);
      toast.success(okMessage);
    } catch (e) {
      // The server is the authority: even when the UI guard allowed it, LAST_ADMIN / SELF_MODIFICATION_FORBIDDEN can still come back.
      toast.error(messageFor(e));
    } finally { setBusy(false); setPending(null); refresh(); }
  };
  const toggleVip = async (u: AdminUser, next: boolean) => {
    const base = res.data;
    if (base) setVipPatch((p) => ({ base, map: { ...(p?.base === base ? p.map : {}), [u.id]: next } }));
    try { await api.patch(`/api/admin/users/${u.id}`, { isVip: next }); toast.success(`${u.name} ${next ? 'marked as' : 'removed from'} VIP`); }
    catch (e) { setVipPatch((p) => { if (!p) return p; const { [u.id]: _x, ...map } = p.map; void _x; return { ...p, map }; }); toast.error(messageFor(e)); }
    refresh();
  };
  const askRole = (u: AdminUser, next: string) => {
    if (next === u.role || !(next in ROLE_LABEL)) return;
    const r = next as AdminUser['role'];
    setPending({ user: u, patch: { role: r }, title: `Change role to ${ROLE_LABEL[r]}?`, message: `${u.name} (${u.email}) will become ${ROLE_LABEL[r].toLowerCase()}${u.role === 'admin' ? ' and lose admin access' : r === 'admin' ? ' and get full admin access' : ''}. They are signed out of their current session.`, confirm: 'Change role', danger: u.role === 'admin' });
  };
  const askDeactivate = (u: AdminUser) => setPending({ user: u, patch: { isActive: false }, title: 'Deactivate this account?', message: `${u.name} (${u.email}) will be signed out and will not be able to sign in until reactivated.`, confirm: 'Deactivate', danger: true });

  const guardInput = (u: AdminUser) => ({ target: u, currentUserId: me?.id, activeAdmins });
  const rows = (res.data?.items ?? []).map((u) => ({ ...u, isVip: vipOverride[u.id] ?? u.isVip })).filter((u) => (vip ? u.isVip === (vip === 'true') : true));

  const columns: Column<AdminUser>[] = [
    { key: 'name', header: 'Name', cell: (u) => <><span className="font-medium">{u.name}</span>{u.id === me?.id && <Badge className="ml-2">You</Badge>}<span className="block break-all text-sm text-text-muted md:hidden">{u.email}</span></> },
    { key: 'email', header: 'Email', hideOnMobile: true, cell: (u) => <span className="break-all">{u.email}</span> },
    {
      key: 'role', header: 'Role', cell: (u) => {
        const g = roleGuard(guardInput(u));
        const hintId = `role-hint-${u.id}`;
        const select = <Select value={u.role} disabled={g.disabled || busy} aria-label={`Role for ${u.name}`} aria-describedby={g.reason ? hintId : undefined} onChange={(e) => askRole(u, e.target.value)} options={ROLE_OPTIONS} />;
        return <div className="space-y-1">{g.reason ? <Tooltip content={g.reason}>{select}</Tooltip> : select}{g.reason && <p id={hintId} className="text-xs text-text-muted">{g.reason}</p>}</div>;
      },
    },
    {
      key: 'active', header: 'Account', cell: (u) => {
        const g = activeGuard(guardInput(u));
        const hintId = `active-hint-${u.id}`;
        const btn = u.isActive
          ? <Button size="sm" variant="secondary" disabled={g.disabled || busy} aria-label={`Deactivate ${u.name}`} aria-describedby={g.reason ? hintId : undefined} onClick={() => askDeactivate(u)}>Deactivate</Button>
          : <Button size="sm" variant="secondary" disabled={busy} aria-label={`Reactivate ${u.name}`} onClick={() => void apply(u, { isActive: true }, `${u.name} reactivated`)}>Reactivate</Button>;
        return (
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2"><Badge tone={u.isActive ? 'success' : 'error'}>{u.isActive ? 'Active' : 'Deactivated'}</Badge>{g.reason ? <Tooltip content={g.reason}>{btn}</Tooltip> : btn}</div>
            {g.reason && <p id={hintId} className="text-xs text-text-muted">{g.reason}</p>}
          </div>
        );
      },
    },
    { key: 'vip', header: 'VIP', cell: (u) => <Switch checked={u.isVip} label={`VIP: ${u.name}`} onCheckedChange={(v) => void toggleVip(u, v)} /> },
    { key: 'login', header: 'Last sign-in', hideOnMobile: true, cell: (u) => (u.lastLoginAt ? formatDateTime(u.lastLoginAt, s.locale) : 'Never') },
  ];

  const filtered = !!(f.q || role || active || vip);
  const clear = () => setF({ q: '', role: '', active: '', vip: '' });

  return (
    <AdminPage title="Users" description="Staff and customer accounts."
      actions={<Button leadingIcon={<PlusIcon size={18} />} onClick={() => setCreating(true)}>Add staff member</Button>}>
      <FilterBar search={f.q} onSearch={(v) => setF({ q: v })} searchLabel="Search by name or email"
        selects={[
          { label: 'Role', value: role, onChange: (v) => setF({ role: v }), options: [{ value: '', label: 'All roles' }, ...ROLE_OPTIONS] },
          { label: 'Account', value: active, onChange: (v) => setF({ active: v }), options: [{ value: '', label: 'Any status' }, { value: 'true', label: 'Active' }, { value: 'false', label: 'Deactivated' }] },
          { label: 'VIP', value: vip, onChange: (v) => setF({ vip: v }), options: [{ value: '', label: 'Everyone' }, { value: 'true', label: 'VIP only' }, { value: 'false', label: 'Not VIP' }] },
        ]}
        dirty={filtered} onClear={clear} />
      <div aria-live="polite">
        <DataTable<AdminUser> caption="Users" columns={columns} rows={rows} rowKey={(u) => u.id}
          loading={res.loading} error={res.error && !res.data ? messageFor(res.error) : null} onRetry={res.refetch}
          page={page} pageCount={res.data?.totalPages ?? 1} onPageChange={(p) => setF({ page: String(p) })}
          empty={<EmptyState title={filtered ? 'No users match' : 'No users yet'} description={filtered ? 'Clear the filters to see everyone.' : undefined} action={filtered ? <Button variant="secondary" onClick={clear}>Clear filters</Button> : undefined} />} />
        {vip && res.data && res.data.totalPages > 1 && <p className="mt-2 text-sm text-text-muted">The VIP filter applies to the users on this page.</p>}
      </div>

      <CreateStaffDialog open={creating} onClose={() => setCreating(false)} onCreated={() => { setCreating(false); refresh(); }} />
      <ConfirmDialog open={!!pending} title={pending?.title ?? ''} message={pending?.message ?? ''} confirmLabel={pending?.confirm} tone={pending?.danger ? 'danger' : 'primary'} loading={busy}
        onCancel={() => setPending(null)} onConfirm={() => { if (pending) void apply(pending.user, pending.patch, pending.patch.role ? `${pending.user.name} is now ${ROLE_LABEL[pending.patch.role].toLowerCase()}` : `${pending.user.name} deactivated`); }} />
    </AdminPage>
  );
}
