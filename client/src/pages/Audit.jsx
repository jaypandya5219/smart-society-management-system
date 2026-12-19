import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, Ban, CheckCircle2, Download, Edit3, Footprints, LogIn, PlusCircle,
  RefreshCw, ScrollText, Search, ShieldCheck, Siren, Trash2, Users, Wallet,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { cn, dateTimeFmt, prettyAction, timeFmt, titleCase } from '../lib/utils';
import {
  Badge, Button, Card, EmptyState, InfoBanner, PageHeader, PageLoader, Select,
  StatCard,
} from '../components/ui';

const actionMeta = (action = '') => {
  const a = String(action).toUpperCase();
  if (a.includes('DELETE') || a.includes('REMOVE')) return { icon: Trash2, tone: 'bg-rose-50 text-rose-600' };
  if (a.includes('CREATE') || a.includes('ADD')) return { icon: PlusCircle, tone: 'bg-emerald-50 text-emerald-600' };
  if (a.includes('UPDATE') || a.includes('EDIT')) return { icon: Edit3, tone: 'bg-sky-50 text-sky-600' };
  if (a.includes('LOGIN') || a.includes('AUTH')) return { icon: LogIn, tone: 'bg-violet-50 text-violet-600' };
  if (a.includes('PAY') || a.includes('BILL')) return { icon: Wallet, tone: 'bg-brand-50 text-brand-700' };
  if (a.includes('APPROVE') || a.includes('CHECKIN')) return { icon: CheckCircle2, tone: 'bg-emerald-50 text-emerald-600' };
  if (a.includes('REJECT') || a.includes('DENY') || a.includes('BLACKLIST')) return { icon: Ban, tone: 'bg-rose-50 text-rose-600' };
  if (a.includes('SOS') || a.includes('EMERGENCY')) return { icon: Siren, tone: 'bg-rose-50 text-rose-600' };
  if (a.includes('PATROL')) return { icon: Footprints, tone: 'bg-amber-50 text-amber-600' };
  if (a.includes('VISITOR')) return { icon: Users, tone: 'bg-sky-50 text-sky-600' };
  return { icon: ScrollText, tone: 'bg-slate-100 text-slate-500' };
};

const ranges = [
  { id: 'all', label: 'All time' },
  { id: 'today', label: 'Today' },
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
];

function withinRange(date, range) {
  if (range === 'all') return true;
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (range === 'today') return d >= start;
  if (range === '7d') {
    const limit = new Date(now);
    limit.setDate(limit.getDate() - 7);
    return d >= limit;
  }
  if (range === '30d') {
    const limit = new Date(now);
    limit.setDate(limit.getDate() - 30);
    return d >= limit;
  }
  return true;
}

function csvDownload(logs, platform) {
  const header = ['Timestamp', 'Society', 'User', 'Role', 'Action', 'Entity', 'Entity ID', 'Details'];
  const lines = logs.map((log) => [
    log.created_at,
    platform ? log.society_name || '' : '',
    log.user_name || 'System',
    log.user_role || '',
    log.action,
    log.entity || '',
    log.entity_id ?? '',
    log.details || '',
  ]);
  const escape = (value) => `"${String(value).replace(/"/g, '""')}"`;
  const csv = [header, ...lines].map((row) => row.map(escape).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export default function Audit() {
  const { user, toast, systemPulse } = useApp();
  const isSuper = user?.role === 'superadmin';

  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const [search, setSearch] = useState('');
  const [action, setAction] = useState('all');
  const [range, setRange] = useState('all');
  const [visible, setVisible] = useState(40);

  const load = useCallback(async () => {
    try {
      const data = isSuper
        ? await api.get('/admin/platform-audit')
        : await api.get('/admin/audit?limit=200');
      setLogs(data.logs || []);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, isSuper]);

  useEffect(() => {
    load();
  }, [load, systemPulse]);

  const actions = useMemo(
    () => [...new Set(logs.map((log) => log.action))].sort(),
    [logs]
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return logs.filter((log) => {
      if (action !== 'all' && log.action !== action) return false;
      if (!withinRange(log.created_at, range)) return false;
      if (!term) return true;
      return `${log.user_name || ''} ${log.user_role || ''} ${log.action} ${log.entity || ''} ${log.details || ''} ${log.society_name || ''}`
        .toLowerCase()
        .includes(term);
    });
  }, [logs, action, range, search]);

  const stats = useMemo(() => {
    const today = new Date().toDateString();
    const todayCount = logs.filter((log) => new Date(log.created_at).toDateString() === today).length;
    const actors = new Set(logs.map((log) => log.user_name).filter(Boolean)).size;
    const critical = logs.filter((log) => ['DELETE', 'REMOVE', 'BLACKLIST'].some((word) => String(log.action).toUpperCase().includes(word))).length;
    return { todayCount, actors, critical };
  }, [logs]);

  const grouped = useMemo(() => {
    const buckets = new Map();
    filtered.slice(0, visible).forEach((log) => {
      const d = new Date(log.created_at);
      const key = Number.isNaN(d.getTime()) ? 'Unknown date' : d.toDateString();
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(log);
    });
    return [...buckets.entries()];
  }, [filtered, visible]);

  const labelForDate = (key) => {
    if (key === 'Unknown date') return key;
    const date = new Date(key);
    const today = new Date().toDateString();
    const yesterday = new Date(Date.now() - 86400000).toDateString();
    if (key === today) return 'Today';
    if (key === yesterday) return 'Yesterday';
    return date.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  };

  if (loading) return <PageLoader rows={3} />;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={isSuper ? 'Platform governance' : 'Society governance'}
        title={isSuper ? 'Platform Audit' : 'Audit Log'}
        description={isSuper
          ? 'Every society, admin action and security event across the platform — immutable, searchable and exportable.'
          : 'A complete record of approvals, payments, edits and security actions inside your society.'}
        actions={
          <>
            <Button variant="secondary" icon={RefreshCw} onClick={() => setTick((t) => t + 1)}>Refresh</Button>
            <Button icon={Download} onClick={() => { csvDownload(filtered, isSuper); toast(`${filtered.length} audit entries exported`, 'success'); }}>Export CSV</Button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Audit entries" value={logs.length} icon={ScrollText} accent="brand" sub={isSuper ? 'Across every society' : 'Retained for society review'} />
        <StatCard label="Logged today" value={stats.todayCount} icon={Activity} accent="sky" sub="Actions in the last 24 hours" />
        <StatCard label="Unique actors" value={stats.actors} icon={Users} accent="violet" sub="Residents, staff and administrators" />
        <StatCard label="Destructive actions" value={stats.critical} icon={ShieldCheck} accent={stats.critical ? 'amber' : 'brand'} sub="Deletions and blacklist changes" />
      </div>

      {isSuper ? (
        <InfoBanner tone="info" title="Cross-society visibility">
          Platform audit entries are read-only and include actions from every community. Society admins only ever see their own society&apos;s trail.
        </InfoBanner>
      ) : null}

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <h2 className="section-title">Activity trail</h2>
            <p className="text-[10px] text-slate-500">{filtered.length} matching entries{action !== 'all' ? ` · ${prettyAction(action)}` : ''}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={action} onChange={(e) => setAction(e.target.value)} className="h-10 w-[170px]">
              <option value="all">All actions</option>
              {actions.map((a) => <option key={a} value={a}>{prettyAction(a)}</option>)}
            </Select>
            <Select value={range} onChange={(e) => setRange(e.target.value)} className="h-10 w-[140px]">
              {ranges.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </Select>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={isSuper ? 'Search actor, society, action...' : 'Search actor, action, details...'} className="input h-10 w-full pl-10 sm:w-64" />
            </div>
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState icon={ScrollText} title="No audit entries match this view" message="Try a different action, date range or search term." />
        ) : (
          <div>
            {grouped.map(([dateKey, entries]) => (
              <div key={dateKey}>
                <div className="sticky top-0 z-10 flex items-center justify-between border-y border-slate-100 bg-slate-50/90 px-5 py-1.5 backdrop-blur">
                  <p className="text-[9px] font-extrabold uppercase tracking-[0.12em] text-slate-500">{labelForDate(dateKey)}</p>
                  <p className="text-[8.5px] font-semibold text-slate-400">{entries.length} actions</p>
                </div>
                <div className="divide-y divide-slate-50">
                  {entries.map((log) => {
                    const meta = actionMeta(log.action);
                    const Icon = meta.icon;
                    return (
                      <div key={log.id} className="flex items-start gap-3 px-5 py-3 transition hover:bg-slate-50/60">
                        <span className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', meta.tone)}>
                          <Icon className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <p className="text-[11.5px] font-bold text-slate-800">{prettyAction(log.action)}</p>
                            {log.entity ? <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[8px] font-semibold text-slate-500">{log.entity}{log.entity_id ? `#${log.entity_id}` : ''}</span> : null}
                            {isSuper && log.society_name ? <Badge variant="info">{log.society_name}</Badge> : null}
                          </div>
                          <p className="mt-0.5 text-[10.5px] leading-relaxed text-slate-600">{log.details || 'No additional details recorded.'}</p>
                          <p className="mt-0.5 text-[8.5px] text-slate-400">
                            {log.user_name || 'System'}{log.user_role ? ` · ${titleCase(log.user_role)}` : ''} · {dateTimeFmt(log.created_at)}
                          </p>
                        </div>
                        <span className="shrink-0 whitespace-nowrap font-mono text-[9px] font-semibold text-slate-400">{timeFmt(log.created_at)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {filtered.length > visible ? (
          <div className="flex items-center justify-center border-t border-slate-100 bg-slate-50/50 px-4 py-3">
            <Button size="sm" variant="secondary" onClick={() => setVisible((v) => v + 40)}>
              Show 40 more ({filtered.length - visible} remaining)
            </Button>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3">
          <p className="text-[9.5px] text-slate-400">Showing {Math.min(visible, filtered.length)} of {filtered.length} entries</p>
          <span className="flex items-center gap-1.5 text-[9px] text-slate-400"><ShieldCheck className="h-3 w-3" /> Audit records cannot be edited or deleted</span>
        </div>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: 'Visitor & gate actions', match: ['VISITOR', 'ASSIST', 'APPROVE', 'REJECT', 'CHECKIN', 'CHECKOUT'], icon: Users, tone: 'bg-sky-50 text-sky-700' },
          { label: 'Financial actions', match: ['PAY', 'BILL', 'EXPENSE', 'FEE'], icon: Wallet, tone: 'bg-brand-50 text-brand-700' },
          { label: 'Security actions', match: ['BLACKLIST', 'PATROL', 'SOS', 'EMERGENCY'], icon: ShieldCheck, tone: 'bg-rose-50 text-rose-600' },
          { label: 'Account actions', match: ['USER', 'PROFILE', 'PASSWORD', 'LOGIN', 'REGISTER'], icon: Users, tone: 'bg-violet-50 text-violet-600' },
        ].map((group) => {
          const count = logs.filter((log) => group.match.some((word) => String(log.action).toUpperCase().includes(word))).length;
          return (
            <Card key={group.label} className="card-pad">
              <div className="flex items-center gap-2.5">
                <span className={cn('flex h-9 w-9 items-center justify-center rounded-xl', group.tone)}><group.icon className="h-4 w-4" /></span>
                <div>
                  <p className="text-xl font-extrabold leading-none text-slate-900">{count}</p>
                  <p className="mt-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-400">{group.label}</p>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
