import React, { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell, Bot, Building2, Car, ChevronDown, ClipboardList, CreditCard, FileBarChart2,
  LayoutDashboard, LogOut, Megaphone, Menu, MessagesSquare, ReceiptText, ScanLine,
  ScrollText, Settings, ShieldAlert, ShieldCheck, Siren, Sparkles, UserRound, Users,
  Vote, Wallet, Wrench, X, CheckCheck, CircleAlert, ChevronRight, Home, Search,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { cn, timeAgo, initials, avatarGradient, titleCase } from '../lib/utils';
import { Avatar, Badge, IconButton } from './ui';

const roleLabels = {
  superadmin: 'Super Admin',
  admin: 'Society Admin',
  committee: 'Committee Member',
  resident: 'Resident Owner',
  tenant: 'Tenant',
  guard: 'Security Guard',
};

function navFor(role) {
  if (role === 'resident' || role === 'tenant') {
    return [
      { label: 'Overview', items: [{ to: '/app/dashboard', label: 'Overview', icon: LayoutDashboard }] },
      {
        label: 'Everyday',
        items: [
          { to: '/app/visitors', label: 'Visitors & Gate', icon: Users },
          { to: '/app/billing', label: 'Bills & Payments', icon: Wallet },
          { to: '/app/complaints', label: 'Complaints', icon: Wrench },
          { to: '/app/notices', label: 'Notice Board', icon: Megaphone },
        ],
      },
      {
        label: 'Community',
        items: [
          { to: '/app/amenities', label: 'Amenities', icon: Sparkles },
          { to: '/app/community', label: 'Community', icon: MessagesSquare },
          { to: '/app/polls', label: 'Polls & Voting', icon: Vote },
          { to: '/app/parking', label: 'Parking', icon: Car },
        ],
      },
      {
        label: 'Safety',
        items: [
          { to: '/app/emergency', label: 'Emergency & SOS', icon: Siren },
          { to: '/app/assistant', label: 'Niva AI Assistant', icon: Bot },
        ],
      },
    ];
  }
  if (role === 'guard') {
    return [
      { label: 'Duty Desk', items: [{ to: '/app/dashboard', label: 'Overview', icon: LayoutDashboard }] },
      {
        label: 'Gate Operations',
        items: [
          { to: '/app/gate', label: 'Gate Console', icon: ScanLine },
          { to: '/app/visitors', label: 'Visitor Log', icon: ClipboardList },
          { to: '/app/patrol', label: 'Patrol Rounds', icon: ShieldCheck },
          { to: '/app/emergency', label: 'Emergency & SOS', icon: Siren },
        ],
      },
      { label: 'Assistant', items: [{ to: '/app/assistant', label: 'Niva AI', icon: Bot }] },
    ];
  }
  if (role === 'superadmin') {
    return [
      { label: 'Platform', items: [{ to: '/app/dashboard', label: 'Overview', icon: LayoutDashboard }] },
      {
        label: 'Administration',
        items: [
          { to: '/app/societies', label: 'Societies', icon: Building2 },
          { to: '/app/audit', label: 'Platform Audit', icon: ScrollText },
          { to: '/app/assistant', label: 'Niva AI Assistant', icon: Bot },
        ],
      },
    ];
  }
  // admin + committee
  const manage = [
    { to: '/app/visitors', label: 'Gate & Visitors', icon: Users },
    { to: '/app/complaints', label: 'Complaints', icon: Wrench },
    { to: '/app/security', label: 'Security Center', icon: ShieldAlert },
    { to: '/app/parking', label: 'Parking', icon: Car },
  ];
  const administration = [
    { to: '/app/residents', label: 'Residents & Staff', icon: UserRound },
    { to: '/app/flats', label: 'Flats & Occupancy', icon: Building2 },
    { to: '/app/billing', label: 'Billing & Finance', icon: ReceiptText },
    { to: '/app/amenities', label: 'Amenities', icon: Sparkles },
  ];
  const community = [
    { to: '/app/notices', label: 'Notice Board', icon: Megaphone },
    { to: '/app/polls', label: 'Polls & Voting', icon: Vote },
    { to: '/app/community', label: 'Community', icon: MessagesSquare },
    { to: '/app/emergency', label: 'Emergency & SOS', icon: Siren },
  ];
  const insight = [
    { to: '/app/analytics', label: 'Analytics & Reports', icon: FileBarChart2 },
    { to: '/app/audit', label: 'Audit Log', icon: ScrollText },
    { to: '/app/assistant', label: 'Niva AI Assistant', icon: Bot },
  ];
  return [
    { label: 'Overview', items: [{ to: '/app/dashboard', label: 'Overview', icon: LayoutDashboard }] },
    { label: 'Operations', items: manage },
    { label: 'Administration', items: administration },
    { label: 'Community', items: community },
    { label: 'Intelligence', items: insight },
  ];
}

const notificationIcons = {
  visitor: { icon: Users, cls: 'bg-sky-50 text-sky-600' },
  bill: { icon: Wallet, cls: 'bg-amber-50 text-amber-600' },
  complaint: { icon: Wrench, cls: 'bg-violet-50 text-violet-600' },
  notice: { icon: Megaphone, cls: 'bg-brand-50 text-brand-700' },
  security: { icon: ShieldAlert, cls: 'bg-rose-50 text-rose-600' },
  amenity: { icon: Sparkles, cls: 'bg-teal-50 text-teal-600' },
  poll: { icon: Vote, cls: 'bg-indigo-50 text-indigo-600' },
  sos: { icon: Siren, cls: 'bg-rose-50 text-rose-600' },
  community: { icon: MessagesSquare, cls: 'bg-fuchsia-50 text-fuchsia-600' },
  system: { icon: CircleAlert, cls: 'bg-slate-100 text-slate-600' },
  general: { icon: Bell, cls: 'bg-slate-100 text-slate-600' },
};

function nextLink(link) {
  if (!link) return '/app/notifications';
  if (link.startsWith('/app')) return link;
  return `/app${link.startsWith('/') ? '' : '/'}${link}`;
}

function Sidebar({ open, onClose }) {
  const { user, logout, switchSociety } = useApp();
  const [memberships, setMemberships] = useState([]);
  const navigate = useNavigate();
  const location = useLocation();
  const nav = useMemo(() => navFor(user?.role), [user?.role]);
  const accountLine = user?.flat_number ? `${user.block}-${user.flat_number}` : user?.society_name || 'All societies';

  useEffect(() => {
    if (!user?.id) return;
    api.get('/auth/memberships', { silent: true })
      .then((res) => setMemberships(res?.memberships || []))
      .catch(() => setMemberships(user?.memberships || []));
  }, [user?.id, user?.society_id]);

  useEffect(() => {
    onClose?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <>
      <div
        className={cn(
          'fixed inset-0 z-40 bg-ink-950/60 backdrop-blur-sm transition-opacity lg:hidden',
          open ? 'opacity-100' : 'pointer-events-none opacity-0'
        )}
        onClick={onClose}
      />
      <aside
        className={cn(
          'fixed left-0 top-0 z-50 flex h-full w-[268px] flex-col bg-ink-950 text-white transition-transform duration-300 lg:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-gradient-to-b from-brand-500/10 to-transparent" />
        <div className="relative flex h-[76px] items-center justify-between px-5">
          <NavLink to="/app/dashboard" className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-brand-400 to-emerald-600 shadow-lg shadow-brand-950/40">
              <svg viewBox="0 0 24 24" className="h-5.5 w-5.5 h-[22px] w-[22px] fill-ink-950">
                <path d="M4 21V8l8-5 8 5v13h-6v-6h-4v6H4z" />
              </svg>
            </div>
            <div>
              <p className="text-[17px] font-extrabold tracking-tight leading-none">SmartSociety</p>
              <p className="mt-1 text-[8.5px] font-bold uppercase tracking-[0.22em] text-brand-400/90">Niva AI inside</p>
            </div>
          </NavLink>
          <button className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 lg:hidden" onClick={onClose}>
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="relative mx-4 mb-3 rounded-2xl border border-white/[0.07] bg-white/[0.035] p-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-400/10 text-brand-300">
              <Building2 className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              {(memberships.length > 1 || (user?.role === 'superadmin' && memberships.length > 0)) ? (
                <select
                  aria-label="Switch active society"
                  value={user?.society_id || ''}
                  onChange={(e) => switchSociety(Number(e.target.value))}
                  className="w-full truncate rounded-md border border-white/10 bg-ink-900 px-1.5 py-0.5 text-[11.5px] font-semibold text-white focus:border-brand-400 focus:outline-none"
                >
                  {memberships.map((m) => (
                    <option key={m.society_id} value={m.society_id}>
                      {m.society_name}
                    </option>
                  ))}
                </select>
              ) : (
                <p className="truncate text-[12px] font-semibold text-white">{user?.society_name || 'Platform Console'}</p>
              )}
              <p className="truncate text-[10px] text-slate-400">{user?.society_code || 'Smart Society Network'}</p>
            </div>
          </div>
          <div className="mt-2.5 flex items-center justify-between border-t border-white/[0.06] pt-2">
            <span className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-500">{accountLine}</span>
            <span className="rounded-md bg-brand-400/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-brand-300">
              {roleLabels[user?.role] || titleCase(user?.role)}
            </span>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-4 pb-4 scrollbar-none">
          {nav.map((group) => (
            <div key={group.label} className="mb-5">
              <p className="mb-1.5 px-3 text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">{group.label}</p>
              <div className="space-y-0.5">
                {group.items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/app/dashboard'}
                    className={({ isActive }) => cn('nav-item group', isActive && 'nav-item-active')}
                  >
                    <item.icon className="h-[17px] w-[17px] shrink-0 opacity-70 transition group-hover:opacity-100" />
                    <span className="flex-1">{item.label}</span>
                    {item.label.includes('Niva') ? (
                      <span className="rounded bg-brand-400/15 px-1.5 py-0.5 text-[8px] font-extrabold uppercase tracking-wider text-brand-300">AI</span>
                    ) : null}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <div className="relative border-t border-white/[0.07] p-4">
          <div className="mb-3 rounded-2xl bg-gradient-to-br from-brand-500/15 to-emerald-400/5 p-3 ring-1 ring-white/[0.06]">
            <div className="flex items-center gap-2 text-brand-300">
              <Sparkles className="h-3.5 w-3.5" />
              <span className="text-[10px] font-bold uppercase tracking-[0.12em]">Niva AI</span>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">Smarter gates, safer nights, effortless living.</p>
            <NavLink to="/app/assistant" className="mt-2 inline-flex items-center gap-1 text-[10.5px] font-bold text-brand-300 hover:text-brand-200">
              Ask Niva <ChevronRight className="h-3 w-3" />
            </NavLink>
          </div>
          <div className="flex items-center gap-2.5">
            <Avatar name={user?.name} src={user?.avatar} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] font-semibold text-white">{user?.name}</p>
              <p className="truncate text-[10px] text-slate-500">{roleLabels[user?.role]}</p>
            </div>
            <IconButton label="Sign out" onClick={handleLogout} className="text-slate-500 hover:bg-white/10 hover:text-white">
              <LogOut className="h-4 w-4" />
            </IconButton>
          </div>
        </div>
      </aside>
    </>
  );
}

function NotificationsDropdown({ onClose }) {
  const { user, unread, markAllRead, markRead, systemPulse } = useApp();
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      const data = await api.get('/notifications?limit=8');
      setItems(data.notifications || []);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [systemPulse]);

  const openNotification = async (n) => {
    if (!n.is_read) {
      try {
        await markRead(n.id);
      } catch {
        /* ignore */
      }
    }
    onClose();
    navigate(nextLink(n.link));
  };

  return (
    <div className="absolute right-0 top-12 z-50 w-[360px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lift animate-slide-up">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <div>
          <p className="text-sm font-bold text-slate-900">Notifications</p>
          <p className="text-[10.5px] text-slate-500">{unread ? `${unread} unread updates` : 'You are all caught up'}</p>
        </div>
        {unread ? (
          <button
            className="flex items-center gap-1 text-[10.5px] font-bold text-brand-700 hover:text-brand-900"
            onClick={async () => {
              await markAllRead();
              setItems((prev) => prev.map((i) => ({ ...i, is_read: 1 })));
            }}
          >
            <CheckCheck className="h-3.5 w-3.5" /> Mark all read
          </button>
        ) : null}
      </div>
      <div className="max-h-[360px] overflow-y-auto">
        {loading ? (
          <div className="space-y-2 p-3">
            {[0, 1, 2].map((i) => <div key={i} className="skeleton h-14 rounded-xl" />)}
          </div>
        ) : items.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <Bell className="mx-auto h-7 w-7 text-slate-300" />
            <p className="mt-2 text-xs font-semibold text-slate-600">No notifications yet</p>
            <p className="text-[10px] text-slate-400">Society updates will appear here.</p>
          </div>
        ) : (
          items.map((n) => {
            const config = notificationIcons[n.type] || notificationIcons.general;
            const Icon = config.icon;
            return (
              <button
                key={n.id}
                onClick={() => openNotification(n)}
                className={cn(
                  'flex w-full items-start gap-3 border-b border-slate-50 px-4 py-3 text-left transition hover:bg-slate-50',
                  !n.is_read && 'bg-brand-50/30'
                )}
              >
                <div className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', config.cls)}>
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-1 text-[12px] font-semibold text-slate-800">{n.title}</p>
                  <p className="mt-0.5 line-clamp-2 text-[10.5px] leading-relaxed text-slate-500">{n.message}</p>
                  <p className="mt-1 text-[9.5px] font-medium text-slate-400">{timeAgo(n.created_at)}</p>
                </div>
                {!n.is_read ? <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500" /> : null}
              </button>
            );
          })
        )}
      </div>
      <button
        onClick={() => {
          onClose();
          navigate('/app/notifications');
        }}
        className="flex w-full items-center justify-center gap-1 border-t border-slate-100 bg-slate-50/60 py-2.5 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
      >
        View notification centre <ChevronRight className="h-3 w-3" />
      </button>
    </div>
  );
}

function Topbar({ onMenu }) {
  const { user, unread, logout } = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const notifRef = useRef(null);
  const profileRef = useRef(null);

  useEffect(() => {
    const onClick = (e) => {
      if (notifRef.current && !notifRef.current.contains(e.target)) setShowNotifications(false);
      if (profileRef.current && !profileRef.current.contains(e.target)) setShowProfile(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  useEffect(() => {
    setShowNotifications(false);
    setShowProfile(false);
  }, [location.pathname]);

  const pageLabel = useMemo(() => {
    const all = [...navFor('admin').flatMap((g) => g.items), ...navFor('guard').flatMap((g) => g.items), ...navFor('superadmin').flatMap((g) => g.items)];
    const custom = {
      '/app/profile': 'My Profile',
      '/app/notifications': 'Notifications',
      '/app/gate': 'Gate Console',
      '/app/patrol': 'Patrol Rounds',
    };
    if (custom[location.pathname]) return custom[location.pathname];
    return all.find((i) => location.pathname.startsWith(i.to))?.label || 'Overview';
  }, [location.pathname]);

  const dateLine = new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-[#f4f7f5]/85 backdrop-blur-xl">
      <div className="flex h-[68px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <button onClick={onMenu} className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 lg:hidden">
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-400">
              <Home className="h-3 w-3" />
              <span className="truncate">{user?.society_name || 'Platform'}</span>
              <ChevronRight className="h-2.5 w-2.5" />
              <span className="text-slate-500">{pageLabel}</span>
            </div>
            <p className="truncate text-[15px] font-extrabold tracking-tight text-slate-900">{pageLabel}</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <span className="mr-1 hidden text-[10.5px] font-semibold text-slate-400 md:block">{dateLine}</span>
          <button
            onClick={() => navigate('/app/assistant')}
            className="hidden items-center gap-1.5 rounded-xl border border-brand-200/70 bg-white px-3 py-2 text-[11.5px] font-bold text-brand-800 shadow-sm transition hover:border-brand-300 hover:bg-brand-50 sm:flex"
          >
            <Sparkles className="h-3.5 w-3.5 text-brand-600" />
            Ask Niva
          </button>

          <div className="relative" ref={notifRef}>
            <button
              onClick={() => {
                setShowNotifications((s) => !s);
                setShowProfile(false);
              }}
              className="relative rounded-xl border border-slate-200 bg-white p-2.5 text-slate-500 transition hover:bg-slate-50 hover:text-slate-800"
              aria-label="Notifications"
            >
              <Bell className="h-[18px] w-[18px]" />
              {unread > 0 ? (
                <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-[#f4f7f5] bg-rose-500 px-1 text-[8.5px] font-extrabold text-white">
                  {unread > 9 ? '9+' : unread}
                </span>
              ) : null}
            </button>
            {showNotifications ? <NotificationsDropdown onClose={() => setShowNotifications(false)} /> : null}
          </div>

          <div className="relative" ref={profileRef}>
            <button
              onClick={() => {
                setShowProfile((s) => !s);
                setShowNotifications(false);
              }}
              className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white py-1.5 pl-1.5 pr-2.5 transition hover:bg-slate-50"
            >
              <Avatar name={user?.name} src={user?.avatar} size="sm" />
              <div className="hidden text-left sm:block">
                <p className="max-w-[110px] truncate text-[11.5px] font-bold leading-tight text-slate-800">{user?.name}</p>
                <p className="text-[9px] font-medium text-slate-400">{roleLabels[user?.role]}</p>
              </div>
              <ChevronDown className="hidden h-3.5 w-3.5 text-slate-400 sm:block" />
            </button>
            {showProfile ? (
              <div className="absolute right-0 top-12 z-50 w-64 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lift animate-slide-up">
                <div className="border-b border-slate-100 bg-gradient-to-br from-brand-50/70 to-white p-4">
                  <div className="flex items-center gap-3">
                    <Avatar name={user?.name} src={user?.avatar} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-900">{user?.name}</p>
                      <p className="truncate text-[10px] text-slate-500">{user?.email}</p>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <Badge variant="brand">{roleLabels[user?.role]}</Badge>
                    {user?.flat_number ? <Badge>{user.block}-{user.flat_number}</Badge> : null}
                  </div>
                </div>
                <div className="p-1.5">
                  {[
                    { label: 'My profile', icon: UserRound, action: () => navigate('/app/profile') },
                    { label: 'Notifications', icon: Bell, action: () => navigate('/app/notifications') },
                    { label: 'Ask Niva AI', icon: Sparkles, action: () => navigate('/app/assistant') },
                  ].map((item) => (
                    <button
                      key={item.label}
                      onClick={() => {
                        setShowProfile(false);
                        item.action();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[12px] font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
                    >
                      <item.icon className="h-4 w-4 text-slate-400" /> {item.label}
                    </button>
                  ))}
                </div>
                <div className="border-t border-slate-100 p-1.5">
                  <button
                    onClick={() => {
                      logout();
                      navigate('/login');
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[12px] font-semibold text-rose-600 transition hover:bg-rose-50"
                  >
                    <LogOut className="h-4 w-4" /> Sign out
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}

export default function Layout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  return (
    <div className="min-h-screen">
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="lg:pl-[268px]">
        <Topbar onMenu={() => setSidebarOpen(true)} />
        <main className="mx-auto w-full max-w-[1440px] px-4 py-5 sm:px-6 sm:py-6 lg:px-8">
          <div className="page-enter">
            <Outlet />
          </div>
        </main>
        <footer className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 pb-6 pt-2 text-[10px] text-slate-400 sm:px-6 lg:px-8">
          <span>© 2026 Smart Society · A greener, safer, smarter community.</span>
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Niva AI engine online
          </span>
        </footer>
      </div>
    </div>
  );
}
