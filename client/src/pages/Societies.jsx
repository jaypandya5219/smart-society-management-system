import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight, Building2, Copy, Edit3, Home, KeyRound, Mail, MapPin, Plus,
  RefreshCw, Search, ShieldAlert, Users, Wallet,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { cn, dateFmt, inr, isStrongPassword, passwordPolicy, timeAgo } from '../lib/utils';
import {
  Badge, Button, Card, DetailRow, EmptyState, Field, InfoBanner, Input, Modal,
  PageHeader, PageLoader, ProgressBar, StatCard, Textarea,
} from '../components/ui';

const emptySociety = {
  name: '', code: '', address: '', city: '', state: '', pincode: '', blocks: 'A,B,C', tagline: '',
  admin_name: '', admin_email: '', admin_phone: '', admin_password: '',
};

const emptyEdit = { name: '', address: '', city: '', state: '', pincode: '', blocks: '', tagline: '', rules: '' };

export default function Societies() {
  const { toast, systemPulse } = useApp();
  const [societies, setSocieties] = useState([]);
  const [totals, setTotals] = useState({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [tick, setTick] = useState(0);

  const [detail, setDetail] = useState(null);
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState(emptySociety);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState(null);

  const [editOpen, setEditOpen] = useState(false);
  const [editSociety, setEditSociety] = useState(null);
  const [editForm, setEditForm] = useState(emptyEdit);
  const [savingEdit, setSavingEdit] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api.get('/admin/societies');
      setSocieties(data.societies || []);
      setTotals(data.totals || {});
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);

  useEffect(() => {
    load();
  }, [load, systemPulse]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return societies;
    return societies.filter((s) => `${s.name} ${s.code} ${s.city || ''} ${s.admin?.name || ''}`.toLowerCase().includes(term));
  }, [societies, search]);

  const createSociety = async () => {
    if (!form.name.trim() || !form.code.trim()) {
      toast('Society name and unique code are required', 'error');
      return;
    }
    if (!form.admin_name.trim() || !form.admin_email.trim()) {
      toast('Society admin name and email are required', 'error');
      return;
    }
    const password = form.admin_password.trim();
    if (password && !isStrongPassword(password)) {
      toast(passwordPolicy, 'error');
      return;
    }
    setSaving(true);
    try {
      const result = await api.post('/admin/societies', {
        ...form,
        name: form.name.trim(),
        code: form.code.trim().toUpperCase(),
        admin_name: form.admin_name.trim(),
        admin_email: form.admin_email.trim(),
        admin_password: password,
      });
      setCreated({ ...result, password: result.tempPassword });
      setAddOpen(false);
      setForm(emptySociety);
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (society) => {
    setEditSociety(society);
    setEditForm({
      name: society.name || '',
      address: society.address || '',
      city: society.city || '',
      state: society.state || '',
      pincode: society.pincode || '',
      blocks: society.blocks || '',
      tagline: society.tagline || '',
      rules: society.rules || '',
    });
    setDetail(null);
    setEditOpen(true);
  };

  const updateSociety = async () => {
    if (!editSociety) return;
    setSavingEdit(true);
    try {
      const result = await api.patch(`/admin/societies/${editSociety.id}`, editForm);
      toast(result.message || 'Society updated', 'success');
      setEditOpen(false);
      setEditSociety(null);
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  if (loading) return <PageLoader rows={3} />;

  const formatAddress = (society) => [society.address, society.city, society.state, society.pincode].filter(Boolean).join(', ') || 'Address not added';

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Platform control"
        title="Societies on the platform"
        description="Onboard new communities, review occupancy and engagement, and keep every society admin account healthy."
        actions={
          <>
            <Button variant="secondary" icon={RefreshCw} onClick={() => setTick((t) => t + 1)}>Refresh</Button>
            <Button icon={Plus} onClick={() => setAddOpen(true)}>Onboard society</Button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Societies" value={totals.societies || 0} icon={Building2} accent="brand" sub="Live workspaces on the platform" />
        <StatCard label="Flats managed" value={totals.flats || 0} icon={Home} accent="sky" sub="Across every community" />
        <StatCard label="Residents & tenants" value={totals.residents || 0} icon={Users} accent="violet" sub={`${totals.visitors30 || 0} visitor entries in 30 days`} />
        <StatCard label="Collected all-time" value={inr(totals.collected || 0, true)} icon={Wallet} accent="brand" sub={`${inr(totals.dues || 0, true)} outstanding`} />
      </div>

      <Card className="card-pad">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="section-title">Society directory</h2>
            <p className="text-[10px] text-slate-500">{filtered.length} of {societies.length} communities</p>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search society, code, city, admin..." className="input h-10 w-full pl-10 sm:w-72" />
          </div>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={Building2}
            title={societies.length ? 'No societies match your search' : 'No societies onboarded yet'}
            message={societies.length ? 'Try a different society name, code or city.' : 'Create the first society and its admin account to start the platform.'}
            action={<Button size="sm" variant="soft" icon={Plus} onClick={() => setAddOpen(true)}>Onboard a society</Button>}
          />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {filtered.map((society) => {
            const occupancy = Math.round((Number(society.occupied || 0) / Math.max(1, Number(society.flats || 0))) * 100);
            const collection = Math.round((Number(society.collected || 0) / Math.max(1, Number(society.collected || 0) + Number(society.dues || 0))) * 100);
            return (
              <Card key={society.id} className="overflow-hidden" hover>
                <div className="relative overflow-hidden bg-gradient-to-br from-ink-900 via-ink-900 to-brand-900 p-5 text-white">
                  <div className="pointer-events-none absolute -right-6 -top-8 opacity-10"><Building2 className="h-36 w-36" /></div>
                  <div className="relative flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Badge className="border-white/20 bg-white/10 font-mono text-white">{society.code}</Badge>
                        <span className="text-[9px] font-semibold uppercase tracking-wider text-brand-300">{society.blocks || 'A,B,C'} blocks</span>
                      </div>
                      <h3 className="mt-2 truncate text-lg font-extrabold tracking-tight">{society.name}</h3>
                      <p className="mt-0.5 flex items-center gap-1 text-[10px] text-slate-400"><MapPin className="h-3 w-3" /> {society.city || 'City not set'}{society.state ? `, ${society.state}` : ''}</p>
                    </div>
                    <button onClick={() => setDetail(society)} className="rounded-lg border border-white/15 bg-white/[0.06] p-1.5 text-slate-300 transition hover:bg-white/[0.12] hover:text-white" title="View society">
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="relative mt-4 grid grid-cols-3 gap-2">
                    {[
                      { label: 'Flats', value: society.flats || 0 },
                      { label: 'Residents', value: society.residents || 0 },
                      { label: 'Visitors · 30d', value: society.visitors30 || 0 },
                    ].map((item) => (
                      <div key={item.label} className="rounded-lg bg-white/[0.06] px-2.5 py-2 ring-1 ring-white/[0.08]">
                        <p className="text-base font-extrabold leading-none">{item.value}</p>
                        <p className="mt-0.5 text-[8px] font-bold uppercase tracking-wider text-slate-400">{item.label}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-3 p-5">
                  <div>
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="font-semibold text-slate-500">Occupancy</span>
                      <span className="font-extrabold text-slate-800">{occupancy}%</span>
                    </div>
                    <ProgressBar value={occupancy} className="mt-1" color={occupancy >= 85 ? 'bg-emerald-500' : occupancy >= 60 ? 'bg-amber-500' : 'bg-rose-500'} />
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="font-semibold text-slate-500">Collection efficiency</span>
                      <span className="font-extrabold text-slate-800">{collection}%</span>
                    </div>
                    <ProgressBar value={collection} className="mt-1" color="bg-brand-500" />
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-100 bg-slate-50/50 p-3">
                    <div>
                      <p className="text-[8.5px] font-bold uppercase tracking-wider text-slate-400">Outstanding</p>
                      <p className="mt-0.5 text-[12px] font-extrabold text-rose-600">{inr(society.dues || 0, true)}</p>
                    </div>
                    <div>
                      <p className="text-[8.5px] font-bold uppercase tracking-wider text-slate-400">Open complaints</p>
                      <p className={cn('mt-0.5 flex items-center gap-1 text-[12px] font-extrabold', society.openComplaints ? 'text-amber-600' : 'text-emerald-600')}>
                        {society.openComplaints ? <ShieldAlert className="h-3.5 w-3.5" /> : null} {society.openComplaints || 0}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
                    <div className="min-w-0">
                      <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Society admin</p>
                      <p className="truncate text-[10.5px] font-semibold text-slate-700">{society.admin?.name || 'No active admin'}</p>
                      <p className="truncate text-[8.5px] text-slate-400">{society.admin?.email || '—'}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button size="sm" variant="secondary" onClick={() => setDetail(society)}>Details</Button>
                      <Button size="sm" variant="ghost" icon={Edit3} onClick={() => openEdit(society)}>Edit</Button>
                    </div>
                  </div>
                  <p className="text-[8.5px] text-slate-400">Last activity {society.lastActivity ? timeAgo(society.lastActivity) : '—'} · Onboarded {dateFmt(society.created_at, 'short')}</p>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <InfoBanner tone="info" title="Each society is fully isolated">
        Residents, visitors, bills, complaints and audit logs are scoped to a society. A society admin can never see another community&apos;s data; only the super admin can manage the platform.
      </InfoBanner>

      {/* Society detail */}
      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail?.name}
        description={detail ? `${detail.code} · ${detail.city || 'City not set'}` : undefined}
        icon={Building2}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDetail(null)}>Close</Button>
            {detail ? <Button icon={Edit3} onClick={() => openEdit(detail)}>Edit society</Button> : null}
          </>
        }
      >
        {detail ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-100 bg-slate-50/60 p-4">
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Tagline</p>
              <p className="mt-0.5 text-[12.5px] font-semibold text-slate-700">{detail.tagline || 'No tagline set for this community.'}</p>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { label: 'Flats', value: detail.flats || 0 },
                { label: 'Occupied', value: detail.occupied || 0 },
                { label: 'Residents', value: detail.residents || 0 },
                { label: 'Guards', value: detail.guards || 0 },
              ].map((item) => (
                <div key={item.label} className="rounded-xl bg-slate-50 p-3 text-center">
                  <p className="text-lg font-extrabold text-slate-900">{item.value}</p>
                  <p className="text-[8px] font-bold uppercase tracking-wider text-slate-400">{item.label}</p>
                </div>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-100 px-3">
                <DetailRow label="Code" value={detail.code} />
                <DetailRow label="Blocks" value={detail.blocks || '—'} />
                <DetailRow label="Visitors · 30d" value={detail.visitors30 || 0} />
                <DetailRow label="Open complaints" value={detail.openComplaints || 0} />
              </div>
              <div className="rounded-xl border border-slate-100 px-3">
                <DetailRow label="Collected" value={inr(detail.collected || 0)} />
                <DetailRow label="Outstanding" value={<span className="text-rose-600">{inr(detail.dues || 0)}</span>} />
                <DetailRow label="Onboarded" value={dateFmt(detail.created_at)} />
                <DetailRow label="Last activity" value={detail.lastActivity ? timeAgo(detail.lastActivity) : '—'} />
              </div>
            </div>

            <div className="rounded-xl border border-slate-100 p-3">
              <div className="flex items-center gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 text-brand-700"><KeyRound className="h-4 w-4" /></span>
                <div>
                  <p className="text-[8.5px] font-bold uppercase tracking-wider text-slate-400">Society administrator</p>
                  <p className="text-[11.5px] font-bold text-slate-800">{detail.admin?.name || 'No active admin'}</p>
                </div>
              </div>
              <div className="mt-1">
                <DetailRow label="Email" value={detail.admin?.email || '—'} />
                <DetailRow label="Phone" value={detail.admin?.phone || '—'} />
              </div>
            </div>

            <div className="rounded-xl border border-slate-100 p-3">
              <p className="text-[8.5px] font-bold uppercase tracking-wider text-slate-400">Address</p>
              <p className="mt-0.5 text-[10.5px] leading-relaxed text-slate-600">{formatAddress(detail)}</p>
            </div>

            {detail.rules ? (
              <div className="rounded-xl border border-slate-100 p-3">
                <p className="text-[8.5px] font-bold uppercase tracking-wider text-slate-400">Society rules</p>
                <p className="mt-0.5 whitespace-pre-wrap text-[10px] leading-relaxed text-slate-600">{detail.rules}</p>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* Create society */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Onboard a new society"
        description="The workspace and its society admin account are created instantly."
        icon={Building2}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button loading={saving} onClick={createSociety} icon={Building2}>Create society</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[1.5fr_1fr]">
            <Input label="Society name" required placeholder="e.g. Green Valley Residency" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            <Input label="Unique code" required placeholder="e.g. GV" maxLength={10} value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} />
          </div>
          <Input label="Tagline" placeholder="e.g. Green living, secure living" value={form.tagline} onChange={(e) => setForm((f) => ({ ...f, tagline: e.target.value }))} />
          <Input label="Address" placeholder="Street, area" value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} />
          <div className="grid gap-4 sm:grid-cols-3">
            <Input label="City" placeholder="Bengaluru" value={form.city} onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))} />
            <Input label="State" placeholder="Karnataka" value={form.state} onChange={(e) => setForm((f) => ({ ...f, state: e.target.value }))} />
            <Input label="Pincode" placeholder="560103" value={form.pincode} onChange={(e) => setForm((f) => ({ ...f, pincode: e.target.value.replace(/\D/g, '') }))} />
          </div>
          <Field label="Blocks" hint="Comma-separated block names, e.g. A, B, C.">
            <input className="input" placeholder="A,B,C" value={form.blocks} onChange={(e) => setForm((f) => ({ ...f, blocks: e.target.value.toUpperCase() }))} />
          </Field>

          <div className="rounded-xl border border-brand-100 bg-brand-50/40 p-3.5">
            <p className="flex items-center gap-1.5 text-[11px] font-extrabold text-brand-900"><Mail className="h-3.5 w-3.5" /> Society admin account</p>
            <p className="mt-0.5 text-[9.5px] text-brand-700">This person will manage residents, flats, billing and security for the new society.</p>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <Input label="Admin name" required placeholder="Full name" value={form.admin_name} onChange={(e) => setForm((f) => ({ ...f, admin_name: e.target.value }))} />
              <Input label="Admin email" required type="email" placeholder="admin@society.com" value={form.admin_email} onChange={(e) => setForm((f) => ({ ...f, admin_email: e.target.value }))} />
            </div>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <Input label="Admin phone" placeholder="10-digit mobile" value={form.admin_phone} onChange={(e) => setForm((f) => ({ ...f, admin_phone: e.target.value.replace(/[^\d+]/g, '') }))} />
              <Input label="Temporary password (optional)" placeholder="Leave blank to auto-generate" value={form.admin_password} onChange={(e) => setForm((f) => ({ ...f, admin_password: e.target.value }))} />
            </div>
            <p className="mt-2 text-[9px] leading-relaxed text-brand-700">If you leave the password blank, a random one will be generated and shown once. Custom passwords need 8+ characters with mixed case, a number and a symbol.</p>
          </div>

          <InfoBanner tone="warning" title="You will need to add flats next">
            A new society starts with zero flats. Ask the society admin to add blocks and flats from Flats &amp; Occupancy before inviting residents.
          </InfoBanner>
        </div>
      </Modal>

      {/* Created credentials */}
      <Modal
        open={Boolean(created)}
        onClose={() => setCreated(null)}
        title="Society onboarded"
        description={created?.society?.name}
        icon={Building2}
        size="md"
        footer={<Button onClick={() => setCreated(null)}>Done</Button>}
      >
        {created ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 text-center">
              <Building2 className="mx-auto h-8 w-8 text-emerald-600" />
              <p className="mt-2 text-sm font-extrabold text-emerald-900">{created.society.name} is live</p>
              <p className="text-[10.5px] text-emerald-700">The admin can sign in immediately and start adding flats.</p>
            </div>
            <div className="rounded-xl border border-slate-200 p-3">
              <DetailRow label="Society code" value={created.society.code} />
              <DetailRow label="Admin" value={created.admin?.name || form.admin_name} />
              <DetailRow
                label="Email"
                value={<span className="flex items-center gap-1 font-mono text-[10px]">{created.admin?.email}<button onClick={() => { navigator.clipboard?.writeText(created.admin?.email || ''); toast('Email copied', 'info'); }}><Copy className="h-3 w-3" /></button></span>}
              />
              <DetailRow
                label="Temporary password"
                value={<span className="flex items-center gap-1 font-mono text-[10px] font-bold text-brand-700">{created.password}<button onClick={() => { navigator.clipboard?.writeText(created.password); toast('Password copied', 'info'); }}><Copy className="h-3 w-3" /></button></span>}
              />
              <DetailRow label="Starting flats" value="0" />
            </div>
            <p className="text-center text-[9.5px] text-slate-400">Share these credentials securely. The admin should change the password from Profile after the first sign-in.</p>
          </div>
        ) : null}
      </Modal>

      {/* Edit society */}
      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={editSociety ? `Edit ${editSociety.name}` : 'Edit society'}
        description="Update community details and the rules shown to residents."
        icon={Edit3}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button loading={savingEdit} onClick={updateSociety}>Save changes</Button>
          </>
        }
      >
        {editSociety ? (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-[1.5fr_1fr]">
              <Input label="Society name" value={editForm.name} onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))} />
              <Field label="Society code">
                <div className="flex h-10 items-center rounded-xl border border-slate-200 bg-slate-50 px-3.5 font-mono text-[12px] font-bold text-slate-500">{editSociety.code}</div>
              </Field>
            </div>
            <Input label="Tagline" value={editForm.tagline} onChange={(e) => setEditForm((f) => ({ ...f, tagline: e.target.value }))} />
            <Input label="Address" value={editForm.address} onChange={(e) => setEditForm((f) => ({ ...f, address: e.target.value }))} />
            <div className="grid gap-4 sm:grid-cols-3">
              <Input label="City" value={editForm.city} onChange={(e) => setEditForm((f) => ({ ...f, city: e.target.value }))} />
              <Input label="State" value={editForm.state} onChange={(e) => setEditForm((f) => ({ ...f, state: e.target.value }))} />
              <Input label="Pincode" value={editForm.pincode} onChange={(e) => setEditForm((f) => ({ ...f, pincode: e.target.value.replace(/\D/g, '') }))} />
            </div>
            <Input label="Blocks" value={editForm.blocks} onChange={(e) => setEditForm((f) => ({ ...f, blocks: e.target.value.toUpperCase() }))} />
            <Textarea label="Society rules" rows={5} placeholder="Quiet hours, visitor policy, pet rules, parking rules..." value={editForm.rules} onChange={(e) => setEditForm((f) => ({ ...f, rules: e.target.value }))} />
            <div className="flex items-start gap-2 rounded-xl border border-amber-100 bg-amber-50/60 p-3">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
              <p className="text-[10px] leading-relaxed text-amber-900">Changing the society name updates gate passes, receipts and resident screens immediately. The society code is permanent and cannot be edited.</p>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
