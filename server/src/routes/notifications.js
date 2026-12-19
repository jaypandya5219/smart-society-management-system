import { Router } from 'express';
import { all, get, run } from '../db.js';
import { authRequired, safeJson } from '../auth.js';
import { wrapRouter } from '../security/asyncRouter.js';

const router = wrapRouter(Router());
router.use(authRequired);

/* GET /api/notifications */
router.get('/', async (req, res) => {
  const limit = Math.min(100, Number(req.query.limit) || 50);
  const params = [req.user.id];
  let where = 'user_id = ?';
  if (req.query.unread === 'true') where += ' AND is_read = 0';
  if (req.query.type && req.query.type !== 'all') {
    where += ' AND type = ?';
    params.push(req.query.type);
  }
  const notifications = await all(
    `SELECT * FROM notifications WHERE ${where}
     ORDER BY is_read ASC,
              CASE priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
              created_at DESC LIMIT ?`,
    [...params, limit]
  );
  const unread = (await get('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0', [req.user.id]))?.c || 0;
  res.json({ notifications, unread });
});

/* GET /api/notifications/preferences */
router.get('/preferences', async (req, res) => {
  const user = await get('SELECT notification_prefs FROM users WHERE id = ?', [req.user.id]);
  res.json({ preferences: safeJson(user?.notification_prefs, {}) });
});

/* PATCH /api/notifications/preferences */
router.patch('/preferences', async (req, res) => {
  const prefs = req.body?.preferences && typeof req.body.preferences === 'object' ? req.body.preferences : {};
  await run('UPDATE users SET notification_prefs = ? WHERE id = ?', [JSON.stringify(prefs), req.user.id]);
  res.json({ preferences: prefs, message: 'Notification preferences saved' });
});

/* POST /api/notifications/read-all */
router.post('/read-all', async (req, res) => {
  await run('UPDATE notifications SET is_read = 1 WHERE user_id = ?', [req.user.id]);
  res.json({ message: 'All notifications marked as read' });
});

/* POST /api/notifications/:id/read */
router.post('/:id/read', async (req, res) => {
  await run('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  res.json({ message: 'Notification marked as read' });
});

/* DELETE /api/notifications/:id */
router.delete('/:id', async (req, res) => {
  await run('DELETE FROM notifications WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  res.json({ message: 'Notification deleted' });
});

export default router;
