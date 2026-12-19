import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck, Copy, Download, Edit3, Mail, Phone, Plus, RefreshCw, Search,
  ShieldCheck, UserCheck, UserRound, UserX, Users, Wrench,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { cn, dateFmt, initials, isStrongPassword, passwordPolicy, timeAgo, titleCase } from '../lib/utils';
import {
  Avatar, Badge, Button, Card, DetailRow, EmptyState, Field, InfoBanner, Input,
  Modal, PageHeader, PageLoader, SectionHeader, Select, StatCard, Tabs,
} from '../components/ui';

const roleMeta = {
  resident: { label: 'Resident owner', variant: 'brand', icon: UserRound },
  tenant: { label: 'Tenant', variant: 'info', icon: UserRound },
  committee: { label: 'Committee', variant: 'violet', icon: ShieldCheck },
  guard: { label: 'Security guard', variant: 'warning', icon: ShieldCheck },
  admin: { label: 'Society admin', variant: 'danger', icon: BadgeCheck },
};

const roleFilters = [
  { id: 'all', label: 'Everyone' },
  { id: 'resident', label: 'Residents' },
  { id: 'tenant', label: 'Tenants' },
  { id: 'committee', label: 'Committee' },
  { id: 'guard', label: 'Guards' },
];

const emptyForm = { name: '', email: '', phone: '', password: '', role: 'resident', flat_id: '', occupation: '' };

export default function Residents() {
  const { user, toast, systemPulse } = useApp();
  const isAdmin = user?.role === 'admin';
  const isCommittee = user?.role === 'committee';

  const [users, setUsers] = useState([]);
  const [counts, setCounts] = useState({});
  const [flats, setFlats] = useState([]);
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState('all');
  const [status, setStatus] = useState('active');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [tick, setTick] = useState(0);

  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [credentials, setCredentials] = useState(null);

  const [editUser, setEditUser] = useState(null);
  const [editForm, setEditForm] = useState({ name: '', phone: '', occupation: '', role: 'resident', flat_id: '', is_active: 1 });
  const [savingEdit, setSavingEdit] = useState(false);

  const [toggleTarget, setToggleTarget] = useState(null);
  const [toggling, setToggling] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (role !== 'all') params.set('role', role);
    if (status !== 'all') params.set('status', status);
    if (debounced) params.set('q', debounced);
    try {
      const [userData, flatData] = await Promise.all([
        api.get(`/admin/users?${params.toString()}`),
        api.get('/admin/flats?status=all'),
      ]);
      setUsers(userData.users || []);
      setCounts(userData.counts || {});
      setFlats(flatData.flats || []);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, status, debounced, tick]);

  useEffect(() => {
    load();
  }, [load, systemPulse]);

  const totalPeople = Object.values(counts).reduce((s, n) => s + Number(n || 0), 0);

  const openEdit = (person) => {
    setEditUser(person);
    setEditForm({
      name: person.name || '', phone: person.phone || '', occupation: person.occupation || '',
      role: person.role || 'resident', flat_id: person.flat_id ? String(person.flat_id) : '', is_active: person.is_active ? 1 : 0,
    });
  };

  const createUser = async () => {
    if (!form.name.trim() || !form.email.trim()) {
      toast('Name and email are required', 'error');
      return;
    }
    if (['resident', 'tenant', 'committee'].includes(form.role) && !form.flat_id) {
      toast('Choose a flat for this resident', 'error');
      return;
    }
    if (form.password && !isStrongPassword(form.password)) {
      toast(passwordPolicy, 'error');
      return;
    }
    setSaving(true);
    try {
      const result = await api.post('/admin/users', { ...form, flat_id: form.flat_id ? Number(form.flat_id) : undefined });
      toast(result.message || 'Resident created', 'success');
      setAddOpen(false);
      setCredentials({ email: result.user.email, password: result.tempPassword, user: result.user });
      setForm(emptyForm);
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const updateUser = async () => {
    if (!editUser) return;
    setSavingEdit(true);
    try {
      const payload = { ...editForm };
      payload.is_active = Number(payload.is_active);
      if (isAdmin && payload.flat_id !== undefined) payload.flat_id = payload.flat_id ? Number(payload.flat_id) : null;
      if (isCommittee) {
        delete payload.role;
        delete payload.flat_id;
      }
      const result = await api.patch(`/admin/users/${editUser.id}`, payload);
      toast(result.message || 'Resident updated', 'success');
      setEditUser(null);
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const toggleActive = async () => {
    if (!toggleTarget) return;
    setToggling(true);
    try {
      const result = await api.patch(`/admin/users/${toggleTarget.id}`, { is_active: toggleTarget.is_active ? 0 : 1 });
      toast(`${toggleTarget.name} ${toggleTarget.is_active ? 'deactivated' : 'reactivated'}`, 'success');
      setToggleTarget(null);
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setToggling(false);
    }
  };

  const exportReport = async () => {
    try {
      await api.download('/admin/reports?type=residents', `residents-${new Date().toISOString().slice(0, 10)}.csv`);
      toast('Resident directory exported', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const stats = useMemo(() => [
    { label: 'Resident owners', value: counts.resident || 0, icon: UserRound, accent: 'brand', sub: 'Verified flat owners' },
    { label: 'Tenants', value: counts.tenant || 0, icon: Users, accent: 'sky', sub: 'Rented households' },
    { label: 'Committee', value: counts.committee || 0, icon: ShieldCheck, accent: 'violet', sub: 'Elected members' },
    { label: 'Security guards', value: counts.guard || 0, icon: ShieldCheck, accent: 'amber', sub: 'Gate and patrol staff' },
  ], [counts]);

  const tabs = useMemo(() => roleFilters.map((r) => ({ ...r, count: r.id === 'all' ? totalPeople : counts[r.id] || 0 })), [counts, totalPeople]);

  if (loading) return <PageLoader rows={3} />;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="People directory"
        title="Residents & Staff"
        description="A single verified record for every owner, tenant, committee member and guard in the society."
        actions={
          <>
            <Button variant="secondary" icon={Download} onClick={exportReport}>Export CSV</Button>
            <Button variant="secondary" icon={RefreshCw} onClick={() => setTick((t) => t + 1)}>Refresh</Button>
            {isAdmin ? <Button icon={Plus} onClick={() => setAddOpen(true)}>Add resident</Button> : null}
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => <StatCard key={stat.label} {...stat} />)}
      </div>

      {isCommittee ? (
        <InfoBanner tone="info" title="Committee access">
          You can view the full resident directory and edit resident and tenant contact details. Adding accounts, changing roles and deactivating users is reserved for the society admin.
        </InfoBanner>
      ) : null}

      <Card className="overflow-hidden">
        <div className="border-b border-slate-100 p-4">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <Tabs tabs={tabs} active={role} onChange={setRole} />
            <div className="flex flex-wrap items-center gap-2">
              <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-10 w-[140px]">
                <option value="active">Active only</option>
                <option value="inactive">Inactive</option>
                <option value="all">All statuses</option>
              </Select>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, flat, phone..." className="input h-10 w-full pl-10 sm:w-64" />
              </div>
            </div>
          </div>
        </div>

        {users.length === 0 ? (
          <EmptyState icon={UserRound} title="No people match this view" message="Try another role, status or search term." action={isAdmin ? <Button size="sm" variant="soft" icon={Plus} onClick={() => setAddOpen(true)}>Add a resident</Button> : null} />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>Person</th><th>Contact</th><th>Flat</th><th>Role</th><th>Status</th><th>Joined</th><th className="text-right">Actions</th></tr>
              </thead>
              <tbody>
                {users.map((person) => {
                  const meta = roleMeta[person.role] || roleMeta.resident;
                  return (
                    <tr key={person.id}>
                      <td>
                        <div className="flex items-center gap-2.5">
                          <Avatar name={person.name} src={person.avatar} size="sm" />
                          <div className="min-w-0">
                            <p className="flex items-center gap-1 truncate text-[11.5px] font-bold text-slate-800">{person.name}{person.id === user?.id ? <Badge variant="brand">You</Badge> : null}</p>
                            <p className="max-w-[180px] truncate text-[9px] text-slate-400">{person.email}</p>
                          </div>
                        </div>
                      </td>
                      <td>
                        <p className="flex items-center gap-1 text-[10px] text-slate-600"><Phone className="h-2.5 w-2.5 text-slate-400" /> {person.phone || '—'}</p>
                        {person.occupation ? <p className="text-[9px] text-slate-400">{person.occupation}</p> : null}
                      </td>
                      <td>
                        {person.flat ? (
                          <div>
                            <p className="text-[11px] font-bold text-slate-800">{person.flat}</p>
                            <p className="text-[9px] text-slate-400">{titleCase(person.flat_status || 'occupied')}</p>
                          </div>
                        ) : <span className="text-[10px] text-slate-400">Society office</span>}
                      </td>
                      <td><Badge variant={meta.variant}><meta.icon className="h-3 w-3" /> {meta.label}</Badge></td>
                      <td><Badge variant={person.is_active ? 'success' : 'neutral'} dot>{person.is_active ? 'Active' : 'Inactive'}</Badge></td>
                      <td className="whitespace-nowrap text-[10px] text-slate-500">{dateFmt(person.created_at, 'short')}</td>
                      <td>
                        <div className="flex items-center justify-end gap-1">
                          {(isAdmin || (isCommittee && ['resident', 'tenant'].includes(person.role))) ? (
                            <>
                              <button onClick={() => openEdit(person)} className="rounded-lg p-1.5 text-slate-400 hover:bg-brand-50 hover:text-brand-700" title="Edit"><Edit3 className="h-3.5 w-3.5" /></button>
                              {isAdmin ? (
                                <button onClick={() => setToggleTarget(person)} className={cn('rounded-lg p-1.5', person.is_active ? 'text-slate-400 hover:bg-rose-50 hover:text-rose-600' : 'text-slate-400 hover:bg-emerald-50 hover:text-emerald-600')} title={person.is_active ? 'Deactivate' : 'Reactivate'}>
                                  {person.is_active ? <UserX className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
                                </button>
                              ) : null}
                            </>
                          ) : <span className="text-[9px] text-slate-300">—</span>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/50 px-4 py-3">
          <p className="text-[10px] font-medium text-slate-500">Showing {users.length} of {totalPeople} active people</p>
          <span className="flex items-center gap-1.5 text-[9px] text-slate-400"><ShieldCheck className="h-3 w-3" /> All accounts are verified by the society office</span>
        </div>
      </Card>

      {/* Add resident */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add a resident or staff member"
        description="An account is created instantly and the person receives a welcome notification."
        icon={Plus}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button loading={saving} onClick={createUser}>Create account</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Full name" required placeholder="e.g. Ananya Sharma" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            <Input label="Email" required type="email" placeholder="name@example.com" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Phone" placeholder="10-digit mobile" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value.replace(/[^\d+]/g, '') }))} />
            <Input label="Occupation (optional)" placeholder="e.g. Software engineer" value={form.occupation} onChange={(e) => setForm((f) => ({ ...f, occupation: e.target.value }))} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="Role" value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}>
              <option value="resident">Resident owner</option>
              <option value="tenant">Tenant</option>
              <option value="committee">Committee member</option>
              <option value="guard">Security guard</option>
            </Select>
            {['resident', 'tenant', 'committee'].includes(form.role) ? (
              <Select label="Flat" required value={form.flat_id} onChange={(e) => setForm((f) => ({ ...f, flat_id: e.target.value }))}>
                <option value="">Select flat</option>
                {flats.map((flat) => (
                  <option key={flat.id} value={flat.id}>
                    {flat.label || `${flat.block}-${flat.flat_number}`} · {flat.owner_name || flat.tenant_name || 'Vacant'} · {titleCase(flat.status)}
                  </option>
                ))}
              </Select>
            ) : (
              <Field label="Work location">
                <div className="flex h-10 items-center rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-[12px] font-semibold text-slate-600">Main gate / patrol</div>
              </Field>
            )}
          </div>
          <Input label="Temporary password (optional)" placeholder="Leave blank to auto-generate" value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} />
          <InfoBanner tone="info" title="What happens next?">
            The new account can sign in immediately. If you leave the password blank, a random one is generated and shown once. Custom passwords need 8+ characters with mixed case, a number and a symbol. Ask the person to change it from Profile.
          </InfoBanner>
        </div>
      </Modal>

      {/* Credentials */}
      <Modal
        open={Boolean(credentials)}
        onClose={() => setCredentials(null)}
        title="Account created"
        description={credentials?.user?.name}
        icon={UserCheck}
        size="md"
        footer={<Button onClick={() => setCredentials(null)}>Done</Button>}
      >
        {credentials ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 text-center">
              <UserCheck className="mx-auto h-8 w-8 text-emerald-600" />
              <p className="mt-2 text-sm font-extrabold text-emerald-900">The account is ready to use</p>
              <p className="text-[10.5px] text-emerald-700">Share these credentials in person or via a secure message.</p>
            </div>
            <div className="rounded-xl border border-slate-200 p-3">
              <DetailRow label="Email" value={<span className="flex items-center gap-1 font-mono text-[10px]">{credentials.email} <button onClick={() => { navigator.clipboard?.writeText(credentials.email); toast('Email copied', 'info'); }}><Copy className="h-3 w-3" /></button></span>} />
              <DetailRow label="Temporary password" value={<span className="flex items-center gap-1 font-mono text-[10px] font-bold text-brand-700">{credentials.password} <button onClick={() => { navigator.clipboard?.writeText(credentials.password); toast('Password copied', 'info'); }}><Copy className="h-3 w-3" /></button></span>} />
              <DetailRow label="Role" value={titleCase(credentials.user.role)} />
              <DetailRow label="Flat" value={credentials.user.flat || '—'} />
            </div>
            <p className="text-center text-[9.5px] text-slate-400">The password is shown only once. A welcome notification has been sent to the new account.</p>
          </div>
        ) : null}
      </Modal>

      {/* Edit user */}
      <Modal
        open={Boolean(editUser)}
        onClose={() => setEditUser(null)}
        title="Edit person"
        description={editUser ? `${editUser.name} · ${editUser.email}` : undefined}
        icon={Edit3}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditUser(null)}>Cancel</Button>
            <Button loading={savingEdit} onClick={updateUser}>Save changes</Button>
          </>
        }
      >
        {editUser ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-3">
              <Avatar name={editUser.name} src={editUser.avatar} size="md" />
              <div>
                <p className="text-[12px] font-bold text-slate-800">{editUser.name}</p>
                <p className="text-[10px] text-slate-500">{editUser.flat || titleCase(editUser.role)}</p>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Full name" value={editForm.name} onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))} />
              <Input label="Phone" value={editForm.phone} onChange={(e) => setEditForm((f) => ({ ...f, phone: e.target.value.replace(/[^\d+]/g, '') }))} />
            </div>
            <Input label="Occupation" value={editForm.occupation} onChange={(e) => setEditForm((f) => ({ ...f, occupation: e.target.value }))} />
            {isAdmin ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Select label="Role" value={editForm.role} onChange={(e) => setEditForm((f) => ({ ...f, role: e.target.value }))}>
                  <option value="resident">Resident owner</option>
                  <option value="tenant">Tenant</option>
                  <option value="committee">Committee member</option>
                  <option value="guard">Security guard</option>
                </Select>
                <Select label="Flat" value={editForm.flat_id} onChange={(e) => setEditForm((f) => ({ ...f, flat_id: e.target.value }))}>
                  <option value="">No flat</option>
                  {flats.map((flat) => <option key={flat.id} value={flat.id}>{flat.label || `${flat.block}-${flat.flat_number}`} · {flat.owner_name || flat.tenant_name || 'Vacant'}</option>)}
                </Select>
              </div>
            ) : null}
            <InfoBanner tone="warning" title="Changing roles">
              Updating a role changes what the person can access immediately. Use the deactivate action for residents who move out instead of deleting their history.
            </InfoBanner>
          </div>
        ) : null}
      </Modal>

      {/* Toggle account */}
      <Modal
        open={Boolean(toggleTarget)}
        onClose={() => setToggleTarget(null)}
        title={toggleTarget?.is_active ? 'Deactivate this account?' : 'Reactivate this account?'}
        description={toggleTarget ? `${toggleTarget.name} · ${toggleTarget.flat || titleCase(toggleTarget.role)}` : undefined}
        icon={toggleTarget?.is_active ? UserX : UserCheck}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setToggleTarget(null)}>Cancel</Button>
            <Button variant={toggleTarget?.is_active ? 'danger' : 'primary'} loading={toggling} onClick={toggleActive}>
              {toggleTarget?.is_active ? 'Deactivate account' : 'Reactivate account'}
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-slate-600">
          {toggleTarget?.is_active
            ? 'The person will no longer be able to sign in. Their historical bills, complaints and visitor records are retained for audit purposes.'
            : 'The person will regain access with their existing password. Consider sharing a password reset if needed.'}
        </p>
      </Modal>
    </div>
  );
}
