import { Router } from 'express';
import { all, dateOnlyStr, dayRangeIso, daysAgoIso, get, nowIso } from '../db.js';
import { authRequired } from '../auth.js';
import { wrapRouter } from '../security/asyncRouter.js';
import { adminInsights } from '../ai.js';

const router = wrapRouter(Router());
router.use(authRequired);

const flatLabel = (flat) => (flat ? `${flat.block}-${flat.flat_number}` : null);

async function residentDashboard(user) {
  const society = await get('SELECT * FROM societies WHERE id = ?', [user.society_id]);
  const flat = user.flat_id
    ? await get('SELECT f.*, o.name AS owner_full, t.name AS tenant_full FROM flats f LEFT JOIN users o ON o.id=f.owner_id LEFT JOIN users t ON t.id=f.tenant_id WHERE f.id = ?', [user.flat_id])
    : null;
  const bills = flat ? await all('SELECT * FROM maintenance_bills WHERE flat_id = ? ORDER BY period DESC', [flat.id]) : [];
  const outstanding = bills.filter((b) => b.status !== 'paid');
  const currentPeriod = new Date().toISOString().slice(0, 7);
  const unreadNotifications = (await get('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0', [user.id]))?.c || 0;
  const unreadNotices = (await get(
    'SELECT COUNT(*) AS c FROM notices n WHERE n.society_id = ? AND NOT EXISTS (SELECT 1 FROM notice_reads r WHERE r.notice_id = n.id AND r.user_id = ?)',
    [user.society_id, user.id]
  ))?.c || 0;
  const pendingVisitors = flat
    ? (await get("SELECT COUNT(*) AS c FROM visitors WHERE flat_id = ? AND approval_status='pending' AND status='expected'", [flat.id]))?.c || 0
    : 0;
  const openComplaints = flat
    ? (await get("SELECT COUNT(*) AS c FROM complaints WHERE flat_id = ? AND status NOT IN ('resolved','closed')", [flat.id]))?.c || 0
    : 0;
  const todayStr = dateOnlyStr(0);
  const upcomingBookings = (await get(
    "SELECT COUNT(*) AS c FROM bookings WHERE user_id = ? AND booking_date >= ? AND status='confirmed'",
    [user.id, todayStr]
  ))?.c || 0;
  const recentVisitors = flat
    ? await all(
        `SELECT v.*, (f.block || '-' || f.flat_number) AS flat FROM visitors v LEFT JOIN flats f ON f.id=v.flat_id
         WHERE v.flat_id = ? ORDER BY CASE WHEN v.approval_status='pending' THEN 0 ELSE 1 END, v.created_at DESC LIMIT 6`,
        [flat.id]
      )
    : [];
  const recentComplaints = flat
    ? await all('SELECT * FROM complaints WHERE flat_id = ? ORDER BY created_at DESC LIMIT 4', [flat.id])
    : [];
  const recentNotices = await all(
    `SELECT n.*, u.name AS posted_by_name,
            CASE WHEN EXISTS(SELECT 1 FROM notice_reads r WHERE r.notice_id=n.id AND r.user_id=?) THEN 1 ELSE 0 END AS is_read
     FROM notices n LEFT JOIN users u ON u.id=n.posted_by
     WHERE n.society_id=? ORDER BY n.is_pinned DESC, n.created_at DESC LIMIT 3`,
    [user.id, user.society_id]
  );
  const bookings = await all(
    `SELECT b.*, a.name AS amenity_name, a.icon FROM bookings b JOIN amenities a ON a.id=b.amenity_id
     WHERE b.user_id = ? AND b.booking_date >= ? AND b.status='confirmed'
     ORDER BY b.booking_date, b.start_time LIMIT 4`,
    [user.id, todayStr]
  );
  const passes = flat
    ? await all(
        `SELECT * FROM visitors WHERE flat_id=? AND is_pre_approved=1 AND status IN ('expected','inside')
         AND (scheduled_to IS NULL OR scheduled_to >= ?) ORDER BY scheduled_from LIMIT 4`,
        [flat.id, nowIso()]
      )
    : [];
  const vehicles = flat ? await all('SELECT * FROM vehicles WHERE flat_id = ?', [flat.id]) : [];
  const events = await all(
    'SELECT * FROM events WHERE society_id=? AND event_date >= ? ORDER BY event_date LIMIT 3',
    [user.society_id, todayStr]
  );
  const activePoll = await get("SELECT * FROM polls WHERE society_id=? AND status='active' ORDER BY created_at DESC LIMIT 1", [user.society_id]);
  const noticesUnreadList = unreadNotices;
  const duesTrend = [...new Set(bills.map((b) => b.period))].slice(0, 6).reverse().map((period) => {
    const list = bills.filter((b) => b.period === period);
    return {
      month: new Date(`${period}-01`).toLocaleDateString('en-IN', { month: 'short' }),
      billed: list.reduce((s, b) => s + Number(b.total || 0), 0),
      paid: list.filter((b) => b.status === 'paid').reduce((s, b) => s + Number(b.total || 0), 0),
    };
  });

  return {
    role: user.role,
    society,
    flat: flat ? { ...flat, label: flatLabel(flat) } : null,
    stats: {
      outstanding: Math.round(outstanding.reduce((s, b) => s + Number(b.total || 0), 0)),
      pendingBills: outstanding.length,
      openComplaints,
      pendingVisitors,
      unreadNotices,
      unreadNotifications,
      upcomingBookings,
      vehicles: vehicles.length,
      familyMembers: flat ? 3 : 0,
      currentBill: bills.find((b) => b.period === currentPeriod) || null,
    },
    recentVisitors,
    recentComplaints,
    recentNotices,
    noticesUnreadList,
    bookings,
    passes,
    vehicles,
    bills: bills.slice(0, 3),
    duesTrend,
    events,
    activePoll,
  };
}

async function managerDashboard(user) {
  const sid = user.society_id;
  const society = await get('SELECT * FROM societies WHERE id = ?', [sid]);
  const flats = await all('SELECT * FROM flats WHERE society_id = ?', [sid]);
  const occupied = flats.filter((f) => f.status !== 'vacant');
  const currentPeriod = new Date().toISOString().slice(0, 7);
  const visitorTrend = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const { start, end } = dayRangeIso(-i);
    visitorTrend.push({
      day: d.toLocaleDateString('en-IN', { weekday: 'short' }),
      date: dateOnlyStr(-i),
      visitors: (await get('SELECT COUNT(*) AS c FROM visitors WHERE society_id=? AND COALESCE(entry_time, created_at) >= ? AND COALESCE(entry_time, created_at) < ?', [sid, start, end]))?.c || 0,
      denied: (await get("SELECT COUNT(*) AS c FROM visitors WHERE society_id=? AND status='denied' AND created_at >= ? AND created_at < ?", [sid, start, end]))?.c || 0,
    });
  }
  const billingTrend = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - i);
    const period = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    billingTrend.push({
      month: d.toLocaleDateString('en-IN', { month: 'short' }),
      collected: (await get("SELECT COALESCE(SUM(total),0) AS s FROM maintenance_bills WHERE society_id=? AND status='paid' AND substr(paid_at,1,7)=?", [sid, period]))?.s || 0,
      expenses: (await get('SELECT COALESCE(SUM(amount),0) AS s FROM expenses WHERE society_id=? AND substr(expense_date,1,7)=?', [sid, period]))?.s || 0,
    });
  }
  const complaintCategories = await all(
    "SELECT category, COUNT(*) AS count FROM complaints WHERE society_id=? AND status NOT IN ('resolved','closed') GROUP BY category ORDER BY count DESC LIMIT 6",
    [sid]
  );
  const outstanding = (await get("SELECT COALESCE(SUM(total),0) AS s FROM maintenance_bills WHERE society_id=? AND status!='paid'", [sid]))?.s || 0;
  const collectedMonth = (await get(
    "SELECT COALESCE(SUM(total),0) AS s FROM maintenance_bills WHERE society_id=? AND status='paid' AND substr(paid_at,1,7)=?",
    [sid, currentPeriod]
  ))?.s || 0;
  const expectedMonth = (await get('SELECT COALESCE(SUM(total),0) AS s FROM maintenance_bills WHERE society_id=? AND period=?', [sid, currentPeriod]))?.s || 0;
  const todayRange = dayRangeIso(0);
  const stats = {
    totalFlats: flats.length,
    occupied: occupied.length,
    vacant: flats.length - occupied.length,
    occupancyRate: Math.round((occupied.length / Math.max(1, flats.length)) * 100),
    residents: (await get("SELECT COUNT(*) AS c FROM users WHERE society_id=? AND role IN ('resident','tenant') AND is_active=1", [sid]))?.c || 0,
    guards: (await get("SELECT COUNT(*) AS c FROM users WHERE society_id=? AND role='guard' AND is_active=1", [sid]))?.c || 0,
    visitorsToday: (await get('SELECT COUNT(*) AS c FROM visitors WHERE society_id=? AND COALESCE(entry_time, created_at) >= ? AND COALESCE(entry_time, created_at) < ?', [sid, todayRange.start, todayRange.end]))?.c || 0,
    inside: (await get("SELECT COUNT(*) AS c FROM visitors WHERE society_id=? AND status='inside'", [sid]))?.c || 0,
    pendingVisitors: (await get("SELECT COUNT(*) AS c FROM visitors WHERE society_id=? AND approval_status='pending' AND status='expected'", [sid]))?.c || 0,
    openComplaints: (await get("SELECT COUNT(*) AS c FROM complaints WHERE society_id=? AND status NOT IN ('resolved','closed')", [sid]))?.c || 0,
    urgentComplaints: (await get("SELECT COUNT(*) AS c FROM complaints WHERE society_id=? AND priority IN ('urgent','high') AND status NOT IN ('resolved','closed')", [sid]))?.c || 0,
    outstanding: Math.round(outstanding),
    collectedMonth: Math.round(collectedMonth),
    expectedMonth: Math.round(expectedMonth),
    collectionRate: Math.round((collectedMonth / Math.max(1, expectedMonth)) * 100),
    activeSos: (await get("SELECT COUNT(*) AS c FROM sos_alerts WHERE society_id=? AND status!='resolved'", [sid]))?.c || 0,
    activePolls: (await get("SELECT COUNT(*) AS c FROM polls WHERE society_id=? AND status='active'", [sid]))?.c || 0,
    vehicles: (await get('SELECT COUNT(*) AS c FROM vehicles WHERE society_id=?', [sid]))?.c || 0,
    highRisk: (await get("SELECT COUNT(*) AS c FROM visitors WHERE society_id=? AND risk_level='high' AND created_at>=?", [sid, daysAgoIso(7)]))?.c || 0,
    unreadNotifications: (await get('SELECT COUNT(*) AS c FROM notifications WHERE user_id=? AND is_read=0', [user.id]))?.c || 0,
  };
  const recentVisitors = await all(
    `SELECT v.*, (f.block || '-' || f.flat_number) AS flat FROM visitors v LEFT JOIN flats f ON f.id=v.flat_id
     WHERE v.society_id=? ORDER BY v.created_at DESC LIMIT 6`,
    [sid]
  );
  const recentComplaints = await all(
    `SELECT c.*, (f.block || '-' || f.flat_number) AS flat, u.name AS resident_name
     FROM complaints c LEFT JOIN flats f ON f.id=c.flat_id LEFT JOIN users u ON u.id=c.user_id
     WHERE c.society_id=? ORDER BY c.created_at DESC LIMIT 5`,
    [sid]
  );
  const topDefaulters = await all(
    `SELECT f.block, f.flat_number, f.owner_name, COALESCE(SUM(b.total),0) AS dues
     FROM maintenance_bills b JOIN flats f ON f.id=b.flat_id
     WHERE b.society_id=? AND b.status!='paid'
     GROUP BY f.id, f.block, f.flat_number, f.owner_name ORDER BY dues DESC LIMIT 5`,
    [sid]
  );
  const recentPayments = await all(
    `SELECT b.total, b.paid_at, b.period, b.payment_method, (f.block || '-' || f.flat_number) AS flat, f.owner_name
     FROM maintenance_bills b JOIN flats f ON f.id=b.flat_id
     WHERE b.society_id=? AND b.status='paid' ORDER BY b.paid_at DESC LIMIT 5`,
    [sid]
  );
  const upcomingEvents = await all(
    'SELECT * FROM events WHERE society_id=? AND event_date >= ? ORDER BY event_date LIMIT 3',
    [sid, dateOnlyStr(0)]
  );
  const auditRows = await all(
    `SELECT a.*, u.name AS user_name FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id
     WHERE a.society_id=? ORDER BY a.created_at DESC LIMIT 6`,
    [sid]
  );
  const healthScore = Math.min(99, Math.round(
    stats.collectionRate * 0.4 +
    (100 - Math.min(100, (stats.openComplaints / Math.max(1, stats.residents)) * 100)) * 0.3 +
    stats.occupancyRate * 0.2 +
    (100 - Math.min(100, stats.highRisk * 5)) * 0.1
  ));
  return {
    role: user.role,
    society,
    stats,
    healthScore,
    charts: { visitorTrend, billingTrend, complaintCategories },
    recentVisitors,
    recentComplaints,
    topDefaulters,
    recentPayments,
    upcomingEvents,
    audit: auditRows,
    insights: await adminInsights(sid),
  };
}

async function guardDashboard(user) {
  const sid = user.society_id;
  const society = await get('SELECT * FROM societies WHERE id = ?', [sid]);
  const flat = user.flat_id ? await get('SELECT * FROM flats WHERE id = ?', [user.flat_id]) : null;
  const todayRange = dayRangeIso(0);
  const stats = {
    inside: (await get("SELECT COUNT(*) AS c FROM visitors WHERE society_id=? AND status='inside'", [sid]))?.c || 0,
    expected: (await get("SELECT COUNT(*) AS c FROM visitors WHERE society_id=? AND status='expected' AND approval_status IN ('approved','auto_approved')", [sid]))?.c || 0,
    pending: (await get("SELECT COUNT(*) AS c FROM visitors WHERE society_id=? AND approval_status='pending' AND status='expected'", [sid]))?.c || 0,
    today: (await get('SELECT COUNT(*) AS c FROM visitors WHERE society_id=? AND COALESCE(entry_time, created_at) >= ? AND COALESCE(entry_time, created_at) < ?', [sid, todayRange.start, todayRange.end]))?.c || 0,
    deliveries: (await get("SELECT COUNT(*) AS c FROM visitors WHERE society_id=? AND category='delivery' AND COALESCE(entry_time, created_at) >= ? AND COALESCE(entry_time, created_at) < ?", [sid, todayRange.start, todayRange.end]))?.c || 0,
    deniedToday: (await get("SELECT COUNT(*) AS c FROM visitors WHERE society_id=? AND status='denied' AND created_at >= ? AND created_at < ?", [sid, todayRange.start, todayRange.end]))?.c || 0,
    activeSos: (await get("SELECT COUNT(*) AS c FROM sos_alerts WHERE society_id=? AND status!='resolved'", [sid]))?.c || 0,
    patrolToday: (await get('SELECT COUNT(*) AS c FROM patrol_logs WHERE society_id=? AND created_at >= ? AND created_at < ?', [sid, todayRange.start, todayRange.end]))?.c || 0,
    highRisk: (await get("SELECT COUNT(*) AS c FROM visitors WHERE society_id=? AND risk_level='high' AND status IN ('inside','expected')", [sid]))?.c || 0,
    unreadNotifications: (await get('SELECT COUNT(*) AS c FROM notifications WHERE user_id=? AND is_read=0', [user.id]))?.c || 0,
  };
  const expectedVisitors = await all(
    `SELECT v.*, (f.block || '-' || f.flat_number) AS flat FROM visitors v LEFT JOIN flats f ON f.id=v.flat_id
     WHERE v.society_id=? AND v.status='expected' AND v.approval_status IN ('approved','auto_approved')
     ORDER BY COALESCE(v.scheduled_from, v.created_at) LIMIT 8`,
    [sid]
  );
  const pendingVisitors = await all(
    `SELECT v.*, (f.block || '-' || f.flat_number) AS flat FROM visitors v LEFT JOIN flats f ON f.id=v.flat_id
     WHERE v.society_id=? AND v.approval_status='pending' AND v.status='expected' ORDER BY v.created_at DESC LIMIT 8`,
    [sid]
  );
  const insideVisitors = await all(
    `SELECT v.*, (f.block || '-' || f.flat_number) AS flat FROM visitors v LEFT JOIN flats f ON f.id=v.flat_id
     WHERE v.society_id=? AND v.status='inside' ORDER BY v.entry_time DESC LIMIT 10`,
    [sid]
  );
  const recentLog = await all(
    `SELECT v.*, (f.block || '-' || f.flat_number) AS flat FROM visitors v LEFT JOIN flats f ON f.id=v.flat_id
     WHERE v.society_id=? ORDER BY v.created_at DESC LIMIT 8`,
    [sid]
  );
  const patrol = await all(
    `SELECT p.*, u.name AS guard_name FROM patrol_logs p JOIN users u ON u.id=p.guard_id
     WHERE p.society_id=? ORDER BY p.created_at DESC LIMIT 8`,
    [sid]
  );
  const sosAlerts = await all(
    `SELECT s.*, u.name AS user_name, (f.block || '-' || f.flat_number) AS flat FROM sos_alerts s
     LEFT JOIN users u ON u.id=s.user_id LEFT JOIN flats f ON f.id=s.flat_id
     WHERE s.society_id=? AND s.status!='resolved' ORDER BY s.created_at DESC`,
    [sid]
  );
  const contacts = await all('SELECT * FROM emergency_contacts WHERE society_id=? ORDER BY id', [sid]);
  return {
    role: user.role,
    society,
    flat: flat ? { ...flat, label: flatLabel(flat) } : null,
    stats,
    expectedVisitors,
    pendingVisitors,
    insideVisitors,
    recentLog,
    patrol,
    sosAlerts,
    contacts,
  };
}

async function superDashboard() {
  const societyList = await all('SELECT * FROM societies ORDER BY name');
  const since30 = daysAgoIso(30);
  const societies = [];
  for (const s of societyList) {
    societies.push({
      ...s,
      admin: await get("SELECT name,email FROM users WHERE society_id=? AND role='admin' LIMIT 1", [s.id]),
      flats: (await get('SELECT COUNT(*) AS c FROM flats WHERE society_id=?', [s.id]))?.c || 0,
      residents: (await get("SELECT COUNT(*) AS c FROM users WHERE society_id=? AND role IN ('resident','tenant') AND is_active=1", [s.id]))?.c || 0,
      visitors30: (await get('SELECT COUNT(*) AS c FROM visitors WHERE society_id=? AND created_at>=?', [s.id, since30]))?.c || 0,
      complaints: (await get("SELECT COUNT(*) AS c FROM complaints WHERE society_id=? AND status NOT IN ('resolved','closed')", [s.id]))?.c || 0,
      dues: (await get("SELECT COALESCE(SUM(total),0) AS s FROM maintenance_bills WHERE society_id=? AND status!='paid'", [s.id]))?.s || 0,
      collected: (await get("SELECT COALESCE(SUM(total),0) AS s FROM maintenance_bills WHERE society_id=? AND status='paid'", [s.id]))?.s || 0,
    });
  }
  const totals = {
    societies: societies.length,
    flats: societies.reduce((s, x) => s + Number(x.flats || 0), 0),
    residents: societies.reduce((s, x) => s + Number(x.residents || 0), 0),
    visitors30: societies.reduce((s, x) => s + Number(x.visitors30 || 0), 0),
    complaints: societies.reduce((s, x) => s + Number(x.complaints || 0), 0),
    collected: societies.reduce((s, x) => s + Number(x.collected || 0), 0),
    dues: societies.reduce((s, x) => s + Number(x.dues || 0), 0),
    users: (await get('SELECT COUNT(*) AS c FROM users WHERE is_active=1'))?.c || 0,
    guards: (await get("SELECT COUNT(*) AS c FROM users WHERE role='guard' AND is_active=1"))?.c || 0,
  };
  const visitorTrend = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const { start, end } = dayRangeIso(-i);
    visitorTrend.push({
      date: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
      visitors: (await get('SELECT COUNT(*) AS c FROM visitors WHERE COALESCE(entry_time, created_at) >= ? AND COALESCE(entry_time, created_at) < ?', [start, end]))?.c || 0,
    });
  }
  const recentSocieties = await all('SELECT name, city, created_at, code FROM societies ORDER BY created_at DESC LIMIT 5');
  const platformAudit = await all(
    `SELECT a.*, u.name AS user_name, s.name AS society_name FROM audit_logs a
     LEFT JOIN users u ON u.id=a.user_id LEFT JOIN societies s ON s.id=a.society_id
     ORDER BY a.created_at DESC LIMIT 8`
  );
  return { role: 'superadmin', totals, societies, visitorTrend, recentSocieties, platformAudit };
}

/* GET /api/dashboard */
router.get('/', async (req, res) => {
  const role = req.user.role;
  if (role === 'superadmin') return res.json(await superDashboard());
  if (role === 'guard') return res.json(await guardDashboard(req.user));
  if (['admin', 'committee'].includes(role)) return res.json(await managerDashboard(req.user));
  return res.json(await residentDashboard(req.user));
});

export default router;
