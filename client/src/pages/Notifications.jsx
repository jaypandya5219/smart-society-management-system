import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell, BellRing, CalendarDays, CheckCheck, ChevronRight, CreditCard, Megaphone,
  MessageSquare, RefreshCw, Save, Search, Settings, ShieldAlert, Siren, Trash2,
  Users, Vote, Wallet, Wrench,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { cn, dateTimeFmt, timeAgo, titleCase } from '../lib/utils';
import {
  Badge, Button, Card, DetailRow, EmptyState, Modal, PageHeader, PageLoader,
  SearchInput, SectionHeader, StatCard, Tabs, Toggle,
} from '../components/ui';

const typeMeta = {
  visitor: { icon: Users, tone: 'bg-sky-50 text-sky-600', label: 'Visitor' },
  bill: { icon: Wallet, tone: 'bg-brand-50 text-brand-700', label: 'Billing' },
  payment: { icon: CreditCard, tone: 'bg-emerald-50 text-emerald-600', label: 'Payment' },
  complaint: { icon: Wrench, tone: 'bg-amber-50 text-amber-600', label: 'Complaint' },
  notice: { icon: Megaphone, tone: 'bg-violet-50 text-violet-600', label: 'Notice' },
  security: { icon: ShieldAlert, tone: 'bg-rose-50 text-rose-600', label: 'Security' },
  sos: { icon: Siren, tone: 'bg-rose-50 text-rose-600', label: 'SOS' },
  amenity: { icon: CalendarDays, tone: 'bg-sky-50 text-sky-600', label: 'Amenity' },
  community: { icon: MessageSquare, tone: 'bg-fuchsia-50 text-fuchsia-600', label: 'Community' },
  poll: { icon: Vote, tone: 'bg-violet-50 text-violet-600', label: 'Poll' },
  system: { icon: Settings, tone: 'bg-slate-100 text-slate-500', label: 'System' },
};

const groups = {
  security: ['visitor', 'security', 'sos', 'emergency'],
  payments: ['bill', 'payment', 'expense'],
  community: ['notice', 'community', 'poll', 'amenity', 'event'],
};

const defaultPreferences = {
  visitor_alerts: true,
  billing_alerts: true,
  complaint_updates: true,
  notice_alerts: true,
  security_alerts: true,
  community_activity: true,
  amenity_updates: true,
  push_notifications: true,
  email_digest: true,
  sms_alerts: false,
};

const preferenceGroups = [
  {
    title: 'Notification topics',
    description: 'Choose which updates you want to receive.',
    items: [
      { key: 'visitor_alerts', label: 'Visitor & gate alerts', hint: 'Approvals, arrivals and departures' },
      { key: 'billing_alerts', label: 'Billing & payments', hint: 'New bills, receipts and due reminders' },
      { key: 'complaint_updates', label: 'Complaint updates', hint: 'Assignment, status and resolution' },
      { key: 'notice_alerts', label: 'Notices & announcements', hint: 'Committee notices and society events' },
      { key: 'security_alerts', label: 'Security alerts', hint: 'SOS, blacklist and patrol issues' },
      { key: 'community_activity', label: 'Community activity', hint: 'Posts, comments and marketplace' },
      { key: 'amenity_updates', label: 'Amenity bookings', hint: 'Confirmations and reminders' },
    ],
  },
  {
    title: 'Delivery channels',
    description: 'How should urgent updates reach you?',
    items: [
      { key: 'push_notifications', label: 'In-app & push', hint: 'Real-time alerts inside Smart Society' },
      { key: 'email_digest', label: 'Email digest', hint: 'A daily summary of activity' },
      { key: 'sms_alerts', label: 'SMS for critical alerts', hint: 'Only SOS and high-priority security events' },
    ],
  },
];

function normalizeLink(link) {
  if (!link) return '';
  if (link.startsWith('/app/')) return link;
  if (link.startsWith('/')) return `/app${link}`;
  return '';
}

export default function Notifications() {
  const { user, toast, unread, markAllRead, markRead, refreshUnread, systemPulse } = useApp();
  const navigate = useNavigate();

  const [notifications, setNotifications] = useState([]);
  const [preferences, setPreferences] = useState(defaultPreferences);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('all');
  const [search, setSearch] = useState('');
  const [tick, setTick] = useState(0);
  const [selected, setSelected] = useState(null);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [busy, setBusy] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    try {
      const [notificationData, preferenceData] = await Promise.all([
        api.get('/notifications?limit=100'),
        api.get('/notifications/preferences'),
      ]);
      setNotifications(notificationData.notifications || []);
      setPreferences({ ...defaultPreferences, ...(preferenceData.preferences || {}) });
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
    return notifications.filter((notification) => {
      if (tab === 'unread' && notification.is_read) return false;
      if (groups[tab] && !groups[tab].includes(notification.type)) return false;
      if (!term) return true;
      return `${notification.title} ${notification.message} ${notification.type}`.toLowerCase().includes(term);
    });
  }, [notifications, tab, search]);

  const counts = useMemo(() => ({
    all: notifications.length,
    unread: notifications.filter((n) => !n.is_read).length,
    security: notifications.filter((n) => groups.security.includes(n.type)).length,
    payments: notifications.filter((n) => groups.payments.includes(n.type)).length,
    community: notifications.filter((n) => groups.community.includes(n.type)).length,
  }), [notifications]);

  const stats = useMemo(() => {
    const today = new Date().toDateString();
    return {
      unread: notifications.filter((n) => !n.is_read).length,
      high: notifications.filter((n) => ['high', 'critical'].includes(n.priority) && !n.is_read).length,
      today: notifications.filter((n) => new Date(n.created_at).toDateString() === today).length,
      total: notifications.length,
    };
  }, [notifications]);

  const openNotification = async (notification) => {
    if (!notification.is_read) {
      setNotifications((prev) => prev.map((n) => (n.id === notification.id ? { ...n, is_read: 1 } : n)));
      try {
        await markRead(notification.id);
      } catch {
        refreshUnread?.();
      }
    }
    const destination = normalizeLink(notification.link);
    if (destination) navigate(destination);
    else setSelected({ ...notification, is_read: 1 });
  };

  const handleMarkAll = async () => {
    setBusy('all');
    try {
      await markAllRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
      toast('All notifications marked as read', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const result = await api.delete(`/notifications/${deleteTarget.id}`);
      toast(result.message || 'Notification deleted', 'info');
      setNotifications((prev) => prev.filter((n) => n.id !== deleteTarget.id));
      setDeleteTarget(null);
      setSelected(null);
      refreshUnread?.();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setDeleting(false);
    }
  };

  const savePreferences = async () => {
    setSavingPrefs(true);
    try {
      const result = await api.patch('/notifications/preferences', { preferences });
      toast(result.message || 'Preferences saved', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSavingPrefs(false);
    }
  };

  if (loading) return <PageLoader rows={2} />;

  const tabs = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'unread', label: 'Unread', count: counts.unread },
    { id: 'security', label: 'Security', count: counts.security },
    { id: 'payments', label: 'Payments', count: counts.payments },
    { id: 'community', label: 'Community', count: counts.community },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Stay in the loop"
        title="Notifications"
        description="Visitor approvals, bills, complaints and security alerts in one place. Tune exactly what reaches you."
        actions={
          <>
            <Button variant="secondary" icon={RefreshCw} onClick={() => setTick((t) => t + 1)}>Refresh</Button>
            <Button icon={CheckCheck} loading={busy === 'all'} disabled={!unread} onClick={handleMarkAll}>Mark all read</Button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Unread" value={unread} icon={BellRing} accent={unread ? 'amber' : 'brand'} sub={unread ? 'Waiting for your attention' : 'You are all caught up'} />
        <StatCard label="High priority" value={stats.high} icon={ShieldAlert} accent={stats.high ? 'rose' : 'brand'} sub="Unread urgent alerts" />
        <StatCard label="Received today" value={stats.today} icon={Bell} accent="sky" sub="New updates in the last 24 hours" />
        <StatCard label="Total retained" value={stats.total} icon={CheckCheck} accent="violet" sub="Latest 100 notifications" />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_330px]">
        <Card className="overflow-hidden">
          <div className="space-y-3 border-b border-slate-100 p-4">
            <Tabs tabs={tabs} active={tab} onChange={setTab} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <SearchInput value={search} onChange={setSearch} placeholder="Search notifications..." className="w-full sm:w-64" />
              <p className="text-[9.5px] text-slate-400">{filtered.length} notification{filtered.length === 1 ? '' : 's'} in this view</p>
            </div>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon={Bell}
              title={tab === 'unread' ? 'No unread notifications' : 'No notifications here'}
              message={search ? 'Try a different search term or filter.' : 'When something needs your attention it will appear here instantly.'}
            />
          ) : (
            <div className="divide-y divide-slate-50">
              {filtered.map((notification) => {
                const meta = typeMeta[notification.type] || typeMeta.system;
                const Icon = meta.icon;
                const unreadItem = !notification.is_read;
                return (
                  <div
                    key={notification.id}
                    className={cn(
                      'group flex cursor-pointer items-start gap-3 px-4 py-3.5 transition sm:px-5',
                      unreadItem ? 'bg-brand-50/30 hover:bg-brand-50/60' : 'hover:bg-slate-50/60'
                    )}
                    onClick={() => openNotification(notification)}
                  >
                    <span className={cn('mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', meta.tone)}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {unreadItem ? <span className="h-1.5 w-1.5 rounded-full bg-brand-500" /> : null}
                        <p className={cn('text-[11.5px]', unreadItem ? 'font-extrabold text-slate-900' : 'font-semibold text-slate-700')}>{notification.title}</p>
                        {['high', 'critical'].includes(notification.priority) ? <Badge variant="danger">{titleCase(notification.priority)}</Badge> : null}
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[8px] font-semibold text-slate-500">{meta.label}</span>
                      </div>
                      <p className={cn('mt-0.5 line-clamp-2 text-[10.5px] leading-relaxed', unreadItem ? 'text-slate-600' : 'text-slate-500')}>{notification.message}</p>
                      <p className="mt-1 text-[8.5px] text-slate-400">{timeAgo(notification.created_at)} · {dateTimeFmt(notification.created_at)}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        onClick={(e) => { e.stopPropagation(); setDeleteTarget(notification); }}
                        className="rounded-lg p-1.5 text-slate-300 opacity-0 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100"
                        title="Delete notification"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                      {normalizeLink(notification.link) ? <ChevronRight className="h-4 w-4 text-slate-300" /> : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/50 px-4 py-3">
            <p className="text-[9.5px] text-slate-400">Click a notification to open the related screen</p>
            <span className="flex items-center gap-1.5 text-[9px] text-slate-400"><Bell className="h-3 w-3" /> Real-time delivery is on</span>
          </div>
        </Card>

        <div className="space-y-4">
          <Card className="card-pad">
            <SectionHeader
              title="Notification preferences"
              subtitle="Saved to your account"
              action={<Badge variant="brand"><Settings className="h-3 w-3" /> {user?.role ? titleCase(user.role) : 'Member'}</Badge>}
            />
            <div className="space-y-4">
              {preferenceGroups.map((group) => (
                <div key={group.title}>
                  <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-slate-400">{group.title}</p>
                  <p className="mt-0.5 text-[9px] leading-relaxed text-slate-400">{group.description}</p>
                  <div className="mt-2 space-y-2.5">
                    {group.items.map((item) => (
                      <Toggle
                        key={item.key}
                        checked={Boolean(preferences[item.key])}
                        onChange={(value) => setPreferences((prev) => ({ ...prev, [item.key]: value }))}
                        label={item.label}
                        description={item.hint}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <Button className="mt-4 w-full" size="sm" icon={Save} loading={savingPrefs} onClick={savePreferences}>Save preferences</Button>
          </Card>

          <div className="rounded-2xl border border-brand-100 bg-gradient-to-br from-brand-50/80 to-white p-3.5">
            <p className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-wider text-brand-700"><ShieldAlert className="h-3 w-3" /> Critical alerts</p>
            <p className="mt-1 text-[9.5px] leading-relaxed text-slate-500">
              SOS and security alerts are always delivered in-app to guards, admins and committee members for safety. Preferences control extra channels only.
            </p>
          </div>
        </div>
      </div>

      {/* Notification detail */}
      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.title || 'Notification'}
        description={selected ? dateTimeFmt(selected.created_at) : undefined}
        icon={typeMeta[selected?.type]?.icon || Bell}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setSelected(null)}>Close</Button>
            {normalizeLink(selected?.link) ? (
              <Button onClick={() => { const dest = normalizeLink(selected.link); setSelected(null); navigate(dest); }}>Open related screen</Button>
            ) : null}
          </>
        }
      >
        {selected ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="neutral">{typeMeta[selected.type]?.label || titleCase(selected.type)}</Badge>
              {['high', 'critical'].includes(selected.priority) ? <Badge variant="danger">{titleCase(selected.priority)} priority</Badge> : <Badge variant="info">{titleCase(selected.priority)} priority</Badge>}
              <Badge variant={selected.is_read ? 'success' : 'warning'}>{selected.is_read ? 'Read' : 'Unread'}</Badge>
            </div>
            <p className="whitespace-pre-wrap text-[12px] leading-relaxed text-slate-600">{selected.message}</p>
            <div className="rounded-xl border border-slate-100 px-3">
              <DetailRow label="Type" value={titleCase(selected.type)} />
              <DetailRow label="Received" value={dateTimeFmt(selected.created_at)} />
              <DetailRow label="Related screen" value={normalizeLink(selected.link) || 'None'} />
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Delete notification */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete this notification?"
        description={deleteTarget?.title}
        icon={Trash2}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteTarget(null)}>Keep it</Button>
            <Button variant="danger" loading={deleting} onClick={handleDelete}>Delete</Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-slate-600">The notification will be removed from your inbox. Related records such as bills, complaints or visitor passes are not affected.</p>
      </Modal>
    </div>
  );
}
