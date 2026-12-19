import { Router } from 'express';
import { all, get, insert, run } from '../db.js';
import { authRequired, requireRole, safeJson } from '../auth.js';
import { wrapRouter } from '../security/asyncRouter.js';
import { audit, notify } from '../utils.js';
import { persistMediaIfDataUrl } from '../services/storage.js';

const router = wrapRouter(Router());
router.use(authRequired);

async function postRow(post, userId) {
  const likes = safeJson(post.likes, []);
  const comments = (
    await all(
      `SELECT c.*, u.name AS user_name, u.role AS user_role, u.avatar,
              f.block, f.flat_number
       FROM comments c JOIN users u ON u.id = c.user_id LEFT JOIN flats f ON f.id = u.flat_id
       WHERE c.post_id = ? ORDER BY c.created_at ASC`,
      [post.id]
    )
  ).map((c) => ({ ...c, flat: c.block ? `${c.block}-${c.flat_number}` : null }));
  return {
    ...post,
    likes: likes.length,
    liked_by_me: likes.includes(userId),
    comments,
    comment_count: comments.length,
    flat: post.block ? `${post.block}-${post.flat_number}` : null,
  };
}

/* GET /api/community/posts */
router.get('/posts', async (req, res) => {
  if (!req.user.society_id) return res.json({ posts: [] });
  const params = [req.user.society_id];
  let where = 'p.society_id = ?';
  if (req.query.category && req.query.category !== 'all') {
    where += ' AND p.category = ?';
    params.push(req.query.category);
  }
  if (req.query.q) {
    where += ' AND (LOWER(p.title) LIKE LOWER(?) OR LOWER(p.content) LIKE LOWER(?))';
    params.push(`%${req.query.q}%`, `%${req.query.q}%`);
  }
  const rawPosts = await all(
    `SELECT p.*, u.name AS user_name, u.role AS user_role, u.avatar, f.block, f.flat_number
     FROM community_posts p JOIN users u ON u.id = p.user_id LEFT JOIN flats f ON f.id = u.flat_id
     WHERE ${where} AND p.status = 'active'
     ORDER BY p.is_pinned DESC, p.created_at DESC LIMIT 100`,
    params
  );
  const posts = [];
  for (const p of rawPosts) posts.push(await postRow(p, req.user.id));
  res.json({ posts });
});

/* POST /api/community/posts */
router.post('/posts', requireRole('resident', 'tenant', 'committee', 'admin'), async (req, res) => {
  const { title, content, category = 'discussion', price, item_type, image, is_pinned } = req.body || {};
  if (!title || !content) return res.status(400).json({ error: 'Title and content are required' });
  const allowed = ['discussion', 'marketplace', 'lost_found', 'event'];
  const cat = allowed.includes(category) ? category : 'discussion';
  const storedImage = image
    ? await persistMediaIfDataUrl(image, { societyId: req.user.society_id, uploadedBy: req.user.id })
    : null;
  const id = await insert(
    `INSERT INTO community_posts (society_id, user_id, title, content, category, price, item_type, image, is_pinned)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [
      req.user.society_id, req.user.id, title, content, cat,
      price != null && price !== '' ? Number(price) : null, item_type || null, storedImage,
      is_pinned && ['admin', 'committee'].includes(req.user.role) ? 1 : 0,
    ]
  );
  await audit(req, 'CREATE_POST', 'community_posts', id, `Posted in ${cat}: ${title}`);
  const created = await get('SELECT * FROM community_posts WHERE id = ?', [id]);
  const post = await postRow(
    {
      ...created,
      user_name: req.user.name, user_role: req.user.role, avatar: req.user.avatar,
      block: req.user.block, flat_number: req.user.flat_number,
    },
    req.user.id
  );
  res.status(201).json({ post, message: 'Posted successfully' });
});

/* POST /api/community/posts/:id/like */
router.post('/posts/:id/like', requireRole('resident', 'tenant', 'committee', 'admin'), async (req, res) => {
  const post = await get('SELECT * FROM community_posts WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  const likes = safeJson(post.likes, []);
  const index = likes.indexOf(req.user.id);
  if (index >= 0) likes.splice(index, 1);
  else likes.push(req.user.id);
  await run('UPDATE community_posts SET likes = ? WHERE id = ?', [JSON.stringify(likes), post.id]);
  res.json({ likes: likes.length, liked_by_me: index < 0 });
});

/* POST /api/community/posts/:id/comments */
router.post('/posts/:id/comments', requireRole('resident', 'tenant', 'committee', 'admin'), async (req, res) => {
  const post = await get('SELECT * FROM community_posts WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  const content = String(req.body?.content || '').trim();
  if (!content) return res.status(400).json({ error: 'Comment cannot be empty' });
  const id = await insert('INSERT INTO comments (post_id, user_id, content) VALUES (?,?,?)', [post.id, req.user.id, content]);
  if (post.user_id !== req.user.id) {
    await notify([post.user_id], {
      societyId: post.society_id,
      title: `${req.user.name} commented on your post`,
      message: content.length > 120 ? `${content.slice(0, 120)}…` : content,
      type: 'community',
      priority: 'low',
      link: '/community',
    });
  }
  await audit(req, 'COMMENT_POST', 'community_posts', post.id, `Commented: ${content.slice(0, 60)}`);
  const comment = await get(
    `SELECT c.*, u.name AS user_name, u.role AS user_role, u.avatar, f.block, f.flat_number
     FROM comments c JOIN users u ON u.id = c.user_id LEFT JOIN flats f ON f.id = u.flat_id WHERE c.id = ?`,
    [id]
  );
  res.status(201).json({ comment: { ...comment, flat: comment.block ? `${comment.block}-${comment.flat_number}` : null }, message: 'Comment added' });
});

/* DELETE /api/community/posts/:id */
router.delete('/posts/:id', requireRole('resident', 'tenant', 'committee', 'admin'), async (req, res) => {
  const post = await get('SELECT * FROM community_posts WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  if (post.user_id !== req.user.id && !['admin', 'committee'].includes(req.user.role)) {
    return res.status(403).json({ error: 'You cannot delete this post' });
  }
  await run("UPDATE community_posts SET status='deleted' WHERE id = ?", [post.id]);
  await audit(req, 'DELETE_POST', 'community_posts', post.id, `Deleted post: ${post.title}`);
  res.json({ message: 'Post deleted' });
});

/* GET /api/community/events */
router.get('/events', async (req, res) => {
  if (!req.user.society_id) return res.json({ events: [] });
  const events = await all(
    `SELECT e.*, u.name AS created_by_name,
            (SELECT COUNT(*) FROM event_rsvps r WHERE r.event_id = e.id) AS rsvp_count,
            CASE WHEN EXISTS(SELECT 1 FROM event_rsvps r WHERE r.event_id = e.id AND r.user_id = ?) THEN 1 ELSE 0 END AS my_rsvp
     FROM events e LEFT JOIN users u ON u.id = e.created_by
     WHERE e.society_id = ? ORDER BY e.event_date ASC`,
    [req.user.id, req.user.society_id]
  );
  res.json({ events });
});

/* POST /api/community/events */
router.post('/events', requireRole('admin', 'committee'), async (req, res) => {
  const { title, description, event_date, start_time, end_time, venue } = req.body || {};
  if (!title || !event_date) return res.status(400).json({ error: 'Event title and date are required' });
  const id = await insert(
    'INSERT INTO events (society_id, title, description, event_date, start_time, end_time, venue, created_by) VALUES (?,?,?,?,?,?,?,?)',
    [req.user.society_id, title, description || '', event_date, start_time || '10:00', end_time || '12:00', venue || 'Clubhouse', req.user.id]
  );
  await audit(req, 'CREATE_EVENT', 'events', id, `Created event: ${title}`);
  res.status(201).json({ event: await get('SELECT * FROM events WHERE id = ?', [id]), message: 'Event created' });
});

/* POST /api/community/events/:id/rsvp */
router.post('/events/:id/rsvp', requireRole('resident', 'tenant', 'committee', 'admin'), async (req, res) => {
  const event = await get('SELECT * FROM events WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!event) return res.status(404).json({ error: 'Event not found' });
  const existing = await get('SELECT * FROM event_rsvps WHERE event_id = ? AND user_id = ?', [event.id, req.user.id]);
  if (existing) {
    await run('DELETE FROM event_rsvps WHERE event_id = ? AND user_id = ?', [event.id, req.user.id]);
    return res.json({ rsvp: false, message: 'RSVP removed' });
  }
  await run('INSERT INTO event_rsvps (event_id, user_id) VALUES (?,?) ON CONFLICT (event_id, user_id) DO NOTHING', [event.id, req.user.id]);
  res.json({ rsvp: true, message: 'Your spot is confirmed' });
});

export default router;
