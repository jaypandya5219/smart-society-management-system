import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle, ArrowRight, Ban, CheckCircle2, Clock3, Footprints, MapPin,
  Phone, Plus, RefreshCw, Search, ShieldAlert, ShieldCheck, Sparkles, Trash2,
  UserX, Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { cn, dateTimeFmt, timeAgo, titleCase } from '../lib/utils';
import {
  Badge, Button, Card, DetailRow, EmptyState, InfoBanner, Input, Modal,
  PageHeader, PageLoader, RiskPill, SectionHeader, StatCard, Tabs, Textarea,
} from '../components/ui';
import { BarsChart, DonutChart, TrendArea } from '../components/Charts';

const emptyEntry = { name: '', phone: '', reason: '' };

export default function Security() {
  const { user, toast, systemPulse } = useApp();
  const navigate = useNavigate();
  const isAdmin = user?.role === 'admin';
  const canBlacklist = ['admin', 'committee'].includes(user?.role);

  const [visitors, setVisitors] = useState(null);
  const [blacklist, setBlacklist] = useState([]);
  const [patrol, setPatrol] = useState([]);
  const [insights, setInsights] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('overview');
  const [search, setSearch] = useState('');
  const [tick, setTick] = useState(0);

  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState(emptyEntry);
  const [saving, setSaving] = useState(false);
  const [removeTarget, setRemoveTarget] = useState(null);
  const [removing, setRemoving] = useState(false);

  const load = useCallback(async () => {
    try {
      const [visitorData, blacklistData, patrolData, insightData] = await Promise.all([
        api.get('/visitors/analytics'),
        api.get('/visitors/blacklist'),
        api.get('/emergency/patrol'),
        api.get('/ai/insights'),
      ]);
      setVisitors(visitorData);
      setBlacklist(blacklistData.blacklist || []);
      setPatrol(patrolData.logs || []);
      setInsights(insightData.insights || []);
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

  const counts = visitors?.counts || {};
  const trend = visitors?.trend || [];
  const highRisk = visitors?.highRisk || [];
  const byCategory = visitors?.byCategory || [];
  const byHour = visitors?.byHour || [];
  const frequent = visitors?.frequent || [];

  const today = new Date().toDateString();
  const todayPatrol = patrol.filter((log) => new Date(log.created_at).toDateString() === today);
  const issues = patrol.filter((log) => log.status === 'issue');
  const openIssues = issues.filter((log) => ['issue', 'open'].includes(log.status));

  const filteredBlacklist = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return blacklist;
    return blacklist.filter((entry) => `${entry.name} ${entry.phone || ''} ${entry.reason || ''}`.toLowerCase().includes(term));
  }, [blacklist, search]);

  const addToBlacklist = async () => {
    if (!form.name.trim()) {
      toast('Enter the visitor name', 'error');
      return;
    }
    setSaving(true);
    try {
      const result = await api.post('/visitors/blacklist', {
        name: form.name.trim(),
        phone: form.phone.trim() || undefined,
        reason: form.reason.trim() || undefined,
      });
      toast(`${result.entry?.name || form.name} added to the blacklist`, 'success');
      setAddOpen(false);
      setForm(emptyEntry);
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const removeEntry = async () => {
    if (!removeTarget) return;
    setRemoving(true);
    try {
      const result = await api.delete(`/visitors/blacklist/${removeTarget.id}`);
      toast(result.message || 'Removed from blacklist', 'info');
      setRemoveTarget(null);
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setRemoving(false);
    }
  };

  const categoryChart = byCategory.map((c) => ({ name: titleCase(c.category), value: c.count }));
  const hourChart = byHour.map((h) => ({ hour: `${String(h.hour).padStart(2, '0')}:00`, count: h.count }));

  if (loading) return <PageLoader rows={3} />;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Security centre"
        title="Safety & Visitor Intelligence"
        description="Monitor gate risk, manage the visitor blacklist and review patrol coverage — all backed by the local AI risk engine."
        actions={
          <>
            <Button variant="secondary" icon={RefreshCw} onClick={() => setTick((t) => t + 1)}>Refresh</Button>
            {canBlacklist ? <Button variant="danger" icon={Ban} onClick={() => { setForm(emptyEntry); setAddOpen(true); }}>Blacklist visitor</Button> : null}
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="High-risk · 7 days" value={counts.highRisk || 0} icon={ShieldAlert} accent={counts.highRisk ? 'rose' : 'brand'} sub="Flagged by the AI risk engine" />
        <StatCard label="Inside right now" value={counts.inside || 0} icon={Users} accent="sky" sub={`${counts.today || 0} visitors today`} />
        <StatCard label="Denied · 30 days" value={counts.denied30 || 0} icon={Ban} accent={counts.denied30 ? 'amber' : 'slate'} sub="Entry refused at the gate" />
        <StatCard label="Blacklisted" value={blacklist.length} icon={UserX} accent={blacklist.length ? 'violet' : 'brand'} sub="Blocked from society entry" />
      </div>

      {counts.highRisk > 0 ? (
        <InfoBanner tone="danger" icon={ShieldAlert} title={`${counts.highRisk} high-risk visitor${counts.highRisk === 1 ? '' : 's'} flagged this week`}>
          AI risk scores combine visit frequency, blacklist matches, unusual timing and approval history. Review the signals below and confirm gate photos with the guard desk.
        </InfoBanner>
      ) : (
        <InfoBanner tone="success" icon={ShieldCheck} title="Gate risk is currently low">
          No high-risk visitor was recorded in the last seven days. The AI engine keeps monitoring every arrival in the background.
        </InfoBanner>
      )}

      <Tabs
        tabs={[
          { id: 'overview', label: 'Risk overview' },
          { id: 'blacklist', label: 'Blacklist', count: blacklist.length },
          { id: 'patrol', label: 'Patrol coverage', count: todayPatrol.length },
          { id: 'insights', label: 'AI insights', count: insights.length },
        ]}
        active={tab}
        onChange={setTab}
        className="w-fit"
      />

      {tab === 'overview' ? (
        <>
          <Card className="card-pad">
            <SectionHeader
              title="Visitor arrivals — last 7 days"
              subtitle="Daily gate entries across the society"
              action={<Badge variant="brand"><Sparkles className="h-3 w-3" /> AI monitored</Badge>}
            />
            <TrendArea
              data={trend}
              series={[{ key: 'visitors', name: 'Visitor entries', color: '#059669' }]}
              height={260}
            />
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="card-pad">
              <SectionHeader title="Who visits" subtitle="Last 30 days by category" />
              {categoryChart.length === 0 ? <EmptyState icon={Users} title="No visitor data" message="Categories appear once the gate logs visitors." /> : <DonutChart data={categoryChart} height={230} />}
            </Card>
            <Card className="card-pad">
              <SectionHeader title="Peak gate hours" subtitle="Plan guard breaks around busy periods" />
              {hourChart.length === 0 ? <EmptyState icon={Clock3} title="No traffic data" message="Hourly gate traffic appears here after visits are logged." /> : (
                <BarsChart data={hourChart} xKey="hour" series={[{ key: 'count', name: 'Visitors', color: '#f59e0b' }]} height={230} />
              )}
            </Card>
          </div>

          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="section-title">High-risk visitors</h2>
                <p className="text-[10px] text-slate-500">Latest AI-flagged arrivals — review context before denying entry</p>
              </div>
              <Badge variant={highRisk.length ? 'danger' : 'success'}>{highRisk.length} flagged</Badge>
            </div>
            {highRisk.length === 0 ? (
              <EmptyState icon={ShieldCheck} title="No high-risk visitors" message="AI has not flagged any visitor recently. Keep verifying every pass at the gate." />
            ) : (
              <div className="divide-y divide-slate-100">
                {highRisk.map((visitor) => (
                  <div key={visitor.id} className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-start">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600"><ShieldAlert className="h-4 w-4" /></span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-[11.5px] font-bold text-slate-800">{visitor.name}</p>
                        <RiskPill level={visitor.risk_level} score={visitor.risk_score} />
                        <Badge variant="neutral">{titleCase(visitor.category)}</Badge>
                      </div>
                      <p className="mt-0.5 text-[9.5px] text-slate-500">
                        {visitor.block ? `${visitor.block}-${visitor.flat_number}` : 'No flat'} · {visitor.phone || 'No phone'} · {visitor.purpose || 'Visit'}
                      </p>
                      {visitor.risk_reasons?.length ? (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {visitor.risk_reasons.slice(0, 4).map((reason, index) => (
                            <span key={index} className="rounded-md bg-rose-50 px-1.5 py-0.5 text-[8.5px] font-medium text-rose-700">{reason.label}</span>
                          ))}
                        </div>
                      ) : null}
                      <p className="mt-1 text-[8.5px] text-slate-400">{dateTimeFmt(visitor.created_at)} · {titleCase(visitor.status)} · approval {titleCase(visitor.approval_status)}</p>
                    </div>
                    {canBlacklist ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={Ban}
                        onClick={() => {
                          setForm({ name: visitor.name, phone: visitor.phone || '', reason: `Flagged high-risk by AI (${visitor.risk_score}%)` });
                          setAddOpen(true);
                        }}
                      >
                        Blacklist
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="card-pad">
            <SectionHeader title="Repeat visitors" subtitle="Frequent entries in the last 30 days" action={<Badge variant="info">{frequent.length}</Badge>} />
            {frequent.length === 0 ? (
              <p className="text-[10.5px] text-slate-400">No repeat visitor pattern detected yet.</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {frequent.slice(0, 6).map((person) => (
                  <div key={`${person.phone}-${person.name}`} className="rounded-xl border border-slate-100 px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-[11px] font-bold text-slate-800">{person.name}</p>
                      <Badge variant="brand">{person.visits} visits</Badge>
                    </div>
                    <p className="mt-0.5 text-[9px] text-slate-400">{person.block ? `${person.block}-${person.flat_number}` : 'No flat'} · {timeAgo(person.last_visit)}</p>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      ) : null}

      {tab === 'blacklist' ? (
        <Card className="overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="section-title">Visitor blacklist</h2>
              <p className="text-[10px] text-slate-500">Blacklisted visitors are blocked at every gate and flagged during walk-in checks</p>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search blacklist..." className="input h-10 w-full pl-10 sm:w-56" />
              </div>
              {canBlacklist ? <Button size="sm" variant="danger" icon={Plus} onClick={() => { setForm(emptyEntry); setAddOpen(true); }}>Add</Button> : null}
            </div>
          </div>
          {filteredBlacklist.length === 0 ? (
            <EmptyState
              icon={Ban}
              title={blacklist.length ? 'No matching entries' : 'The blacklist is empty'}
              message={blacklist.length ? 'Try another name or phone number.' : 'No visitor is currently blocked. Add a person only with a documented reason.'}
              action={canBlacklist && !blacklist.length ? <Button size="sm" variant="soft" icon={Plus} onClick={() => setAddOpen(true)}>Blacklist a visitor</Button> : null}
            />
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredBlacklist.map((entry) => (
                <div key={entry.id} className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600"><Ban className="h-4 w-4" /></span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-[11.5px] font-bold text-slate-800">{entry.name}</p>
                      {entry.phone ? <span className="flex items-center gap-1 font-mono text-[9px] text-slate-500"><Phone className="h-2.5 w-2.5" /> {entry.phone}</span> : null}
                    </div>
                    <p className="mt-0.5 text-[10px] text-slate-500">{entry.reason || 'No reason recorded'}</p>
                    <p className="text-[8.5px] text-slate-400">Added by {entry.added_by_name || 'Society office'} · {dateTimeFmt(entry.created_at)}</p>
                  </div>
                  {isAdmin ? (
                    <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setRemoveTarget(entry)}>Remove</Button>
                  ) : (
                    <Badge variant="neutral">Admin only removal</Badge>
                  )}
                </div>
              ))}
            </div>
          )}
          <div className="flex items-center gap-2 border-t border-slate-100 bg-amber-50/40 px-4 py-3">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
            <p className="text-[9.5px] leading-relaxed text-amber-800">Only add a visitor with a genuine security concern. Blacklist decisions are logged and visible to the committee and society admin.</p>
          </div>
        </Card>
      ) : null}

      {tab === 'patrol' ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Checkpoints today" value={todayPatrol.length} icon={Footprints} accent="brand" sub="All guards on shift" />
            <StatCard label="Open issues" value={openIssues.length} icon={AlertTriangle} accent={openIssues.length ? 'rose' : 'brand'} sub="Raised from patrol rounds" />
            <StatCard label="Total patrol logs" value={patrol.length} icon={MapPin} accent="sky" sub="Retained for audit" />
            <StatCard label="Issue backlog" value={issues.length} icon={ShieldAlert} accent={issues.length ? 'amber' : 'slate'} sub="All-time flagged checkpoints" />
          </div>

          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="section-title">Patrol log</h2>
                <p className="text-[10px] text-slate-500">Every checkpoint logged by the security team</p>
              </div>
              <Badge variant="brand">{patrol.length} entries</Badge>
            </div>
            {patrol.length === 0 ? (
              <EmptyState icon={Footprints} title="No patrols logged" message="Guards log checkpoints from the Patrol Rounds screen during their shift." />
            ) : (
              <div className="max-h-[560px] divide-y divide-slate-100 overflow-y-auto">
                {patrol.map((log) => (
                  <div key={log.id} className="flex items-start gap-3 px-5 py-3">
                    <span className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', log.status === 'issue' ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-600')}>
                      {log.status === 'issue' ? <AlertTriangle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-[11.5px] font-bold text-slate-800">{log.checkpoint}</p>
                        <Badge variant={log.status === 'issue' ? 'danger' : 'success'} dot>{titleCase(log.status)}</Badge>
                      </div>
                      {log.notes ? <p className="mt-0.5 text-[10px] text-slate-500">{log.notes}</p> : null}
                      <p className="mt-0.5 text-[8.5px] text-slate-400">{log.guard_name} · {dateTimeFmt(log.created_at)}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      ) : null}

      {tab === 'insights' ? (
        <div className="grid gap-3 md:grid-cols-2">
          {insights.map((insight) => (
            <Card key={insight.id} className="card-pad">
              <div className="flex items-start gap-3">
                <span className={cn(
                  'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
                  insight.severity === 'high' ? 'bg-rose-50 text-rose-600' : insight.severity === 'medium' ? 'bg-amber-50 text-amber-600' : 'bg-brand-50 text-brand-700'
                )}>
                  <Sparkles className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="text-[12px] font-extrabold text-slate-800">{insight.title}</p>
                    <Badge variant={insight.severity === 'high' ? 'danger' : insight.severity === 'medium' ? 'warning' : insight.severity === 'low' ? 'success' : 'info'}>
                      {titleCase(insight.severity)}
                    </Badge>
                  </div>
                  <p className="mt-1 text-[10.5px] leading-relaxed text-slate-600">{insight.detail}</p>
                  {insight.link ? (
                    <button onClick={() => navigate(`/app${insight.link}`)} className="mt-2 flex items-center gap-1 text-[9.5px] font-bold text-brand-700 hover:text-brand-900">
                      {insight.actionLabel || 'Open'} <ArrowRight className="h-3 w-3" />
                    </button>
                  ) : null}
                </div>
              </div>
            </Card>
          ))}
        </div>
      ) : null}

      {/* Add blacklist entry */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Blacklist a visitor"
        description="The guard desk is notified and this person is blocked at every gate."
        icon={Ban}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button variant="danger" loading={saving} onClick={addToBlacklist}>Add to blacklist</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Visitor name" required placeholder="Full name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            <Input label="Phone" placeholder="10-digit mobile number" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value.replace(/[^\d+]/g, '') }))} />
          </div>
          <Textarea label="Reason" rows={3} maxLength={400} placeholder="Document why this visitor must be blocked — e.g. repeated gate disputes or a committee resolution..." value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} />
          <InfoBanner tone="warning" title="Use with care">
            Blacklisting is a serious action. The visitor will be denied entry and the guard will see a warning during walk-in verification. Only the society admin can remove an entry.
          </InfoBanner>
        </div>
      </Modal>

      {/* Remove blacklist entry */}
      <Modal
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        title="Remove from blacklist?"
        description={removeTarget ? `${removeTarget.name}${removeTarget.phone ? ` · ${removeTarget.phone}` : ''}` : undefined}
        icon={Trash2}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setRemoveTarget(null)}>Keep blocked</Button>
            <Button variant="danger" loading={removing} onClick={removeEntry}>Remove entry</Button>
          </>
        }
      >
        {removeTarget ? (
          <div className="space-y-3">
            <p className="text-sm leading-relaxed text-slate-600">This visitor will be allowed through the normal approval flow again. The removal is written to the audit trail.</p>
            <div className="rounded-xl border border-slate-100 px-3">
              <DetailRow label="Reason on file" value={removeTarget.reason || '—'} />
              <DetailRow label="Added by" value={removeTarget.added_by_name || 'Society office'} />
              <DetailRow label="Added on" value={dateTimeFmt(removeTarget.created_at)} />
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
