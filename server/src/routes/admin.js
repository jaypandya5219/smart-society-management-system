import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { all, dateOnlyStr, dayRangeIso, daysAgoIso, get, insert, run } from '../db.js';
import { authRequired, requireRole } from '../auth.js';
import { wrapRouter } from '../security/asyncRouter.js';
import { generateTempPassword } from '../security/passwords.js';
import { audit, csvResponse, notify, verifyAuditChain } from '../utils.js';
import { sendWelcomeEmail } from '../services/mailer.js';

const router = wrapRouter(Router());
router.use(authRequired);

/* ---------------------------------------------------------------- */
/* Residents / staff                                                 */
/* ---------------------------------------------------------------- */
router.get('/users', requireRole('admin', 'committee'), async (req, res) => {
  const params = [req.user.society_id];
  let where = 'u.society_id = ?';
  if (req.query.role && req.query.role !== 'all') {
    where += ' AND u.role = ?';
    params.push(req.query.role);
  }
  if (req.query.status === 'active') where += ' AND u.is_active = 1';
  if (req.query.status === 'inactive') where += ' AND u.is_active = 0';
  if (req.query.q) {
    where += ' AND (LOWER(u.name) LIKE LOWER(?) OR LOWER(u.email) LIKE LOWER(?) OR LOWER(u.phone) LIKE LOWER(?) OR LOWER(f.flat_number) LIKE LOWER(?))';
    const term = `%${req.query.q}%`;
    params.push(term, term, term, term);
  }
  const users = (
    await all(
      `SELECT u.id, u.name, u.email, u.phone, u.role, u.flat_id, u.avatar, u.occupation,
              u.emergency_contact, u.is_active, u.created_at, u.last_login,
              f.block, f.flat_number, f.status AS flat_status, f.owner_name, f.tenant_name
       FROM users u LEFT JOIN flats f ON f.id = u.flat_id
       WHERE ${where} ORDER BY u.role, u.name`,
      params
    )
  ).map((u) => ({ ...u, flat: u.block ? `${u.block}-${u.flat_number}` : null }));
  const counts = {};
  for (const r of ['resident', 'tenant', 'committee', 'guard', 'admin']) {
    counts[r] = (await get('SELECT COUNT(*) AS c FROM users WHERE society_id = ? AND role = ? AND is_active = 1', [req.user.society_id, r]))?.c || 0;
  }
  res.json({ users, counts });
});

router.post('/users', requireRole('admin'), async (req, res) => {
  const { name, email, phone, password, role = 'resident', flat_id, occupation } = req.body || {};
  if (!name || !email) return res.status(400).json({ error: 'Name and email are required' });
  if (!['resident', 'tenant', 'committee', 'guard'].includes(role)) {
    return res.status(400).json({ error: 'Use the platform console to create society admins' });
  }
  if (await get('SELECT id FROM users WHERE lower(email) = lower(?)', [email])) {
    return res.status(409).json({ error: 'Email is already registered' });
  }
  let flat = null;
  if (['resident', 'tenant', 'committee'].includes(role)) {
    if (!flat_id) return res.status(400).json({ error: 'A flat is required for residents and committee members' });
    flat = await get('SELECT * FROM flats WHERE id = ? AND society_id = ?', [flat_id, req.user.society_id]);
    if (!flat) return res.status(400).json({ error: 'Invalid flat' });
  }
  const tempPassword = password || generateTempPassword();
  const id = await insert(
    `INSERT INTO users (society_id, name, email, phone, password, role, flat_id, occupation, is_active)
     VALUES (?,?,?,?,?,?,?,?,1)`,
    [req.user.society_id, name, email.toLowerCase(), phone || null, bcrypt.hashSync(tempPassword, 10), role, flat?.id || null, occupation || null]
  );
  await run(
    `INSERT INTO user_memberships (user_id, society_id, role, flat_id, is_default, is_active)
     VALUES (?,?,?,?,1,1)
     ON CONFLICT (user_id, society_id) DO UPDATE SET role=excluded.role, flat_id=excluded.flat_id, is_active=1`,
    [id, req.user.society_id, role, flat?.id || null]
  );
  if (flat) {
    if (role === 'tenant') await run("UPDATE flats SET tenant_id=?, tenant_name=?, status='rented' WHERE id=?", [id, name, flat.id]);
    else if (role === 'committee') await run("UPDATE flats SET status='occupied' WHERE id=?", [flat.id]);
    else await run("UPDATE flats SET owner_id=?, owner_name=?, status='occupied' WHERE id=? AND status='vacant'", [id, name, flat.id]);
  }
  await notify([id], {
    societyId: req.user.society_id,
    title: 'Welcome to the society app',
    message: `Your ${role} account was created by ${req.user.name}. Sign in with ${email} and change your password from Profile.`,
    type: 'system',
    priority: 'normal',
    link: '/dashboard',
  });
  sendWelcomeEmail({ to: email.toLowerCase(), name, societyName: req.user.society_name, role }).catch(() => {});
  await audit(req, 'CREATE_USER', 'users', id, `Created ${role} ${name} (${email})`);
  const created = await get('SELECT id,name,email,phone,role,flat_id,is_active,created_at FROM users WHERE id = ?', [id]);
  res.status(201).json({
    user: { ...created, flat: flat ? `${flat.block}-${flat.flat_number}` : null },
    tempPassword,
    generatedPassword: !password,
    message: `${role[0].toUpperCase() + role.slice(1)} account created`,
  });
});

router.patch('/users/:id', requireRole('admin', 'committee'), async (req, res) => {
  const user = await get('SELECT * FROM users WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (req.user.role === 'committee' && !['resident', 'tenant'].includes(user.role)) {
    return res.status(403).json({ error: 'Committee members can only edit residents' });
  }
  if (user.id === req.user.id && req.body.is_active === false) {
    return res.status(400).json({ error: 'You cannot deactivate your own account' });
  }
  const fields = [];
  const values = [];
  for (const key of ['name', 'phone', 'occupation', 'emergency_contact', 'is_active']) {
    if (req.body[key] !== undefined) {
      fields.push(`${key} = ?`);
      values.push(key === 'is_active' ? (req.body[key] ? 1 : 0) : req.body[key]);
    }
  }
  if (req.user.role === 'admin' && req.body.role && ['resident', 'tenant', 'committee', 'guard'].includes(req.body.role)) {
    fields.push('role = ?');
    values.push(req.body.role);
  }
  if (req.body.password) {
    fields.push('password = ?');
    values.push(bcrypt.hashSync(req.body.password, 10));
  }
  if (req.body.flat_id !== undefined && req.user.role === 'admin') {
    fields.push('flat_id = ?');
    values.push(req.body.flat_id || null);
  }
  if (!fields.length) return res.status(400).json({ error: 'Nothing to update' });
  values.push(user.id);
  await run(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, values);

  const refreshed = await get('SELECT id,name,email,phone,role,flat_id,is_active FROM users WHERE id = ?', [user.id]);
  await run(
    `UPDATE user_memberships SET role = ?, flat_id = ?, is_active = ? WHERE user_id = ? AND society_id = ?`,
    [refreshed.role, refreshed.flat_id || null, refreshed.is_active ? 1 : 0, user.id, req.user.society_id]
  );

  await audit(req, 'UPDATE_USER', 'users', user.id, `Updated ${user.name}`);
  res.json({ message: 'User updated', user: refreshed });
});

/* ---------------------------------------------------------------- */
/* Flats                                                             */
/* ---------------------------------------------------------------- */
router.get('/flats', requireRole('admin', 'committee'), async (req, res) => {
  const params = [req.user.society_id];
  let where = 'f.society_id = ?';
  if (req.query.status && req.query.status !== 'all') {
    where += ' AND f.status = ?';
    params.push(req.query.status);
  }
  if (req.query.block && req.query.block !== 'all') {
    where += ' AND f.block = ?';
    params.push(req.query.block);
  }
  if (req.query.q) {
    where += ' AND (LOWER(f.flat_number) LIKE LOWER(?) OR LOWER(f.owner_name) LIKE LOWER(?) OR LOWER(f.tenant_name) LIKE LOWER(?))';
    const term = `%${req.query.q}%`;
    params.push(term, term, term);
  }
  const flats = (
    await all(
      `SELECT f.*,
              o.email AS owner_email, o.phone AS owner_phone,
              t.email AS tenant_email, t.phone AS tenant_phone,
              (SELECT COUNT(*) FROM vehicles v WHERE v.flat_id = f.id) AS vehicle_count,
              (SELECT COALESCE(SUM(b.total),0) FROM maintenance_bills b WHERE b.flat_id = f.id AND b.status != 'paid') AS dues
       FROM flats f
       LEFT JOIN users o ON o.id = f.owner_id
       LEFT JOIN users t ON t.id = f.tenant_id
       WHERE ${where}
       ORDER BY f.block, f.floor, f.flat_number`,
      params
    )
  ).map((f) => ({ ...f, label: `${f.block}-${f.flat_number}` }));
  const summary = {
    total: flats.length,
    occupied: flats.filter((f) => f.status === 'occupied').length,
    rented: flats.filter((f) => f.status === 'rented').length,
    vacant: flats.filter((f) => f.status === 'vacant').length,
  };
  summary.occupancyRate = Math.round(((summary.occupied + summary.rented) / Math.max(1, summary.total)) * 100);
  res.json({ flats, summary, blocks: [...new Set(flats.map((f) => f.block))] });
});

router.post('/flats', requireRole('admin'), async (req, res) => {
  const { block, flat_number, floor, type, area, maintenance_amount } = req.body || {};
  if (!block || !flat_number) return res.status(400).json({ error: 'Block and flat number are required' });
  if (await get('SELECT id FROM flats WHERE society_id = ? AND block = ? AND flat_number = ?', [req.user.society_id, block, flat_number])) {
    return res.status(409).json({ error: 'This flat already exists' });
  }
  const id = await insert(
    "INSERT INTO flats (society_id, block, flat_number, floor, type, area, status, maintenance_amount) VALUES (?,?,?,?,?,?, 'vacant', ?)",
    [req.user.society_id, block.toUpperCase(), flat_number, Number(floor) || null, type || '2 BHK', Number(area) || null, Number(maintenance_amount) || 2500]
  );
  await run('UPDATE societies SET total_flats = (SELECT COUNT(*) FROM flats WHERE society_id = ?) WHERE id = ?', [req.user.society_id, req.user.society_id]);
  await audit(req, 'CREATE_FLAT', 'flats', id, `Added flat ${block}-${flat_number}`);
  res.status(201).json({ flat: await get('SELECT * FROM flats WHERE id = ?', [id]), message: 'Flat added' });
});

router.patch('/flats/:id', requireRole('admin'), async (req, res) => {
  const flat = await get('SELECT * FROM flats WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!flat) return res.status(404).json({ error: 'Flat not found' });
  const fields = [];
  const values = [];
  for (const key of ['flat_number', 'type', 'area', 'maintenance_amount', 'status']) {
    if (req.body[key] !== undefined) {
      fields.push(`${key} = ?`);
      values.push(req.body[key]);
    }
  }
  if (req.body.owner_id !== undefined) {
    if (req.body.owner_id) {
      const owner = await get("SELECT * FROM users WHERE id = ? AND society_id = ? AND role IN ('resident','committee')", [req.body.owner_id, req.user.society_id]);
      if (!owner) return res.status(400).json({ error: 'Invalid owner' });
      fields.push('owner_id = ?', 'owner_name = ?', 'status = ?');
      values.push(owner.id, owner.name, 'occupied');
      await run('UPDATE users SET flat_id = ? WHERE id = ?', [flat.id, owner.id]);
    } else {
      fields.push('owner_id = NULL', 'owner_name = NULL');
    }
  }
  if (req.body.tenant_id !== undefined) {
    if (req.body.tenant_id) {
      const tenant = await get("SELECT * FROM users WHERE id = ? AND society_id = ? AND role = 'tenant'", [req.body.tenant_id, req.user.society_id]);
      if (!tenant) return res.status(400).json({ error: 'Invalid tenant account' });
      fields.push('tenant_id = ?', 'tenant_name = ?', 'status = ?');
      values.push(tenant.id, tenant.name, 'rented');
      await run('UPDATE users SET flat_id = ? WHERE id = ?', [flat.id, tenant.id]);
    } else {
      fields.push('tenant_id = NULL', 'tenant_name = NULL');
      if (flat.owner_id) {
        fields.push('status = ?');
        values.push('occupied');
      }
    }
  }
  if (!fields.length) return res.status(400).json({ error: 'Nothing to update' });
  values.push(flat.id);
  await run(`UPDATE flats SET ${fields.join(', ')} WHERE id = ?`, values);
  await audit(req, 'UPDATE_FLAT', 'flats', flat.id, `Updated flat ${flat.block}-${flat.flat_number}`);
  res.json({ flat: await get('SELECT * FROM flats WHERE id = ?', [flat.id]), message: 'Flat updated' });
});

/* ---------------------------------------------------------------- */
/* Analytics & reports                                              */
/* ---------------------------------------------------------------- */
router.get('/analytics', requireRole('admin', 'committee'), async (req, res) => {
  const sid = req.user.society_id;
  const flats = await all('SELECT * FROM flats WHERE society_id = ?', [sid]);
  const occupied = flats.filter((f) => f.status === 'occupied');
  const rented = flats.filter((f) => f.status === 'rented');
  const vacant = flats.filter((f) => f.status === 'vacant');
  const occupancy = {
    total: flats.length,
    occupied: occupied.length,
    rented: rented.length,
    vacant: vacant.length,
    rate: Math.round(((occupied.length + rented.length) / Math.max(1, flats.length)) * 100),
    byBlock: [...new Set(flats.map((f) => f.block))].map((block) => {
      const b = flats.filter((f) => f.block === block);
      return {
        block,
        total: b.length,
        occupied: b.filter((f) => f.status !== 'vacant').length,
        rate: Math.round((b.filter((f) => f.status !== 'vacant').length / Math.max(1, b.length)) * 100),
      };
    }),
  };

  const visitorTrend = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const { start, end } = dayRangeIso(-i);
    visitorTrend.push({
      date: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
      visitors: (await get(
        'SELECT COUNT(*) AS c FROM visitors WHERE society_id = ? AND COALESCE(entry_time, created_at) >= ? AND COALESCE(entry_time, created_at) < ?',
        [sid, start, end]
      ))?.c || 0,
      approved: (await get(
        "SELECT COUNT(*) AS c FROM visitors WHERE society_id = ? AND approval_status IN ('approved','auto_approved') AND COALESCE(entry_time, created_at) >= ? AND COALESCE(entry_time, created_at) < ?",
        [sid, start, end]
      ))?.c || 0,
    });
  }
  const complaintCategories = await all(
    'SELECT category, COUNT(*) AS count FROM complaints WHERE society_id = ? GROUP BY category ORDER BY count DESC',
    [sid]
  );
  const billing = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - i);
    const period = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    billing.push({
      month: d.toLocaleDateString('en-IN', { month: 'short' }),
      collected: (await get("SELECT COALESCE(SUM(total),0) AS s FROM maintenance_bills WHERE society_id = ? AND status='paid' AND substr(paid_at,1,7) = ?", [sid, period]))?.s || 0,
      expenses: (await get('SELECT COALESCE(SUM(amount),0) AS s FROM expenses WHERE society_id = ? AND substr(expense_date,1,7) = ?', [sid, period]))?.s || 0,
      billed: (await get('SELECT COALESCE(SUM(total),0) AS s FROM maintenance_bills WHERE society_id = ? AND period = ?', [sid, period]))?.s || 0,
    });
  }
  const currentPeriod = new Date().toISOString().slice(0, 7);
  const resolvedComplaints = await all('SELECT created_at, resolved_at FROM complaints WHERE society_id = ? AND resolved_at IS NOT NULL', [sid]);
  const avgResolution = resolvedComplaints.length
    ? Math.round(
        (resolvedComplaints.reduce((s, r) => s + Math.max(0, new Date(r.resolved_at) - new Date(r.created_at)) / 3600000, 0) /
          resolvedComplaints.length) *
          10
      ) / 10
    : 0;
  const stats = {
    residents: (await get("SELECT COUNT(*) AS c FROM users WHERE society_id = ? AND role IN ('resident','tenant') AND is_active=1", [sid]))?.c || 0,
    committee: (await get("SELECT COUNT(*) AS c FROM users WHERE society_id = ? AND role='committee' AND is_active=1", [sid]))?.c || 0,
    guards: (await get("SELECT COUNT(*) AS c FROM users WHERE society_id = ? AND role='guard' AND is_active=1", [sid]))?.c || 0,
    vehicles: (await get('SELECT COUNT(*) AS c FROM vehicles WHERE society_id = ?', [sid]))?.c || 0,
    outstanding: (await get("SELECT COALESCE(SUM(total),0) AS s FROM maintenance_bills WHERE society_id = ? AND status != 'paid'", [sid]))?.s || 0,
    collectedMonth: (await get("SELECT COALESCE(SUM(total),0) AS s FROM maintenance_bills WHERE society_id=? AND status='paid' AND substr(paid_at,1,7)=?", [sid, currentPeriod]))?.s || 0,
    openComplaints: (await get("SELECT COUNT(*) AS c FROM complaints WHERE society_id=? AND status NOT IN ('resolved','closed')", [sid]))?.c || 0,
    avgResolution,
    activePolls: (await get("SELECT COUNT(*) AS c FROM polls WHERE society_id=? AND status='active'", [sid]))?.c || 0,
    participation: (await get('SELECT COUNT(*) AS c FROM poll_votes v JOIN polls p ON p.id=v.poll_id WHERE p.society_id=?', [sid]))?.c || 0,
    forumPosts: (await get("SELECT COUNT(*) AS c FROM community_posts WHERE society_id=? AND status='active'", [sid]))?.c || 0,
    events: (await get('SELECT COUNT(*) AS c FROM events WHERE society_id=? AND event_date >= ?', [sid, dateOnlyStr(0)]))?.c || 0,
  };
  const topDefaulters = (
    await all(
      `SELECT f.block, f.flat_number, f.owner_name, COALESCE(SUM(b.total),0) AS dues, COUNT(b.id) AS bills
       FROM maintenance_bills b JOIN flats f ON f.id = b.flat_id
       WHERE b.society_id = ? AND b.status != 'paid'
       GROUP BY f.id, f.block, f.flat_number, f.owner_name ORDER BY dues DESC LIMIT 8`,
      [sid]
    )
  ).map((d) => ({ ...d, flat: `${d.block}-${d.flat_number}` }));
  const recentActivity = await all(
    `SELECT a.*, u.name AS user_name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.society_id = ? ORDER BY a.created_at DESC LIMIT 12`,
    [sid]
  );
  res.json({ occupancy, visitorTrend, complaintCategories, billing, stats, topDefaulters, recentActivity });
});

/* GET /api/admin/audit/verify — tamper-evident audit hash-chain verification */
router.get('/audit/verify', requireRole('admin', 'committee'), async (req, res) => {
  res.json(await verifyAuditChain(req.user.society_id));
});

router.get('/audit', requireRole('admin', 'committee'), async (req, res) => {
  const limit = Math.min(200, Number(req.query.limit) || 80);
  const rows = await all(
    `SELECT a.*, u.name AS user_name, u.role AS user_role FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.society_id = ? ${req.query.action ? 'AND a.action = ?' : ''}
     ORDER BY a.created_at DESC LIMIT ?`,
    req.query.action ? [req.user.society_id, req.query.action, limit] : [req.user.society_id, limit]
  );
  res.json({ logs: rows });
});

router.get('/reports', requireRole('admin', 'committee'), async (req, res) => {
  const type = req.query.type || 'residents';
  const sid = req.user.society_id;
  let rows = [];
  if (type === 'residents') {
    rows = await all(
      `SELECT u.name AS Name, u.role AS Role, u.email AS Email, u.phone AS Phone,
              (f.block || '-' || f.flat_number) AS Flat, f.type AS FlatType, u.occupation AS Occupation,
              CASE u.is_active WHEN 1 THEN 'Active' ELSE 'Inactive' END AS Status
       FROM users u LEFT JOIN flats f ON f.id = u.flat_id
       WHERE u.society_id = ? ORDER BY f.block, f.flat_number`,
      [sid]
    );
  } else if (type === 'flats') {
    rows = await all(
      `SELECT (block || '-' || flat_number) AS Flat, type AS Type, floor AS Floor, area AS Area,
              status AS Status, owner_name AS Owner, tenant_name AS Tenant, maintenance_amount AS Maintenance
       FROM flats WHERE society_id = ? ORDER BY block, floor, flat_number`,
      [sid]
    );
  } else if (type === 'visitors') {
    rows = await all(
      `SELECT v.name AS Visitor, v.phone AS Phone, v.category AS Category, v.purpose AS Purpose,
              (f.block || '-' || f.flat_number) AS Flat, v.approval_status AS Approval, v.status AS Status,
              v.risk_level AS Risk, v.entry_time AS Entry, v.exit_time AS Exit
       FROM visitors v LEFT JOIN flats f ON f.id = v.flat_id
       WHERE v.society_id = ? ORDER BY v.created_at DESC`,
      [sid]
    );
  } else if (type === 'complaints') {
    rows = await all(
      `SELECT c.ticket_no AS Ticket, c.category AS Category, c.title AS Title, c.priority AS Priority,
              c.status AS Status, c.assigned_to AS AssignedTo, (f.block || '-' || f.flat_number) AS Flat,
              c.created_at AS Raised, c.resolved_at AS Resolved, c.rating AS Rating
       FROM complaints c LEFT JOIN flats f ON f.id = c.flat_id
       WHERE c.society_id = ? ORDER BY c.created_at DESC`,
      [sid]
    );
  } else if (type === 'expenses') {
    rows = await all(
      `SELECT category AS Category, title AS Title, amount AS Amount, expense_date AS Date, vendor AS Vendor
       FROM expenses WHERE society_id = ? ORDER BY expense_date DESC`,
      [sid]
    );
  } else {
    return res.status(400).json({ error: 'Unknown report type' });
  }
  csvResponse(res, `${type}-report-${new Date().toISOString().slice(0, 10)}.csv`, rows);
});

/* ---------------------------------------------------------------- */
/* Super admin — societies                                          */
/* ---------------------------------------------------------------- */
router.get('/societies', requireRole('superadmin'), async (req, res) => {
  const societyList = await all('SELECT * FROM societies ORDER BY created_at DESC');
  const since30 = daysAgoIso(30);
  const societies = [];
  for (const s of societyList) {
    const admin = await get("SELECT name,email,phone FROM users WHERE society_id=? AND role='admin' AND is_active=1 LIMIT 1", [s.id]);
    societies.push({
      ...s,
      admin,
      flats: (await get('SELECT COUNT(*) AS c FROM flats WHERE society_id=?', [s.id]))?.c || 0,
      occupied: (await get("SELECT COUNT(*) AS c FROM flats WHERE society_id=? AND status!='vacant'", [s.id]))?.c || 0,
      residents: (await get("SELECT COUNT(*) AS c FROM users WHERE society_id=? AND role IN ('resident','tenant') AND is_active=1", [s.id]))?.c || 0,
      guards: (await get("SELECT COUNT(*) AS c FROM users WHERE society_id=? AND role='guard' AND is_active=1", [s.id]))?.c || 0,
      visitors30: (await get('SELECT COUNT(*) AS c FROM visitors WHERE society_id=? AND created_at>=?', [s.id, since30]))?.c || 0,
      openComplaints: (await get("SELECT COUNT(*) AS c FROM complaints WHERE society_id=? AND status NOT IN ('resolved','closed')", [s.id]))?.c || 0,
      dues: (await get("SELECT COALESCE(SUM(total),0) AS s FROM maintenance_bills WHERE society_id=? AND status!='paid'", [s.id]))?.s || 0,
      collected: (await get("SELECT COALESCE(SUM(total),0) AS s FROM maintenance_bills WHERE society_id=? AND status='paid'", [s.id]))?.s || 0,
      lastActivity: (await get('SELECT MAX(created_at) AS t FROM audit_logs WHERE society_id=?', [s.id]))?.t || null,
    });
  }
  const totals = {
    societies: societies.length,
    flats: societies.reduce((s, x) => s + Number(x.flats || 0), 0),
    residents: societies.reduce((s, x) => s + Number(x.residents || 0), 0),
    visitors30: societies.reduce((s, x) => s + Number(x.visitors30 || 0), 0),
    dues: societies.reduce((s, x) => s + Number(x.dues || 0), 0),
    collected: societies.reduce((s, x) => s + Number(x.collected || 0), 0),
  };
  res.json({ societies, totals });
});

router.post('/societies', requireRole('superadmin'), async (req, res) => {
  const { name, code, address, city, state, pincode, blocks, tagline, admin_name, admin_email, admin_phone, admin_password } = req.body || {};
  if (!name || !code) return res.status(400).json({ error: 'Society name and unique code are required' });
  if (!admin_name || !admin_email) return res.status(400).json({ error: 'Society admin name and email are required' });
  if (await get('SELECT id FROM societies WHERE upper(code) = upper(?)', [code])) return res.status(409).json({ error: 'Society code already exists' });
  if (await get('SELECT id FROM users WHERE lower(email) = lower(?)', [admin_email])) return res.status(409).json({ error: 'Admin email is already registered' });
  const societyId = await insert(
    'INSERT INTO societies (name, code, address, city, state, pincode, total_flats, blocks, tagline) VALUES (?,?,?,?,?,?,0,?,?)',
    [name, code.toUpperCase(), address || '', city || '', state || '', pincode || '', blocks || 'A,B', tagline || '']
  );
  const adminPassword = admin_password || generateTempPassword();
  const adminId = await insert(
    'INSERT INTO users (society_id, name, email, phone, password, role, occupation, is_active) VALUES (?,?,?,?,?,?,?,1)',
    [societyId, admin_name, admin_email.toLowerCase(), admin_phone || null, bcrypt.hashSync(adminPassword, 10), 'admin', 'Society Manager']
  );
  await run(
    `INSERT INTO user_memberships (user_id, society_id, role, flat_id, is_default, is_active)
     VALUES (?,?,'admin',NULL,1,1) ON CONFLICT (user_id, society_id) DO NOTHING`,
    [adminId, societyId]
  );
  await notify([adminId], {
    societyId,
    title: `${name} is live on Smart Society 🎉`,
    message: 'Your society workspace is ready. Start by adding flats, residents and amenities.',
    type: 'system',
    priority: 'high',
    link: '/dashboard',
  });
  sendWelcomeEmail({ to: admin_email.toLowerCase(), name: admin_name, societyName: name, role: 'admin' }).catch(() => {});
  await audit(req, 'CREATE_SOCIETY', 'societies', societyId, `Created ${name} with admin ${admin_name}`);
  res.status(201).json({
    society: await get('SELECT * FROM societies WHERE id = ?', [societyId]),
    admin: await get('SELECT id,name,email,role FROM users WHERE id = ?', [adminId]),
    tempPassword: adminPassword,
    generatedPassword: !admin_password,
    message: 'Society and admin account created',
  });
});

router.patch('/societies/:id', requireRole('superadmin'), async (req, res) => {
  const society = await get('SELECT * FROM societies WHERE id = ?', [req.params.id]);
  if (!society) return res.status(404).json({ error: 'Society not found' });
  const fields = [];
  const values = [];
  for (const key of ['name', 'address', 'city', 'state', 'pincode', 'blocks', 'tagline', 'rules']) {
    if (req.body[key] !== undefined) {
      fields.push(`${key} = ?`);
      values.push(req.body[key]);
    }
  }
  if (!fields.length) return res.status(400).json({ error: 'Nothing to update' });
  values.push(society.id);
  await run(`UPDATE societies SET ${fields.join(', ')} WHERE id = ?`, values);
  await audit(req, 'UPDATE_SOCIETY', 'societies', society.id, `Updated ${society.name}`);
  res.json({ society: await get('SELECT * FROM societies WHERE id = ?', [society.id]), message: 'Society updated' });
});

router.get('/platform-audit', requireRole('superadmin'), async (req, res) => {
  const logs = await all(
    `SELECT a.*, u.name AS user_name, s.name AS society_name FROM audit_logs a
     LEFT JOIN users u ON u.id = a.user_id LEFT JOIN societies s ON s.id = a.society_id
     ORDER BY a.created_at DESC LIMIT 150`
  );
  res.json({ logs });
});

export default router;
