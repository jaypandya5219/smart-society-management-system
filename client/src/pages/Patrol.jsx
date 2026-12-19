import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, ClipboardCheck, Clock3, Compass, Footprints,
  MapPin, RefreshCw, ShieldCheck, Siren, Sparkles, Timer, UserRound,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { cn, dateFmt, dateTimeFmt, timeAgo, timeFmt, titleCase } from '../lib/utils';
import {
  Avatar, Badge, Button, Card, EmptyState, Field, InfoBanner, Modal,
  PageHeader, PageLoader, ProgressBar, SectionHeader, StatCard, Tabs, Textarea,
} from '../components/ui';

const checkpoints = [
  { id: 'Main Gate', zone: 'Perimeter', hint: 'Visitor log, boom barrier, guard post', icon: MapPin },
  { id: 'North Boundary Wall', zone: 'Perimeter', hint: 'Check for tampering and lighting', icon: ShieldCheck },
  { id: 'Basement Parking P1', zone: 'Parking', hint: 'Vehicles, leaks, fire extinguishers', icon: MapPin },
  { id: 'Tower A Lobby', zone: 'Tower A', hint: 'Lift status, notice board, staircase', icon: MapPin },
  { id: 'Tower B Lobby', zone: 'Tower B', hint: 'Lift status, notice board, staircase', icon: MapPin },
  { id: 'Clubhouse', zone: 'Amenities', hint: 'Lights, AC, equipment, lock-up', icon: MapPin },
  { id: 'Swimming Pool Deck', zone: 'Amenities', hint: 'Gate lock, lifebuoy, pool lights', icon: MapPin },
  { id: 'Kids Play Area', zone: 'Amenities', hint: 'Equipment safety, sharp edges', icon: MapPin },
  { id: 'Fire Exit — Stairwell C', zone: 'Safety', hint: 'Clear access, extinguisher pressure', icon: AlertTriangle },
  { id: 'Meter & Pump Room', zone: 'Services', hint: 'Water pumps, electrical panel', icon: MapPin },
];

export default function Patrol() {
  const { user, toast, systemPulse } = useApp();
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('route');
  const [tick, setTick] = useState(0);

  const [logOpen, setLogOpen] = useState(false);
  const [checkpoint, setCheckpoint] = useState(checkpoints[0].id);
  const [status, setStatus] = useState('ok');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await api.get('/emergency/patrol');
      setLogs(result.logs || []);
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

  const today = new Date().toDateString();
  const todayLogs = logs.filter((log) => new Date(log.created_at).toDateString() === today);
  const myLogs = logs.filter((log) => log.guard_id === user?.id);
  const issues = logs.filter((log) => log.status === 'issue');

  const visitedToday = useMemo(() => new Set(todayLogs.map((log) => log.checkpoint)), [todayLogs]);
  const progress = Math.round((visitedToday.size / checkpoints.length) * 100);

  const latestFor = (name) => logs.find((log) => log.checkpoint === name);
  const lastShiftLog = myLogs[0];

  const openLog = (name, presetStatus = 'ok') => {
    setCheckpoint(name);
    setStatus(presetStatus);
    setNotes('');
    setLogOpen(true);
  };

  const submitLog = async () => {
    setSaving(true);
    try {
      const result = await api.post('/emergency/patrol', { checkpoint, status, notes: notes.trim() || undefined });
      toast(result.message || 'Patrol logged', 'success');
      setLogOpen(false);
      setNotes('');
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <PageLoader rows={3} />;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Security operations"
        title="Patrol Rounds"
        description="Walk the route, log every checkpoint and raise issues straight to the admin and committee."
        actions={
          <>
            <Badge variant={progress === 100 ? 'success' : 'brand'}>
              <Footprints className="h-3.5 w-3.5" /> {visitedToday.size}/{checkpoints.length} checkpoints today
            </Badge>
            <Button variant="secondary" icon={RefreshCw} onClick={() => setTick((t) => t + 1)}>Refresh</Button>
            <Button icon={ClipboardCheck} onClick={() => openLog(checkpoints[0].id)}>Log checkpoint</Button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Patrol progress" value={`${progress}%`} icon={Compass} accent={progress === 100 ? 'brand' : 'sky'} sub={`${visitedToday.size} of ${checkpoints.length} checkpoints covered`} />
        <StatCard label="Logs today" value={todayLogs.length} icon={ClipboardCheck} accent="violet" sub="All guards on shift" />
        <StatCard label="Reported issues" value={issues.filter((l) => l.status === 'issue' && new Date(l.created_at).toDateString() === today).length} icon={AlertTriangle} accent={issues.length ? 'amber' : 'brand'} sub="Open items for the committee" />
        <StatCard label="Your last round" value={lastShiftLog ? timeAgo(lastShiftLog.created_at) : '—'} icon={Clock3} accent="slate" sub={lastShiftLog ? `${lastShiftLog.checkpoint} · ${titleCase(lastShiftLog.status)}` : 'No checkpoint logged yet'} />
      </div>

      <Card className="card-pad">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SectionHeader title="Tonight's route" subtitle="Complete all ten checkpoints for full coverage" className="mb-0" />
          <Badge variant={progress === 100 ? 'success' : 'warning'}>{progress === 100 ? 'Route completed 🎉' : `${checkpoints.length - visitedToday.size} remaining`}</Badge>
        </div>
        <ProgressBar value={progress} className="mt-4" color={progress === 100 ? 'bg-emerald-500' : 'bg-brand-500'} />
        <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {checkpoints.map((point, index) => {
            const latest = latestFor(point.id);
            const doneToday = visitedToday.has(point.id);
            const isIssue = latest?.status === 'issue' && new Date(latest.created_at).toDateString() === today;
            return (
              <div
                key={point.id}
                className={cn(
                  'flex items-start gap-2.5 rounded-xl border p-3 transition',
                  isIssue ? 'border-rose-200 bg-rose-50/50' : doneToday ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200 bg-white'
                )}
              >
                <span className={cn(
                  'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[10px] font-extrabold',
                  isIssue ? 'bg-rose-100 text-rose-700' : doneToday ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
                )}>
                  {isIssue ? <AlertTriangle className="h-4 w-4" /> : doneToday ? <CheckCircle2 className="h-4 w-4" /> : index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11px] font-bold text-slate-800">{point.id}</p>
                  <p className="text-[8.5px] font-semibold uppercase tracking-wider text-slate-400">{point.zone}</p>
                  <p className="mt-0.5 text-[9px] leading-relaxed text-slate-500">{latest ? `Last: ${timeAgo(latest.created_at)} · ${titleCase(latest.status)}` : 'Not logged yet'}</p>
                </div>
                <button
                  onClick={() => openLog(point.id)}
                  className={cn('rounded-lg px-2 py-1 text-[8.5px] font-bold transition', doneToday ? 'text-slate-400 hover:bg-slate-100' : 'bg-brand-600 text-white hover:bg-brand-700')}
                >
                  Log
                </button>
              </div>
            );
          })}
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="section-title">Patrol log</h2>
              <p className="text-[10px] text-slate-500">Newest checkpoints first</p>
            </div>
            <Badge variant="brand">{logs.length} entries</Badge>
          </div>
          {logs.length === 0 ? (
            <EmptyState icon={Footprints} title="No patrols logged yet" message="Tap a checkpoint above to log your first round." action={<Button size="sm" variant="soft" onClick={() => openLog(checkpoints[0].id)}>Log a checkpoint</Button>} />
          ) : (
            <div className="max-h-[520px] divide-y divide-slate-100 overflow-y-auto">
              {logs.map((log) => (
                <div key={log.id} className="flex items-start gap-3 px-5 py-3">
                  <span className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', log.status === 'issue' ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-600')}>
                    {log.status === 'issue' ? <AlertTriangle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-[11.5px] font-bold text-slate-800">{log.checkpoint}</p>
                      <Badge variant={log.status === 'issue' ? 'danger' : 'success'} dot>{titleCase(log.status)}</Badge>
                    </div>
                    {log.notes ? <p className="mt-0.5 text-[10.5px] text-slate-500">{log.notes}</p> : null}
                    <p className="mt-0.5 text-[9px] text-slate-400">{log.guard_name} · {dateTimeFmt(log.created_at)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <div className="space-y-4">
          <Card className="card-pad">
            <SectionHeader title="Shift briefing" subtitle="Remember these points" />
            <div className="space-y-2.5">
              {[
                'Carry the torch and gate keys at all times.',
                'Log every checkpoint — an unlogged round is an incomplete round.',
                'Report leaks, broken lights and fire-exit blockages as issues.',
                'Escalate a medical emergency to the SOS desk and call 112 if needed.',
                'Verify every visitor pass before opening the boom barrier.',
              ].map((line) => (
                <div key={line} className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600" />
                  <p className="text-[10.5px] leading-relaxed text-slate-500">{line}</p>
                </div>
              ))}
            </div>
          </Card>

          <Card className="card-pad">
            <SectionHeader title="Open issues" subtitle="Raised from patrol rounds" action={<Badge variant={issues.length ? 'danger' : 'success'}>{issues.length}</Badge>} />
            {issues.length === 0 ? (
              <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-3 text-center">
                <CheckCircle2 className="mx-auto h-5 w-5 text-emerald-600" />
                <p className="mt-1 text-[10.5px] font-semibold text-emerald-800">No issues reported</p>
                <p className="text-[9px] text-emerald-600">Keep up the good work.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {issues.slice(0, 4).map((issue) => (
                  <div key={issue.id} className="rounded-xl border border-rose-100 bg-rose-50/40 p-2.5">
                    <p className="text-[10.5px] font-bold text-slate-800">{issue.checkpoint}</p>
                    <p className="text-[9.5px] leading-relaxed text-slate-500">{issue.notes || 'Issue reported during patrol'}</p>
                    <p className="mt-0.5 text-[8.5px] text-slate-400">{issue.guard_name} · {timeAgo(issue.created_at)}</p>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="card-pad">
            <SectionHeader title="Emergency ready" subtitle="Guard desk protocol" />
            <div className="rounded-xl bg-gradient-to-br from-rose-600 to-rose-800 p-3.5 text-white">
              <p className="flex items-center gap-1.5 text-[11px] font-extrabold"><Siren className="h-3.5 w-3.5" /> On any SOS</p>
              <ol className="mt-1.5 space-y-1 text-[9.5px] leading-relaxed text-rose-100">
                <li>1. Acknowledge in the Emergency console.</li>
                <li>2. Reach the flat or location within 3 minutes.</li>
                <li>3. Call 112 for medical, fire or police help.</li>
                <li>4. Keep the gate clear for emergency vehicles.</li>
              </ol>
            </div>
          </Card>
        </div>
      </div>

      {/* Log checkpoint */}
      <Modal
        open={logOpen}
        onClose={() => setLogOpen(false)}
        title="Log a patrol checkpoint"
        description="Your round is timestamped and visible to the society admin."
        icon={ClipboardCheck}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setLogOpen(false)}>Cancel</Button>
            <Button loading={saving} onClick={submitLog} icon={status === 'issue' ? AlertTriangle : CheckCircle2}>
              {status === 'issue' ? 'Report issue' : 'Log checkpoint'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Checkpoint" required>
            <select className="select" value={checkpoint} onChange={(e) => setCheckpoint(e.target.value)}>
              {checkpoints.map((point) => <option key={point.id} value={point.id}>{point.id} · {point.zone}</option>)}
            </select>
          </Field>
          <div>
            <p className="label">Round status <span className="text-rose-500">*</span></p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setStatus('ok')}
                className={cn('flex items-center gap-2 rounded-xl border p-3 text-left transition', status === 'ok' ? 'border-emerald-400 bg-emerald-50 ring-2 ring-emerald-500/10' : 'border-slate-200 hover:border-slate-300')}
              >
                <CheckCircle2 className={cn('h-4 w-4', status === 'ok' ? 'text-emerald-600' : 'text-slate-400')} />
                <div>
                  <p className="text-[11.5px] font-bold text-slate-800">All clear</p>
                  <p className="text-[8.5px] text-slate-400">Checkpoint is normal</p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setStatus('issue')}
                className={cn('flex items-center gap-2 rounded-xl border p-3 text-left transition', status === 'issue' ? 'border-rose-400 bg-rose-50 ring-2 ring-rose-500/10' : 'border-slate-200 hover:border-slate-300')}
              >
                <AlertTriangle className={cn('h-4 w-4', status === 'issue' ? 'text-rose-600' : 'text-slate-400')} />
                <div>
                  <p className="text-[11.5px] font-bold text-slate-800">Issue found</p>
                  <p className="text-[8.5px] text-slate-400">Alert the committee</p>
                </div>
              </button>
            </div>
          </div>
          <Textarea
            label={status === 'issue' ? 'Describe the issue' : 'Notes (optional)'}
            rows={3}
            maxLength={400}
            placeholder={status === 'issue' ? 'e.g. Fire extinguisher in Tower B is past its refill date' : 'Anything worth noting from this checkpoint...'}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          {status === 'issue' ? (
            <InfoBanner tone="warning" title="The admin and committee will be notified">
              Serious issues should also be reported by phone to the security supervisor. Use the Emergency console for immediate danger.
            </InfoBanner>
          ) : null}
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Logging as</p>
            <div className="mt-1 flex items-center gap-2">
              <Avatar name={user?.name} size="xs" />
              <p className="text-[10.5px] font-semibold text-slate-700">{user?.name} · {timeFmt(new Date().toISOString())}</p>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
