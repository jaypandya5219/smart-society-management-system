import { Router } from 'express';
import QRCode from 'qrcode';
import { all, dayRangeIso, daysAgoIso, get, insert, nowIso, run } from '../db.js';
import { authRequired, requireRole } from '../auth.js';
import { wrapRouter } from '../security/asyncRouter.js';
import { assessRisk, frequencyAnalytics } from '../ai.js';
import { audit, notify, notifyRoles, residentIdsForFlat } from '../utils.js';
import { emitSociety } from '../realtime.js';
import { persistMediaIfDataUrl } from '../services/storage.js';

const router = wrapRouter(Router());
router.use(authRequired);

async function visitorDetail(id) {
  return get(
    `SELECT v.*, f.block, f.flat_number, f.type AS flat_type,
            u.name AS created_by_name, a.name AS approved_by_name,
            s.name AS society_name
     FROM visitors v
     LEFT JOIN flats f ON f.id = v.flat_id
     LEFT JOIN users u ON u.id = v.created_by
     LEFT JOIN users a ON a.id = v.approved_by
     LEFT JOIN societies s ON s.id = v.society_id
     WHERE v.id = ?`,
    [id]
  );
}

function decorate(visitor) {
  if (!visitor) return visitor;
  const { risk_reasons, ...rest } = visitor;
  let reasons = [];
  try {
    reasons = JSON.parse(risk_reasons || '[]');
  } catch {
    reasons = [];
  }
  return {
    ...rest,
    risk_reasons: reasons,
    flat: visitor.block ? `${visitor.block}-${visitor.flat_number}` : null,
  };
}

function canView(user, visitor) {
  if (!visitor || !user.society_id || visitor.society_id !== user.society_id) return false;
  if (['admin', 'committee', 'guard'].includes(user.role)) return true;
  return visitor.flat_id === user.flat_id;
}

/* GET /api/visitors */
router.get('/', async (req, res) => {
  const role = req.user.role;
  if (!req.user.society_id) return res.json({ visitors: [], pending: 0, counts: {} });
  const params = [req.user.society_id];
  const where = ['v.society_id = ?'];

  if (['resident', 'tenant'].includes(role)) {
    if (!req.user.flat_id) return res.json({ visitors: [], pending: 0, counts: {} });
    where.push('v.flat_id = ?');
    params.push(req.user.flat_id);
  }
  if (req.query.status) {
    where.push('v.status = ?');
    params.push(req.query.status);
  }
  if (req.query.approval_status) {
    where.push('v.approval_status = ?');
    params.push(req.query.approval_status);
  }
  if (req.query.category) {
    where.push('v.category = ?');
    params.push(req.query.category);
  }
  if (req.query.risk_level) {
    where.push('v.risk_level = ?');
    params.push(req.query.risk_level);
  }
  if (req.query.date) {
    where.push('substr(v.created_at, 1, 10) = ?');
    params.push(String(req.query.date).slice(0, 10));
  }
  if (req.query.q) {
    where.push('(LOWER(v.name) LIKE LOWER(?) OR LOWER(v.phone) LIKE LOWER(?) OR LOWER(v.company) LIKE LOWER(?) OR LOWER(v.pass_code) LIKE LOWER(?))');
    const term = `%${req.query.q}%`;
    params.push(term, term, term, term);
  }
  const limit = Math.min(300, Number(req.query.limit) || 100);
  const rows = await all(
    `SELECT v.*, f.block, f.flat_number, u.name AS created_by_name, a.name AS approved_by_name
     FROM visitors v
     LEFT JOIN flats f ON f.id = v.flat_id
     LEFT JOIN users u ON u.id = v.created_by
     LEFT JOIN users a ON a.id = v.approved_by
     WHERE ${where.join(' AND ')}
     ORDER BY CASE WHEN v.approval_status = 'pending' AND v.status = 'expected' THEN 0 ELSE 1 END,
              v.created_at DESC
     LIMIT ?`,
    [...params, limit]
  );

  const flatFilter = ['resident', 'tenant'].includes(role) ? 'AND flat_id = ?' : '';
  const flatParams = ['resident', 'tenant'].includes(role)
    ? [req.user.society_id, req.user.flat_id]
    : [req.user.society_id];

  const pending = (await get(
    `SELECT COUNT(*) AS c FROM visitors WHERE society_id = ? AND approval_status = 'pending' AND status = 'expected' ${flatFilter}`,
    flatParams
  ))?.c || 0;
  const todayRange = dayRangeIso(0);
  const counts = {
    inside: (await get(`SELECT COUNT(*) AS c FROM visitors WHERE society_id = ? AND status = 'inside' ${flatFilter}`, flatParams))?.c || 0,
    today: (await get(
      `SELECT COUNT(*) AS c FROM visitors WHERE society_id = ? AND COALESCE(entry_time, created_at) >= ? AND COALESCE(entry_time, created_at) < ? ${flatFilter}`,
      [req.user.society_id, todayRange.start, todayRange.end, ...(['resident', 'tenant'].includes(role) ? [req.user.flat_id] : [])]
    ))?.c || 0,
    pending,
  };
  res.json({ visitors: rows.map(decorate), pending, counts });
});

/* GET /api/visitors/analytics */
router.get('/analytics', requireRole('admin', 'committee', 'guard'), async (req, res) => {
  const sid = req.user.society_id;
  const trend = [];
  for (let i = 6; i >= 0; i--) {
    const { start, end } = dayRangeIso(-i);
    const row = await get(
      'SELECT COUNT(*) AS count FROM visitors WHERE society_id = ? AND COALESCE(entry_time, created_at) >= ? AND COALESCE(entry_time, created_at) < ?',
      [sid, start, end]
    );
    const d = new Date();
    d.setDate(d.getDate() - i);
    trend.push({ date: d.toLocaleDateString('en-IN', { weekday: 'short' }), full: d.toISOString().slice(0, 10), visitors: row?.count || 0 });
  }
  const since30 = daysAgoIso(30);
  const since7 = daysAgoIso(7);
  const todayRange = dayRangeIso(0);

  const byCategory = await all(
    `SELECT category, COUNT(*) AS count FROM visitors WHERE society_id = ?
     AND created_at >= ? GROUP BY category ORDER BY count DESC`,
    [sid, since30]
  );
  const recentRows = await all(
    'SELECT entry_time, created_at, exit_time FROM visitors WHERE society_id = ? AND created_at >= ?',
    [sid, since30]
  );
  const hourBuckets = new Map();
  for (const r of recentRows) {
    const h = new Date(r.entry_time || r.created_at).getHours();
    hourBuckets.set(h, (hourBuckets.get(h) || 0) + 1);
  }
  const byHour = [...hourBuckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([hour, count]) => ({ hour, count }));

  const exitedRows = await all(
    'SELECT entry_time, exit_time FROM visitors WHERE society_id = ? AND exit_time IS NOT NULL AND entry_time IS NOT NULL',
    [sid]
  );
  const avgDuration = exitedRows.length
    ? Math.round(
        exitedRows.reduce((s, r) => s + Math.max(0, new Date(r.exit_time) - new Date(r.entry_time)) / 60000, 0) /
          exitedRows.length
      )
    : 0;

  const highRisk = (
    await all(
      `SELECT v.*, f.block, f.flat_number FROM visitors v LEFT JOIN flats f ON f.id = v.flat_id
       WHERE v.society_id = ? AND v.risk_level = 'high' ORDER BY v.created_at DESC LIMIT 8`,
      [sid]
    )
  ).map(decorate);
  const counts = {
    total30: (await get('SELECT COUNT(*) AS c FROM visitors WHERE society_id = ? AND created_at >= ?', [sid, since30]))?.c || 0,
    inside: (await get("SELECT COUNT(*) AS c FROM visitors WHERE society_id = ? AND status = 'inside'", [sid]))?.c || 0,
    pending: (await get("SELECT COUNT(*) AS c FROM visitors WHERE society_id = ? AND approval_status = 'pending' AND status = 'expected'", [sid]))?.c || 0,
    denied30: (await get("SELECT COUNT(*) AS c FROM visitors WHERE society_id = ? AND status = 'denied' AND created_at >= ?", [sid, since30]))?.c || 0,
    today: (await get('SELECT COUNT(*) AS c FROM visitors WHERE society_id = ? AND COALESCE(entry_time, created_at) >= ? AND COALESCE(entry_time, created_at) < ?', [sid, todayRange.start, todayRange.end]))?.c || 0,
    deliveriesToday: (await get("SELECT COUNT(*) AS c FROM visitors WHERE society_id = ? AND category = 'delivery' AND COALESCE(entry_time, created_at) >= ? AND COALESCE(entry_time, created_at) < ?", [sid, todayRange.start, todayRange.end]))?.c || 0,
    highRisk: (await get("SELECT COUNT(*) AS c FROM visitors WHERE society_id = ? AND risk_level = 'high' AND created_at >= ?", [sid, since7]))?.c || 0,
    avgDuration,
  };
  res.json({ counts, trend, byCategory, byHour, highRisk, frequent: await frequencyAnalytics(sid) });
});

/* GET /api/visitors/passes */
router.get('/passes', async (req, res) => {
  if (!req.user.flat_id) return res.json({ passes: [] });
  const passes = (
    await all(
      `SELECT v.*, f.block, f.flat_number FROM visitors v LEFT JOIN flats f ON f.id = v.flat_id
       WHERE v.flat_id = ? AND v.is_pre_approved = 1 AND v.status IN ('expected','inside')
         AND (v.scheduled_to IS NULL OR v.scheduled_to >= ?)
       ORDER BY v.scheduled_from ASC`,
      [req.user.flat_id, nowIso()]
    )
  ).map(decorate);
  res.json({ passes });
});

/* GET /api/visitors/blacklist */
router.get('/blacklist', requireRole('admin', 'committee', 'guard'), async (req, res) => {
  const rows = await all(
    `SELECT b.*, u.name AS added_by_name FROM blacklist b LEFT JOIN users u ON u.id = b.added_by
     WHERE b.society_id = ? ORDER BY b.created_at DESC`,
    [req.user.society_id]
  );
  res.json({ blacklist: rows });
});

/* POST /api/visitors/blacklist */
router.post('/blacklist', requireRole('admin', 'committee'), async (req, res) => {
  const { name, phone, reason } = req.body || {};
  if (!name) return res.status(400).json({ error: 'Visitor name is required' });
  const id = await insert('INSERT INTO blacklist (society_id, name, phone, reason, added_by) VALUES (?,?,?,?,?)', [
    req.user.society_id, name, phone || null, reason || null, req.user.id,
  ]);
  await audit(req, 'BLACKLIST_VISITOR', 'blacklist', id, `Blacklisted ${name}`);
  await notifyRoles(req.user.society_id, ['guard', 'admin'], {
    societyId: req.user.society_id,
    title: 'Visitor blacklisted',
    message: `${name} has been added to the visitor blacklist.`,
    type: 'security',
    priority: 'high',
    link: '/security',
  });
  res.status(201).json({ entry: await get('SELECT * FROM blacklist WHERE id = ?', [id]) });
});

router.delete('/blacklist/:id', requireRole('admin'), async (req, res) => {
  const entry = await get('SELECT * FROM blacklist WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!entry) return res.status(404).json({ error: 'Entry not found' });
  await run('DELETE FROM blacklist WHERE id = ?', [entry.id]);
  await audit(req, 'REMOVE_BLACKLIST', 'blacklist', entry.id, `Removed ${entry.name} from blacklist`);
  res.json({ message: 'Removed from blacklist' });
});

/* POST /api/visitors/verify — guard verifies a pass code */
router.post('/verify', requireRole('guard', 'admin', 'committee'), async (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  if (!code) return res.status(400).json({ error: 'Enter a pass code' });
  let visitor = await get(
    `SELECT v.*, f.block, f.flat_number FROM visitors v LEFT JOIN flats f ON f.id = v.flat_id
     WHERE v.society_id = ? AND upper(v.pass_code) = ? ORDER BY v.id DESC LIMIT 1`,
    [req.user.society_id, code]
  );
  if (!visitor) {
    try {
      const parsed = JSON.parse(req.body.code);
      if (parsed.pass_code) {
        visitor = await get(
          `SELECT v.*, f.block, f.flat_number FROM visitors v LEFT JOIN flats f ON f.id = v.flat_id
           WHERE v.society_id = ? AND upper(v.pass_code) = ? ORDER BY v.id DESC LIMIT 1`,
          [req.user.society_id, String(parsed.pass_code).toUpperCase()]
        );
      }
    } catch {
      /* plain code, nothing to parse */
    }
  }
  if (!visitor) return res.status(404).json({ error: 'Invalid pass — no visitor found for this code' });

  const expired = visitor.scheduled_to && new Date(visitor.scheduled_to) < new Date() && visitor.status === 'expected';
  if (expired && visitor.approval_status !== 'rejected') {
    await run("UPDATE visitors SET approval_status='expired' WHERE id = ?", [visitor.id]);
  }
  const valid = ['approved', 'auto_approved'].includes(visitor.approval_status) && ['expected', 'inside'].includes(visitor.status);
  res.json({
    valid,
    expired,
    alreadyInside: visitor.status === 'inside',
    message: valid
      ? visitor.status === 'inside'
        ? 'Visitor is already inside the society.'
        : `Pass verified for ${visitor.name}. Ready to check in.`
      : visitor.approval_status === 'pending'
        ? 'This pass is still awaiting resident approval.'
        : 'This pass is not valid for entry.',
    visitor: decorate(visitor),
  });
});

/* POST /api/visitors/preapprove */
router.post('/preapprove', requireRole('resident', 'tenant', 'admin', 'committee'), async (req, res) => {
  const { name, phone, purpose, category = 'guest', scheduled_from, scheduled_to, vehicle_number, notes } = req.body || {};
  if (!name || !scheduled_from || !scheduled_to) {
    return res.status(400).json({ error: 'Visitor name, valid from and valid until are required' });
  }
  let flatId = req.user.flat_id;
  if (['admin', 'committee'].includes(req.user.role) && req.body.flat_id) flatId = Number(req.body.flat_id);
  if (!flatId) return res.status(400).json({ error: 'A flat is required' });
  const flat = await get('SELECT * FROM flats WHERE id = ? AND society_id = ?', [flatId, req.user.society_id]);
  if (!flat) return res.status(400).json({ error: 'Invalid flat' });
  if (new Date(scheduled_to) <= new Date(scheduled_from)) {
    return res.status(400).json({ error: 'Valid until must be after valid from' });
  }

  const risk = await assessRisk({ societyId: req.user.society_id, phone, name, category, flatId, at: scheduled_from });
  if (risk.blacklisted) {
    return res.status(403).json({ error: 'This visitor is blacklisted and cannot be pre-approved.', risk });
  }
  const society = await get('SELECT code FROM societies WHERE id = ?', [req.user.society_id]);
  const prefix = (society?.code || 'SS').split('-')[0];
  const passCode = `${prefix}-${String(Math.floor(100000 + Math.random() * 900000))}`;
  const id = await insert(
    `INSERT INTO visitors
     (society_id, flat_id, name, phone, purpose, category, vehicle_number, scheduled_from, scheduled_to,
      approval_status, status, pass_code, is_pre_approved, risk_score, risk_level, risk_reasons, approved_by, notes, created_by)
     VALUES (?,?,?,?,?,?,?,?,?, 'auto_approved', 'expected', ?, 1, ?, ?, ?, ?, ?, ?)`,
    [
      req.user.society_id, flatId, name, phone || null, purpose || 'Pre-approved visit', category, vehicle_number || null,
      scheduled_from, scheduled_to, passCode, risk.score, risk.level, JSON.stringify(risk.reasons), req.user.id, notes || null, req.user.id,
    ]
  );

  const when = new Date(scheduled_from).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  await notifyRoles(req.user.society_id, ['guard', 'admin'], {
    societyId: req.user.society_id,
    title: 'New pre-approved visitor pass',
    message: `${name} is pre-approved by ${req.user.name} for ${flat.block}-${flat.flat_number} at ${when}. Pass ${passCode}.`,
    type: 'visitor',
    priority: risk.level === 'high' ? 'high' : 'normal',
    link: '/gate',
  });
  await audit(req, 'PRE_APPROVE_VISITOR', 'visitors', id, `Pass ${passCode} for ${name}, flat ${flat.block}-${flat.flat_number}`);
  const visitor = decorate(await visitorDetail(id));
  emitSociety(req.user.society_id, 'visitor:update', visitor);
  res.status(201).json({ visitor, pass: { code: passCode }, risk });
});

/* POST /api/visitors — walk-in entry created by guard */
router.post('/', requireRole('guard', 'admin'), async (req, res) => {
  const { flat_id, name, phone, purpose, category = 'guest', company, vehicle_number, notes, photo, image_hash } = req.body || {};
  if (!flat_id || !name) return res.status(400).json({ error: 'Flat and visitor name are required' });
  const flat = await get('SELECT * FROM flats WHERE id = ? AND society_id = ?', [flat_id, req.user.society_id]);
  if (!flat) return res.status(400).json({ error: 'Invalid flat' });

  const risk = await assessRisk({ societyId: req.user.society_id, phone, name, category, flatId: flat_id });
  if (risk.blacklisted) {
    await audit(req, 'DENY_VISITOR', 'visitors', null, `Blacklisted visitor attempted entry: ${name}`);
    return res.status(403).json({ error: 'BLACKLISTED: Deny entry and alert the society admin.', risk });
  }
  const now = new Date();
  const passCode = `GATE-${String(Math.floor(100000 + Math.random() * 900000))}`;
  const storedPhoto = photo
    ? await persistMediaIfDataUrl(photo, { societyId: req.user.society_id, uploadedBy: req.user.id })
    : null;
  const id = await insert(
    `INSERT INTO visitors
     (society_id, flat_id, name, phone, purpose, category, company, vehicle_number, scheduled_from, scheduled_to,
      approval_status, status, pass_code, risk_score, risk_level, risk_reasons, notes, photo, image_hash, created_by, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?, 'pending', 'expected', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      req.user.society_id, flat_id, name, phone || null, purpose || 'Guest visit', category, company || null,
      vehicle_number || null, now.toISOString(), new Date(now.getTime() + 3 * 3600000).toISOString(),
      passCode, risk.score, risk.level, JSON.stringify(risk.reasons), notes || null, storedPhoto,
      image_hash || null, req.user.id, now.toISOString(),
    ]
  );

  const residentIds = await residentIdsForFlat(flat_id);
  await notify(residentIds, {
    societyId: req.user.society_id,
    title: `Visitor at gate: ${name}`,
    message: `${purpose || 'Guest visit'} · ${flat.block}-${flat.flat_number} · AI risk ${risk.level.toUpperCase()} (${risk.score}%)`,
    type: 'visitor',
    priority: risk.level === 'high' ? 'critical' : 'high',
    link: '/visitors',
  });
  await notifyRoles(req.user.society_id, ['admin'], {
    societyId: req.user.society_id,
    title: risk.level === 'high' ? 'High-risk visitor at gate' : 'New walk-in visitor',
    message: `${name} is waiting for approval at ${flat.block}-${flat.flat_number}. Risk ${risk.score}%.`,
    type: 'security',
    priority: risk.level === 'high' ? 'high' : 'low',
    link: '/security',
  });
  await audit(req, 'CREATE_VISITOR', 'visitors', id, `Walk-in visitor ${name} for ${flat.block}-${flat.flat_number} (risk ${risk.score})`);

  const visitor = decorate(await visitorDetail(id));
  emitSociety(req.user.society_id, 'visitor:new', visitor);
  res.status(201).json({ visitor, risk });
});

/* GET /api/visitors/:id */
router.get('/:id', async (req, res) => {
  const visitor = await visitorDetail(Number(req.params.id));
  if (!visitor || !canView(req.user, visitor)) return res.status(404).json({ error: 'Visitor not found' });
  res.json({ visitor: decorate(visitor) });
});

/* GET /api/visitors/:id/qr */
router.get('/:id/qr', async (req, res, next) => {
  try {
    const visitor = await visitorDetail(Number(req.params.id));
    if (!visitor || !canView(req.user, visitor)) return res.status(404).json({ error: 'Visitor not found' });
    if (!visitor.pass_code) return res.status(400).json({ error: 'No pass exists for this visitor' });
    const payload = JSON.stringify({ pass_code: visitor.pass_code, visitor: visitor.name, flat: visitor.block ? `${visitor.block}-${visitor.flat_number}` : null });
    const dataUrl = await QRCode.toDataURL(payload, {
      width: 420,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
      errorCorrectionLevel: 'H',
    });
    res.json({ qr: dataUrl, pass_code: visitor.pass_code });
  } catch (err) {
    return next(err);
  }
});

/* PATCH /api/visitors/:id */
router.patch('/:id', requireRole('guard', 'admin', 'committee'), async (req, res) => {
  const visitor = await visitorDetail(Number(req.params.id));
  if (!visitor || visitor.society_id !== req.user.society_id) return res.status(404).json({ error: 'Visitor not found' });
  const { notes } = req.body || {};
  if (notes !== undefined) await run('UPDATE visitors SET notes = ? WHERE id = ?', [notes, visitor.id]);
  res.json({ visitor: decorate(await visitorDetail(visitor.id)) });
});

/* POST /api/visitors/:id/approve */
router.post('/:id/approve', requireRole('resident', 'tenant', 'admin', 'committee'), async (req, res) => {
  const visitor = await visitorDetail(Number(req.params.id));
  if (!visitor || visitor.society_id !== req.user.society_id) return res.status(404).json({ error: 'Visitor not found' });
  if (['resident', 'tenant'].includes(req.user.role) && visitor.flat_id !== req.user.flat_id) {
    return res.status(403).json({ error: 'This visitor is not for your flat' });
  }
  if (visitor.status !== 'expected' || !['pending'].includes(visitor.approval_status)) {
    return res.status(400).json({ error: 'This visitor is not awaiting approval' });
  }
  await run("UPDATE visitors SET approval_status='approved', approved_by=? WHERE id=?", [req.user.id, visitor.id]);
  const flatLabel = visitor.block ? `${visitor.block}-${visitor.flat_number}` : '';
  await notifyRoles(visitor.society_id, ['guard'], {
    societyId: visitor.society_id,
    title: `Entry approved: ${visitor.name}`,
    message: `${req.user.name} approved entry for ${flatLabel}. Pass ${visitor.pass_code}.`,
    type: 'visitor',
    priority: 'high',
    link: '/gate',
  });
  await notifyRoles(visitor.society_id, ['admin'], {
    societyId: visitor.society_id,
    title: 'Visitor approved',
    message: `${visitor.name} was approved for ${flatLabel}.`,
    type: 'visitor',
    priority: 'low',
    link: '/visitors',
  });
  await audit(req, 'APPROVE_VISITOR', 'visitors', visitor.id, `Approved ${visitor.name} for ${flatLabel}`);
  const updated = decorate(await visitorDetail(visitor.id));
  emitSociety(visitor.society_id, 'visitor:approved', updated);
  res.json({ visitor: updated, message: 'Visitor approved. Security has been notified.' });
});

/* POST /api/visitors/:id/reject */
router.post('/:id/reject', requireRole('resident', 'tenant', 'admin', 'committee'), async (req, res) => {
  const visitor = await visitorDetail(Number(req.params.id));
  if (!visitor || visitor.society_id !== req.user.society_id) return res.status(404).json({ error: 'Visitor not found' });
  if (['resident', 'tenant'].includes(req.user.role) && visitor.flat_id !== req.user.flat_id) {
    return res.status(403).json({ error: 'This visitor is not for your flat' });
  }
  if (!['pending', 'approved', 'auto_approved'].includes(visitor.approval_status)) {
    return res.status(400).json({ error: 'Visitor cannot be rejected at this stage' });
  }
  const reason = req.body?.reason || 'Resident declined entry';
  await run("UPDATE visitors SET approval_status='rejected', status='denied', rejection_reason=?, approved_by=? WHERE id=?", [
    reason, req.user.id, visitor.id,
  ]);
  await notifyRoles(visitor.society_id, ['guard'], {
    societyId: visitor.society_id,
    title: `Entry rejected: ${visitor.name}`,
    message: `Reason: ${reason}. Do not allow entry.`,
    type: 'security',
    priority: 'high',
    link: '/gate',
  });
  await audit(req, 'REJECT_VISITOR', 'visitors', visitor.id, `Rejected ${visitor.name}: ${reason}`);
  const updated = decorate(await visitorDetail(visitor.id));
  emitSociety(visitor.society_id, 'visitor:rejected', updated);
  res.json({ visitor: updated, message: 'Visitor rejected. Security has been informed.' });
});

/* POST /api/visitors/:id/checkin */
router.post('/:id/checkin', requireRole('guard', 'admin'), async (req, res) => {
  const visitor = await visitorDetail(Number(req.params.id));
  if (!visitor || visitor.society_id !== req.user.society_id) return res.status(404).json({ error: 'Visitor not found' });
  if (visitor.status === 'inside') return res.status(400).json({ error: 'Visitor is already checked in' });
  if (visitor.status !== 'expected') return res.status(400).json({ error: 'Visitor cannot be checked in' });
  if (!['approved', 'auto_approved'].includes(visitor.approval_status)) {
    return res.status(403).json({ error: 'Entry is not approved yet' });
  }
  const now = new Date().toISOString();
  await run("UPDATE visitors SET status='inside', entry_time=?, approved_by=COALESCE(approved_by, ?) WHERE id=?", [now, req.user.id, visitor.id]);
  const flatLabel = visitor.block ? `${visitor.block}-${visitor.flat_number}` : '';
  await notify(await residentIdsForFlat(visitor.flat_id), {
    societyId: visitor.society_id,
    title: `${visitor.name} has entered the society`,
    message: `${visitor.category} entry at the main gate for ${flatLabel}.`,
    type: 'visitor',
    priority: 'normal',
    link: '/visitors',
  });
  await notifyRoles(visitor.society_id, ['admin'], {
    societyId: visitor.society_id,
    title: 'Visitor checked in',
    message: `${visitor.name} entered ${flatLabel}.`,
    type: 'visitor',
    priority: 'low',
    link: '/visitors',
  });
  await audit(req, 'CHECK_IN_VISITOR', 'visitors', visitor.id, `${visitor.name} checked in at main gate`);
  const updated = decorate(await visitorDetail(visitor.id));
  emitSociety(visitor.society_id, 'visitor:checkin', updated);
  res.json({ visitor: updated, message: `${visitor.name} checked in successfully.` });
});

/* POST /api/visitors/:id/checkout */
router.post('/:id/checkout', requireRole('guard', 'admin'), async (req, res) => {
  const visitor = await visitorDetail(Number(req.params.id));
  if (!visitor || visitor.society_id !== req.user.society_id) return res.status(404).json({ error: 'Visitor not found' });
  if (visitor.status !== 'inside') return res.status(400).json({ error: 'Visitor is not inside the society' });
  const now = new Date().toISOString();
  await run("UPDATE visitors SET status='exited', exit_time=? WHERE id=?", [now, visitor.id]);
  const flatLabel = visitor.block ? `${visitor.block}-${visitor.flat_number}` : '';
  await notify(await residentIdsForFlat(visitor.flat_id), {
    societyId: visitor.society_id,
    title: `${visitor.name} has exited`,
    message: `Visitor left the society. Entry for ${flatLabel} is now closed.`,
    type: 'visitor',
    priority: 'low',
    link: '/visitors',
  });
  await audit(req, 'CHECK_OUT_VISITOR', 'visitors', visitor.id, `${visitor.name} checked out`);
  const updated = decorate(await visitorDetail(visitor.id));
  emitSociety(visitor.society_id, 'visitor:checkout', updated);
  res.json({ visitor: updated, message: `${visitor.name} checked out successfully.` });
});

export default router;
