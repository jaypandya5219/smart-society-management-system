import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, Ban, CalendarClock, Car, CheckCircle2, ChevronRight, Clock3,
  Download, Eye, Filter, History, LogIn, LogOut, Package, QrCode, ScanLine,
  Search, ShieldAlert, ShieldCheck, Sparkles, UserCheck, UserRound, Users, XCircle, Zap,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import {
  categoryIcon, cn, dateFmt, dateTimeFmt, inr, statusVariant, timeAgo, timeFmt,
  titleCase, toLocalInput,
} from '../lib/utils';
import {
  Avatar, Badge, Button, Card, DetailRow, EmptyState, Field, InfoBanner, Input, Modal,
  PageHeader, PageLoader, ProgressBar, RiskPill, SearchInput, SectionHeader, Select, StatCard,
  Tabs, Textarea,
} from '../components/ui';

const categories = ['guest', 'delivery', 'domestic', 'cab', 'service', 'other'];
const purposeSuggestions = {
  guest: 'Family friend visiting',
  delivery: 'Food / package delivery',
  domestic: 'Daily housekeeping',
  cab: 'Cab drop-off',
  service: 'AC servicing / repair',
  other: 'Official visit',
};

function defaultTimes() {
  const start = new Date(Date.now() + 60 * 60 * 1000);
  const end = new Date(Date.now() + 4 * 60 * 60 * 1000);
  return { from: toLocalInput(start.toISOString()), to: toLocalInput(end.toISOString()) };
}

function ActionButtons({ visitor, role, busy, onApprove, onReject, onCheckin, onCheckout, onQr, onOpen }) {
  const pending = visitor.approval_status === 'pending' && visitor.status === 'expected';
  const canApprove = pending && ['resident', 'tenant', 'admin', 'committee'].includes(role);
  const canCheckin = ['guard', 'admin'].includes(role) && visitor.status === 'expected' && ['approved', 'auto_approved'].includes(visitor.approval_status);
  const canCheckout = ['guard', 'admin'].includes(role) && visitor.status === 'inside';
  return (
    <div className="flex items-center justify-end gap-1.5">
      {canApprove ? (
        <>
          <Button size="sm" variant="primary" loading={busy === `a-${visitor.id}`} onClick={(e) => { e.stopPropagation(); onApprove(visitor.id); }}>Approve</Button>
          <Button size="sm" variant="secondary" onClick={(e) => { e.stopPropagation(); onReject(visitor); }}>Decline</Button>
        </>
      ) : null}
      {canCheckin ? (
        <Button size="sm" variant="primary" loading={busy === `c-${visitor.id}`} onClick={(e) => { e.stopPropagation(); onCheckin(visitor.id); }}>Check in</Button>
      ) : null}
      {canCheckout ? (
        <Button size="sm" variant="secondary" loading={busy === `o-${visitor.id}`} onClick={(e) => { e.stopPropagation(); onCheckout(visitor.id); }}>Check out</Button>
      ) : null}
      {visitor.pass_code && ['expected', 'inside'].includes(visitor.status) ? (
        <button
          onClick={(e) => { e.stopPropagation(); onQr(visitor); }}
          className="rounded-lg p-2 text-slate-400 transition hover:bg-brand-50 hover:text-brand-700"
          title="Show QR pass"
        >
          <QrCode className="h-4 w-4" />
        </button>
      ) : null}
      <button
        onClick={(e) => { e.stopPropagation(); onOpen(visitor); }}
        className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
        title="View details"
      >
        <Eye className="h-4 w-4" />
      </button>
    </div>
  );
}

function VisitorTable({ visitors, role, busy, onApprove, onReject, onCheckin, onCheckout, onQr, onOpen }) {
  if (!visitors.length) {
    return <EmptyState icon={Users} title="No visitors match this view" message="Try changing the filters or search term." />;
  }
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th>Visitor</th>
            <th>Flat</th>
            <th>Purpose</th>
            <th>AI risk</th>
            <th>Entry</th>
            <th>Status</th>
            <th className="text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          {visitors.map((v) => (
            <tr key={v.id} className="cursor-pointer" onClick={() => onOpen(v)}>
              <td>
                <div className="flex items-center gap-2.5">
                  <div className="relative">
                    <Avatar name={v.name} size="sm" src={v.photo} />
                    <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-white bg-slate-100 text-[8px]">
                      {categoryIcon[v.category] || '👤'}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <p className="whitespace-nowrap text-[12px] font-bold text-slate-800">{v.name}</p>
                    <p className="text-[9.5px] text-slate-400">{v.phone || 'No phone'} {v.company ? `· ${v.company}` : ''}</p>
                  </div>
                </div>
              </td>
              <td className="whitespace-nowrap text-[11px] font-semibold text-slate-700">{v.flat || '—'}</td>
              <td className="max-w-[190px]">
                <p className="truncate text-[10.5px]">{v.purpose}</p>
                <p className="text-[9px] text-slate-400">{titleCase(v.category)}</p>
              </td>
              <td>
                <RiskPill level={v.risk_level} score={v.risk_score} />
              </td>
              <td className="whitespace-nowrap text-[10px]">
                {v.entry_time ? (
                  <>
                    <p className="font-semibold text-slate-700">{timeFmt(v.entry_time)}</p>
                    <p className="text-[9px] text-slate-400">{dateFmt(v.entry_time, 'short')}</p>
                  </>
                ) : (
                  <span className="text-slate-400">Not entered</span>
                )}
              </td>
              <td>
                <div className="flex flex-col gap-1">
                  <Badge variant={statusVariant(v.status)} dot>{titleCase(v.status)}</Badge>
                  {v.status === 'expected' && v.approval_status === 'pending' ? (
                    <span className="text-[8.5px] font-semibold text-amber-600">awaiting approval</span>
                  ) : null}
                </div>
              </td>
              <td>
                <ActionButtons
                  visitor={v}
                  role={role}
                  busy={busy}
                  onApprove={onApprove}
                  onReject={onReject}
                  onCheckin={onCheckin}
                  onCheckout={onCheckout}
                  onQr={onQr}
                  onOpen={onOpen}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Visitors() {
  const { user, toast, visitorPulse, systemPulse } = useApp();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const role = user?.role;
  const isResident = ['resident', 'tenant'].includes(role);
  const isManager = ['admin', 'committee'].includes(role);
  const isGuard = role === 'guard';

  const [data, setData] = useState({ visitors: [], pending: 0, counts: {} });
  const [analytics, setAnalytics] = useState(null);
  const [passes, setPasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('all');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [category, setCategory] = useState('');
  const [risk, setRisk] = useState('');
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState('');
  const [detail, setDetail] = useState(null);
  const [qr, setQr] = useState(null);
  const [qrLoading, setQrLoading] = useState(false);
  const [preapproveOpen, setPreapproveOpen] = useState(false);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('Resident declined entry');
  const [rejecting, setRejecting] = useState(false);
  const [createLoading, setCreateLoading] = useState(false);
  const [riskPreview, setRiskPreview] = useState(null);
  const [checkingRisk, setCheckingRisk] = useState(false);

  const times = useMemo(() => defaultTimes(), []);
  const [form, setForm] = useState({
    name: '',
    phone: '',
    purpose: purposeSuggestions.guest,
    category: 'guest',
    scheduled_from: times.from,
    scheduled_to: times.to,
    vehicle_number: '',
    notes: '',
  });
  const passHandled = useRef(false);

  const update = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  useEffect(() => {
    const handle = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(handle);
  }, [search]);

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (tab === 'pending') params.set('approval_status', 'pending');
    else if (tab !== 'all') params.set('status', tab);
    if (debouncedSearch) params.set('q', debouncedSearch);
    if (category) params.set('category', category);
    if (risk) params.set('risk_level', risk);
    params.set('limit', '120');
    try {
      const requests = [api.get(`/visitors?${params.toString()}`)];
      if (!isResident) requests.push(api.get('/visitors/analytics'));
      if (isResident) requests.push(api.get('/visitors/passes'));
      const [visitorData, extra] = await Promise.all(requests);
      setData(visitorData);
      if (isResident) setPasses(extra.passes || []);
      else setAnalytics(extra);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, debouncedSearch, category, risk, isResident, tick]);

  useEffect(() => {
    load();
  }, [load, visitorPulse, systemPulse]);

  const openQrById = useCallback(async (id) => {
    setQrLoading(true);
    try {
      const result = await api.get(`/visitors/${id}/qr`);
      const visitor = data.visitors.find((v) => Number(v.id) === Number(id));
      setQr({ qr: result.qr, code: result.pass_code, visitor });
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setQrLoading(false);
    }
  }, [data.visitors, toast]);

  useEffect(() => {
    const passId = searchParams.get('pass');
    if (passId && !passHandled.current) {
      passHandled.current = true;
      openQrById(passId);
    }
  }, [searchParams, openQrById]);

  const refresh = () => setTick((t) => t + 1);

  const approve = async (id) => {
    setBusy(`a-${id}`);
    try {
      const result = await api.post(`/visitors/${id}/approve`);
      toast(result.message || 'Visitor approved', 'success');
      setDetail(null);
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const reject = async () => {
    if (!rejectTarget) return;
    setRejecting(true);
    try {
      const result = await api.post(`/visitors/${rejectTarget.id}/reject`, { reason: rejectReason });
      toast(result.message || 'Visitor rejected', 'info');
      setRejectTarget(null);
      setDetail(null);
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setRejecting(false);
    }
  };

  const checkin = async (id) => {
    setBusy(`c-${id}`);
    try {
      const result = await api.post(`/visitors/${id}/checkin`);
      toast(result.message, 'success');
      setDetail(null);
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const checkout = async (id) => {
    setBusy(`o-${id}`);
    try {
      const result = await api.post(`/visitors/${id}/checkout`);
      toast(result.message, 'success');
      setDetail(null);
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const runRiskCheck = async () => {
    setCheckingRisk(true);
    try {
      const result = await api.post('/ai/risk-preview', {
        name: form.name,
        phone: form.phone,
        category: form.category,
        visit_time: form.scheduled_from ? new Date(form.scheduled_from).toISOString() : new Date().toISOString(),
      });
      setRiskPreview(result.risk);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setCheckingRisk(false);
    }
  };

  const submitPreapprove = async () => {
    if (!form.name.trim()) {
      toast('Visitor name is required', 'error');
      return;
    }
    if (!form.scheduled_from || !form.scheduled_to) {
      toast('Choose the valid from and until times', 'error');
      return;
    }
    setCreateLoading(true);
    try {
      const payload = {
        ...form,
        scheduled_from: new Date(form.scheduled_from).toISOString(),
        scheduled_to: new Date(form.scheduled_to).toISOString(),
      };
      const result = await api.post('/visitors/preapprove', payload);
      toast(`Pass created for ${result.visitor.name}. Share the QR with your guest.`, 'success');
      setPreapproveOpen(false);
      setForm({
        name: '', phone: '', purpose: purposeSuggestions.guest, category: 'guest',
        scheduled_from: times.from, scheduled_to: times.to, vehicle_number: '', notes: '',
      });
      setRiskPreview(null);
      refresh();
      if (result.visitor?.id) {
        setQr({ qr: null, code: result.pass?.code || result.visitor.pass_code, visitor: result.visitor, pendingQr: true });
        openQrById(result.visitor.id);
      }
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setCreateLoading(false);
    }
  };

  const stats = isResident
    ? {
        pending: data.pending || 0,
        inside: data.counts?.inside || 0,
        today: data.counts?.today || 0,
        passes: passes.length,
      }
    : {
        total30: analytics?.counts?.total30 || 0,
        inside: analytics?.counts?.inside || 0,
        pending: analytics?.counts?.pending || 0,
        denied30: analytics?.counts?.denied30 || 0,
        highRisk: analytics?.counts?.highRisk || 0,
      };

  const pendingList = data.visitors.filter((v) => v.approval_status === 'pending' && v.status === 'expected');
  const tabs = [
    { id: 'all', label: 'All visitors' },
    { id: 'pending', label: 'Pending', count: data.pending },
    { id: 'expected', label: 'Expected' },
    { id: 'inside', label: 'Inside', count: data.counts?.inside },
    { id: 'exited', label: 'History' },
    { id: 'denied', label: 'Denied' },
  ];

  if (loading) return <PageLoader rows={2} />;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={isResident ? 'Gate & guest access' : isGuard ? 'Gate operations' : 'Visitor management'}
        title={isResident ? 'Visitors & Gate' : isGuard ? 'Visitor Log' : 'Gate & Visitors'}
        description={
          isResident
            ? 'Approve walk-in guests, create pre-approved QR passes and see every entry linked to your flat.'
            : isGuard
              ? 'Search every gate entry, verify passes and keep a complete visitor trail.'
              : 'Monitor society-wide gate activity, AI risk flags and pending approvals in real time.'
        }
        actions={
          <>
            {!isGuard ? (
              <Button icon={UserCheck} onClick={() => { setPreapproveOpen(true); setRiskPreview(null); }}>
                New visitor pass
              </Button>
            ) : null}
            {!isResident ? <Button variant="secondary" icon={ScanLine} onClick={() => navigate('/app/gate')}>Gate console</Button> : null}
            {isResident ? <Button variant="secondary" icon={History} onClick={() => navigate('/app/emergency')}>Emergency</Button> : null}
          </>
        }
      />

      {isResident ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Waiting for approval" value={stats.pending} icon={Clock3} accent={stats.pending ? 'amber' : 'brand'} sub={stats.pending ? 'Respond to keep the gate moving' : 'All requests handled'} />
          <StatCard label="Visitors inside" value={stats.inside} icon={Users} accent="sky" sub="Currently in the society" />
          <StatCard label="Today's visitors" value={stats.today} icon={UserCheck} accent="violet" sub="All categories combined" />
          <StatCard label="Active passes" value={stats.passes} icon={QrCode} accent="brand" sub="QR passes ready to share" />
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Visitors · 30 days" value={stats.total30} icon={Users} accent="sky" sub={`${analytics?.counts?.today || 0} today`} />
          <StatCard label="Inside now" value={stats.inside} icon={ScanLine} accent="brand" sub={`${analytics?.counts?.deliveriesToday || 0} deliveries today`} />
          <StatCard label="High-risk flags" value={stats.highRisk} icon={ShieldAlert} accent={stats.highRisk ? 'rose' : 'brand'} sub="AI risk engine · last 7 days" />
          <StatCard label="Denied entries" value={stats.denied30} icon={Ban} accent="amber" sub="Last 30 days · verified by guards" />
        </div>
      )}

      {isResident && pendingList.length > 0 ? (
        <Card className="overflow-hidden border-amber-200/70">
          <div className="flex items-center gap-2 border-b border-amber-100 bg-amber-50/70 px-5 py-3.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-100 text-amber-700"><Clock3 className="h-4 w-4" /></span>
            <div>
              <p className="text-[13px] font-bold text-amber-900">{pendingList.length} visitor{pendingList.length > 1 ? 's' : ''} waiting at the gate</p>
              <p className="text-[10px] text-amber-700">The guard is waiting for your response.</p>
            </div>
          </div>
          <div className="grid gap-3 p-4 md:grid-cols-2">
            {pendingList.map((v) => (
              <div key={v.id} className="rounded-xl border border-slate-200 bg-white p-3.5">
                <div className="flex items-start gap-3">
                  <Avatar name={v.name} src={v.photo} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-[13px] font-bold text-slate-800">{v.name}</p>
                      <RiskPill level={v.risk_level} score={v.risk_score} />
                    </div>
                    <p className="mt-0.5 text-[10.5px] text-slate-500">{v.purpose}</p>
                    <p className="text-[9.5px] text-slate-400">{v.phone || 'No phone'} · requested {timeAgo(v.created_at)}</p>
                  </div>
                </div>
                {v.risk_reasons?.length ? (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {v.risk_reasons.slice(0, 2).map((reason, i) => (
                      <span key={i} className="rounded-md bg-slate-50 px-1.5 py-0.5 text-[8.5px] font-medium text-slate-500">{reason.label}</span>
                    ))}
                  </div>
                ) : null}
                <div className="mt-3 flex gap-2">
                  <Button size="sm" className="flex-1" loading={busy === `a-${v.id}`} onClick={() => approve(v.id)}>Approve entry</Button>
                  <Button size="sm" variant="secondary" className="flex-1" onClick={() => setRejectTarget(v)}>Decline</Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {isResident && passes.length > 0 ? (
        <Card className="card-pad">
          <SectionHeader
            title="Active visitor passes"
            subtitle="Share the QR or 6-digit code with your guest"
            action={<Badge variant="brand">{passes.length} active</Badge>}
          />
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {passes.map((p) => (
              <div key={p.id} className="relative overflow-hidden rounded-xl border border-brand-100 bg-gradient-to-br from-brand-50/80 to-white p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-bold text-slate-800">{p.name}</p>
                    <p className="text-[9.5px] text-slate-500">{p.category} · {p.flat}</p>
                  </div>
                  <QrCode className="h-5 w-5 shrink-0 text-brand-600" />
                </div>
                <div className="mt-2 flex items-center justify-between rounded-lg bg-white px-2.5 py-2">
                  <span className="font-mono text-[11px] font-extrabold tracking-[0.12em] text-slate-800">{p.pass_code}</span>
                  <button onClick={() => openQrById(p.id)} className="text-[9.5px] font-bold text-brand-700 hover:underline">Open QR</button>
                </div>
                <p className="mt-1.5 text-[9px] text-slate-400">
                  {p.scheduled_from ? `${dateFmt(p.scheduled_from, 'short')} · ${timeFmt(p.scheduled_from)}` : 'Any time today'}
                  {p.scheduled_to ? ` – ${timeFmt(p.scheduled_to)}` : ''}
                </p>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {!isResident && analytics?.highRisk?.length > 0 ? (
        <InfoBanner
          tone="warning"
          icon={ShieldAlert}
          title={`${analytics.highRisk.length} high-risk visitor${analytics.highRisk.length > 1 ? 's' : ''} recently flagged`}
          action={<Button size="sm" variant="secondary" onClick={() => { setRisk('high'); setTab('all'); }}>Filter high risk</Button>}
        >
          Niva flagged {analytics.highRisk.slice(0, 3).map((v) => v.name).join(', ')}. Review the risk reasons before allowing entry.
        </InfoBanner>
      ) : null}

      <Card className="overflow-hidden">
        <div className="border-b border-slate-100 p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <Tabs tabs={tabs} active={tab} onChange={setTab} />
            <div className="flex flex-wrap items-center gap-2">
              <SearchInput value={search} onChange={setSearch} placeholder="Search name, phone, pass..." className="w-full sm:w-56" />
              <Select value={category} onChange={(e) => setCategory(e.target.value)} className="h-10 w-[130px]">
                <option value="">All types</option>
                {categories.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}
              </Select>
              <Select value={risk} onChange={(e) => setRisk(e.target.value)} className="h-10 w-[125px]">
                <option value="">All risk</option>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </Select>
            </div>
          </div>
        </div>
        <VisitorTable
          visitors={data.visitors}
          role={role}
          busy={busy}
          onApprove={approve}
          onReject={setRejectTarget}
          onCheckin={checkin}
          onCheckout={checkout}
          onQr={openQrById}
          onOpen={setDetail}
        />
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/50 px-4 py-3">
          <p className="text-[10px] font-medium text-slate-500">
            Showing {data.visitors.length} visitor{data.visitors.length === 1 ? '' : 's'}
            {data.pending ? ` · ${data.pending} pending approval` : ''}
          </p>
          <button onClick={refresh} className="text-[10px] font-bold text-brand-700 hover:text-brand-900">Refresh data</button>
        </div>
      </Card>

      {/* Pre-approval modal */}
      <Modal
        open={preapproveOpen}
        onClose={() => setPreapproveOpen(false)}
        title="Create a visitor pass"
        description="Your guest gets a QR pass. The gate can verify it instantly — no calls needed."
        icon={QrCode}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPreapproveOpen(false)}>Cancel</Button>
            <Button loading={createLoading} onClick={submitPreapprove} icon={Sparkles}>Create QR pass</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Visitor name" required placeholder="e.g. Kabir Malhotra" value={form.name} onChange={(e) => update('name', e.target.value)} />
            <Input label="Phone number" placeholder="10-digit mobile" value={form.phone} onChange={(e) => update('phone', e.target.value)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="Visitor type" value={form.category} onChange={(e) => { update('category', e.target.value); update('purpose', purposeSuggestions[e.target.value] || ''); }}>
              {categories.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}
            </Select>
            <Input label="Purpose" value={form.purpose} onChange={(e) => update('purpose', e.target.value)} placeholder="Reason for visit" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Valid from" required>
              <input type="datetime-local" className="input" value={form.scheduled_from} onChange={(e) => update('scheduled_from', e.target.value)} />
            </Field>
            <Field label="Valid until" required>
              <input type="datetime-local" className="input" value={form.scheduled_to} onChange={(e) => update('scheduled_to', e.target.value)} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Vehicle number (optional)" icon={Car} placeholder="MH 12 AB 1234" value={form.vehicle_number} onChange={(e) => update('vehicle_number', e.target.value)} />
            <Input label="Notes for security (optional)" placeholder="e.g. Deliver to the door" value={form.notes} onChange={(e) => update('notes', e.target.value)} />
          </div>

          <div className="rounded-xl border border-brand-100 bg-brand-50/50 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-brand-700"><Zap className="h-3.5 w-3.5" /></span>
                <div>
                  <p className="text-[11px] font-bold text-slate-800">AI risk preview</p>
                  <p className="text-[9px] text-slate-500">Niva checks visitor history, blacklist and timing.</p>
                </div>
              </div>
              <Button size="sm" variant="soft" loading={checkingRisk} onClick={runRiskCheck}>Analyse</Button>
            </div>
            {riskPreview ? (
              <div className="mt-3">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold text-slate-600">Risk level</span>
                  <RiskPill level={riskPreview.level} score={riskPreview.score} />
                </div>
                <div className="mt-2 space-y-1.5">
                  {riskPreview.reasons?.slice(0, 4).map((reason, i) => (
                    <div key={i} className="flex items-center justify-between gap-3 text-[9.5px]">
                      <span className="text-slate-500">{reason.label}</span>
                      <span className={reason.points > 0 ? 'font-bold text-rose-600' : 'font-bold text-emerald-600'}>
                        {reason.points > 0 ? '+' : ''}{reason.points}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-[9px] leading-relaxed text-slate-500">{riskPreview.recommendation}</p>
                {riskPreview.blacklisted ? <p className="mt-1 text-[9.5px] font-bold text-rose-700">Blacklisted — this pass cannot be issued.</p> : null}
                {riskPreview.isReturning ? <p className="mt-1 text-[9px] text-brand-700">Returning visitor · {riskPreview.historyCount} previous visits.</p> : null}
              </div>
            ) : (
              <p className="mt-2 text-[9.5px] leading-relaxed text-slate-500">Run the preview before creating the pass. High-risk visitors may need extra verification at the gate.</p>
            )}
          </div>
        </div>
      </Modal>

      {/* QR modal */}
      <Modal
        open={Boolean(qr)}
        onClose={() => setQr(null)}
        title="Visitor QR pass"
        description={qr?.visitor ? `${qr.visitor.name} · ${qr.visitor.flat || 'Society visitor'}` : 'Scan this at the gate'}
        icon={QrCode}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setQr(null)}>Close</Button>
            {qr?.code ? <Button onClick={() => toast('Pass code copied to clipboard', 'success')}>Share pass</Button> : null}
          </>
        }
      >
        <div className="text-center">
          <div className="mx-auto w-fit rounded-2xl border border-slate-200 bg-white p-3 shadow-soft">
            {qrLoading || !qr?.qr ? (
              <div className="flex h-52 w-52 items-center justify-center">
                <span className="h-8 w-8 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
              </div>
            ) : (
              <img src={qr.qr} alt="Visitor QR pass" className="h-52 w-52" />
            )}
          </div>
          <p className="mt-4 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-400">Gate pass code</p>
          <p className="mt-1 font-mono text-[22px] font-extrabold tracking-[0.16em] text-slate-900">{qr?.code}</p>
          <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
            The guard scans this QR at the main gate. A notification is sent to you when your guest enters and exits.
          </p>
          <div className="mt-3 flex justify-center">
            <Badge variant="brand"><ShieldCheck className="h-3 w-3" /> AI-verified pass</Badge>
          </div>
        </div>
      </Modal>

      {/* Detail modal */}
      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail?.name || 'Visitor details'}
        description={detail ? `${detail.flat || 'Society visitor'} · ${titleCase(detail.category)}` : undefined}
        icon={UserRound}
        size="md"
        footer={
          detail ? (
            <>
              <Button variant="secondary" onClick={() => setDetail(null)}>Close</Button>
              {detail.approval_status === 'pending' && detail.status === 'expected' ? (
                <>
                  <Button variant="secondary" onClick={() => setRejectTarget(detail)}>Decline</Button>
                  <Button loading={busy === `a-${detail.id}`} onClick={() => approve(detail.id)}>Approve entry</Button>
                </>
              ) : null}
              {['guard', 'admin'].includes(role) && detail.status === 'expected' && ['approved', 'auto_approved'].includes(detail.approval_status) ? (
                <Button loading={busy === `c-${detail.id}`} onClick={() => checkin(detail.id)}>Check in</Button>
              ) : null}
              {['guard', 'admin'].includes(role) && detail.status === 'inside' ? (
                <Button variant="secondary" loading={busy === `o-${detail.id}`} onClick={() => checkout(detail.id)}>Check out</Button>
              ) : null}
              {detail.pass_code && ['expected', 'inside'].includes(detail.status) ? (
                <Button variant="soft" icon={QrCode} onClick={() => { setDetail(null); openQrById(detail.id); }}>View QR</Button>
              ) : null}
            </>
          ) : null
        }
      >
        {detail ? (
          <div className="space-y-4">
            <div className="flex items-center gap-4 rounded-xl bg-slate-50 p-4">
              <Avatar name={detail.name} src={detail.photo} size="lg" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-base font-bold text-slate-900">{detail.name}</p>
                  <RiskPill level={detail.risk_level} score={detail.risk_score} />
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500">{detail.phone || 'No phone'} {detail.company ? `· ${detail.company}` : ''}</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <Badge variant={statusVariant(detail.status)}>{titleCase(detail.status)}</Badge>
                  <Badge variant={statusVariant(detail.approval_status)}>{titleCase(detail.approval_status)}</Badge>
                </div>
              </div>
            </div>

            <div className="grid gap-x-6 sm:grid-cols-2">
              <div className="divide-y divide-slate-100">
                <DetailRow label="Flat" value={detail.flat || '—'} />
                <DetailRow label="Purpose" value={detail.purpose || '—'} />
                <DetailRow label="Vehicle" value={detail.vehicle_number || '—'} />
                <DetailRow label="Pass code" value={<span className="font-mono">{detail.pass_code || '—'}</span>} />
              </div>
              <div className="divide-y divide-slate-100">
                <DetailRow label="Valid from" value={dateTimeFmt(detail.scheduled_from)} />
                <DetailRow label="Valid until" value={dateTimeFmt(detail.scheduled_to)} />
                <DetailRow label="Entry" value={dateTimeFmt(detail.entry_time)} />
                <DetailRow label="Exit" value={dateTimeFmt(detail.exit_time)} />
              </div>
            </div>

            <div>
              <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500"><Sparkles className="h-3.5 w-3.5 text-brand-600" /> AI risk explanation</p>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[10.5px] text-slate-600">Risk score</span>
                  <span className="text-sm font-extrabold text-slate-900">{detail.risk_score}%</span>
                </div>
                <ProgressBar value={detail.risk_score} className="mt-1.5" color={detail.risk_level === 'high' ? 'bg-rose-500' : detail.risk_level === 'medium' ? 'bg-amber-400' : 'bg-emerald-500'} />
                <div className="mt-2 space-y-1">
                  {(detail.risk_reasons || []).map((reason, i) => (
                    <div key={i} className="flex items-center justify-between text-[9.5px]">
                      <span className="text-slate-500">• {reason.label}</span>
                      <span className={reason.points > 0 ? 'font-bold text-rose-600' : 'font-bold text-emerald-600'}>{reason.points > 0 ? '+' : ''}{reason.points}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {detail.notes ? <InfoBanner tone="info" title="Gate notes">{detail.notes}</InfoBanner> : null}
            {detail.rejection_reason ? <InfoBanner tone="danger" title="Rejection reason">{detail.rejection_reason}</InfoBanner> : null}
          </div>
        ) : null}
      </Modal>

      {/* Reject modal */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Decline this visitor?"
        description={rejectTarget ? `${rejectTarget.name} · ${rejectTarget.flat || 'Gate'}` : undefined}
        icon={XCircle}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setRejectTarget(null)}>Cancel</Button>
            <Button variant="danger" loading={rejecting} onClick={reject}>Decline entry</Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-[11.5px] leading-relaxed text-slate-500">The security guard will be notified immediately and the visitor will not be allowed inside.</p>
          <Textarea label="Reason (shared with security)" rows={3} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} />
        </div>
      </Modal>
    </div>
  );
}
