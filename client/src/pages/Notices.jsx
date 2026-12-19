import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell, CalendarDays, CheckCheck, ChevronRight, Eye, FileText, Megaphone, Pencil,
  Pin, PinOff, Plus, Search, ShieldAlert, Sparkles, Trash2, Users, Wrench, X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { cn, dateFmt, timeAgo, titleCase, safeHttpsUrl } from '../lib/utils';
import {
  Avatar, Badge, Button, Card, EmptyState, Field, InfoBanner, Input, Modal,
  PageHeader, PageLoader, SearchInput, Select, StatCard, Tabs, Textarea,
} from '../components/ui';
import { todayInput } from '../lib/utils';

const categories = [
  { id: 'all', label: 'All notices' },
  { id: 'general', label: 'General' },
  { id: 'maintenance', label: 'Maintenance' },
  { id: 'event', label: 'Events' },
  { id: 'urgent', label: 'Urgent' },
];

const categoryStyles = {
  general: { badge: 'neutral', icon: FileText, wrap: 'bg-slate-100 text-slate-600' },
  maintenance: { badge: 'info', icon: Wrench, wrap: 'bg-sky-50 text-sky-600' },
  event: { badge: 'violet', icon: CalendarDays, wrap: 'bg-violet-50 text-violet-600' },
  urgent: { badge: 'danger', icon: ShieldAlert, wrap: 'bg-rose-50 text-rose-600' },
  security: { badge: 'warning', icon: ShieldAlert, wrap: 'bg-amber-50 text-amber-600' },
};

const emptyForm = { title: '', content: '', category: 'general', is_pinned: false, expires_at: '' };

export default function Notices() {
  const { user, toast, systemPulse } = useApp();
  const isManager = ['admin', 'committee'].includes(user?.role);
  const [data, setData] = useState({ notices: [], summary: {} });
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('all');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [composeOpen, setComposeOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [readers, setReaders] = useState(null);
  const [readersLoading, setReadersLoading] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (tab !== 'all') params.set('category', tab);
    if (debounced) params.set('q', debounced);
    try {
      const result = await api.get(`/notices?${params.toString()}`);
      setData(result);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, debounced, tick]);

  useEffect(() => {
    load();
  }, [load, systemPulse]);

  const openCompose = (notice = null) => {
    if (notice) {
      setEditing(notice);
      setForm({
        title: notice.title,
        content: notice.content,
        category: notice.category || 'general',
        is_pinned: Boolean(notice.is_pinned),
        expires_at: notice.expires_at ? new Date(notice.expires_at).toISOString().slice(0, 10) : '',
      });
    } else {
      setEditing(null);
      setForm(emptyForm);
    }
    setComposeOpen(true);
  };

  const submit = async () => {
    if (!form.title.trim() || !form.content.trim()) {
      toast('Add a title and message before publishing', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        title: form.title.trim(),
        content: form.content.trim(),
        expires_at: form.expires_at || null,
      };
      if (editing) {
        const result = await api.patch(`/notices/${editing.id}`, payload);
        toast(result.message || 'Notice updated', 'success');
      } else {
        const result = await api.post('/notices', payload);
        toast(result.message || 'Notice published', 'success');
      }
      setComposeOpen(false);
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const result = await api.delete(`/notices/${deleteTarget.id}`);
      toast(result.message || 'Notice deleted', 'info');
      setDeleteTarget(null);
      setDetail(null);
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setDeleting(false);
    }
  };

  const openNotice = async (notice) => {
    setDetail(notice);
    if (!notice.is_read) {
      try {
        await api.post(`/notices/${notice.id}/read`);
        setData((prev) => ({
          ...prev,
          notices: prev.notices.map((n) => (n.id === notice.id ? { ...n, is_read: 1, read_count: Number(n.read_count) + 1 } : n)),
          summary: { ...prev.summary, unread: Math.max(0, (prev.summary?.unread || 1) - 1) },
        }));
      } catch {
        /* read receipt is best-effort */
      }
    }
  };

  const showReaders = async (notice) => {
    setReadersLoading(true);
    setReaders({ notice, readers: [], nonReaders: [], totals: {} });
    try {
      const result = await api.get(`/notices/${notice.id}/readers`);
      setReaders(result);
    } catch (err) {
      toast(err.message, 'error');
      setReaders(null);
    } finally {
      setReadersLoading(false);
    }
  };

  const tabs = useMemo(
    () => categories.map((c) => ({ ...c, count: c.id === 'all' ? data.notices.length : data.notices.filter((n) => n.category === c.id).length })),
    [data.notices]
  );

  if (loading) return <PageLoader rows={3} />;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Community communication"
        title="Notice Board"
        description="Official announcements, maintenance updates and community news — with read receipts for management."
        actions={
          isManager ? (
            <Button icon={Plus} onClick={() => openCompose()}>Publish notice</Button>
          ) : (
            <Badge variant="brand"><Bell className="h-3.5 w-3.5" /> {data.summary?.unread || 0} unread</Badge>
          )
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Total notices" value={data.summary?.total || data.notices.length} icon={Megaphone} accent="brand" sub="Published to your society" />
        <StatCard label="Unread for you" value={data.summary?.unread || 0} icon={Bell} accent={data.summary?.unread ? 'amber' : 'brand'} sub={data.summary?.unread ? 'Tap a notice to mark it read' : 'You are all caught up'} />
        <StatCard label="Pinned" value={data.summary?.pinned || 0} icon={Pin} accent="violet" sub="Important notices kept on top" />
      </div>

      <Card className="overflow-hidden">
        <div className="border-b border-slate-100 p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <Tabs tabs={tabs} active={tab} onChange={setTab} />
            <SearchInput value={search} onChange={setSearch} placeholder="Search notices..." className="w-full sm:w-64" />
          </div>
        </div>

        {data.notices.length === 0 ? (
          <EmptyState
            icon={Megaphone}
            title="No notices found"
            message={search ? 'Try a different search term or category.' : 'When the committee publishes an announcement it will appear here.'}
            action={isManager ? <Button size="sm" variant="soft" icon={Plus} onClick={() => openCompose()}>Publish the first notice</Button> : null}
          />
        ) : (
          <div className="divide-y divide-slate-100">
            {data.notices.map((notice) => {
              const style = categoryStyles[notice.category] || categoryStyles.general;
              const Icon = style.icon;
              return (
                <button
                  key={notice.id}
                  onClick={() => openNotice(notice)}
                  className={cn(
                    'flex w-full items-start gap-3.5 px-4 py-4 text-left transition hover:bg-brand-50/30 sm:px-5',
                    !notice.is_read && 'bg-brand-50/20'
                  )}
                >
                  <span className={cn('mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', style.wrap)}>
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {notice.is_pinned ? <Pin className="h-3 w-3 fill-amber-400 text-amber-500" /> : null}
                      <p className={cn('text-[13px] text-slate-800', notice.is_read ? 'font-semibold' : 'font-extrabold')}>{notice.title}</p>
                      <Badge variant={style.badge}>{titleCase(notice.category)}</Badge>
                      {!notice.is_read ? <span className="h-1.5 w-1.5 rounded-full bg-brand-500" /> : null}
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-slate-500">{notice.content}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[9.5px] font-medium text-slate-400">
                      <span>{notice.posted_by_name || 'Society office'}</span>
                      <span>·</span>
                      <span>{timeAgo(notice.created_at)}</span>
                      {isManager ? (
                        <>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1"><Eye className="h-2.5 w-2.5" /> {notice.read_count}/{notice.total_residents} read</span>
                        </>
                      ) : null}
                      {notice.expires_at ? (
                        <>
                          <span>·</span>
                          <span>Valid till {dateFmt(notice.expires_at, 'short')}</span>
                        </>
                      ) : null}
                    </div>
                  </div>
                  <ChevronRight className="mt-2 h-4 w-4 shrink-0 text-slate-300" />
                </button>
              );
            })}
          </div>
        )}
      </Card>

      <p className="text-center text-[9.5px] text-slate-400">
        Read receipts are recorded automatically and visible to the committee. Live updates are enabled.
      </p>

      {/* Compose / edit */}
      <Modal
        open={composeOpen}
        onClose={() => setComposeOpen(false)}
        title={editing ? 'Edit notice' : 'Publish a notice'}
        description="Residents receive an instant in-app notification. Pinned notices stay at the top of the board."
        icon={Megaphone}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setComposeOpen(false)}>Cancel</Button>
            <Button loading={saving} onClick={submit} icon={editing ? Pencil : Sparkles}>
              {editing ? 'Save changes' : 'Publish notice'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input label="Notice title" required placeholder="e.g. Water supply interruption on Saturday" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
          <Textarea label="Message" required rows={6} placeholder="Write the full announcement..." value={form.content} onChange={(e) => setForm((f) => ({ ...f, content: e.target.value }))} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="Category" value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}>
              <option value="general">General</option>
              <option value="maintenance">Maintenance</option>
              <option value="event">Event</option>
              <option value="security">Security</option>
              <option value="urgent">Urgent</option>
            </Select>
            <Field label="Expires on (optional)" hint="The notice remains visible but is flagged as expired.">
              <input type="date" min={todayInput()} className="input" value={form.expires_at} onChange={(e) => setForm((f) => ({ ...f, expires_at: e.target.value }))} />
            </Field>
          </div>
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-amber-100 bg-amber-50/60 px-3.5 py-3">
            <input type="checkbox" checked={form.is_pinned} onChange={(e) => setForm((f) => ({ ...f, is_pinned: e.target.checked }))} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
            <span>
              <span className="flex items-center gap-1.5 text-[12px] font-bold text-amber-900"><Pin className="h-3.5 w-3.5" /> Pin this notice</span>
              <span className="mt-0.5 block text-[10.5px] leading-relaxed text-amber-700">Pinned notices appear above all others and are highlighted for every resident.</span>
            </span>
          </label>
          <InfoBanner tone="info" title="Who receives this?">
            All active residents, tenants and committee members of {user?.society_name || 'your society'} get an instant notification. Admins and committee members can view read receipts.
          </InfoBanner>
        </div>
      </Modal>

      {/* Detail */}
      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail?.title || 'Notice'}
        description={detail ? `${titleCase(detail.category)} · ${dateFmt(detail.created_at, 'long')} · ${detail.posted_by_name || 'Society office'}` : undefined}
        icon={Megaphone}
        size="md"
        footer={
          detail ? (
            <>
              <Button variant="secondary" onClick={() => setDetail(null)}>Close</Button>
              {isManager ? (
                <>
                  <Button variant="secondary" icon={Trash2} onClick={() => setDeleteTarget(detail)}>Delete</Button>
                  <Button variant="secondary" icon={Users} onClick={() => showReaders(detail)}>Read receipts</Button>
                  <Button icon={Pencil} onClick={() => { setDetail(null); openCompose(detail); }}>Edit</Button>
                </>
              ) : null}
            </>
          ) : null
        }
      >
        {detail ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={(categoryStyles[detail.category] || categoryStyles.general).badge}>{titleCase(detail.category)}</Badge>
              {detail.is_pinned ? <Badge variant="warning"><Pin className="h-3 w-3" /> Pinned</Badge> : null}
              <Badge variant={detail.is_read ? 'success' : 'brand'}>{detail.is_read ? 'Read' : 'New'}</Badge>
              {detail.expires_at ? <Badge variant="neutral">Valid till {dateFmt(detail.expires_at, 'short')}</Badge> : null}
            </div>
            <div className="whitespace-pre-wrap rounded-2xl bg-slate-50 p-4 text-[12.5px] leading-relaxed text-slate-700">
              {detail.content}
            </div>
            <div className="flex items-center gap-3 rounded-xl border border-slate-100 p-3">
              <Avatar name={detail.posted_by_name || 'Society office'} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="text-[11.5px] font-bold text-slate-800">{detail.posted_by_name || 'Society office'}</p>
                <p className="text-[9.5px] text-slate-400">{titleCase(detail.posted_by_role || 'admin')} · posted {timeAgo(detail.created_at)}</p>
              </div>
              {isManager ? (
                <div className="text-right">
                  <p className="text-sm font-extrabold text-slate-900">{detail.read_count}</p>
                  <p className="text-[8.5px] font-semibold uppercase tracking-wider text-slate-400">read receipts</p>
                </div>
              ) : null}
            </div>
            {safeHttpsUrl(detail.attachment) ? (
              <a href={safeHttpsUrl(detail.attachment)} target="_blank" rel="noreferrer noopener" className="flex items-center gap-2 rounded-xl border border-slate-200 p-3 text-[11.5px] font-semibold text-brand-700 hover:bg-brand-50">
                <FileText className="h-4 w-4" /> View attachment
              </a>
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* Read receipts */}
      <Modal
        open={Boolean(readers)}
        onClose={() => setReaders(null)}
        title="Read receipts"
        description={readers?.notice?.title}
        icon={Eye}
        size="lg"
        footer={<Button variant="secondary" onClick={() => setReaders(null)}>Close</Button>}
      >
        {readersLoading ? (
          <PageLoader rows={1} />
        ) : readers ? (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: 'Residents', value: readers.totals?.residents || 0, tone: 'bg-slate-50 text-slate-700' },
                { label: 'Read', value: readers.totals?.read || 0, tone: 'bg-emerald-50 text-emerald-700' },
                { label: 'Read rate', value: `${readers.totals?.percentage || 0}%`, tone: 'bg-brand-50 text-brand-700' },
              ].map((s) => (
                <div key={s.label} className={cn('rounded-xl p-3 text-center', s.tone)}>
                  <p className="text-lg font-extrabold">{s.value}</p>
                  <p className="text-[9px] font-bold uppercase tracking-wider opacity-70">{s.label}</p>
                </div>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold text-emerald-700"><CheckCheck className="h-3.5 w-3.5" /> Read ({readers.readers.length})</p>
                <div className="space-y-1.5">
                  {readers.readers.map((r) => (
                    <div key={r.id} className="flex items-center gap-2 rounded-lg border border-emerald-100 bg-emerald-50/40 px-2.5 py-2">
                      <Avatar name={r.name} size="xs" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[10.5px] font-semibold text-slate-700">{r.name}</p>
                        <p className="text-[8.5px] text-slate-400">{r.block ? `${r.block}-${r.flat_number}` : titleCase(r.role)} · {timeAgo(r.read_at)}</p>
                      </div>
                    </div>
                  ))}
                  {!readers.readers.length ? <p className="text-[10.5px] text-slate-400">No reads yet.</p> : null}
                </div>
              </div>
              <div>
                <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold text-slate-500"><X className="h-3.5 w-3.5" /> Not yet read ({readers.nonReaders.length})</p>
                <div className="space-y-1.5">
                  {readers.nonReaders.map((r) => (
                    <div key={r.id} className="flex items-center gap-2 rounded-lg border border-slate-100 px-2.5 py-2">
                      <Avatar name={r.name} size="xs" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[10.5px] font-semibold text-slate-600">{r.name}</p>
                        <p className="text-[8.5px] text-slate-400">{r.block ? `${r.block}-${r.flat_number}` : titleCase(r.role)}</p>
                      </div>
                    </div>
                  ))}
                  {!readers.nonReaders.length ? <p className="text-[10.5px] text-emerald-600">Everyone has read this notice.</p> : null}
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Delete confirm */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete this notice?"
        description={deleteTarget?.title}
        icon={Trash2}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button variant="danger" loading={deleting} onClick={remove}>Delete notice</Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-slate-600">
          This removes the notice from every resident&apos;s board. Read receipts will also be deleted. This cannot be undone.
        </p>
      </Modal>
    </div>
  );
}
