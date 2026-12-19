import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowRight, Camera, CheckCircle2, ChevronRight, Clock3, FileBarChart2,
  Image as ImageIcon, MessageSquare, Plus, RefreshCw, Search, Send, ShieldAlert,
  Sparkles, Star, Timer, UserRound, Wrench, X, XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { cn, dateFmt, dateTimeFmt, statusVariant, timeAgo, titleCase, safeImageSrc } from '../lib/utils';
import {
  Avatar, Badge, Button, Card, DetailRow, EmptyState, Field, InfoBanner, Input,
  Modal, PageHeader, PageLoader, ProgressBar, RatingStars, SearchInput, SectionHeader,
  Select, StatCard, Tabs, Textarea,
} from '../components/ui';
import { BarsChart, DonutChart } from '../components/Charts';

const categories = ['Plumbing', 'Electrical', 'Lift', 'Housekeeping', 'Security', 'Parking', 'Noise', 'Internet', 'Water Supply', 'Maintenance', 'General'];
const priorities = [
  { id: 'urgent', label: 'Urgent', sla: '6 hour SLA', tone: 'text-rose-600 bg-rose-50 border-rose-100' },
  { id: 'high', label: 'High', sla: '24 hour SLA', tone: 'text-orange-600 bg-orange-50 border-orange-100' },
  { id: 'medium', label: 'Medium', sla: '48 hour SLA', tone: 'text-amber-600 bg-amber-50 border-amber-100' },
  { id: 'low', label: 'Low', sla: '72 hour SLA', tone: 'text-emerald-600 bg-emerald-50 border-emerald-100' },
];
const statusOptions = ['open', 'assigned', 'in_progress', 'escalated', 'resolved', 'closed'];

const emptyForm = {
  title: '', description: '', category: 'Plumbing', priority: 'medium', photo: '', flat_id: '',
};

export default function Complaints() {
  const { user, toast, systemPulse } = useApp();
  const role = user?.role;
  const isManager = ['admin', 'committee'].includes(role);
  const isResident = ['resident', 'tenant'].includes(role);

  const [data, setData] = useState({ complaints: [], summary: {}, staff: [] });
  const [analytics, setAnalytics] = useState(null);
  const [flats, setFlats] = useState([]);
  const [loading, setLoading] = useState(true);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [tab, setTab] = useState('action');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [tick, setTick] = useState(0);

  const [composeOpen, setComposeOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);

  const [detail, setDetail] = useState(null);
  const [manageStatus, setManageStatus] = useState('open');
  const [managePriority, setManagePriority] = useState('medium');
  const [manageAssignee, setManageAssignee] = useState('');
  const [manageNote, setManageNote] = useState('');
  const [updating, setUpdating] = useState(false);

  const [rating, setRating] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [feedbackBusy, setFeedbackBusy] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (tab === 'open') params.set('status', 'open');
    else if (tab === 'escalated') params.set('status', 'escalated');
    else if (tab === 'resolved') params.set('status', 'resolved');
    if (debounced) params.set('q', debounced);
    if (priorityFilter) params.set('priority', priorityFilter);
    try {
      const result = await api.get(`/complaints?${params.toString()}`);
      setData(result);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, debounced, priorityFilter, tick]);

  useEffect(() => {
    load();
  }, [load, systemPulse]);

  useEffect(() => {
    if (!isManager) return;
    let mounted = true;
    setAnalyticsLoading(true);
    api.get('/complaints/analytics')
      .then((result) => { if (mounted) setAnalytics(result); })
      .catch((err) => toast(err.message, 'error'))
      .finally(() => { if (mounted) setAnalyticsLoading(false); });
    return () => { mounted = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isManager, tick]);

  useEffect(() => {
    if (!isManager || user?.flat_id) return;
    api.get('/admin/flats?status=all')
      .then((result) => setFlats(result.flats || []))
      .catch(() => {});
  }, [isManager, user?.flat_id]);

  const summary = data.summary || {};
  const complaints = data.complaints || [];

  const tabs = useMemo(() => [
    { id: 'action', label: 'Needs action', count: summary.open, icon: Clock3 },
    { id: 'all', label: 'All tickets', count: summary.total },
    { id: 'escalated', label: 'Escalated', count: summary.escalated, icon: ShieldAlert },
    { id: 'resolved', label: 'Resolved', count: summary.resolved, icon: CheckCircle2 },
  ], [summary]);

  const openDetail = (complaint) => {
    setDetail(complaint);
    setManageStatus(complaint.status);
    setManagePriority(complaint.priority);
    setManageAssignee(complaint.assigned_to || '');
    setManageNote('');
    setRating(complaint.rating || 0);
    setFeedback(complaint.feedback || '');
  };

  const addPhoto = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setPhotoBusy(true);
    try {
      const { resizeImage } = await import('../lib/utils');
      const image = await resizeImage(file, 900, 0.72);
      setForm((f) => ({ ...f, photo: image }));
    } catch {
      toast('Could not process that image. Try another photo.', 'error');
    } finally {
      setPhotoBusy(false);
      event.target.value = '';
    }
  };

  const createComplaint = async () => {
    if (!form.title.trim() || !form.description.trim()) {
      toast('Add a title and description for your complaint', 'error');
      return;
    }
    if (isManager && !user?.flat_id && !form.flat_id) {
      toast('Select the flat this complaint belongs to', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = { ...form, flat_id: form.flat_id ? Number(form.flat_id) : undefined };
      const result = await api.post('/complaints', payload);
      toast(result.message || 'Complaint raised', 'success');
      setComposeOpen(false);
      setForm(emptyForm);
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const updateComplaint = async () => {
    if (!detail) return;
    setUpdating(true);
    try {
      const result = await api.patch(`/complaints/${detail.id}`, {
        status: manageStatus,
        priority: managePriority,
        assigned_to: manageAssignee || undefined,
        note: manageNote.trim() || undefined,
      });
      toast(result.message || 'Complaint updated', 'success');
      setDetail(result.complaint);
      setManageNote('');
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setUpdating(false);
    }
  };

  const submitFeedback = async () => {
    if (!detail || !rating) {
      toast('Choose a rating first', 'error');
      return;
    }
    setFeedbackBusy(true);
    try {
      const result = await api.post(`/complaints/${detail.id}/feedback`, { rating, feedback });
      toast(result.message || 'Feedback submitted', 'success');
      setDetail(result.complaint);
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setFeedbackBusy(false);
    }
  };

  const statusTone = (complaint) => {
    if (complaint.status === 'escalated') return 'border-rose-200 bg-rose-50/30';
    if (complaint.priority === 'urgent' && !['resolved', 'closed'].includes(complaint.status)) return 'border-rose-100 bg-rose-50/20';
    return 'border-slate-200';
  };

  if (loading) return <PageLoader rows={3} />;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={isManager ? 'Service operations' : 'Resident support'}
        title="Complaints & Requests"
        description={
          isManager
            ? 'Every resident request is SLA-tracked, assignable and auditable. Close the loop with resident ratings.'
            : 'Raise a tracked complaint, follow its SLA countdown and rate the resolution when it is fixed.'
        }
        actions={
          <>
            {isManager ? (
              <Tabs tabs={[{ id: 'list', label: 'Tickets' }, { id: 'insights', label: 'Insights', icon: FileBarChart2 }]} active={tab === 'insights' ? 'insights' : 'list'} onChange={(id) => setTab(id === 'insights' ? 'insights' : 'action')} />
            ) : null}
            <Button icon={Plus} onClick={() => setComposeOpen(true)}>Raise complaint</Button>
          </>
        }
      />

      {summary.sla_breached > 0 ? (
        <InfoBanner
          tone="danger"
          icon={Timer}
          title={`${summary.sla_breached} ticket${summary.sla_breached > 1 ? 's have' : ' has'} breached SLA`}
          action={isManager ? <Button size="sm" variant="secondary" onClick={() => setTab('escalated')}>Review now</Button> : null}
        >
          {isManager ? 'Reassign or resolve these cases to restore the society service score.' : 'The committee has been alerted. You can add more details from the ticket.'}
        </InfoBanner>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Open tickets" value={summary.open || 0} icon={Wrench} accent={summary.open ? 'violet' : 'brand'} sub={isManager ? 'Assigned and in progress' : 'Being worked on by the team'} />
        <StatCard label="Escalated" value={summary.escalated || 0} icon={ShieldAlert} accent={summary.escalated ? 'rose' : 'brand'} sub="Past the promised SLA" />
        <StatCard label="Resolved" value={summary.resolved || 0} icon={CheckCircle2} accent="brand" sub={`${summary.total || 0} lifetime tickets`} />
        <StatCard label="Avg. satisfaction" value={summary.avg_rating ? `${summary.avg_rating}★` : '—'} icon={Star} accent="amber" sub={summary.avg_rating ? 'Resident feedback score' : 'No feedback yet'} />
      </div>

      {isManager && tab === 'insights' ? (
        analyticsLoading && !analytics ? (
          <PageLoader rows={2} />
        ) : analytics ? (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-3">
              <StatCard label="Avg. resolution time" value={`${analytics.avgResolutionHours || 0}h`} icon={Timer} accent="sky" sub="Across all resolved tickets" />
              <StatCard label="Satisfaction" value={`${analytics.satisfaction?.avg || 0}★`} icon={Star} accent="amber" sub={`${analytics.satisfaction?.count || 0} ratings received`} />
              <StatCard label="SLA breaches" value={analytics.slaBreached?.length || 0} icon={AlertTriangle} accent={analytics.slaBreached?.length ? 'rose' : 'brand'} sub="Open tickets past due" />
            </div>
            <div className="grid gap-5 lg:grid-cols-2">
              <Card className="card-pad">
                <SectionHeader title="Raised vs resolved" subtitle="Last 6 months" />
                <BarsChart
                  data={analytics.trend || []}
                  xKey="month"
                  series={[
                    { key: 'raised', name: 'Raised', color: '#0ea5e9' },
                    { key: 'resolved', name: 'Resolved', color: '#059669' },
                  ]}
                  height={250}
                />
              </Card>
              <Card className="card-pad">
                <SectionHeader title="Complaints by category" subtitle="All time" />
                <DonutChart
                  data={(analytics.byCategory || []).map((c) => ({ name: c.category, value: c.count }))}
                  height={250}
                />
              </Card>
            </div>
            <div className="grid gap-5 lg:grid-cols-2">
              <Card className="card-pad">
                <SectionHeader title="SLA watchlist" subtitle="Tickets that need immediate attention" />
                {(analytics.slaBreached || []).length === 0 ? (
                  <EmptyState icon={CheckCircle2} title="No SLA breaches" message="Every open complaint is within its promised window." />
                ) : (
                  <div className="space-y-2">
                    {analytics.slaBreached.map((c) => (
                      <button key={c.id} onClick={() => openDetail(c)} className="flex w-full items-start gap-2.5 rounded-xl border border-rose-100 bg-rose-50/50 p-3 text-left hover:border-rose-200">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[11.5px] font-bold text-slate-800">{c.title}</p>
                          <p className="text-[9.5px] text-slate-500">{c.ticket_no} · {c.flat} · due {dateTimeFmt(c.due_at)}</p>
                        </div>
                        <Badge variant="danger">{c.priority}</Badge>
                      </button>
                    ))}
                  </div>
                )}
              </Card>
              <Card className="card-pad">
                <SectionHeader title="Team workload" subtitle="Assigned tickets and closures" />
                {(analytics.topAssignees || []).length === 0 ? (
                  <EmptyState icon={UserRound} title="No assignments yet" message="Assign tickets from the ticket detail view." />
                ) : (
                  <div className="space-y-3">
                    {analytics.topAssignees.map((a) => (
                      <div key={a.assigned_to} className="flex items-center gap-3">
                        <Avatar name={a.assigned_to} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[11.5px] font-semibold text-slate-700">{a.assigned_to}</p>
                          <ProgressBar value={a.total ? Math.round((a.resolved / a.total) * 100) : 0} className="mt-1.5" />
                        </div>
                        <div className="text-right">
                          <p className="text-[11px] font-extrabold text-slate-800">{a.resolved}/{a.total}</p>
                          <p className="text-[8.5px] text-slate-400">resolved</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </div>
        ) : null
      ) : (
        <>
          <Card className="overflow-hidden">
            <div className="border-b border-slate-100 p-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <Tabs tabs={tabs} active={tab} onChange={setTab} />
                <div className="flex flex-wrap items-center gap-2">
                  <SearchInput value={search} onChange={setSearch} placeholder="Search title, ticket, resident..." className="w-full sm:w-64" />
                  <Select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} className="h-10 w-[130px]">
                    <option value="">All priority</option>
                    {priorities.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                  </Select>
                </div>
              </div>
            </div>

            {complaints.length === 0 ? (
              <EmptyState
                icon={Wrench}
                title="No complaints match this view"
                message={search ? 'Try a different search or priority.' : 'When a request is raised it will appear here with its SLA timer.'}
                action={<Button size="sm" variant="soft" icon={Plus} onClick={() => setComposeOpen(true)}>Raise a complaint</Button>}
              />
            ) : (
              <div className="divide-y divide-slate-100">
                {complaints.map((complaint) => {
                  const priorityStyle = priorities.find((p) => p.id === complaint.priority) || priorities[2];
                  const overdue = complaint.due_at && !['resolved', 'closed'].includes(complaint.status) && new Date(complaint.due_at) < new Date();
                  return (
                    <button
                      key={complaint.id}
                      onClick={() => openDetail(complaint)}
                      className={cn('flex w-full flex-col gap-3 border-l-4 p-4 text-left transition hover:bg-brand-50/20 sm:flex-row sm:items-center sm:px-5', statusTone(complaint))}
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <span className={cn('mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border text-[10px] font-extrabold', priorityStyle.tone)}>
                          {complaint.priority === 'urgent' ? '!!' : complaint.priority === 'high' ? '!' : complaint.priority === 'medium' ? '•' : '✓'}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-[13px] font-bold text-slate-800">{complaint.title}</p>
                            <Badge variant={statusVariant(complaint.status)} dot>{titleCase(complaint.status)}</Badge>
                            {overdue ? <Badge variant="danger"><Timer className="h-3 w-3" /> SLA breached</Badge> : null}
                          </div>
                          <p className="mt-1 line-clamp-1 text-[11px] text-slate-500">{complaint.description}</p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[9.5px] font-medium text-slate-400">
                            <span className="font-mono font-bold text-slate-500">{complaint.ticket_no}</span>
                            <span>{complaint.category}</span>
                            <span>{complaint.flat || 'Society'}</span>
                            <span>{timeAgo(complaint.created_at)}</span>
                            {complaint.rating ? <span className="flex items-center gap-0.5 text-amber-600"><Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" /> {complaint.rating}</span> : null}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end">
                        <div className="text-left sm:text-right">
                          <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">{complaint.assigned_to ? 'Assigned to' : 'Waiting for'}</p>
                          <p className="text-[10.5px] font-semibold text-slate-700">{complaint.assigned_to || 'Triage'}</p>
                          <p className={cn('mt-0.5 text-[9px] font-medium', overdue ? 'text-rose-600' : 'text-slate-400')}>
                            {complaint.status === 'resolved' || complaint.status === 'closed' ? `Closed ${dateFmt(complaint.resolved_at, 'short')}` : `Due ${dateTimeFmt(complaint.due_at)}`}
                          </p>
                        </div>
                        <ChevronRight className="h-4 w-4 text-slate-300" />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
            <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/50 px-4 py-3">
              <p className="text-[10px] font-medium text-slate-500">Showing {complaints.length} ticket{complaints.length === 1 ? '' : 's'}</p>
              <button onClick={() => setTick((t) => t + 1)} className="flex items-center gap-1.5 text-[10px] font-bold text-brand-700 hover:text-brand-900">
                <RefreshCw className="h-3 w-3" /> Refresh
              </button>
            </div>
          </Card>
        </>
      )}

      {/* New complaint */}
      <Modal
        open={composeOpen}
        onClose={() => setComposeOpen(false)}
        title="Raise a complaint"
        description="Give the team enough detail to fix it on the first visit. You can attach a photo."
        icon={Wrench}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setComposeOpen(false)}>Cancel</Button>
            <Button loading={saving} onClick={createComplaint} icon={Send}>Submit complaint</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input label="Title" required placeholder="e.g. Water leakage under kitchen sink" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="Category" value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
            {isManager && !user?.flat_id ? (
              <Select label="Flat" required value={form.flat_id} onChange={(e) => setForm((f) => ({ ...f, flat_id: e.target.value }))}>
                <option value="">Select a flat</option>
                {flats.map((f) => <option key={f.id} value={f.id}>{f.block}-{f.flat_number} · {f.owner_name || f.tenant_name || 'Vacant'}</option>)}
              </Select>
            ) : (
              <div>
                <p className="label">Reporting from</p>
                <div className="flex h-10 items-center rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-[13px] font-semibold text-slate-600">
                  {user?.flat_number ? `${user.block}-${user.flat_number}` : 'Society office'}
                </div>
              </div>
            )}
          </div>
          <div>
            <p className="label">Priority <span className="text-rose-500">*</span></p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {priorities.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, priority: p.id }))}
                  className={cn(
                    'rounded-xl border p-2.5 text-left transition',
                    form.priority === p.id ? 'border-brand-400 bg-brand-50/60 ring-2 ring-brand-500/10' : 'border-slate-200 hover:border-slate-300'
                  )}
                >
                  <p className="text-[11.5px] font-bold text-slate-800">{p.label}</p>
                  <p className="text-[8.5px] text-slate-400">{p.sla}</p>
                </button>
              ))}
            </div>
          </div>
          <Textarea label="Describe the issue" required rows={5} placeholder="What is happening, since when, and where exactly?" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
          <div>
            <p className="label">Photo (optional)</p>
            {form.photo ? (
              <div className="relative w-fit overflow-hidden rounded-xl border border-slate-200">
                <img src={form.photo} alt="Complaint attachment" className="h-32 w-48 object-cover" />
                <button type="button" onClick={() => setForm((f) => ({ ...f, photo: '' }))} className="absolute right-1.5 top-1.5 rounded-full bg-white/90 p-1 text-slate-600 shadow hover:text-rose-600">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/50 px-4 py-4 text-[11px] font-semibold text-slate-500 transition hover:border-brand-300 hover:bg-brand-50/30">
                {photoBusy ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
                {photoBusy ? 'Processing image...' : 'Attach a photo of the issue'}
                <input type="file" accept="image/*" className="hidden" onChange={addPhoto} disabled={photoBusy} />
              </label>
            )}
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">SLA for {form.priority} priority</p>
            <p className="mt-1 text-[10.5px] leading-relaxed text-slate-500">
              {form.priority === 'urgent' ? 'The team must respond within 6 hours. Auto-escalation to the committee after that.' : form.priority === 'high' ? 'The team must respond within 24 hours. Escalates automatically if unresolved.' : form.priority === 'medium' ? 'The team must respond within 48 hours.' : 'The team must respond within 72 hours.'} You will get status notifications at every step.
            </p>
          </div>
        </div>
      </Modal>

      {/* Complaint detail */}
      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail?.title || 'Complaint'}
        description={detail ? `${detail.ticket_no} · ${detail.category} · ${detail.flat || 'Society'}` : undefined}
        icon={Wrench}
        size="lg"
        footer={
          detail ? (
            <>
              <Button variant="secondary" onClick={() => setDetail(null)}>Close</Button>
              {isManager ? <Button loading={updating} onClick={updateComplaint} icon={CheckCircle2}>Update ticket</Button> : null}
            </>
          ) : null
        }
      >
        {detail ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={statusVariant(detail.status)} dot>{titleCase(detail.status)}</Badge>
              <Badge variant={statusVariant(detail.priority)}>{titleCase(detail.priority)} priority</Badge>
              <Badge variant="neutral"><Timer className="h-3 w-3" /> {detail.sla_hours}h SLA</Badge>
              {detail.rating ? <Badge variant="warning"><Star className="h-3 w-3 fill-amber-400" /> {detail.rating}/5</Badge> : null}
            </div>

            <div className="rounded-xl bg-slate-50 p-4 text-[12px] leading-relaxed text-slate-700">{detail.description}</div>

            {safeImageSrc(detail.photo) ? (
              <div className="overflow-hidden rounded-xl border border-slate-200">
                <img src={safeImageSrc(detail.photo)} alt="Complaint attachment" className="max-h-64 w-full object-cover" />
              </div>
            ) : null}

            <div className="grid gap-x-6 sm:grid-cols-2">
              <div className="divide-y divide-slate-100">
                <DetailRow label="Ticket" value={<span className="font-mono">{detail.ticket_no}</span>} />
                <DetailRow label="Raised by" value={detail.resident_name || 'Resident'} />
                <DetailRow label="Raised at" value={dateTimeFmt(detail.created_at)} />
                <DetailRow label="Due by" value={dateTimeFmt(detail.due_at)} />
              </div>
              <div className="divide-y divide-slate-100">
                <DetailRow label="Assigned to" value={detail.assigned_to || 'Not assigned'} />
                <DetailRow label="Resolved at" value={dateTimeFmt(detail.resolved_at)} />
                <DetailRow label="Flat" value={detail.flat || '—'} />
                <DetailRow label="Resident phone" value={detail.resident_phone || '—'} />
              </div>
            </div>

            {isManager ? (
              <div className="rounded-xl border border-brand-100 bg-brand-50/40 p-4">
                <p className="mb-3 flex items-center gap-1.5 text-[12px] font-bold text-slate-800"><Sparkles className="h-3.5 w-3.5 text-brand-600" /> Manage this ticket</p>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Select label="Status" value={manageStatus} onChange={(e) => setManageStatus(e.target.value)}>
                    {statusOptions.map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
                  </Select>
                  <Select label="Priority" value={managePriority} onChange={(e) => setManagePriority(e.target.value)}>
                    {priorities.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                  </Select>
                  <Select label="Assign to" value={manageAssignee} onChange={(e) => setManageAssignee(e.target.value)}>
                    <option value="">Unassigned</option>
                    {(data.staff || []).map((s) => <option key={s} value={s}>{s}</option>)}
                  </Select>
                </div>
                <Textarea className="mt-3" label="Internal note / resident update" rows={2} placeholder="Optional note shared with the resident" value={manageNote} onChange={(e) => setManageNote(e.target.value)} />
              </div>
            ) : null}

            {isResident && ['resolved', 'closed'].includes(detail.status) && detail.user_id === user?.id ? (
              detail.rating ? (
                <div className="rounded-xl border border-amber-100 bg-amber-50/50 p-4">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-800"><Star className="h-3.5 w-3.5" /> Your feedback</p>
                  <div className="mt-2"><RatingStars value={detail.rating} readOnly /></div>
                  {detail.feedback ? <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">{detail.feedback}</p> : null}
                </div>
              ) : (
                <div className="rounded-xl border border-amber-100 bg-amber-50/40 p-4">
                  <p className="flex items-center gap-1.5 text-[12px] font-bold text-amber-900"><Star className="h-3.5 w-3.5" /> Rate this resolution</p>
                  <p className="mt-0.5 text-[10px] text-amber-700">Your feedback helps the committee improve service quality.</p>
                  <div className="mt-2"><RatingStars value={rating} onChange={setRating} size={24} /></div>
                  <Textarea className="mt-2" rows={2} placeholder="Anything the team should know? (optional)" value={feedback} onChange={(e) => setFeedback(e.target.value)} />
                  <Button size="sm" className="mt-2" loading={feedbackBusy} onClick={submitFeedback}>Submit feedback</Button>
                </div>
              )
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
