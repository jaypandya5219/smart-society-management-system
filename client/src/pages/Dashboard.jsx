import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity, AlertTriangle, ArrowRight, Bell, Bot, Building2, CalendarDays, Car,
  CheckCircle2, ChevronRight, ClipboardList, Clock3, CreditCard, FileBarChart2,
  IndianRupee, MapPin, Megaphone, MessageSquareWarning, Package, Phone, ReceiptText,
  RefreshCw, ScanLine, ShieldAlert, ShieldCheck, Siren, Sparkles, TrendingUp,
  UserCheck, UserRound, Users, Vote, Wallet, Wrench, Zap,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { inr, dateFmt, timeFmt, timeAgo, titleCase, statusVariant, greeting, cn } from '../lib/utils';
import {
  Avatar, Badge, Button, Card, EmptyState, PageLoader, ProgressBar, SectionHeader,
  StatCard, InfoBanner,
} from '../components/ui';
import { HealthRing, TrendArea, BarsChart, DonutChart } from '../components/Charts';

const insightTone = {
  high: { wrap: 'border-rose-100 bg-rose-50/70', icon: 'bg-rose-100 text-rose-700', label: 'High' },
  medium: { wrap: 'border-amber-100 bg-amber-50/70', icon: 'bg-amber-100 text-amber-700', label: 'Watch' },
  low: { wrap: 'border-emerald-100 bg-emerald-50/70', icon: 'bg-emerald-100 text-emerald-700', label: 'Low' },
  info: { wrap: 'border-sky-100 bg-sky-50/70', icon: 'bg-sky-100 text-sky-700', label: 'Info' },
};

function InsightRow({ insight, onOpen }) {
  const tone = insightTone[insight.severity] || insightTone.info;
  return (
    <button
      onClick={() => onOpen(insight.link)}
      className={cn('flex w-full items-start gap-3 rounded-xl border p-3 text-left transition hover:shadow-soft', tone.wrap)}
    >
      <span className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', tone.icon)}>
        <Sparkles className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12px] font-bold text-slate-800">{insight.title}</span>
        <span className="mt-0.5 line-clamp-2 block text-[10.5px] leading-relaxed text-slate-500">{insight.detail}</span>
      </span>
      <ChevronRight className="mt-1 h-3.5 w-3.5 shrink-0 text-slate-400" />
    </button>
  );
}

function QuickAction({ icon: Icon, label, hint, onClick, tone = 'brand' }) {
  const tones = {
    brand: 'bg-brand-50 text-brand-700 group-hover:bg-brand-100',
    sky: 'bg-sky-50 text-sky-700 group-hover:bg-sky-100',
    amber: 'bg-amber-50 text-amber-700 group-hover:bg-amber-100',
    violet: 'bg-violet-50 text-violet-700 group-hover:bg-violet-100',
    rose: 'bg-rose-50 text-rose-700 group-hover:bg-rose-100',
  };
  return (
    <button onClick={onClick} className="group flex w-full items-center gap-3 rounded-xl border border-slate-100 bg-white p-3 text-left transition hover:border-brand-200 hover:shadow-soft">
      <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition', tones[tone])}>
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12px] font-bold text-slate-800">{label}</span>
        {hint ? <span className="block truncate text-[10px] text-slate-400">{hint}</span> : null}
      </span>
      <ChevronRight className="h-3.5 w-3.5 text-slate-300 transition group-hover:text-slate-500" />
    </button>
  );
}

/* ================================================================== */
/* RESIDENT / TENANT                                                  */
/* ================================================================== */
function ResidentDashboard({ data }) {
  const { user, toast, visitorPulse, systemPulse } = useApp();
  const navigate = useNavigate();
  const [acting, setActing] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const pending = (data.recentVisitors || []).filter((v) => v.approval_status === 'pending' && v.status === 'expected');
  const latestBill = (data.bills || []).find((b) => b.status !== 'paid') || data.bills?.[0];
  const notices = data.recentNotices || [];
  const nextBooking = (data.bookings || [])[0];
  const currentBill = data.stats.currentBill;

  const act = async (id, action) => {
    setActing(`${id}-${action}`);
    try {
      const result = await api.post(`/visitors/${id}/${action}`, action === 'reject' ? { reason: 'Resident declined entry' } : {});
      toast(result.message || `Visitor ${action === 'approve' ? 'approved' : 'rejected'}`, action === 'approve' ? 'success' : 'info');
      setRefreshKey((k) => k + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setActing(null);
    }
  };

  useEffect(() => {
    if (refreshKey) navigate(0);
    // Refresh via router reload keeps the demo perfectly in sync with server state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  return (
    <div className="space-y-5">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl bg-ink-950 p-5 text-white shadow-lift sm:p-7">
        <div className="pointer-events-none absolute -right-24 -top-32 h-80 w-80 rounded-full bg-brand-500/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 left-1/3 h-80 w-80 rounded-full bg-emerald-400/10 blur-3xl" />
        <div className="relative grid gap-6 lg:grid-cols-[1.3fr_0.7fr] lg:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-400/20 bg-brand-400/10 px-2.5 py-1 text-[9.5px] font-bold uppercase tracking-[0.14em] text-brand-300">
                <span className="h-1.5 w-1.5 rounded-full bg-brand-400 animate-pulse-soft" /> Niva AI is watching the gate
              </span>
              {data.flat ? (
                <span className="rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-1 text-[9.5px] font-bold text-slate-300">
                  {data.flat.label} · {data.flat.type}
                </span>
              ) : null}
            </div>
            <h1 className="mt-3 text-[26px] font-extrabold leading-tight tracking-tight sm:text-[32px]">
              {greeting()}, {(user?.name || 'there').split(' ')[0]}.
            </h1>
            <p className="mt-1.5 max-w-xl text-[12.5px] leading-relaxed text-slate-400">
              Here is everything happening at {data.society?.name} today. Your visitors, dues and community updates are all in one place.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button
                variant="accent"
                size="sm"
                icon={UserCheck}
                onClick={() => navigate('/app/visitors')}
              >
                Pre-approve a visitor
              </Button>
              <Button
                size="sm"
                className="border border-white/15 bg-white/[0.06] text-white hover:bg-white/[0.12]"
                icon={Wallet}
                onClick={() => navigate('/app/billing')}
              >
                {data.stats.outstanding ? `Pay ${inr(data.stats.outstanding)}` : 'View bills'}
              </Button>
              <Button
                size="sm"
                className="border border-white/15 bg-transparent text-slate-300 hover:bg-white/[0.08] hover:text-white"
                icon={Wrench}
                onClick={() => navigate('/app/complaints')}
              >
                Raise a complaint
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-3.5 backdrop-blur">
              <Users className="h-4 w-4 text-brand-300" />
              <p className="mt-2 text-2xl font-extrabold">{data.stats.pendingVisitors}</p>
              <p className="text-[9.5px] font-medium text-slate-400">waiting at gate</p>
            </div>
            <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-3.5 backdrop-blur">
              <Wallet className="h-4 w-4 text-amber-300" />
              <p className="mt-2 text-2xl font-extrabold">{inr(data.stats.outstanding, true)}</p>
              <p className="text-[9.5px] font-medium text-slate-400">pending dues</p>
            </div>
            <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-3.5 backdrop-blur">
              <CalendarDays className="h-4 w-4 text-sky-300" />
              <p className="mt-2 text-2xl font-extrabold">{data.stats.upcomingBookings}</p>
              <p className="text-[9.5px] font-medium text-slate-400">upcoming bookings</p>
            </div>
            <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-3.5 backdrop-blur">
              <Bell className="h-4 w-4 text-rose-300" />
              <p className="mt-2 text-2xl font-extrabold">{data.stats.unreadNotices}</p>
              <p className="text-[9.5px] font-medium text-slate-400">unread notices</p>
            </div>
          </div>
        </div>
      </section>

      {/* Stats */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Outstanding dues"
          value={inr(data.stats.outstanding)}
          icon={CreditCard}
          accent={data.stats.outstanding ? 'amber' : 'brand'}
          sub={data.stats.pendingBills ? `${data.stats.pendingBills} bill${data.stats.pendingBills > 1 ? 's' : ''} pending` : 'All clear ✓'}
          onClick={() => navigate('/app/billing')}
        />
        <StatCard
          label="Visitors today"
          value={(data.recentVisitors || []).filter((v) => new Date(v.created_at).toDateString() === new Date().toDateString()).length}
          icon={Users}
          accent="sky"
          sub={data.stats.pendingVisitors ? `${data.stats.pendingVisitors} awaiting your approval` : 'No approvals pending'}
          onClick={() => navigate('/app/visitors')}
        />
        <StatCard
          label="Open complaints"
          value={data.stats.openComplaints}
          icon={Wrench}
          accent={data.stats.openComplaints ? 'violet' : 'brand'}
          sub={data.stats.openComplaints ? 'Track SLA & feedback' : 'Nothing to fix right now'}
          onClick={() => navigate('/app/complaints')}
        />
        <StatCard
          label="Current maintenance"
          value={currentBill ? inr(currentBill.total) : '—'}
          icon={ReceiptText}
          accent="brand"
          sub={currentBill ? `${currentBill.status === 'paid' ? 'Paid' : 'Due'} · ${currentBill.period}` : 'No bill yet'}
          onClick={() => navigate('/app/billing')}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <div className="space-y-5">
          {/* Gate approvals */}
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="section-title flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-brand-600" /> Gate approvals
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-500">Approve or decline visitors waiting at the main gate.</p>
              </div>
              <Link to="/app/visitors" className="flex items-center gap-1 text-[11px] font-bold text-brand-700 hover:text-brand-900">
                View all <ChevronRight className="h-3 w-3" />
              </Link>
            </div>
            {pending.length === 0 ? (
              <EmptyState
                icon={ShieldCheck}
                title="No one waiting at the gate"
                message="When a walk-in guest or delivery arrives, you will get an instant approval request here."
                action={<Button size="sm" variant="soft" icon={UserCheck} onClick={() => navigate('/app/visitors')}>Pre-approve a visitor</Button>}
              />
            ) : (
              <div className="divide-y divide-slate-100">
                {pending.slice(0, 4).map((visitor) => (
                  <div key={visitor.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-slate-700 to-ink-950 text-sm font-bold text-white">
                        {visitor.name.slice(0, 1)}
                        {visitor.risk_level === 'high' ? <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-rose-500" /> : null}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-[13px] font-bold text-slate-800">{visitor.name}</p>
                          <Badge variant={visitor.risk_level === 'high' ? 'danger' : visitor.risk_level === 'medium' ? 'warning' : 'success'}>
                            {visitor.risk_level} risk
                          </Badge>
                        </div>
                        <p className="mt-0.5 truncate text-[10.5px] text-slate-500">
                          {visitor.purpose} · {visitor.phone || 'No phone'}
                          {visitor.company ? ` · ${visitor.company}` : ''}
                        </p>
                        <p className="mt-0.5 text-[9.5px] font-medium text-slate-400">Requested {timeAgo(visitor.created_at)}</p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 sm:flex-col sm:items-end">
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="primary"
                          loading={acting === `${visitor.id}-approve`}
                          onClick={() => act(visitor.id, 'approve')}
                        >
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={acting === `${visitor.id}-reject`}
                          onClick={() => act(visitor.id, 'reject')}
                        >
                          Decline
                        </Button>
                      </div>
                      <span className="hidden text-[9px] text-slate-400 sm:block">Instant guard notification</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Bookings + events */}
          <div className="grid gap-5 md:grid-cols-2">
            <Card className="card-pad">
              <SectionHeader
                title="Upcoming amenity bookings"
                subtitle="Your confirmed slots"
                action={<Link to="/app/amenities" className="text-[10.5px] font-bold text-brand-700">Book more</Link>}
              />
              {(data.bookings || []).length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 px-3 py-6 text-center">
                  <Sparkles className="mx-auto h-5 w-5 text-slate-300" />
                  <p className="mt-2 text-[11px] font-semibold text-slate-500">No bookings yet</p>
                  <Link to="/app/amenities" className="mt-1 inline-block text-[10px] font-bold text-brand-700">Explore amenities →</Link>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {data.bookings.map((booking) => (
                    <div key={booking.id} className="flex items-center gap-3 rounded-xl border border-slate-100 p-3">
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                        <CalendarDays className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12px] font-bold text-slate-800">{booking.amenity_name}</p>
                        <p className="text-[10px] text-slate-500">{dateFmt(booking.booking_date, 'short')} · {booking.start_time} – {booking.end_time}</p>
                      </div>
                      <Badge variant={booking.payment_status === 'paid' ? 'success' : 'warning'}>{booking.payment_status}</Badge>
                    </div>
                  ))}
                </div>
              )}
              {nextBooking ? (
                <p className="mt-3 rounded-lg bg-brand-50 px-2.5 py-2 text-[9.5px] font-medium text-brand-800">
                  Next up: {nextBooking.amenity_name}, {dateFmt(nextBooking.booking_date, 'short')} at {nextBooking.start_time}.
                </p>
              ) : null}
            </Card>

            <Card className="card-pad">
              <SectionHeader
                title="Latest notices"
                subtitle={`${data.stats.unreadNotices} unread`}
                action={<Link to="/app/notices" className="text-[10.5px] font-bold text-brand-700">Board →</Link>}
              />
              {notices.length === 0 ? (
                <EmptyState icon={Megaphone} title="No notices yet" message="Society announcements will appear here." />
              ) : (
                <div className="space-y-2">
                  {notices.slice(0, 3).map((notice) => (
                    <Link key={notice.id} to="/app/notices" className="block rounded-xl border border-slate-100 p-3 transition hover:border-brand-200 hover:bg-brand-50/30">
                      <div className="flex items-start gap-2">
                        <span className={cn('mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full', notice.is_read ? 'bg-slate-300' : 'bg-brand-500')} />
                        <div className="min-w-0 flex-1">
                          <p className="line-clamp-1 text-[11.5px] font-bold text-slate-800">{notice.is_pinned ? '📌 ' : ''}{notice.title}</p>
                          <p className="mt-0.5 line-clamp-2 text-[10px] leading-relaxed text-slate-500">{notice.content}</p>
                          <p className="mt-1 text-[9px] font-medium text-slate-400">{notice.category} · {timeAgo(notice.created_at)}</p>
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* Bill snapshot */}
          <Card className="card-pad">
            <SectionHeader
              title="Billing snapshot"
              subtitle={data.flat ? `Flat ${data.flat.label} · owned by ${data.flat.owner_name || user?.name}` : 'No flat linked'}
              action={<Link to="/app/billing" className="text-[10.5px] font-bold text-brand-700">Open billing →</Link>}
            />
            {latestBill ? (
              <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-center">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-bold text-slate-800">{latestBill.period}</p>
                    <Badge variant={statusVariant(latestBill.status)} dot>{titleCase(latestBill.status)}</Badge>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-[10.5px] text-slate-500">
                    <span>Base {inr(latestBill.amount)}</span>
                    <span>Utilities {inr(latestBill.utilities)}</span>
                    <span>Late fee {inr(latestBill.late_fee)}</span>
                  </div>
                  <div className="mt-3 max-w-md">
                    <ProgressBar value={latestBill.status === 'paid' ? 100 : 24} color={latestBill.status === 'paid' ? 'bg-brand-500' : 'bg-amber-400'} />
                    <p className="mt-1.5 text-[9.5px] text-slate-400">
                      {latestBill.status === 'paid' ? `Paid on ${dateFmt(latestBill.paid_at)}` : `Due ${dateFmt(latestBill.due_date)}`}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 sm:flex-col sm:items-end">
                  <div className="text-right">
                    <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Amount</p>
                    <p className="text-2xl font-extrabold tracking-tight text-slate-900">{inr(latestBill.total)}</p>
                  </div>
                  {latestBill.status !== 'paid' ? (
                    <Button size="sm" icon={ArrowRight} onClick={() => navigate('/app/billing')}>Pay now</Button>
                  ) : (
                    <Badge variant="success"><CheckCircle2 className="h-3 w-3" /> Settled</Badge>
                  )}
                </div>
              </div>
            ) : (
              <EmptyState icon={ReceiptText} title="No bills generated" message="Your maintenance bill will appear here." />
            )}
          </Card>
        </div>

        {/* Right rail */}
        <div className="space-y-5">
          <Card className="card-pad">
            <SectionHeader title="Quick services" subtitle="Everything you need" />
            <div className="space-y-2">
              <QuickAction icon={UserCheck} label="Pre-approve visitor" hint="QR pass in seconds" onClick={() => navigate('/app/visitors')} />
              <QuickAction icon={Wallet} label="Pay maintenance" hint={data.stats.outstanding ? `${inr(data.stats.outstanding)} outstanding` : 'All dues cleared'} tone="amber" onClick={() => navigate('/app/billing')} />
              <QuickAction icon={Car} label="Guest parking" hint="Reserve a visitor slot" tone="sky" onClick={() => navigate('/app/parking')} />
              <QuickAction icon={CalendarDays} label="Book an amenity" hint="Clubhouse, pool, gym" tone="violet" onClick={() => navigate('/app/amenities')} />
              <QuickAction icon={Siren} label="Emergency contacts" hint="SOS + society help" tone="rose" onClick={() => navigate('/app/emergency')} />
            </div>
          </Card>

          {data.activePoll ? (
            <Card className="overflow-hidden">
              <div className="bg-gradient-to-br from-indigo-600 to-violet-700 p-5 text-white">
                <div className="flex items-center gap-2 text-[9.5px] font-bold uppercase tracking-[0.16em] text-indigo-200">
                  <Vote className="h-3.5 w-3.5" /> Live community poll
                </div>
                <p className="mt-2 text-[14px] font-bold leading-snug">{data.activePoll.question}</p>
                <p className="mt-2 text-[10px] text-indigo-200">Your vote shapes this society decision.</p>
              </div>
              <div className="p-4">
                <Button size="sm" variant="secondary" className="w-full" onClick={() => navigate('/app/polls')}>
                  Cast your vote <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </Card>
          ) : null}

          <Card className="card-pad">
            <SectionHeader title="Upcoming events" subtitle="In your community" action={<Link to="/app/community" className="text-[10.5px] font-bold text-brand-700">All events</Link>} />
            {(data.events || []).length === 0 ? (
              <p className="text-[11px] text-slate-500">No upcoming events.</p>
            ) : (
              <div className="space-y-3">
                {data.events.map((event) => (
                  <div key={event.id} className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                      <span className="text-[8px] font-bold uppercase">{new Date(event.event_date).toLocaleDateString('en-IN', { month: 'short' })}</span>
                      <span className="text-[14px] font-extrabold leading-none">{new Date(event.event_date).getDate()}</span>
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-[11.5px] font-bold text-slate-800">{event.title}</p>
                      <p className="mt-0.5 flex items-center gap-1 text-[9.5px] text-slate-500">
                        <MapPin className="h-2.5 w-2.5" /> {event.venue} · {event.start_time}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="overflow-hidden border-brand-200/60">
            <div className="bg-gradient-to-br from-brand-700 to-emerald-900 p-4 text-white">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10">
                  <Bot className="h-4 w-4 text-brand-300" />
                </div>
                <div>
                  <p className="text-[12px] font-bold">Niva AI assistant</p>
                  <p className="text-[9px] text-brand-200">Personalised to your flat</p>
                </div>
              </div>
              <p className="mt-2.5 text-[10.5px] leading-relaxed text-slate-300">
                Ask about dues, visitors, rules, amenities or emergency contacts. Niva answers instantly.
              </p>
            </div>
            <div className="p-3">
              <Button size="sm" className="w-full" onClick={() => navigate('/app/assistant')}>
                <Sparkles className="h-3.5 w-3.5" /> Ask Niva anything
              </Button>
            </div>
          </Card>

          <div className="rounded-2xl border border-dashed border-slate-200 p-4 text-center">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Society emergency</p>
            <p className="mt-1 text-[10.5px] text-slate-500">Gate security is available 24×7</p>
            <button onClick={() => navigate('/app/emergency')} className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-bold text-rose-600 hover:text-rose-700">
              <Phone className="h-3 w-3" /> Open SOS & contacts
            </button>
          </div>
        </div>
      </div>
      <p className="text-center text-[9.5px] text-slate-400">Live updates enabled · visitor and SOS changes appear instantly</p>
    </div>
  );
}

/* ================================================================== */
/* ADMIN / COMMITTEE                                                  */
/* ================================================================== */
function ManagerDashboard({ data }) {
  const { user, toast, visitorPulse, systemPulse } = useApp();
  const navigate = useNavigate();
  const [refreshing, setRefreshing] = useState(false);
  const [stamp, setStamp] = useState(Date.now());
  const stats = data.stats;
  const charts = data.charts || {};

  useEffect(() => {
    setStamp(Date.now());
  }, [visitorPulse, systemPulse]);

  const refresh = async () => {
    setRefreshing(true);
    setStamp(Date.now());
    setTimeout(() => setRefreshing(false), 700);
  };

  const openInsight = (link) => {
    if (!link) return;
    navigate(link.startsWith('/app') ? link : `/app${link.startsWith('/') ? '' : '/'}${link}`);
  };

  return (
    <div className="space-y-5">
      <section className="relative overflow-hidden rounded-3xl bg-ink-950 p-5 text-white shadow-lift sm:p-7">
        <div className="pointer-events-none absolute -right-24 -top-40 h-96 w-96 rounded-full bg-brand-500/25 blur-3xl" />
        <div className="pointer-events-none absolute bottom-0 left-1/4 h-56 w-56 rounded-full bg-sky-400/10 blur-3xl" />
        <div className="relative grid gap-6 lg:grid-cols-[1.4fr_auto] lg:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-400/20 bg-brand-400/10 px-2.5 py-1 text-[9.5px] font-bold uppercase tracking-[0.14em] text-brand-300">
                <Activity className="h-3 w-3" /> Live society pulse
              </span>
              <span className="rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[9.5px] font-bold text-slate-300">
                {data.society?.code} · {stats.totalFlats} flats
              </span>
            </div>
            <h1 className="mt-3 text-[26px] font-extrabold leading-tight tracking-tight sm:text-[32px]">
              {greeting()}, {(user?.name || 'there').split(' ')[0]}.
            </h1>
            <p className="mt-1.5 max-w-xl text-[12.5px] leading-relaxed text-slate-400">
              {stats.visitorsToday} gate entries, {stats.openComplaints} open complaints and {inr(stats.collectedMonth)} collected this month.
              Niva has {data.insights.length} live insight{data.insights.length === 1 ? '' : 's'} for you.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button size="sm" variant="accent" icon={ScanLine} onClick={() => navigate('/app/visitors')}>Gate & visitors</Button>
              <Button size="sm" className="border border-white/15 bg-white/[0.06] text-white hover:bg-white/[0.12]" icon={FileBarChart2} onClick={() => navigate('/app/analytics')}>Analytics & reports</Button>
              <Button size="sm" className="border border-white/10 bg-transparent text-slate-300 hover:bg-white/[0.08] hover:text-white" icon={Megaphone} onClick={() => navigate('/app/notices')}>Publish notice</Button>
            </div>
          </div>
          <div className="flex items-center gap-5 rounded-2xl border border-white/[0.08] bg-white/[0.035] p-4 backdrop-blur">
            <HealthRing value={data.healthScore} size={118} label="Society health" />
            <div className="space-y-2.5">
              {[
                { label: 'Collection', value: `${stats.collectionRate}%`, tone: 'text-emerald-300' },
                { label: 'Occupancy', value: `${stats.occupancyRate}%`, tone: 'text-sky-300' },
                { label: 'High-risk', value: stats.highRisk, tone: stats.highRisk ? 'text-rose-300' : 'text-emerald-300' },
                { label: 'Active SOS', value: stats.activeSos, tone: stats.activeSos ? 'text-rose-300' : 'text-emerald-300' },
              ].map((s) => (
                <div key={s.label} className="flex items-center justify-between gap-6">
                  <span className="text-[9.5px] font-medium text-slate-400">{s.label}</span>
                  <span className={cn('text-[11px] font-extrabold', s.tone)}>{s.value}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {stats.activeSos > 0 ? (
        <InfoBanner
          tone="danger"
          title={`${stats.activeSos} active SOS alert${stats.activeSos > 1 ? 's' : ''} need attention`}
          icon={Siren}
          action={<Button size="sm" variant="danger" onClick={() => navigate('/app/emergency')}>Open SOS desk</Button>}
        >
          Security and management have been notified. Acknowledge or resolve the alert from the emergency centre.
        </InfoBanner>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Visitors today" value={stats.visitorsToday} icon={Users} accent="sky" sub={`${stats.inside} inside now · ${stats.pendingVisitors} pending`} onClick={() => navigate('/app/visitors')} />
        <StatCard label="Monthly collection" value={inr(stats.collectedMonth)} icon={IndianRupee} accent="brand" sub={`${stats.collectionRate}% of ${inr(stats.expectedMonth)} billed`} onClick={() => navigate('/app/billing')} />
        <StatCard label="Open complaints" value={stats.openComplaints} icon={Wrench} accent={stats.urgentComplaints ? 'rose' : 'violet'} sub={`${stats.urgentComplaints} high priority · SLA tracked`} onClick={() => navigate('/app/complaints')} />
        <StatCard label="Outstanding dues" value={inr(stats.outstanding)} icon={CreditCard} accent="amber" sub={`${stats.residents} active residents`} onClick={() => navigate('/app/billing')} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.55fr_1fr]">
        <div className="space-y-5">
          <Card className="card-pad">
            <SectionHeader
              title="Visitor traffic · last 7 days"
              subtitle="AI-monitored gate entries and denied attempts"
              action={
                <button onClick={refresh} className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400 hover:text-slate-700">
                  <RefreshCw className={cn('h-3 w-3', refreshing && 'animate-spin')} /> Refresh
                </button>
              }
            />
            <TrendArea
              data={charts.visitorTrend || []}
              xKey="day"
              series={[
                { key: 'visitors', name: 'Visitors', color: '#059669' },
                { key: 'denied', name: 'Denied', color: '#f43f5e' },
              ]}
              height={220}
            />
            <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3">
              <div><p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Today</p><p className="mt-0.5 text-lg font-extrabold text-slate-900">{stats.visitorsToday}</p></div>
              <div><p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Inside</p><p className="mt-0.5 text-lg font-extrabold text-slate-900">{stats.inside}</p></div>
              <div><p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">High risk</p><p className="mt-0.5 text-lg font-extrabold text-rose-600">{stats.highRisk}</p></div>
            </div>
          </Card>

          <Card className="card-pad">
            <SectionHeader title="Billing & expenses" subtitle="Collected vs operating expenses over 6 months" action={<button onClick={() => navigate('/app/billing')} className="text-[10.5px] font-bold text-brand-700">Finance →</button>} />
            <BarsChart
              data={charts.billingTrend || []}
              xKey="month"
              series={[
                { key: 'collected', name: 'Collected', color: '#059669' },
                { key: 'expenses', name: 'Expenses', color: '#f59e0b' },
              ]}
              height={230}
              formatter={(value) => inr(value, true)}
            />
          </Card>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="section-title">Recent gate activity</h2>
                <p className="mt-0.5 text-[11px] text-slate-500">Live entries and approvals across the society.</p>
              </div>
              <Link to="/app/visitors" className="text-[10.5px] font-bold text-brand-700">View all →</Link>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>Visitor</th><th>Flat</th><th>Purpose</th><th>Risk</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {(data.recentVisitors || []).slice(0, 6).map((v) => (
                    <tr key={v.id}>
                      <td>
                        <div className="flex items-center gap-2.5">
                          <Avatar name={v.name} size="xs" />
                          <div>
                            <p className="whitespace-nowrap text-[11.5px] font-bold text-slate-800">{v.name}</p>
                            <p className="text-[9.5px] text-slate-400">{titleCase(v.category)} · {timeAgo(v.created_at)}</p>
                          </div>
                        </div>
                      </td>
                      <td className="text-[11px] font-semibold">{v.flat || '—'}</td>
                      <td className="max-w-[160px] truncate text-[10.5px]">{v.purpose}</td>
                      <td><Badge variant={v.risk_level === 'high' ? 'danger' : v.risk_level === 'medium' ? 'warning' : 'success'}>{v.risk_score}%</Badge></td>
                      <td><Badge variant={statusVariant(v.status)} dot>{titleCase(v.status)}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        <div className="space-y-5">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 bg-gradient-to-r from-brand-50/80 to-white px-5 py-4">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-white"><Sparkles className="h-4 w-4" /></span>
                <div>
                  <p className="text-[13px] font-bold text-slate-900">Niva insights</p>
                  <p className="text-[9.5px] text-slate-500">AI-detected anomalies this week</p>
                </div>
              </div>
              <Badge variant="brand">{data.insights.length} live</Badge>
            </div>
            <div className="space-y-2 p-3">
              {(data.insights || []).slice(0, 6).map((insight) => (
                <InsightRow key={insight.id} insight={insight} onOpen={openInsight} />
              ))}
            </div>
            <button onClick={() => navigate('/app/analytics')} className="flex w-full items-center justify-center gap-1.5 border-t border-slate-100 bg-slate-50/60 py-2.5 text-[10.5px] font-bold text-slate-600 hover:bg-slate-100">
              <Bot className="h-3.5 w-3.5 text-brand-600" /> Ask Niva for a deeper analysis
            </button>
          </Card>

          <Card className="card-pad">
            <SectionHeader title="Complaint mix" subtitle="Open cases by category" action={<Link to="/app/complaints" className="text-[10.5px] font-bold text-brand-700">Manage</Link>} />
            {(charts.complaintCategories || []).length ? (
              <DonutChart
                data={(charts.complaintCategories || []).map((c) => ({ name: c.category, value: c.count }))}
                height={200}
              />
            ) : (
              <EmptyState icon={CheckCircle2} title="No open complaints" message="Everything is running smoothly." />
            )}
          </Card>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div><h2 className="section-title">Needs attention</h2><p className="text-[10px] text-slate-500">Urgent complaints</p></div>
              <Link to="/app/complaints" className="text-[10.5px] font-bold text-brand-700">All →</Link>
            </div>
            <div className="divide-y divide-slate-100">
              {(data.recentComplaints || []).slice(0, 4).map((c) => (
                <div key={c.id} className="flex items-start gap-2.5 px-4 py-3">
                  <span className={cn('mt-1 h-2 w-2 shrink-0 rounded-full', c.priority === 'urgent' || c.priority === 'high' ? 'bg-rose-500' : c.priority === 'medium' ? 'bg-amber-400' : 'bg-emerald-400')} />
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-1 text-[11px] font-bold text-slate-800">{c.title}</p>
                    <p className="text-[9.5px] text-slate-400">{c.flat} · {c.category} · {timeAgo(c.created_at)}</p>
                  </div>
                  <Badge variant={statusVariant(c.status)}>{titleCase(c.status)}</Badge>
                </div>
              ))}
              {(data.recentComplaints || []).length === 0 ? <p className="px-4 py-6 text-center text-[11px] text-slate-400">No complaints — nice.</p> : null}
            </div>
          </Card>

          <Card className="card-pad">
            <SectionHeader title="Top defaulters" subtitle="By outstanding amount" action={<Link to="/app/billing" className="text-[10.5px] font-bold text-brand-700">Billing</Link>} />
            <div className="space-y-2.5">
              {(data.topDefaulters || []).map((d, i) => (
                <div key={`${d.block}-${d.flat_number}`} className="flex items-center gap-2.5">
                  <span className="flex h-5 w-5 items-center justify-center rounded-md bg-slate-100 text-[9px] font-extrabold text-slate-500">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[10.5px] font-bold text-slate-800">{d.owner_name || 'Owner'} <span className="font-medium text-slate-400">· {d.block}-{d.flat_number}</span></p>
                  </div>
                  <span className="text-[10.5px] font-extrabold text-rose-600">{inr(d.dues)}</span>
                </div>
              ))}
              {(data.topDefaulters || []).length === 0 ? <p className="text-[11px] text-slate-400">No outstanding dues.</p> : null}
            </div>
          </Card>

          <Card className="card-pad">
            <SectionHeader title="Recent activity" subtitle="Audit trail" action={<Link to="/app/audit" className="text-[10.5px] font-bold text-brand-700">Full log</Link>} />
            <div className="space-y-3">
              {(data.audit || []).slice(0, 5).map((log) => (
                <div key={log.id} className="flex items-start gap-2.5">
                  <span className="mt-1 flex h-5 w-5 items-center justify-center rounded-md bg-brand-50 text-brand-700"><Activity className="h-2.5 w-2.5" /></span>
                  <div className="min-w-0">
                    <p className="truncate text-[10.5px] font-semibold text-slate-700">{titleCase(log.action)}</p>
                    <p className="text-[9px] text-slate-400">{log.user_name || 'System'} · {timeAgo(log.created_at)}</p>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

/* ================================================================== */
/* SECURITY GUARD                                                     */
/* ================================================================== */
function GuardDashboard({ data }) {
  const { user, toast, visitorPulse } = useApp();
  const navigate = useNavigate();
  const [acting, setActing] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const stats = data.stats;

  useEffect(() => {
    if (refreshKey) navigate(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  const checkin = async (visitor) => {
    setActing(visitor.id);
    try {
      const result = await api.post(`/visitors/${visitor.id}/checkin`);
      toast(result.message, 'success');
      setRefreshKey((k) => k + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setActing(null);
    }
  };

  return (
    <div className="space-y-5">
      <section className="relative overflow-hidden rounded-3xl bg-ink-950 p-5 text-white shadow-lift sm:p-7">
        <div className="pointer-events-none absolute -right-24 -top-32 h-80 w-80 rounded-full bg-emerald-400/20 blur-3xl" />
        <div className="relative grid gap-6 lg:grid-cols-[1.4fr_auto] lg:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-1 text-[9.5px] font-bold uppercase tracking-[0.14em] text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" /> On duty · Main gate
              </span>
              <span className="rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[9.5px] font-bold text-slate-300">{data.society?.code}</span>
            </div>
            <h1 className="mt-3 text-[26px] font-extrabold leading-tight tracking-tight sm:text-[32px]">
              {greeting()}, {(user?.name || 'Officer').split(' ')[0]}.
            </h1>
            <p className="mt-1.5 max-w-xl text-[12.5px] leading-relaxed text-slate-400">
              {stats.inside} visitors inside, {stats.expected} pre-approved arrivals and {stats.pending} entries awaiting resident approval.
              Stay alert and log every checkpoint.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button size="sm" variant="accent" icon={ScanLine} onClick={() => navigate('/app/gate')}>Open gate console</Button>
              <Button size="sm" className="border border-white/15 bg-white/[0.06] text-white hover:bg-white/[0.12]" icon={ClipboardList} onClick={() => navigate('/app/visitors')}>Visitor log</Button>
              <Button size="sm" className="border border-white/10 bg-transparent text-slate-300 hover:bg-white/[0.08] hover:text-white" icon={ShieldCheck} onClick={() => navigate('/app/patrol')}>Start patrol</Button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-3.5">
              <ShieldCheck className="h-4 w-4 text-emerald-300" />
              <p className="mt-2 text-2xl font-extrabold">{stats.inside}</p>
              <p className="text-[9.5px] text-slate-400">inside now</p>
            </div>
            <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-3.5">
              <Clock3 className="h-4 w-4 text-amber-300" />
              <p className="mt-2 text-2xl font-extrabold">{stats.pending}</p>
              <p className="text-[9.5px] text-slate-400">pending approvals</p>
            </div>
            <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-3.5">
              <ScanLine className="h-4 w-4 text-sky-300" />
              <p className="mt-2 text-2xl font-extrabold">{stats.today}</p>
              <p className="text-[9.5px] text-slate-400">entries today</p>
            </div>
            <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-3.5">
              <Package className="h-4 w-4 text-violet-300" />
              <p className="mt-2 text-2xl font-extrabold">{stats.deliveries}</p>
              <p className="text-[9.5px] text-slate-400">deliveries today</p>
            </div>
          </div>
        </div>
      </section>

      {stats.activeSos > 0 ? (
        <InfoBanner
          tone="danger"
          icon={Siren}
          title={`${stats.activeSos} active SOS alert${stats.activeSos > 1 ? 's' : ''}`}
          action={<Button size="sm" variant="danger" onClick={() => navigate('/app/emergency')}>Respond now</Button>}
        >
          A resident needs emergency assistance. Proceed to the location and acknowledge the alert.
        </InfoBanner>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Inside the society" value={stats.inside} icon={Users} accent="sky" sub="Visitors currently checked in" />
        <StatCard label="Expected arrivals" value={stats.expected} icon={UserCheck} accent="brand" sub="Pre-approved, ready to verify" />
        <StatCard label="Awaiting approval" value={stats.pending} icon={Clock3} accent="amber" sub="Resident response needed" />
        <StatCard label="Patrol checkpoints" value={stats.patrolToday} icon={ShieldCheck} accent="violet" sub="Logged today" onClick={() => navigate('/app/patrol')} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
        <div className="space-y-5">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="section-title flex items-center gap-2"><UserCheck className="h-4 w-4 text-brand-600" /> Expected arrivals</h2>
                <p className="mt-0.5 text-[11px] text-slate-500">Pre-approved visitors. Verify the pass and check in.</p>
              </div>
              <Button size="sm" variant="soft" icon={ScanLine} onClick={() => navigate('/app/gate')}>Scan QR</Button>
            </div>
            {(data.expectedVisitors || []).length === 0 ? (
              <EmptyState icon={UserCheck} title="No expected arrivals" message="Pre-approved visitors will appear here at their scheduled slot." />
            ) : (
              <div className="divide-y divide-slate-100">
                {data.expectedVisitors.map((v) => (
                  <div key={v.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <Avatar name={v.name} />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-[13px] font-bold text-slate-800">{v.name}</p>
                          <Badge variant={v.risk_level === 'high' ? 'danger' : v.risk_level === 'medium' ? 'warning' : 'success'}>{v.risk_level}</Badge>
                        </div>
                        <p className="mt-0.5 text-[10.5px] text-slate-500">{v.flat} · {v.purpose}</p>
                        <p className="mt-0.5 font-mono text-[9.5px] font-bold tracking-wider text-brand-700">{v.pass_code}</p>
                        {v.scheduled_from ? <p className="text-[9px] text-slate-400">Expected {dateFmt(v.scheduled_from, 'short')} · {timeFmt(v.scheduled_from)}</p> : null}
                      </div>
                    </div>
                    <Button size="sm" loading={acting === v.id} onClick={() => checkin(v)}>Check in</Button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div><h2 className="section-title">Visitors inside now</h2><p className="text-[11px] text-slate-500">Remember to check out every visitor.</p></div>
              <Badge variant="info">{stats.inside} inside</Badge>
            </div>
            {(data.insideVisitors || []).length === 0 ? (
              <EmptyState icon={ShieldCheck} title="Gate is clear" message="No visitors are currently inside the society." />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>Visitor</th><th>Flat</th><th>Entry</th><th>Category</th></tr></thead>
                  <tbody>
                    {data.insideVisitors.map((v) => (
                      <tr key={v.id}>
                        <td className="font-semibold text-slate-800">{v.name}</td>
                        <td>{v.flat}</td>
                        <td>{timeFmt(v.entry_time)}</td>
                        <td><Badge variant="neutral">{titleCase(v.category)}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-5">
          <Card className="card-pad">
            <SectionHeader title="Awaiting resident approval" subtitle="Walk-ins at the gate" action={<Link to="/app/visitors" className="text-[10.5px] font-bold text-brand-700">All →</Link>} />
            {(data.pendingVisitors || []).length === 0 ? (
              <p className="rounded-xl bg-slate-50 px-3 py-4 text-center text-[11px] text-slate-500">No pending approvals.</p>
            ) : (
              <div className="space-y-2.5">
                {data.pendingVisitors.map((v) => (
                  <div key={v.id} className="rounded-xl border border-amber-100 bg-amber-50/40 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-[11.5px] font-bold text-slate-800">{v.name}</p>
                        <p className="text-[9.5px] text-slate-500">{v.flat} · {v.purpose}</p>
                      </div>
                      <Badge variant={v.risk_level === 'high' ? 'danger' : 'warning'}>{v.risk_score}%</Badge>
                    </div>
                    <p className="mt-1.5 text-[9px] font-medium text-amber-700">Resident notified · waiting for response</p>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div><h2 className="section-title">Patrol status</h2><p className="text-[10px] text-slate-500">Last checkpoints logged</p></div>
              <Link to="/app/patrol" className="text-[10.5px] font-bold text-brand-700">Log →</Link>
            </div>
            <div className="divide-y divide-slate-100">
              {(data.patrol || []).slice(0, 5).map((p) => (
                <div key={p.id} className="flex items-center gap-2.5 px-4 py-2.5">
                  <span className={cn('h-2 w-2 rounded-full', p.status === 'issue' ? 'bg-rose-500' : 'bg-emerald-500')} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[10.5px] font-semibold text-slate-700">{p.checkpoint}</p>
                    <p className="text-[9px] text-slate-400">{timeAgo(p.created_at)}</p>
                  </div>
                  <Badge variant={p.status === 'issue' ? 'danger' : 'success'}>{p.status}</Badge>
                </div>
              ))}
            </div>
          </Card>

          <Card className="card-pad">
            <SectionHeader title="Emergency contacts" subtitle="One tap away" action={<Link to="/app/emergency" className="text-[10.5px] font-bold text-brand-700">Open</Link>} />
            <div className="space-y-2">
              {(data.contacts || []).slice(0, 4).map((c) => (
                <div key={c.id} className="flex items-center gap-2.5 rounded-lg border border-slate-100 p-2.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-50 text-rose-600"><Phone className="h-3.5 w-3.5" /></span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[10.5px] font-bold text-slate-700">{c.name}</p>
                    <p className="text-[9px] text-slate-400">{c.role}</p>
                  </div>
                  <a href={`tel:${c.phone}`} className="text-[10px] font-bold text-brand-700">{c.phone}</a>
                </div>
              ))}
            </div>
          </Card>

          <Card className="bg-gradient-to-br from-brand-700 to-emerald-900 p-5 text-white">
            <Bot className="h-5 w-5 text-brand-300" />
            <p className="mt-2 text-[13px] font-bold">Need gate guidance?</p>
            <p className="mt-1 text-[10.5px] leading-relaxed text-brand-100">Ask Niva about visitor rules, emergency contacts or society protocols.</p>
            <button onClick={() => navigate('/app/assistant')} className="mt-3 inline-flex items-center gap-1 text-[11px] font-bold text-white hover:underline">Ask Niva <ArrowRight className="h-3 w-3" /></button>
          </Card>
        </div>
      </div>
    </div>
  );
}

/* ================================================================== */
/* SUPER ADMIN                                                        */
/* ================================================================== */
function SuperDashboard({ data }) {
  const { user } = useApp();
  const navigate = useNavigate();
  const totals = data.totals;

  return (
    <div className="space-y-5">
      <section className="relative overflow-hidden rounded-3xl bg-ink-950 p-5 text-white shadow-lift sm:p-7">
        <div className="pointer-events-none absolute -right-24 -top-32 h-80 w-80 rounded-full bg-rose-400/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 left-1/4 h-80 w-80 rounded-full bg-brand-400/15 blur-3xl" />
        <div className="relative">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/20 bg-rose-400/10 px-2.5 py-1 text-[9.5px] font-bold uppercase tracking-[0.14em] text-rose-300">
              <Building2 className="h-3 w-3" /> Platform command centre
            </span>
            <span className="rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[9.5px] font-bold text-slate-300">Super Admin</span>
          </div>
          <h1 className="mt-3 text-[26px] font-extrabold leading-tight tracking-tight sm:text-[32px]">
            {greeting()}, {(user?.name || 'there').split(' ')[0]}.
          </h1>
          <p className="mt-1.5 max-w-2xl text-[12.5px] leading-relaxed text-slate-400">
            {totals.societies} societies, {totals.residents} residents and {totals.flats} flats are live on the platform.
            {totals.visitors30} visitors were managed in the last 30 days.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button size="sm" variant="accent" icon={Building2} onClick={() => navigate('/app/societies')}>Manage societies</Button>
            <Button size="sm" className="border border-white/15 bg-white/[0.06] text-white hover:bg-white/[0.12]" icon={ScrollTextIcon} onClick={() => navigate('/app/audit')}>Platform audit</Button>
          </div>
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Societies" value={totals.societies} icon={Building2} accent="brand" sub={`${totals.users} active platform users`} onClick={() => navigate('/app/societies')} />
        <StatCard label="Residents" value={totals.residents} icon={Users} accent="sky" sub={`${totals.flats} flats across the platform`} />
        <StatCard label="Visitors · 30 days" value={totals.visitors30} icon={ScanLine} accent="violet" sub="AI-monitored gate entries" />
        <StatCard label="Collections" value={inr(totals.collected)} icon={IndianRupee} accent="amber" sub={`${inr(totals.dues)} outstanding`} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr]">
        <Card className="card-pad">
          <SectionHeader title="Platform gate traffic" subtitle="Last 14 days across all societies" action={<Badge variant="brand">Live</Badge>} />
          <TrendArea
            data={data.visitorTrend || []}
            xKey="date"
            series={[{ key: 'visitors', name: 'Visitors', color: '#0ea5e9' }]}
            height={260}
          />
        </Card>
        <Card className="card-pad">
          <SectionHeader title="Platform health" subtitle="At a glance" />
          <div className="space-y-4">
            {[
              { label: 'Societies active', value: totals.societies, icon: Building2, color: 'text-brand-700 bg-brand-50' },
              { label: 'Guards on platform', value: totals.guards, icon: ShieldCheck, color: 'text-sky-700 bg-sky-50' },
              { label: 'Open complaints', value: totals.complaints, icon: Wrench, color: 'text-amber-700 bg-amber-50' },
              { label: 'Outstanding dues', value: inr(totals.dues), icon: CreditCard, color: 'text-rose-700 bg-rose-50' },
            ].map((s) => (
              <div key={s.label} className="flex items-center gap-3 rounded-xl border border-slate-100 p-3">
                <span className={cn('flex h-9 w-9 items-center justify-center rounded-xl', s.color)}><s.icon className="h-4 w-4" /></span>
                <div className="min-w-0 flex-1"><p className="text-[10px] font-semibold text-slate-500">{s.label}</p><p className="text-[15px] font-extrabold text-slate-900">{s.value}</p></div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {(data.societies || []).map((society) => (
          <Card key={society.id} className="card-pad" hover>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-ink-900 text-brand-300"><Building2 className="h-5 w-5" /></div>
                <div>
                  <p className="text-[14px] font-bold text-slate-900">{society.name}</p>
                  <p className="text-[10px] text-slate-500">{society.city} · {society.code}</p>
                </div>
              </div>
              <Badge variant="success" dot>Active</Badge>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2">
              {[
                { label: 'Flats', value: society.flats },
                { label: 'Residents', value: society.residents },
                { label: 'Visitors 30d', value: society.visitors30 },
              ].map((m) => (
                <div key={m.label} className="rounded-xl bg-slate-50 p-2.5 text-center">
                  <p className="text-[15px] font-extrabold text-slate-900">{m.value}</p>
                  <p className="text-[8.5px] font-semibold uppercase tracking-wider text-slate-400">{m.label}</p>
                </div>
              ))}
            </div>
            <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
              <div className="flex items-center justify-between text-[10px]"><span className="text-slate-500">Admin</span><span className="font-bold text-slate-800">{society.admin?.name || 'Unassigned'}</span></div>
              <div className="flex items-center justify-between text-[10px]"><span className="text-slate-500">Collections</span><span className="font-bold text-brand-700">{inr(society.collected)}</span></div>
              <div className="flex items-center justify-between text-[10px]"><span className="text-slate-500">Outstanding</span><span className="font-bold text-rose-600">{inr(society.dues)}</span></div>
            </div>
            <Button size="sm" variant="secondary" className="mt-3 w-full" onClick={() => navigate('/app/societies')}>Open society</Button>
          </Card>
        ))}
      </div>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div><h2 className="section-title">Platform audit trail</h2><p className="text-[10px] text-slate-500">Recent activity across societies</p></div>
          <Link to="/app/audit" className="text-[10.5px] font-bold text-brand-700">Full log →</Link>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Action</th><th>User</th><th>Society</th><th>Details</th><th>When</th></tr></thead>
            <tbody>
              {(data.platformAudit || []).map((log) => (
                <tr key={log.id}>
                  <td className="font-semibold text-slate-800">{titleCase(log.action)}</td>
                  <td>{log.user_name || 'System'}</td>
                  <td>{log.society_name || '—'}</td>
                  <td className="max-w-[280px] truncate text-[10.5px]">{log.details}</td>
                  <td className="whitespace-nowrap text-[10px]">{timeAgo(log.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

// Simple proxy icon to avoid an extra top-level import in this file.
function ScrollTextIcon(props) {
  return <ClipboardList {...props} />;
}

/* ================================================================== */
/* PAGE                                                               */
/* ================================================================== */
export default function Dashboard() {
  const { user, toast, visitorPulse, systemPulse } = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const result = await api.get('/dashboard');
      setData(result);
      setError('');
    } catch (err) {
      setError(err.message);
      if (!data) toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast]);

  useEffect(() => {
    load();
  }, [load, visitorPulse, systemPulse]);

  if (loading && !data) return <PageLoader rows={2} />;
  if (error && !data) {
    return (
      <Card className="card-pad">
        <EmptyState
          icon={AlertTriangle}
          title="Dashboard could not load"
          message={error}
          action={<Button onClick={load} icon={RefreshCw}>Try again</Button>}
        />
      </Card>
    );
  }
  if (!data) return null;

  if (user?.role === 'superadmin') return <SuperDashboard data={data} />;
  if (user?.role === 'guard') return <GuardDashboard data={data} />;
  if (['admin', 'committee'].includes(user?.role)) return <ManagerDashboard data={data} />;
  return <ResidentDashboard data={data} />;
}
