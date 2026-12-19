import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3, CheckCircle2, Clock3, Eye, Lock, Plus, RefreshCw, ShieldCheck,
  Trash2, Users, Vote, X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { cn, dateFmt, timeAgo, timeLeft, titleCase } from '../lib/utils';
import {
  Avatar, Badge, Button, Card, DetailRow, EmptyState, Field, InfoBanner, Input,
  Modal, PageHeader, PageLoader, ProgressBar, SectionHeader, StatCard, Tabs, Textarea,
} from '../components/ui';

function daysFromNow(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export default function Polls() {
  const { user, toast, systemPulse } = useApp();
  const isManager = ['admin', 'committee'].includes(user?.role);
  const isAdmin = user?.role === 'admin';
  const [polls, setPolls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('active');
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    question: '', description: '', options: ['', ''], is_anonymous: false, ends_at: daysFromNow(7),
  });
  const [saving, setSaving] = useState(false);

  const [detail, setDetail] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await api.get('/polls');
      setPolls(result.polls || []);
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

  const active = polls.filter((p) => p.status === 'active');
  const closed = polls.filter((p) => p.status !== 'active');
  const myVotes = polls.filter((p) => p.my_vote !== null && p.my_vote !== undefined).length;
  const totalVotes = polls.reduce((s, p) => s + Number(p.total_votes || 0), 0);
  const avgParticipation = polls.length
    ? Math.round(polls.reduce((s, p) => s + Number(p.participation || 0), 0) / polls.length)
    : 0;

  const visible = tab === 'active' ? active : tab === 'closed' ? closed : polls;

  const vote = async (poll, optionIndex) => {
    setBusy(`v-${poll.id}`);
    try {
      const result = await api.post(`/polls/${poll.id}/vote`, { option_index: optionIndex });
      setPolls((prev) => prev.map((p) => (p.id === poll.id ? result.poll : p)));
      if (detail?.id === poll.id) setDetail(result.poll);
      toast(result.message || 'Vote recorded', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const closePoll = async (poll) => {
    setBusy(`c-${poll.id}`);
    try {
      const result = await api.post(`/polls/${poll.id}/close`);
      setPolls((prev) => prev.map((p) => (p.id === poll.id ? result.poll : p)));
      if (detail?.id === poll.id) setDetail(result.poll);
      toast(result.message || 'Poll closed', 'info');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const removePoll = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const result = await api.delete(`/polls/${deleteTarget.id}`);
      toast(result.message || 'Poll deleted', 'info');
      setPolls((prev) => prev.filter((p) => p.id !== deleteTarget.id));
      setDeleteTarget(null);
      setDetail(null);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setDeleting(false);
    }
  };

  const addOption = () => {
    setForm((f) => (f.options.length >= 8 ? f : { ...f, options: [...f.options, ''] }));
  };

  const setOption = (index, value) => {
    setForm((f) => ({ ...f, options: f.options.map((o, i) => (i === index ? value : o)) }));
  };

  const removeOption = (index) => {
    setForm((f) => ({ ...f, options: f.options.length <= 2 ? f.options : f.options.filter((_, i) => i !== index) }));
  };

  const createPoll = async () => {
    const clean = form.options.map((o) => o.trim()).filter(Boolean);
    if (!form.question.trim()) {
      toast('Add a question for the poll', 'error');
      return;
    }
    if (clean.length < 2) {
      toast('Add at least two answer options', 'error');
      return;
    }
    setSaving(true);
    try {
      const result = await api.post('/polls', {
        question: form.question.trim(),
        description: form.description.trim(),
        options: clean,
        is_anonymous: form.is_anonymous,
        ends_at: new Date(`${form.ends_at}T23:59:00`).toISOString(),
      });
      toast(result.message || 'Poll published', 'success');
      setPolls((prev) => [result.poll, ...prev]);
      setCreateOpen(false);
      setForm({ question: '', description: '', options: ['', ''], is_anonymous: false, ends_at: daysFromNow(7) });
      setTab('active');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const tabs = useMemo(() => [
    { id: 'active', label: 'Active polls', count: active.length },
    { id: 'closed', label: 'Closed', count: closed.length },
    { id: 'all', label: 'All polls', count: polls.length },
  ], [active.length, closed.length, polls.length]);

  if (loading) return <PageLoader rows={3} />;

  const renderPoll = (poll, compact = false) => {
    const hasVoted = poll.my_vote !== null && poll.my_vote !== undefined;
    const expired = poll.status !== 'active';
    const leading = Math.max(...(poll.options || []).map((o) => o.votes), 0);
    return (
      <Card key={poll.id} className={cn('overflow-hidden', poll.status === 'active' && 'border-brand-100')}>
        <div className="p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant={poll.status === 'active' ? 'success' : 'neutral'} dot>{titleCase(poll.status)}</Badge>
                {poll.is_anonymous ? <Badge variant="violet"><Lock className="h-3 w-3" /> Anonymous</Badge> : <Badge variant="info"><Eye className="h-3 w-3" /> Named</Badge>}
                {hasVoted && !expired ? <Badge variant="brand"><CheckCircle2 className="h-3 w-3" /> You voted</Badge> : null}
              </div>
              <h3 className="mt-2 text-[15px] font-extrabold leading-snug text-slate-900">{poll.question}</h3>
              {poll.description ? <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500">{poll.description}</p> : null}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {isManager && poll.status === 'active' ? (
                <button onClick={() => closePoll(poll)} disabled={busy === `c-${poll.id}`} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[9.5px] font-bold text-slate-600 hover:bg-slate-50">
                  Close poll
                </button>
              ) : null}
              {isAdmin ? (
                <button onClick={() => setDeleteTarget(poll)} className="rounded-lg p-1.5 text-slate-300 hover:bg-rose-50 hover:text-rose-600" title="Delete poll">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          </div>

          <div className="mt-4 space-y-2">
            {poll.options.map((option) => {
              const mine = poll.my_vote === option.index;
              const isWinner = expired && leading > 0 && option.votes === leading;
              return (
                <button
                  key={option.index}
                  type="button"
                  disabled={expired || hasVoted || busy === `v-${poll.id}`}
                  onClick={() => vote(poll, option.index)}
                  className={cn(
                    'relative w-full overflow-hidden rounded-xl border p-3 text-left transition',
                    mine ? 'border-brand-400 bg-brand-50/60' : 'border-slate-200 hover:border-brand-300 hover:bg-brand-50/30',
                    (expired || hasVoted) && 'cursor-default'
                  )}
                >
                  <div
                    className={cn('absolute inset-y-0 left-0 -z-0', mine ? 'bg-brand-100/70' : isWinner ? 'bg-emerald-50' : 'bg-slate-50')}
                    style={{ width: `${Math.max(option.percentage, hasVoted || expired ? 0 : 0)}%` }}
                  />
                  <div className="relative flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className={cn(
                        'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2',
                        mine ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white'
                      )}>
                        {mine ? <CheckCircle2 className="h-2.5 w-2.5" /> : null}
                      </span>
                      <span className={cn('truncate text-[11.5px]', mine ? 'font-extrabold text-brand-900' : 'font-semibold text-slate-700')}>{option.label}</span>
                      {isWinner ? <Badge variant="success">Leading</Badge> : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-[10px] font-bold text-slate-500">{option.votes} vote{option.votes === 1 ? '' : 's'}</span>
                      <span className={cn('w-9 text-right text-[11px] font-extrabold', mine ? 'text-brand-700' : 'text-slate-700')}>{option.percentage}%</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-[9.5px] font-medium text-slate-400">
            <span className="flex items-center gap-1.5">
              <Users className="h-3 w-3" /> {poll.total_votes} vote{poll.total_votes === 1 ? '' : 's'} · {poll.participation}% participation
            </span>
            <span className="flex items-center gap-1.5">
              <Clock3 className="h-3 w-3" />
              {expired ? `Closed ${dateFmt(poll.ends_at, 'short')}` : `Ends in ${timeLeft(poll.ends_at)}`}
            </span>
            <button onClick={() => setDetail(poll)} className="flex items-center gap-1 font-bold text-brand-700 hover:text-brand-900">
              <BarChart3 className="h-3 w-3" /> View details
            </button>
          </div>

          {!hasVoted && !expired ? (
            <p className="mt-2 text-center text-[9px] font-semibold text-slate-400">Tap an option to cast your vote. Votes cannot be changed.</p>
          ) : null}
        </div>
      </Card>
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Digital democracy"
        title="Polls & Decisions"
        description="Have a say in how your society is run. Every flat gets one verified vote and results are transparent."
        actions={
          <>
            {isManager ? <Button icon={Plus} onClick={() => setCreateOpen(true)}>Create poll</Button> : null}
            <Button variant="secondary" icon={RefreshCw} onClick={() => setTick((t) => t + 1)}>Refresh</Button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active polls" value={active.length} icon={Vote} accent={active.length ? 'brand' : 'slate'} sub={active.length ? 'Cast your vote today' : 'No open polls right now'} />
        <StatCard label="Your votes" value={myVotes} icon={CheckCircle2} accent="sky" sub={`${polls.length - myVotes} poll${polls.length - myVotes === 1 ? '' : 's'} awaiting you`} />
        <StatCard label="Community votes" value={totalVotes} icon={Users} accent="violet" sub="Across all polls" />
        <StatCard label="Avg. participation" value={`${avgParticipation}%`} icon={BarChart3} accent="amber" sub="Share of eligible voters" />
      </div>

      {active.length > 0 ? (
        <InfoBanner tone="success" icon={ShieldCheck} title={`${active.length} decision${active.length === 1 ? '' : 's'} need your voice`}>
          Polls are one-vote-per-flat and cannot be changed after submission. Anonymous polls hide individual choices but still show totals.
        </InfoBanner>
      ) : null}

      <Tabs tabs={tabs} active={tab} onChange={setTab} className="w-fit" />

      {visible.length === 0 ? (
        <Card>
          <EmptyState
            icon={Vote}
            title={tab === 'active' ? 'No active polls' : 'No polls here yet'}
            message={isManager ? 'Create a poll to gather resident opinions on budgets, events or society rules.' : 'When the committee publishes a poll it will appear here.'}
            action={isManager ? <Button size="sm" variant="soft" icon={Plus} onClick={() => setCreateOpen(true)}>Create a poll</Button> : null}
          />
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {visible.map((poll) => renderPoll(poll))}
        </div>
      )}

      <Card className="card-pad">
        <SectionHeader title="How society polls work" subtitle="Fair, auditable and transparent" action={<Badge variant="brand"><Lock className="h-3 w-3" /> One flat, one vote</Badge>} />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: ShieldCheck, title: 'Verified voters', text: 'Only active residents, tenants and committee members can vote. Duplicate votes are blocked.' },
            { icon: BarChart3, title: 'Live results', text: 'Percentages update instantly as neighbours cast their votes.' },
            { icon: Eye, title: 'Transparent', text: 'Managers can see who voted in named polls. Anonymous polls never reveal individual choices.' },
            { icon: Lock, title: 'Auditable', text: 'Every vote and closure is written to the society audit trail.' },
          ].map((item) => (
            <div key={item.title} className="rounded-xl border border-slate-100 bg-slate-50/50 p-3.5">
              <item.icon className="h-4 w-4 text-brand-700" />
              <p className="mt-2 text-[11.5px] font-bold text-slate-800">{item.title}</p>
              <p className="mt-0.5 text-[10px] leading-relaxed text-slate-500">{item.text}</p>
            </div>
          ))}
        </div>
      </Card>

      {/* Create poll */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create a society poll"
        description="Residents are notified instantly. Polls are open until the end date you choose."
        icon={Vote}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button loading={saving} onClick={createPoll} icon={Vote}>Publish poll</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input label="Poll question" required maxLength={160} placeholder="e.g. Should we install EV charging points in parking B?" value={form.question} onChange={(e) => setForm((f) => ({ ...f, question: e.target.value }))} />
          <Textarea label="Context (optional)" rows={2} maxLength={500} placeholder="Explain why this decision matters..." value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
          <div>
            <p className="label">Answer options <span className="text-rose-500">*</span></p>
            <div className="space-y-2">
              {form.options.map((option, index) => (
                <div key={index} className="flex items-center gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[10px] font-extrabold text-slate-500">{index + 1}</span>
                  <input
                    className="input h-9 flex-1 text-[12px]"
                    placeholder={`Option ${index + 1}`}
                    maxLength={80}
                    value={option}
                    onChange={(e) => setOption(index, e.target.value)}
                  />
                  <button type="button" disabled={form.options.length <= 2} onClick={() => removeOption(index)} className="rounded-lg p-1.5 text-slate-300 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30">
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
            <Button size="sm" variant="ghost" icon={Plus} className="mt-2" onClick={addOption} disabled={form.options.length >= 8}>Add another option</Button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Voting ends on" required>
              <input type="date" className="input" min={new Date().toISOString().slice(0, 10)} value={form.ends_at} onChange={(e) => setForm((f) => ({ ...f, ends_at: e.target.value }))} />
            </Field>
            <Field label="Visibility">
              <label className="flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3.5">
                <input type="checkbox" checked={form.is_anonymous} onChange={(e) => setForm((f) => ({ ...f, is_anonymous: e.target.checked }))} className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
                <span className="text-[11.5px] font-semibold text-slate-700">Anonymous vote</span>
              </label>
            </Field>
          </div>
          <InfoBanner tone="info" title="Who can vote?">
            All active residents, tenants and committee members of {user?.society_name || 'your society'} can cast exactly one vote. The result is binding only as an advisory decision for the committee.
          </InfoBanner>
        </div>
      </Modal>

      {/* Poll detail */}
      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title="Poll details"
        description={detail?.question}
        icon={BarChart3}
        size="lg"
        footer={<Button variant="secondary" onClick={() => setDetail(null)}>Close</Button>}
      >
        {detail ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { label: 'Total votes', value: detail.total_votes },
                { label: 'Participation', value: `${detail.participation}%` },
                { label: 'Eligible voters', value: detail.eligible_voters },
                { label: 'Status', value: titleCase(detail.status) },
              ].map((s) => (
                <div key={s.label} className="rounded-xl bg-slate-50 p-3 text-center">
                  <p className="text-lg font-extrabold text-slate-900">{s.value}</p>
                  <p className="text-[8.5px] font-bold uppercase tracking-wider text-slate-400">{s.label}</p>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              {detail.options.map((option) => (
                <div key={option.index}>
                  <div className="flex items-center justify-between text-[11px]">
                    <span className={cn('font-semibold', detail.my_vote === option.index ? 'text-brand-800' : 'text-slate-600')}>
                      {option.label} {detail.my_vote === option.index ? '· your vote' : ''}
                    </span>
                    <span className="font-bold text-slate-500">{option.percentage}% ({option.votes})</span>
                  </div>
                  <ProgressBar value={option.percentage} className="mt-1" color={detail.my_vote === option.index ? 'bg-brand-600' : 'bg-slate-300'} />
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-slate-100 p-3">
              <DetailRow label="Created by" value={detail.created_by_name || 'Society committee'} />
              <DetailRow label="Published" value={dateFmt(detail.created_at)} />
              <DetailRow label="Voting closes" value={dateFmt(detail.ends_at, 'long')} />
              <DetailRow label="Visibility" value={detail.is_anonymous ? 'Anonymous' : 'Named votes'} />
            </div>

            {isManager && !detail.is_anonymous ? (
              <div>
                <p className="mb-2 text-[11px] font-bold text-slate-700">Voters ({detail.voter_names?.length || 0})</p>
                {(detail.voter_names || []).length === 0 ? (
                  <p className="text-[10.5px] text-slate-400">No votes have been cast yet.</p>
                ) : (
                  <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                    {detail.voter_names.map((v, index) => (
                      <div key={`${v.name}-${index}`} className="flex items-center gap-2 rounded-lg border border-slate-100 px-2.5 py-2">
                        <Avatar name={v.name} size="xs" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[10.5px] font-semibold text-slate-700">{v.name}</p>
                          <p className="text-[8.5px] text-slate-400">{v.flat || '—'}</p>
                        </div>
                        <Badge variant="brand">{detail.options[v.option_index]?.label || '—'}</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : null}

            {detail.is_anonymous ? (
              <InfoBanner tone="violet" title="Anonymous poll">
                Individual votes are hidden to protect voter privacy. Only aggregate totals are available.
              </InfoBanner>
            ) : null}

            {detail.status === 'active' ? (
              <p className="text-center text-[9.5px] text-slate-400">Voting closes {timeLeft(detail.ends_at)}. Votes are final once submitted.</p>
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* Delete */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete this poll?"
        description={deleteTarget?.question}
        icon={Trash2}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button variant="danger" loading={deleting} onClick={removePoll}>Delete poll</Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-slate-600">All votes and results for this poll will be permanently removed. This cannot be undone.</p>
      </Modal>
    </div>
  );
}
