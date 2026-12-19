import { Router } from 'express';
import { all, get, insert, run } from '../db.js';
import { authRequired, requireRole } from '../auth.js';
import { wrapRouter } from '../security/asyncRouter.js';
import { audit, notifySociety } from '../utils.js';

const router = wrapRouter(Router());
router.use(authRequired);

/* GET /api/notices */
router.get('/', async (req, res) => {
  if (!req.user.society_id) return res.json({ notices: [], summary: {} });
  const params = [req.user.society_id];
  let where = 'n.society_id = ?';
  if (req.query.category && req.query.category !== 'all') {
    where += ' AND n.category = ?';
    params.push(req.query.category);
  }
  if (req.query.q) {
    where += ' AND (LOWER(n.title) LIKE LOWER(?) OR LOWER(n.content) LIKE LOWER(?))';
    params.push(`%${req.query.q}%`, `%${req.query.q}%`);
  }
  const notices = await all(
    `SELECT n.*, u.name AS posted_by_name, u.role AS posted_by_role,
            CASE WHEN EXISTS(SELECT 1 FROM notice_reads r WHERE r.notice_id = n.id AND r.user_id = ?) THEN 1 ELSE 0 END AS is_read,
            (SELECT COUNT(*) FROM notice_reads r WHERE r.notice_id = n.id) AS read_count,
            (SELECT COUNT(*) FROM users u2 WHERE u2.society_id = n.society_id AND u2.role IN ('resident','tenant','committee') AND u2.is_active = 1) AS total_residents
     FROM notices n LEFT JOIN users u ON u.id = n.posted_by
     WHERE ${where}
     ORDER BY n.is_pinned DESC, n.created_at DESC`,
    [req.user.id, ...params]
  );
  const unread = notices.filter((n) => !n.is_read).length;
  res.json({ notices, summary: { total: notices.length, unread, pinned: notices.filter((n) => n.is_pinned).length } });
});

/* POST /api/notices */
router.post('/', requireRole('admin', 'committee'), async (req, res) => {
  const { title, content, category = 'general', is_pinned = false, attachment, expires_at } = req.body || {};
  if (!title || !content) return res.status(400).json({ error: 'Title and content are required' });
  const id = await insert(
    `INSERT INTO notices (society_id, title, content, category, is_pinned, attachment, posted_by, expires_at)
     VALUES (?,?,?,?,?,?,?,?)`,
    [req.user.society_id, title, content, category, is_pinned ? 1 : 0, attachment || null, req.user.id, expires_at || null]
  );
  await notifySociety(req.user.society_id, {
    title: `${category === 'urgent' ? '🚨 Urgent' : '📢 New notice'}: ${title}`,
    message: content.length > 150 ? `${content.slice(0, 150)}…` : content,
    type: 'notice',
    priority: category === 'urgent' ? 'high' : 'normal',
    link: '/notices',
  });
  await audit(req, 'CREATE_NOTICE', 'notices', id, `Published${is_pinned ? ' pinned' : ''} notice: ${title}`);
  res.status(201).json({ notice: await get('SELECT * FROM notices WHERE id = ?', [id]), message: 'Notice published and residents notified' });
});

/* GET /api/notices/:id/readers */
router.get('/:id/readers', requireRole('admin', 'committee'), async (req, res) => {
  const notice = await get('SELECT * FROM notices WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!notice) return res.status(404).json({ error: 'Notice not found' });
  const residents = await all(
    `SELECT u.id, u.name, u.role, f.block, f.flat_number,
            CASE WHEN EXISTS(SELECT 1 FROM notice_reads r WHERE r.notice_id = ? AND r.user_id = u.id) THEN 1 ELSE 0 END AS has_read,
            (SELECT read_at FROM notice_reads r WHERE r.notice_id = ? AND r.user_id = u.id) AS read_at
     FROM users u LEFT JOIN flats f ON f.id = u.flat_id
     WHERE u.society_id = ? AND u.role IN ('resident','tenant','committee') AND u.is_active = 1
     ORDER BY has_read DESC, u.name`,
    [notice.id, notice.id, req.user.society_id]
  );
  const readers = residents.filter((r) => r.has_read);
  res.json({
    notice,
    readers,
    nonReaders: residents.filter((r) => !r.has_read),
    totals: { residents: residents.length, read: readers.length, percentage: residents.length ? Math.round((readers.length / residents.length) * 100) : 0 },
  });
});

/* POST /api/notices/:id/read */
router.post('/:id/read', async (req, res) => {
  const notice = await get('SELECT * FROM notices WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!notice) return res.status(404).json({ error: 'Notice not found' });
  await run(
    'INSERT INTO notice_reads (notice_id, user_id, read_at) VALUES (?,?,?) ON CONFLICT (notice_id, user_id) DO NOTHING',
    [notice.id, req.user.id, new Date().toISOString()]
  );
  res.json({ message: 'Marked as read' });
});

/* PATCH /api/notices/:id */
router.patch('/:id', requireRole('admin', 'committee'), async (req, res) => {
  const notice = await get('SELECT * FROM notices WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!notice) return res.status(404).json({ error: 'Notice not found' });
  const fields = [];
  const values = [];
  for (const key of ['title', 'content', 'category', 'attachment', 'expires_at']) {
    if (req.body[key] !== undefined) {
      fields.push(`${key} = ?`);
      values.push(req.body[key]);
    }
  }
  if (req.body.is_pinned !== undefined) {
    fields.push('is_pinned = ?');
    values.push(req.body.is_pinned ? 1 : 0);
  }
  if (!fields.length) return res.status(400).json({ error: 'Nothing to update' });
  values.push(notice.id);
  await run(`UPDATE notices SET ${fields.join(', ')} WHERE id = ?`, values);
  await audit(req, 'UPDATE_NOTICE', 'notices', notice.id, `Updated notice: ${notice.title}`);
  res.json({ notice: await get('SELECT * FROM notices WHERE id = ?', [notice.id]), message: 'Notice updated' });
});

/* DELETE /api/notices/:id */
router.delete('/:id', requireRole('admin', 'committee'), async (req, res) => {
  const notice = await get('SELECT * FROM notices WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!notice) return res.status(404).json({ error: 'Notice not found' });
  await run('DELETE FROM notice_reads WHERE notice_id = ?', [notice.id]);
  await run('DELETE FROM notices WHERE id = ?', [notice.id]);
  await audit(req, 'DELETE_NOTICE', 'notices', notice.id, `Deleted notice: ${notice.title}`);
  res.json({ message: 'Notice deleted' });
});

export default router;
