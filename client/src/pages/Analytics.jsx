import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle, ArrowRight, Building2, CalendarDays, ClipboardList, Clock3, Download,
  FileBarChart2, Home, MessageSquare, RefreshCw, Repeat, ShieldAlert, ShieldCheck,
  Sparkles, TrendingUp, UserRound, Users, Vote, Wallet, Wrench,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { cn, dateFmt, dateTimeFmt, inr, timeAgo, titleCase } from '../lib/utils';
import {
  Badge, Button, Card, EmptyState, InfoBanner, Modal, PageHeader, PageLoader,
  ProgressBar, SectionHeader, StatCard, Tabs,
} from '../components/ui';
import { BarsChart, DonutChart, HorizontalBars, TrendArea } from '../components/Charts';

const insightIcons = {
  security: ShieldAlert,
  clock: Clock3,
  repeat: Repeat,
  wallet: Wallet,
  alert: AlertTriangle,
  spark: Sparkles,
  tool: Wrench,
  shield: ShieldCheck,
};

const severityMeta = {
  high: { label: 'High priority', variant: 'danger', tone: 'border-rose-100 bg-rose-50/50' },
  medium: { label: 'Watch', variant: 'warning', tone: 'border-amber-100 bg-amber-50/50' },
  low: { label: 'Healthy', variant: 'success', tone: 'border-emerald-100 bg-emerald-50/40' },
  info: { label: 'Insight', variant: 'info', tone: 'border-sky-100 bg-sky-50/50' },
};

const reportTypes = [
  { id: 'residents', label: 'Resident directory', description: 'Owners, tenants, staff, flats and contact details', icon: UserRound },
  { id: 'flats', label: 'Flat inventory', description: 'Occupancy, maintenance amounts and ownership', icon: Building2 },
  { id: 'visitors', label: 'Visitor register', description: 'Every visitor, approval, risk and entry/exit time', icon: Users },
  { id: 'complaints', label: 'Complaint log', description: 'Tickets, priority, SLA status and ratings', icon: Wrench },
  { id: 'expenses', label: 'Expense ledger', description: 'Society spending by category and vendor', icon: ClipboardList },
];

export default function Analytics() {
  const { user, toast, systemPulse } = useApp();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [visitorData, setVisitorData] = useState(null);
  const [insights, setInsights] = useState([]);
  const [frequent, setFrequent] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('overview');
  const [tick, setTick] = useState(0);
  const [reportOpen, setReportOpen] = useState(false);
  const [downloading, setDownloading] = useState('');

  const load = useCallback(async () => {
    try {
      const [analyticsData, visitorAnalytics, insightData, frequentData] = await Promise.all([
        api.get('/admin/analytics'),
        api.get('/visitors/analytics'),
        api.get('/ai/insights'),
        api.get('/ai/frequent-visitors'),
      ]);
      setData(analyticsData);
      setVisitorData(visitorAnalytics);
      setInsights(insightData.insights || []);
      setFrequent(frequentData.visitors || []);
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

  const stats = data?.stats || {};
  const occupancy = data?.occupancy || {};
  const billing = data?.billing || [];
  const visitorTrend = data?.visitorTrend || [];
  const categories = data?.complaintCategories || [];
  const topDefaulters = data?.topDefaulters || [];
  const recentActivity = data?.recentActivity || [];
  const vCounts = visitorData?.counts || {};
  const byHour = visitorData?.byHour || [];
  const byCategory = visitorData?.byCategory || [];

  const categoryChart = useMemo(
    () => byCategory.map((c) => ({ name: titleCase(c.category), value: c.count })),
    [byCategory]
  );
  const hourChart = useMemo(
    () => byHour.map((h) => ({ hour: `${String(h.hour).padStart(2, '0')}:00`, count: h.count })),
    [byHour]
  );
  const complaintChart = useMemo(
    () => categories.map((c) => ({ name: titleCase(c.category), count: c.count })),
    [categories]
  );

  const download = async (type) => {
    setDownloading(type);
    try {
      await api.download(`/admin/reports?type=${type}`, `${type}-report-${new Date().toISOString().slice(0, 10)}.csv`);
      toast(`${titleCase(type)} report downloaded`, 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setDownloading('');
    }
  };

  if (loading || !data) return <PageLoader rows={3} />;

  const collectionRate = stats.collectedMonth && stats.outstanding
    ? Math.round((stats.collectedMonth / Math.max(1, stats.collectedMonth + stats.outstanding)) * 100)
    : 100;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Society intelligence"
        title="Analytics & Reports"
        description="Occupancy, visitor flow, collections and community health — analysed locally by the Niva AI engine and ready to export."
        actions={
          <>
            <Button variant="secondary" icon={RefreshCw} onClick={() => setTick((t) => t + 1)}>Refresh</Button>
            <Button icon={Download} onClick={() => setReportOpen(true)}>Download reports</Button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Occupancy"
          value={`${occupancy.rate || 0}%`}
          icon={Home}
          accent="brand"
          sub={`${(occupancy.occupied || 0) + (occupancy.rented || 0)} of ${occupancy.total || 0} flats occupied`}
          trend={<ProgressBar value={occupancy.rate || 0} />}
        />
        <StatCard label="Residents & tenants" value={stats.residents || 0} icon={Users} accent="sky" sub={`${stats.committee || 0} committee · ${stats.guards || 0} guards`} />
        <StatCard label="Collected this month" value={inr(stats.collectedMonth || 0, true)} icon={Wallet} accent="violet" sub={`${collectionRate}% of expected maintenance`} />
        <StatCard label="Outstanding dues" value={inr(stats.outstanding || 0, true)} icon={AlertTriangle} accent={stats.outstanding ? 'amber' : 'brand'} sub={`${topDefaulters.length} flats with pending bills`} />
      </div>

      <Tabs
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'visitors', label: 'Visitors & security', count: vCounts.total30 || 0 },
          { id: 'finance', label: 'Finance' },
          { id: 'community', label: 'Community', count: stats.openComplaints || 0 },
        ]}
        active={tab}
        onChange={setTab}
        className="w-fit"
      />

      {tab === 'overview' ? (
        <>
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-brand-50/80 to-white px-5 py-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm"><Sparkles className="h-5 w-5" /></span>
                <div>
                  <h2 className="section-title">Niva AI insights</h2>
                  <p className="text-[10px] text-slate-500">Anomalies, forecasts and recommended actions from local society data</p>
                </div>
              </div>
              <Badge variant="brand">{insights.length} insights</Badge>
            </div>
            <div className="grid gap-3 p-4 md:grid-cols-2">
              {insights.map((insight) => {
                const meta = severityMeta[insight.severity] || severityMeta.info;
                const Icon = insightIcons[insight.type] || Sparkles;
                return (
                  <div key={insight.id} className={cn('rounded-xl border p-3.5', meta.tone)}>
                    <div className="flex items-start gap-2.5">
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-slate-600 shadow-sm"><Icon className="h-4 w-4" /></span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-[11.5px] font-extrabold text-slate-800">{insight.title}</p>
                          <Badge variant={meta.variant}>{meta.label}</Badge>
                        </div>
                        <p className="mt-1 text-[10px] leading-relaxed text-slate-600">{insight.detail}</p>
                        {insight.link ? (
                          <button onClick={() => navigate(`/app${insight.link}`)} className="mt-1.5 flex items-center gap-1 text-[9.5px] font-bold text-brand-700 hover:text-brand-900">
                            {insight.actionLabel || 'Open'} <ArrowRight className="h-3 w-3" />
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
            <Card className="card-pad">
              <SectionHeader title="Occupancy mix" subtitle="Owner-occupied, rented and vacant homes" />
              <DonutChart
                data={[
                  { name: 'Owner occupied', value: occupancy.occupied || 0 },
                  { name: 'Rented', value: occupancy.rented || 0 },
                  { name: 'Vacant', value: occupancy.vacant || 0 },
                ]}
                colors={['#059669', '#8b5cf6', '#e2e8f0']}
                height={230}
              />
            </Card>
            <Card className="card-pad">
              <SectionHeader title="Occupancy by block" subtitle="Flats occupied in each block" action={<Badge variant="brand">{occupancy.byBlock?.length || 0} blocks</Badge>} />
              <HorizontalBars
                data={(occupancy.byBlock || []).map((b) => ({ name: `Block ${b.block}`, count: b.occupied }))}
                height={230}
              />
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="card-pad">
              <SectionHeader title="Recent activity" subtitle="The latest actions across the society" action={<Badge variant="neutral">{recentActivity.length}</Badge>} />
              {recentActivity.length === 0 ? (
                <p className="text-[10.5px] text-slate-400">No audit activity yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {recentActivity.slice(0, 7).map((entry) => (
                    <div key={entry.id} className="flex items-start gap-2.5">
                      <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[10.5px] font-semibold text-slate-700">{entry.details || titleCase(entry.action)}</p>
                        <p className="text-[8.5px] text-slate-400">{entry.user_name || 'System'} · {entry.action} · {timeAgo(entry.created_at)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card className="card-pad">
              <SectionHeader title="Community pulse" subtitle="Engagement across notices and shared spaces" />
              <div className="grid grid-cols-2 gap-2">
                {[
                  { label: 'Open complaints', value: stats.openComplaints || 0, icon: Wrench, tone: 'bg-amber-50 text-amber-700' },
                  { label: 'Avg. resolution', value: `${stats.avgResolution || 0}h`, icon: Clock3, tone: 'bg-sky-50 text-sky-700' },
                  { label: 'Forum posts', value: stats.forumPosts || 0, icon: MessageSquare, tone: 'bg-violet-50 text-violet-700' },
                  { label: 'Upcoming events', value: stats.events || 0, icon: CalendarDays, tone: 'bg-brand-50 text-brand-700' },
                ].map((item) => (
                  <div key={item.label} className="rounded-xl border border-slate-100 p-3">
                    <span className={cn('flex h-7 w-7 items-center justify-center rounded-lg', item.tone)}><item.icon className="h-3.5 w-3.5" /></span>
                    <p className="mt-1.5 text-lg font-extrabold leading-none text-slate-900">{item.value}</p>
                    <p className="mt-0.5 text-[8.5px] font-bold uppercase tracking-wider text-slate-400">{item.label}</p>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5">
                <span className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-600"><Vote className="h-3.5 w-3.5 text-brand-600" /> {stats.activePolls || 0} active polls</span>
                <span className="text-[10px] font-bold text-slate-500">{stats.participation || 0} votes cast</span>
              </div>
            </Card>
          </div>
        </>
      ) : null}

      {tab === 'visitors' ? (
        <>
          <Card className="card-pad">
            <SectionHeader
              title="Visitor flow — last 14 days"
              subtitle="Daily entries compared with approved visits"
              action={<Badge variant="success"><TrendingUp className="h-3 w-3" /> Live</Badge>}
            />
            <TrendArea
              data={visitorTrend}
              series={[
                { key: 'visitors', name: 'Visitor entries', color: '#059669' },
                { key: 'approved', name: 'Approved', color: '#0ea5e9' },
              ]}
              height={280}
            />
          </Card>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Visitors · 30 days" value={vCounts.total30 || 0} icon={Users} accent="brand" sub={`${vCounts.today || 0} today`} />
            <StatCard label="Inside right now" value={vCounts.inside || 0} icon={Home} accent="sky" sub={`${vCounts.pending || 0} awaiting approval`} />
            <StatCard label="High risk · 7 days" value={vCounts.highRisk || 0} icon={ShieldAlert} accent={vCounts.highRisk ? 'rose' : 'brand'} sub="Flagged by the AI risk engine" />
            <StatCard label="Denied entry · 30 days" value={vCounts.denied30 || 0} icon={AlertTriangle} accent={vCounts.denied30 ? 'amber' : 'slate'} sub={`Avg. stay ${vCounts.avgDuration || 0} minutes`} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="card-pad">
              <SectionHeader title="Visitor categories" subtitle="Last 30 days" />
              {categoryChart.length === 0 ? <EmptyState icon={Users} title="No visitor data" message="Visitor categories appear here once the gate logs arrivals." /> : (
                <DonutChart data={categoryChart} height={240} />
              )}
            </Card>
            <Card className="card-pad">
              <SectionHeader title="Gate traffic by hour" subtitle="When the gate is busiest" />
              {hourChart.length === 0 ? <EmptyState icon={Clock3} title="No traffic data" message="Hourly gate traffic appears here after visits are logged." /> : (
                <BarsChart data={hourChart} xKey="hour" series={[{ key: 'count', name: 'Visitors', color: '#8b5cf6' }]} height={240} />
              )}
            </Card>
          </div>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="section-title">Frequent visitors · 30 days</h2>
                <p className="text-[10px] text-slate-500">Three or more visits — consider permanent domestic-help passes</p>
              </div>
              <Badge variant="brand">{frequent.length} people</Badge>
            </div>
            {frequent.length === 0 ? (
              <EmptyState icon={Repeat} title="No repeat visitors" message="Visitors with three or more visits in the last 30 days will appear here." />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>Visitor</th><th>Flat</th><th>Visits</th><th>Rejected</th><th>Max risk</th><th>Last visit</th></tr></thead>
                  <tbody>
                    {frequent.map((person) => (
                      <tr key={`${person.phone}-${person.name}`}>
                        <td>
                          <p className="text-[11px] font-bold text-slate-800">{person.name}</p>
                          <p className="font-mono text-[9px] text-slate-400">{person.phone || 'No phone'}</p>
                        </td>
                        <td className="text-[10.5px] text-slate-600">{person.block ? `${person.block}-${person.flat_number}` : '—'}</td>
                        <td className="font-extrabold text-slate-800">{person.visits}</td>
                        <td className="text-[10.5px] text-slate-600">{person.rejected || 0}</td>
                        <td>
                          <Badge variant={Number(person.max_risk) >= 60 ? 'danger' : Number(person.max_risk) >= 30 ? 'warning' : 'success'}>
                            {person.max_risk || 0}%
                          </Badge>
                        </td>
                        <td className="whitespace-nowrap text-[9.5px] text-slate-500">{timeAgo(person.last_visit)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      ) : null}

      {tab === 'finance' ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Collected · this month" value={inr(stats.collectedMonth || 0, true)} icon={Wallet} accent="brand" sub={`${collectionRate}% collection efficiency`} />
            <StatCard label="Outstanding" value={inr(stats.outstanding || 0, true)} icon={AlertTriangle} accent={stats.outstanding ? 'amber' : 'brand'} sub="Across all unpaid bills" />
            <StatCard label="Defaulting flats" value={topDefaulters.length} icon={Building2} accent="violet" sub="Top outstanding balances" />
            <StatCard label="Vehicles registered" value={stats.vehicles || 0} icon={FileBarChart2} accent="sky" sub="Cars and two-wheelers" />
          </div>

          <Card className="card-pad">
            <SectionHeader title="Billed vs collected vs expenses" subtitle="Rolling six-month society finances" />
            <BarsChart
              data={billing}
              xKey="month"
              series={[
                { key: 'billed', name: 'Billed', color: '#cbd5e1' },
                { key: 'collected', name: 'Collected', color: '#059669' },
                { key: 'expenses', name: 'Expenses', color: '#f59e0b' },
              ]}
              height={290}
              formatter={(v) => inr(v, true)}
            />
          </Card>

          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="section-title">Top outstanding balances</h2>
                <p className="text-[10px] text-slate-500">Prioritise reminders for these flats</p>
              </div>
              <Badge variant="warning">{inr(stats.outstanding || 0, true)} outstanding</Badge>
            </div>
            {topDefaulters.length === 0 ? (
              <EmptyState icon={Wallet} title="No outstanding dues" message="Every flat is up to date on maintenance. Excellent collections." />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>Flat</th><th>Owner</th><th>Unpaid bills</th><th>Outstanding</th><th>Share of dues</th></tr></thead>
                  <tbody>
                    {topDefaulters.map((row) => (
                      <tr key={row.flat}>
                        <td className="font-extrabold text-slate-800">{row.flat}</td>
                        <td className="text-[10.5px] text-slate-600">{row.owner_name || '—'}</td>
                        <td className="text-[10.5px] text-slate-600">{row.bills}</td>
                        <td className="font-bold text-rose-600">{inr(row.dues)}</td>
                        <td className="w-40">
                          <ProgressBar value={Math.round((Number(row.dues) / Math.max(1, stats.outstanding)) * 100)} color="bg-rose-500" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <InfoBanner tone="info" title="Reports are generated from live data">
            Every CSV export uses the same database records you see on this dashboard. Share them with the committee for the monthly review.
          </InfoBanner>
        </>
      ) : null}

      {tab === 'community' ? (
        <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
          <Card className="card-pad">
            <SectionHeader title="Complaints by category" subtitle="All-time distribution" action={<Badge variant="warning">{stats.openComplaints || 0} open</Badge>} />
            {complaintChart.length === 0 ? <EmptyState icon={Wrench} title="No complaints" message="Complaint categories appear here when residents raise tickets." /> : (
              <HorizontalBars data={complaintChart} height={250} color="#f59e0b" />
            )}
          </Card>

          <div className="space-y-4">
            <Card className="card-pad">
              <SectionHeader title="Community health" subtitle="Participation across society life" />
              <div className="space-y-3">
                {[
                  { label: 'Residents & tenants', value: stats.residents || 0, max: stats.residents || 1, color: 'bg-brand-500', icon: Users },
                  { label: 'Forum posts', value: stats.forumPosts || 0, max: Math.max(stats.forumPosts || 0, 1), color: 'bg-violet-500', icon: MessageSquare },
                  { label: 'Poll votes cast', value: stats.participation || 0, max: Math.max(stats.participation || 0, 1), color: 'bg-sky-500', icon: Vote },
                  { label: 'Upcoming events', value: stats.events || 0, max: Math.max(stats.events || 0, 1), color: 'bg-amber-500', icon: CalendarDays },
                ].map((item) => (
                  <div key={item.label}>
                    <div className="flex items-center justify-between text-[10.5px]">
                      <span className="flex items-center gap-1.5 font-semibold text-slate-600"><item.icon className="h-3.5 w-3.5 text-slate-400" /> {item.label}</span>
                      <span className="font-extrabold text-slate-800">{item.value}</span>
                    </div>
                    <ProgressBar value={Math.round((item.value / item.max) * 100)} className="mt-1" color={item.color} />
                  </div>
                ))}
              </div>
            </Card>

            <Card className="card-pad">
              <SectionHeader title="SLA snapshot" subtitle="Complaint resolution performance" />
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl bg-emerald-50 p-3 text-center">
                  <p className="text-2xl font-extrabold text-emerald-700">{stats.avgResolution || 0}<span className="text-xs font-bold">h</span></p>
                  <p className="text-[8.5px] font-bold uppercase tracking-wider text-emerald-600">Avg. resolution</p>
                </div>
                <div className="rounded-xl bg-amber-50 p-3 text-center">
                  <p className="text-2xl font-extrabold text-amber-700">{stats.openComplaints || 0}</p>
                  <p className="text-[8.5px] font-bold uppercase tracking-wider text-amber-600">Open tickets</p>
                </div>
              </div>
              <Button className="mt-3 w-full" size="sm" variant="secondary" icon={Download} loading={downloading === 'expenses'} onClick={() => download('expenses')}>Download expense ledger</Button>
            </Card>
          </div>
        </div>
      ) : null}

      <Modal
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        title="Download society reports"
        description="CSV files are generated instantly from live records."
        icon={Download}
        size="md"
        footer={<Button variant="secondary" onClick={() => setReportOpen(false)}>Close</Button>}
      >
        <div className="space-y-2">
          {reportTypes.map((report) => (
            <div key={report.id} className="flex items-center gap-3 rounded-xl border border-slate-100 p-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><report.icon className="h-5 w-5" /></span>
              <div className="min-w-0 flex-1">
                <p className="text-[11.5px] font-bold text-slate-800">{report.label}</p>
                <p className="text-[9.5px] leading-relaxed text-slate-500">{report.description}</p>
              </div>
              <Button size="sm" variant="secondary" loading={downloading === report.id} onClick={() => download(report.id)}>CSV</Button>
            </div>
          ))}
        </div>
      </Modal>

      <Card className="card-pad">
        <SectionHeader title="Latest system activity" subtitle="Every export, edit and approval is written to the audit log" action={<Badge variant="brand"><ShieldCheck className="h-3 w-3" /> Audited</Badge>} />
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {recentActivity.slice(0, 6).map((entry) => (
            <div key={`bottom-${entry.id}`} className="rounded-xl border border-slate-100 px-3 py-2.5">
              <p className="truncate text-[10px] font-semibold text-slate-700">{entry.details || titleCase(entry.action)}</p>
              <p className="mt-0.5 text-[8.5px] text-slate-400">{entry.user_name || 'System'} · {dateTimeFmt(entry.created_at)}</p>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <p className="text-[9.5px] text-slate-400">Signed in as {user?.name} · {titleCase(user?.role)}</p>
          <button onClick={() => navigate('/app/audit')} className="flex items-center gap-1 text-[9.5px] font-bold text-brand-700 hover:text-brand-900">
            Open audit log <ArrowRight className="h-3 w-3" />
          </button>
        </div>
      </Card>
    </div>
  );
}
