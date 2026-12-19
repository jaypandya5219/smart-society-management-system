import { Router } from 'express';
import { all, get, insert, run } from '../db.js';
import { authRequired, requireRole } from '../auth.js';
import { wrapRouter } from '../security/asyncRouter.js';
import { audit, notify, notifyRoles, smartPriority } from '../utils.js';
import { persistMediaIfDataUrl } from '../services/storage.js';

const router = wrapRouter(Router());
router.use(authRequired);

const SLA = { urgent: 6, high: 24, medium: 48, low: 72 };
const staffList = [
  'Ramesh (Plumber)', 'Suresh (Electrician)', 'Housekeeping Team', 'Otis Lift Service',
  'Security Supervisor', 'Pool Maintenance Co.', 'FixIt Pro', 'GreenScape',
];

function decorate(c) {
  return { ...c, flat: c.block ? `${c.block}-${c.flat_number}` : null };
}

async function complaintQuery(where, params) {
  return all(
    `SELECT c.*, f.block, f.flat_number, u.name AS resident_name, u.phone AS resident_phone,
            s.name AS society_name
     FROM complaints c
     LEFT JOIN flats f ON f.id = c.flat_id
     LEFT JOIN users u ON u.id = c.user_id
     LEFT JOIN societies s ON s.id = c.society_id
     ${where ? `WHERE ${where}` : ''}
     ORDER BY CASE c.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
              CASE c.status WHEN 'open' THEN 0 WHEN 'escalated' THEN 1 WHEN 'assigned' THEN 2 WHEN 'in_progress' THEN 3 ELSE 4 END,
              c.created_at DESC`,
    params
  );
}

/* GET /api/complaints */
router.get('/', async (req, res) => {
  const role = req.user.role;
  if (role === 'guard' || role === 'superadmin') {
    return res.status(403).json({ error: 'Complaints are not available for this role' });
  }
  const params = [];
  let where = '';

  if (['resident', 'tenant'].includes(role)) {
    where = 'c.flat_id = ?';
    params.push(req.user.flat_id);
  } else {
    where = 'c.society_id = ?';
    params.push(req.user.society_id);
    // Auto-escalate overdue tickets when management views the list.
    await run(
      `UPDATE complaints SET status='escalated'
       WHERE society_id = ? AND status IN ('open','assigned','in_progress') AND due_at < ?`,
      [req.user.society_id, new Date().toISOString()]
    );
  }
  if (req.query.status && req.query.status !== 'all') {
    where += ' AND c.status = ?';
    params.push(req.query.status);
  }
  if (req.query.priority) {
    where += ' AND c.priority = ?';
    params.push(req.query.priority);
  }
  if (req.query.category) {
    where += ' AND c.category = ?';
    params.push(req.query.category);
  }
  if (req.query.q) {
    where += ' AND (LOWER(c.title) LIKE LOWER(?) OR LOWER(c.description) LIKE LOWER(?) OR LOWER(c.ticket_no) LIKE LOWER(?) OR LOWER(u.name) LIKE LOWER(?))';
    const term = `%${req.query.q}%`;
    params.push(term, term, term, term);
  }

  const complaints = (await complaintQuery(where, params)).map(decorate);
  const summaryBase = ['resident', 'tenant'].includes(role)
    ? (await complaintQuery('c.flat_id = ?', [req.user.flat_id])).map(decorate)
    : (await complaintQuery('c.society_id = ?', [req.user.society_id])).map(decorate);
  const now = new Date();
  const summary = {
    total: summaryBase.length,
    open: summaryBase.filter((c) => ['open', 'assigned', 'in_progress'].includes(c.status)).length,
    escalated: summaryBase.filter((c) => c.status === 'escalated').length,
    resolved: summaryBase.filter((c) => ['resolved', 'closed'].includes(c.status)).length,
    sla_breached: summaryBase.filter((c) => !['resolved', 'closed'].includes(c.status) && c.due_at && new Date(c.due_at) < now).length,
    avg_rating: summaryBase.filter((c) => c.rating).length
      ? Math.round((summaryBase.reduce((s, c) => s + (c.rating || 0), 0) / summaryBase.filter((c) => c.rating).length) * 10) / 10
      : 0,
  };
  res.json({ complaints, summary, staff: staffList });
});

/* GET /api/complaints/analytics */
router.get('/analytics', requireRole('admin', 'committee'), async (req, res) => {
  const sid = req.user.society_id;
  const byCategory = await all(
    'SELECT category, COUNT(*) AS count FROM complaints WHERE society_id = ? GROUP BY category ORDER BY count DESC',
    [sid]
  );
  const byStatus = await all('SELECT status, COUNT(*) AS count FROM complaints WHERE society_id = ? GROUP BY status', [sid]);
  const byPriority = await all('SELECT priority, COUNT(*) AS count FROM complaints WHERE society_id = ? GROUP BY priority', [sid]);
  const trend = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - i);
    const period = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    trend.push({
      month: d.toLocaleDateString('en-IN', { month: 'short' }),
      raised: (await get("SELECT COUNT(*) AS c FROM complaints WHERE society_id = ? AND substr(created_at,1,7) = ?", [sid, period]))?.c || 0,
      resolved: (await get("SELECT COUNT(*) AS c FROM complaints WHERE society_id = ? AND status IN ('resolved','closed') AND substr(COALESCE(resolved_at, created_at),1,7) = ?", [sid, period]))?.c || 0,
    });
  }
  const resolvedRows = await all(
    'SELECT created_at, resolved_at FROM complaints WHERE society_id = ? AND resolved_at IS NOT NULL',
    [sid]
  );
  const avgResolutionHours = resolvedRows.length
    ? Math.round(
        (resolvedRows.reduce((s, r) => s + Math.max(0, new Date(r.resolved_at) - new Date(r.created_at)) / 3600000, 0) /
          resolvedRows.length) *
          10
      ) / 10
    : 0;
  const topAssignees = await all(
    `SELECT assigned_to, COUNT(*) AS total,
            SUM(CASE WHEN status IN ('resolved','closed') THEN 1 ELSE 0 END) AS resolved
     FROM complaints WHERE society_id = ? AND assigned_to IS NOT NULL
     GROUP BY assigned_to ORDER BY total DESC LIMIT 6`,
    [sid]
  );
  const breached = (
    await all(
      `SELECT c.*, f.block, f.flat_number FROM complaints c LEFT JOIN flats f ON f.id = c.flat_id
       WHERE c.society_id = ? AND c.status NOT IN ('resolved','closed') AND c.due_at < ? ORDER BY c.due_at`,
      [sid, new Date().toISOString()]
    )
  ).map(decorate);
  const sat = await get(
    'SELECT AVG(rating) AS avg, COUNT(*) AS count FROM complaints WHERE society_id = ? AND rating IS NOT NULL',
    [sid]
  );
  res.json({
    byCategory, byStatus, byPriority, trend, topAssignees,
    avgResolutionHours,
    slaBreached: breached,
    satisfaction: { avg: sat?.avg ? Math.round(Number(sat.avg) * 10) / 10 : null, count: sat?.count || 0 },
  });
});

/* POST /api/complaints */
router.post('/', requireRole('resident', 'tenant', 'admin', 'committee'), async (req, res) => {
  const { title, description, category, priority = 'medium', photo } = req.body || {};
  if (!title || !description) return res.status(400).json({ error: 'Title and description are required' });
  const flatId = req.user.flat_id || req.body.flat_id;
  if (!flatId) return res.status(400).json({ error: 'Your account has no flat linked' });
  const flat = await get('SELECT * FROM flats WHERE id = ? AND society_id = ?', [flatId, req.user.society_id]);
  if (!flat) return res.status(400).json({ error: 'Invalid flat' });
  const validPriority = SLA[priority] ? priority : 'medium';
  const slaHours = SLA[validPriority];
  const now = new Date();
  const dueAt = new Date(now.getTime() + slaHours * 3600000).toISOString();
  const count = (await get('SELECT COUNT(*) AS c FROM complaints'))?.c || 0;
  const ticketNo = `CMP-${String(2700 + count + 1).padStart(4, '0')}`;
  const storedPhoto = photo
    ? await persistMediaIfDataUrl(photo, { societyId: req.user.society_id, uploadedBy: req.user.id })
    : null;
  const id = await insert(
    `INSERT INTO complaints (society_id, flat_id, user_id, ticket_no, category, title, description, priority, status, photo, sla_hours, due_at, created_at)
     VALUES (?,?,?,?,?,?,?,?, 'open', ?,?,?,?)`,
    [req.user.society_id, flatId, req.user.id, ticketNo, category || 'General', title, description, validPriority, storedPhoto, slaHours, dueAt, now.toISOString()]
  );
  await notifyRoles(req.user.society_id, ['admin', 'committee'], {
    societyId: req.user.society_id,
    title: `New ${validPriority} complaint: ${title}`,
    message: `${ticketNo} raised by ${req.user.name} for ${flat.block}-${flat.flat_number}. SLA ${slaHours}h.`,
    type: 'complaint',
    priority: validPriority === 'urgent' || validPriority === 'high' ? 'high' : 'normal',
    link: '/complaints',
  });
  await audit(req, 'RAISE_COMPLAINT', 'complaints', id, `${ticketNo}: ${title} (${validPriority})`);
  const [row] = await complaintQuery('c.id = ?', [id]);
  res.status(201).json({ complaint: decorate(row), message: `Complaint ${ticketNo} raised. Response SLA: ${slaHours} hours.` });
});

/* PATCH /api/complaints/:id */
router.patch('/:id', requireRole('admin', 'committee'), async (req, res) => {
  const complaint = await get('SELECT * FROM complaints WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!complaint) return res.status(404).json({ error: 'Complaint not found' });
  const { status, assigned_to, priority, note } = req.body || {};
  const fields = [];
  const values = [];
  if (status && ['open', 'assigned', 'in_progress', 'resolved', 'closed', 'escalated'].includes(status)) {
    fields.push('status = ?');
    values.push(status);
    if (['resolved', 'closed'].includes(status)) {
      fields.push('resolved_at = ?');
      values.push(new Date().toISOString());
      fields.push('assigned_to = COALESCE(?, assigned_to)');
      values.push(assigned_to || req.user.name);
    }
  }
  if (assigned_to !== undefined) {
    fields.push('assigned_to = ?');
    values.push(assigned_to);
  }
  if (priority && SLA[priority]) {
    fields.push('priority = ?');
    values.push(priority);
  }
  if (!fields.length) return res.status(400).json({ error: 'Nothing to update' });
  values.push(complaint.id);
  await run(`UPDATE complaints SET ${fields.join(', ')} WHERE id = ?`, values);

  const prefix = note ? `${note} — ` : '';
  const titleMap = {
    assigned: 'Complaint assigned',
    in_progress: 'Complaint work started',
    resolved: 'Complaint resolved ✅',
    closed: 'Complaint closed',
    escalated: 'Complaint escalated',
    open: 'Complaint reopened',
  };
  if (titleMap[status]) {
    await notify([complaint.user_id], {
      societyId: complaint.society_id,
      title: `${titleMap[status]}: ${complaint.title}`,
      message: `${prefix}Ticket ${complaint.ticket_no}${assigned_to ? ` · Assigned to ${assigned_to}` : ''}.`,
      type: 'complaint',
      priority: status === 'resolved' ? 'normal' : smartPriority('complaint'),
      link: '/complaints',
    });
  }
  await audit(req, 'UPDATE_COMPLAINT', 'complaints', complaint.id, `${complaint.ticket_no}: ${status || ''} ${assigned_to ? `→ ${assigned_to}` : ''}`);
  const [row] = await complaintQuery('c.id = ?', [complaint.id]);
  res.json({ complaint: decorate(row), message: 'Complaint updated and resident notified' });
});

/* POST /api/complaints/:id/feedback */
router.post('/:id/feedback', requireRole('resident', 'tenant'), async (req, res) => {
  const complaint = await get('SELECT * FROM complaints WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!complaint) return res.status(404).json({ error: 'Complaint not found' });
  if (!['resolved', 'closed'].includes(complaint.status)) return res.status(400).json({ error: 'Feedback is available after resolution' });
  const rating = Math.max(1, Math.min(5, Number(req.body?.rating) || 0));
  const feedback = req.body?.feedback || '';
  if (!rating) return res.status(400).json({ error: 'Rating (1-5) is required' });
  await run('UPDATE complaints SET rating = ?, feedback = ? WHERE id = ?', [rating, feedback, complaint.id]);
  await notifyRoles(complaint.society_id, ['admin', 'committee'], {
    societyId: complaint.society_id,
    title: `Feedback received: ${rating}★`,
    message: `${req.user.name} rated ${complaint.ticket_no}. ${feedback || ''}`,
    type: 'complaint',
    priority: 'low',
    link: '/complaints',
  });
  await audit(req, 'RATE_COMPLAINT', 'complaints', complaint.id, `Rated ${rating}★: ${feedback}`);
  const [row] = await complaintQuery('c.id = ?', [complaint.id]);
  res.json({ message: 'Thank you for your feedback', complaint: decorate(row) });
});

export default router;
