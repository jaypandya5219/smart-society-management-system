import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2, Car, CheckCircle2, Download, DoorOpen, Edit3, Home, Info, Plus,
  RefreshCw, Search, ShieldCheck, Users, Wallet,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { inr, titleCase, statusVariant } from '../lib/utils';
import {
  Badge, Button, Card, DetailRow, EmptyState, Field, InfoBanner, Input, Modal,
  PageHeader, PageLoader, ProgressBar, SectionHeader, Select, StatCard, Tabs,
} from '../components/ui';

const flatTypes = ['1 RK', '1 BHK', '2 BHK', '3 BHK', '4 BHK', 'Penthouse', 'Studio'];

const emptyFlat = {
  block: '', flat_number: '', floor: '', type: '2 BHK', area: '', maintenance_amount: 2500,
};

export default function Flats() {
  const { user, toast, systemPulse } = useApp();
  const isAdmin = user?.role === 'admin';

  const [flats, setFlats] = useState([]);
  const [summary, setSummary] = useState({});
  const [blocks, setBlocks] = useState([]);
  const [people, setPeople] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  const [block, setBlock] = useState('all');
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');

  const [detail, setDetail] = useState(null);
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState(emptyFlat);
  const [saving, setSaving] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const [editFlat, setEditFlat] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [savingEdit, setSavingEdit] = useState(false);

  const load = useCallback(async () => {
    try {
      const [flatData, userData] = await Promise.all([
        api.get('/admin/flats?status=all'),
        api.get('/admin/users?status=all'),
      ]);
      setFlats(flatData.flats || []);
      setSummary(flatData.summary || {});
      setBlocks(flatData.blocks || []);
      setPeople(userData.users || []);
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

  const owners = useMemo(
    () => people.filter((p) => ['resident', 'committee'].includes(p.role) && p.is_active),
    [people]
  );
  const tenants = useMemo(
    () => people.filter((p) => p.role === 'tenant' && p.is_active),
    [people]
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return flats.filter((flat) => {
      if (block !== 'all' && flat.block !== block) return false;
      if (status !== 'all' && flat.status !== status) return false;
      if (!term) return true;
      return `${flat.label} ${flat.owner_name || ''} ${flat.tenant_name || ''} ${flat.type || ''}`
        .toLowerCase()
        .includes(term);
    });
  }, [flats, block, status, search]);

  const openAdd = () => {
    setForm({ ...emptyFlat, block: blocks[0] || 'A' });
    setAddOpen(true);
  };

  const createFlat = async () => {
    if (!form.block.trim() || !form.flat_number.trim()) {
      toast('Block and flat number are required', 'error');
      return;
    }
    setSaving(true);
    try {
      const result = await api.post('/admin/flats', {
        block: form.block.trim().toUpperCase(),
        flat_number: form.flat_number.trim(),
        floor: form.floor === '' ? null : Number(form.floor),
        type: form.type,
        area: form.area === '' ? null : Number(form.area),
        maintenance_amount: Number(form.maintenance_amount) || 2500,
      });
      toast(result.message || 'Flat added', 'success');
      setAddOpen(false);
      setForm(emptyFlat);
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (flat) => {
    setEditFlat(flat);
    setEditForm({
      flat_number: flat.flat_number,
      type: flat.type || '2 BHK',
      area: flat.area ?? '',
      maintenance_amount: flat.maintenance_amount ?? 2500,
      status: flat.status || 'vacant',
      owner_id: flat.owner_id ? String(flat.owner_id) : '',
      tenant_id: flat.tenant_id ? String(flat.tenant_id) : '',
    });
    setDetail(null);
    setEditOpen(true);
  };

  const saveEdit = async () => {
    if (!editFlat) return;
    setSavingEdit(true);
    try {
      const result = await api.patch(`/admin/flats/${editFlat.id}`, {
        flat_number: editForm.flat_number,
        type: editForm.type,
        area: editForm.area === '' ? null : Number(editForm.area),
        maintenance_amount: Number(editForm.maintenance_amount) || 0,
        status: editForm.status,
        owner_id: editForm.owner_id ? Number(editForm.owner_id) : null,
        tenant_id: editForm.tenant_id ? Number(editForm.tenant_id) : null,
      });
      toast(result.message || 'Flat updated', 'success');
      setEditOpen(false);
      setEditFlat(null);
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const exportReport = async () => {
    try {
      await api.download('/admin/reports?type=flats', `flats-${new Date().toISOString().slice(0, 10)}.csv`);
      toast('Flat inventory exported', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  if (loading) return <PageLoader rows={3} />;

  const occupancy = summary.occupancyRate || 0;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Society inventory"
        title="Flats & Occupancy"
        description="Every flat, owner, tenant and outstanding due in one live register. Keep occupancy accurate so billing and gate approvals stay in sync."
        actions={
          <>
            <Button variant="secondary" icon={Download} onClick={exportReport}>Export CSV</Button>
            <Button variant="secondary" icon={RefreshCw} onClick={() => setTick((t) => t + 1)}>Refresh</Button>
            {isAdmin ? <Button icon={Plus} onClick={openAdd}>Add flat</Button> : null}
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total flats" value={summary.total || 0} icon={Building2} accent="brand" sub={`${blocks.length} blocks in the society`} />
        <StatCard label="Owner occupied" value={summary.occupied || 0} icon={Home} accent="sky" sub="Verified resident owners" />
        <StatCard label="Rented" value={summary.rented || 0} icon={Wallet} accent="violet" sub="Tenant households" />
        <StatCard label="Vacant" value={summary.vacant || 0} icon={DoorOpen} accent={summary.vacant ? 'amber' : 'brand'} sub="Ready for onboarding" />
      </div>

      <Card className="card-pad">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <SectionHeader title="Occupancy at a glance" subtitle={`${occupiedCount(summary)} of ${summary.total || 0} flats are occupied`} className="mb-0" />
          <Badge variant={occupancy >= 90 ? 'success' : occupancy >= 70 ? 'warning' : 'danger'}>{occupancy}% occupancy</Badge>
        </div>
        <ProgressBar value={occupancy} className="mt-3" color={occupancy >= 90 ? 'bg-emerald-500' : occupancy >= 70 ? 'bg-amber-500' : 'bg-rose-500'} />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[9.5px] font-semibold text-slate-400">
          <span>{summary.occupied || 0} owner occupied · {summary.rented || 0} rented · {summary.vacant || 0} vacant</span>
          <span>Maintenance defaulters are highlighted in the dues column</span>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <h2 className="section-title">Flat register</h2>
            <p className="text-[10px] text-slate-500">Showing {filtered.length} of {flats.length} flats</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={block} onChange={(e) => setBlock(e.target.value)} className="h-10 w-[120px]">
              <option value="all">All blocks</option>
              {blocks.map((b) => <option key={b} value={b}>Block {b}</option>)}
            </Select>
            <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-10 w-[130px]">
              <option value="all">All statuses</option>
              <option value="occupied">Occupied</option>
              <option value="rented">Rented</option>
              <option value="vacant">Vacant</option>
            </Select>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search flat, owner, tenant..."
                className="input h-10 w-full pl-10 sm:w-64"
              />
            </div>
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={Building2}
            title="No flats match this view"
            message="Try another block, status or search term."
            action={isAdmin ? <Button size="sm" variant="soft" icon={Plus} onClick={openAdd}>Add a flat</Button> : null}
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Flat</th>
                  <th>Type</th>
                  <th>Owner</th>
                  <th>Tenant</th>
                  <th>Maintenance</th>
                  <th>Outstanding</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((flat) => (
                  <tr key={flat.id}>
                    <td>
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                          <Home className="h-4 w-4" />
                        </span>
                        <div>
                          <p className="text-[11.5px] font-extrabold text-slate-800">{flat.label}</p>
                          <p className="text-[9px] text-slate-400">Floor {flat.floor ?? '—'}{flat.area ? ` · ${flat.area} sq.ft` : ''}</p>
                        </div>
                      </div>
                    </td>
                    <td className="text-[10.5px] font-semibold text-slate-600">{flat.type || '—'}</td>
                    <td>
                      {flat.owner_name ? (
                        <>
                          <p className="text-[10.5px] font-semibold text-slate-700">{flat.owner_name}</p>
                          <p className="text-[9px] text-slate-400">{flat.owner_phone || flat.owner_email || 'No contact'}</p>
                        </>
                      ) : <span className="text-[9.5px] text-slate-300">Unassigned</span>}
                    </td>
                    <td>
                      {flat.tenant_name ? (
                        <>
                          <p className="text-[10.5px] font-semibold text-slate-700">{flat.tenant_name}</p>
                          <p className="text-[9px] text-slate-400">{flat.tenant_phone || flat.tenant_email || 'No contact'}</p>
                        </>
                      ) : <span className="text-[9.5px] text-slate-300">—</span>}
                    </td>
                    <td className="whitespace-nowrap text-[10.5px] font-semibold text-slate-700">{inr(flat.maintenance_amount)}<span className="text-[8.5px] font-normal text-slate-400"> /mo</span></td>
                    <td>
                      {Number(flat.dues) > 0 ? (
                        <span className="text-[10.5px] font-extrabold text-rose-600">{inr(flat.dues, true)}</span>
                      ) : (
                        <span className="flex items-center gap-1 text-[9.5px] font-semibold text-emerald-600"><CheckCircle2 className="h-3 w-3" /> Clear</span>
                      )}
                    </td>
                    <td><Badge variant={statusVariant(flat.status)} dot>{titleCase(flat.status)}</Badge></td>
                    <td>
                      <div className="flex items-center justify-end gap-1">
                        <button onClick={() => setDetail(flat)} className="rounded-lg p-1.5 text-slate-400 hover:bg-brand-50 hover:text-brand-700" title="View flat">
                          <Users className="h-3.5 w-3.5" />
                        </button>
                        {isAdmin ? (
                          <button onClick={() => openEdit(flat)} className="rounded-lg p-1.5 text-slate-400 hover:bg-brand-50 hover:text-brand-700" title="Edit flat">
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/50 px-4 py-3">
          <p className="text-[10px] font-medium text-slate-500">{filtered.length} flats listed</p>
          <span className="flex items-center gap-1.5 text-[9px] text-slate-400"><ShieldCheck className="h-3 w-3" /> Occupancy changes are logged in the audit trail</span>
        </div>
      </Card>

      {!isAdmin ? (
        <InfoBanner tone="info" title="Read-only inventory">
          Committee members can review the flat register and export reports. Adding flats and assigning owners is reserved for the society admin.
        </InfoBanner>
      ) : null}

      {/* Flat detail */}
      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail ? `Flat ${detail.label}` : 'Flat'}
        description={detail ? `${detail.type || 'Flat'} · Floor ${detail.floor ?? '—'}${detail.area ? ` · ${detail.area} sq.ft` : ''}` : undefined}
        icon={Home}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDetail(null)}>Close</Button>
            {isAdmin && detail ? <Button icon={Edit3} onClick={() => openEdit(detail)}>Edit flat</Button> : null}
          </>
        }
      >
        {detail ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-2xl border border-slate-100 bg-slate-50/60 p-4">
              <div>
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Monthly maintenance</p>
                <p className="mt-0.5 text-lg font-extrabold text-slate-900">{inr(detail.maintenance_amount)}</p>
              </div>
              <Badge variant={statusVariant(detail.status)} dot>{titleCase(detail.status)}</Badge>
            </div>

            <div className="rounded-xl border border-slate-100 px-3">
              <DetailRow label="Owner" value={detail.owner_name || 'Unassigned'} />
              <DetailRow label="Owner contact" value={detail.owner_phone || detail.owner_email || '—'} />
              <DetailRow label="Tenant" value={detail.tenant_name || '—'} />
              <DetailRow label="Tenant contact" value={detail.tenant_phone || detail.tenant_email || '—'} />
              <DetailRow label="Registered vehicles" value={<span className="flex items-center justify-end gap-1"><Car className="h-3 w-3" /> {detail.vehicle_count || 0}</span>} />
              <DetailRow label="Outstanding dues" value={<span className={Number(detail.dues) > 0 ? 'text-rose-600' : 'text-emerald-600'}>{inr(detail.dues || 0)}</span>} />
            </div>

            <div className="flex items-start gap-2 rounded-xl border border-brand-100 bg-brand-50/50 p-3">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-700" />
              <p className="text-[10px] leading-relaxed text-brand-900">
                Assigning an owner or tenant updates the person&apos;s linked flat instantly. Their visitor approvals, bills and complaints follow the new flat record.
              </p>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Add flat */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add a flat to the register"
        description="The flat becomes available for owner onboarding and billing immediately."
        icon={Plus}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button loading={saving} onClick={createFlat}>Add flat</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Block" required placeholder="e.g. A" maxLength={4} value={form.block} onChange={(e) => setForm((f) => ({ ...f, block: e.target.value.toUpperCase() }))} />
            <Input label="Flat number" required placeholder="e.g. 101" value={form.flat_number} onChange={(e) => setForm((f) => ({ ...f, flat_number: e.target.value }))} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Floor" type="number" min="0" placeholder="e.g. 1" value={form.floor} onChange={(e) => setForm((f) => ({ ...f, floor: e.target.value }))} />
            <Select label="Configuration" value={form.type} onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}>
              {flatTypes.map((type) => <option key={type} value={type}>{type}</option>)}
            </Select>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Area (sq.ft)" type="number" min="0" placeholder="e.g. 1150" value={form.area} onChange={(e) => setForm((f) => ({ ...f, area: e.target.value }))} />
            <Input label="Monthly maintenance (₹)" type="number" min="0" value={form.maintenance_amount} onChange={(e) => setForm((f) => ({ ...f, maintenance_amount: e.target.value }))} />
          </div>
          <InfoBanner tone="success" title="Vacant flats are visible at registration">
            New residents can claim a vacant flat during self-registration. You can also assign an owner or tenant from the flat register after creating it.
          </InfoBanner>
        </div>
      </Modal>

      {/* Edit flat */}
      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={editFlat ? `Edit flat ${editFlat.label}` : 'Edit flat'}
        description="Assign residents, update maintenance and manage occupancy."
        icon={Edit3}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button loading={savingEdit} onClick={saveEdit}>Save changes</Button>
          </>
        }
      >
        {editFlat ? (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Flat number" value={editForm.flat_number} onChange={(e) => setEditForm((f) => ({ ...f, flat_number: e.target.value }))} />
              <Select label="Configuration" value={editForm.type} onChange={(e) => setEditForm((f) => ({ ...f, type: e.target.value }))}>
                {flatTypes.map((type) => <option key={type} value={type}>{type}</option>)}
              </Select>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Area (sq.ft)" type="number" min="0" value={editForm.area} onChange={(e) => setEditForm((f) => ({ ...f, area: e.target.value }))} />
              <Input label="Monthly maintenance (₹)" type="number" min="0" value={editForm.maintenance_amount} onChange={(e) => setEditForm((f) => ({ ...f, maintenance_amount: e.target.value }))} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Select label="Owner" value={editForm.owner_id} onChange={(e) => setEditForm((f) => ({ ...f, owner_id: e.target.value }))}>
                <option value="">Unassigned</option>
                {owners.map((owner) => (
                  <option key={owner.id} value={owner.id}>{owner.name} · {owner.flat || 'No flat'}</option>
                ))}
              </Select>
              <Select label="Tenant" value={editForm.tenant_id} onChange={(e) => setEditForm((f) => ({ ...f, tenant_id: e.target.value }))}>
                <option value="">No tenant</option>
                {tenants.map((tenant) => (
                  <option key={tenant.id} value={tenant.id}>{tenant.name} · {tenant.flat || 'No flat'}</option>
                ))}
              </Select>
            </div>
            <Select label="Occupancy status" value={editForm.status} onChange={(e) => setEditForm((f) => ({ ...f, status: e.target.value }))}>
              <option value="occupied">Occupied by owner</option>
              <option value="rented">Rented to a tenant</option>
              <option value="vacant">Vacant</option>
            </Select>
            {editForm.tenant_id ? (
              <InfoBanner tone="info" title="Tenant assignment">
                Assigning a tenant marks this flat as rented. The tenant gains access to visitor approvals, notices, community and their linked bills.
              </InfoBanner>
            ) : null}
            <div className="flex items-start gap-2 rounded-xl border border-amber-100 bg-amber-50/60 p-3">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
              <p className="text-[10px] leading-relaxed text-amber-900">
                Removing an owner or tenant does not delete their account. Deactivate the account from Residents &amp; Staff when someone moves out.
              </p>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

function occupiedCount(summary) {
  return (summary.occupied || 0) + (summary.rented || 0);
}
