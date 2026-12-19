import { Router } from 'express';
import { all, get, insert, run } from '../db.js';
import { authRequired, requireRole } from '../auth.js';
import { wrapRouter } from '../security/asyncRouter.js';
import { audit, notify, notifyRoles } from '../utils.js';
import { emitSociety } from '../realtime.js';

const router = wrapRouter(Router());
router.use(authRequired);

/* GET /api/emergency/contacts */
router.get('/contacts', async (req, res) => {
  if (!req.user.society_id) return res.json({ contacts: [] });
  const contacts = await all('SELECT * FROM emergency_contacts WHERE society_id = ? ORDER BY id', [req.user.society_id]);
  res.json({ contacts });
});

/* POST /api/emergency/contacts */
router.post('/contacts', requireRole('admin'), async (req, res) => {
  const { name, role, phone, category } = req.body || {};
  if (!name || !phone) return res.status(400).json({ error: 'Name and phone are required' });
  const id = await insert('INSERT INTO emergency_contacts (society_id, name, role, phone, category) VALUES (?,?,?,?,?)', [
    req.user.society_id, name, role || 'Emergency', phone, category || 'society',
  ]);
  await audit(req, 'ADD_EMERGENCY_CONTACT', 'emergency_contacts', id, `${name} — ${phone}`);
  res.status(201).json({ contact: await get('SELECT * FROM emergency_contacts WHERE id = ?', [id]), message: 'Contact added' });
});

/* GET /api/emergency/intercom */
router.get('/intercom', async (req, res) => {
  if (!req.user.society_id) return res.json({ directory: [] });
  const directory = await all(
    `SELECT f.id AS flat_id, f.block, f.flat_number, f.floor,
            COALESCE(t.name, o.name, f.tenant_name, f.owner_name) AS name,
            COALESCE(t.phone, o.phone) AS phone, COALESCE(t.role, o.role) AS role
     FROM flats f
     LEFT JOIN users t ON t.id = f.tenant_id
     LEFT JOIN users o ON o.id = f.owner_id
     WHERE f.society_id = ? AND f.status != 'vacant'
     ORDER BY f.block, f.floor, f.flat_number`,
    [req.user.society_id]
  );
  res.json({ directory: directory.map((d) => ({ ...d, flat: `${d.block}-${d.flat_number}` })) });
});

/* GET /api/emergency/sos */
router.get('/sos', async (req, res) => {
  const params = [req.user.society_id];
  let where = 's.society_id = ?';
  if (['resident', 'tenant'].includes(req.user.role)) {
    where += ' AND s.user_id = ?';
    params.push(req.user.id);
  }
  if (req.query.status && req.query.status !== 'all') {
    where += ' AND s.status = ?';
    params.push(req.query.status);
  }
  const alerts = (
    await all(
      `SELECT s.*, u.name AS user_name, u.role AS user_role, f.block, f.flat_number,
              a.name AS acknowledged_by_name
       FROM sos_alerts s
       LEFT JOIN users u ON u.id = s.user_id
       LEFT JOIN users a ON a.id = s.acknowledged_by
       LEFT JOIN flats f ON f.id = s.flat_id
       WHERE ${where} ORDER BY CASE s.status WHEN 'active' THEN 0 WHEN 'acknowledged' THEN 1 ELSE 2 END, s.created_at DESC LIMIT 100`,
      params
    )
  ).map((s) => ({ ...s, flat: s.block ? `${s.block}-${s.flat_number}` : null }));
  res.json({
    alerts,
    active: alerts.filter((a) => a.status !== 'resolved').length,
  });
});

/* POST /api/emergency/sos */
router.post('/sos', requireRole('resident', 'tenant', 'guard', 'committee'), async (req, res) => {
  const { message, location, type } = req.body || {};
  const flat = req.user.flat_id ? await get('SELECT * FROM flats WHERE id = ?', [req.user.flat_id]) : null;
  const label = flat ? `${flat.block}-${flat.flat_number}` : 'Main Gate';
  const sosMessage = `${type ? `[${type}] ` : ''}${message || 'Emergency assistance required'}`;
  const id = await insert(
    "INSERT INTO sos_alerts (society_id, user_id, flat_id, message, location, status) VALUES (?,?,?,?,?, 'active')",
    [req.user.society_id, req.user.id, req.user.flat_id || null, sosMessage, location || label]
  );
  await notifyRoles(req.user.society_id, ['admin', 'committee', 'guard'], {
    societyId: req.user.society_id,
    title: `🚨 SOS from ${label}`,
    message: sosMessage,
    type: 'sos',
    priority: 'critical',
    link: '/emergency',
  });
  const alert = await get(
    `SELECT s.*, u.name AS user_name, f.block, f.flat_number FROM sos_alerts s
     LEFT JOIN users u ON u.id = s.user_id LEFT JOIN flats f ON f.id = s.flat_id WHERE s.id = ?`,
    [id]
  );
  emitSociety(req.user.society_id, 'sos:new', { ...alert, flat: label });
  await audit(req, 'RAISE_SOS', 'sos_alerts', id, `${label}: ${sosMessage}`);
  res.status(201).json({ alert: { ...alert, flat: label }, message: 'SOS sent. Security and management have been alerted.' });
});

/* PATCH /api/emergency/sos/:id */
router.patch('/sos/:id', requireRole('guard', 'admin', 'committee'), async (req, res) => {
  const alert = await get('SELECT * FROM sos_alerts WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!alert) return res.status(404).json({ error: 'SOS alert not found' });
  const status = req.body?.status;
  if (!['acknowledged', 'resolved', 'active'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
  await run('UPDATE sos_alerts SET status = ?, acknowledged_by = ?, resolved_at = ? WHERE id = ?', [
    status, status === 'active' ? null : req.user.id, status === 'resolved' ? new Date().toISOString() : null, alert.id,
  ]);
  await get('SELECT name FROM users WHERE id = ?', [alert.user_id]);
  await notify([alert.user_id], {
    societyId: alert.society_id,
    title: status === 'resolved' ? 'SOS resolved ✅' : 'SOS acknowledged',
    message: `${req.user.name} ${status === 'resolved' ? 'resolved' : 'acknowledged'} your emergency at ${alert.location}.`,
    type: 'sos',
    priority: status === 'resolved' ? 'normal' : 'high',
    link: '/emergency',
  });
  await audit(req, 'UPDATE_SOS', 'sos_alerts', alert.id, `${status} by ${req.user.name}`);
  emitSociety(alert.society_id, 'sos:update', { id: alert.id, status, by: req.user.name });
  res.json({ message: `SOS ${status}`, alert: await get('SELECT * FROM sos_alerts WHERE id = ?', [alert.id]) });
});

/* GET /api/emergency/patrol */
router.get('/patrol', requireRole('guard', 'admin', 'committee'), async (req, res) => {
  const logs = await all(
    `SELECT p.*, u.name AS guard_name FROM patrol_logs p JOIN users u ON u.id = p.guard_id
     WHERE p.society_id = ? ORDER BY p.created_at DESC LIMIT 80`,
    [req.user.society_id]
  );
  res.json({ logs });
});

/* POST /api/emergency/patrol */
router.post('/patrol', requireRole('guard'), async (req, res) => {
  const { checkpoint, status = 'ok', notes } = req.body || {};
  if (!checkpoint) return res.status(400).json({ error: 'Checkpoint is required' });
  const id = await insert('INSERT INTO patrol_logs (society_id, guard_id, checkpoint, status, notes) VALUES (?,?,?,?,?)', [
    req.user.society_id, req.user.id, checkpoint, status, notes || null,
  ]);
  await audit(req, 'PATROL_LOG', 'patrol_logs', id, `${checkpoint}: ${status}`);
  if (status === 'issue') {
    await notifyRoles(req.user.society_id, ['admin', 'committee'], {
      societyId: req.user.society_id,
      title: 'Patrol issue reported',
      message: `${req.user.name} reported an issue at ${checkpoint}: ${notes || 'Needs attention'}`,
      type: 'security',
      priority: 'high',
      link: '/security',
    });
  }
  res.status(201).json({ log: await get('SELECT * FROM patrol_logs WHERE id = ?', [id]), message: 'Patrol checkpoint logged' });
});

export default router;
