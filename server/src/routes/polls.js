import { Router } from 'express';
import { all, get, insert, run } from '../db.js';
import { authRequired, requireRole } from '../auth.js';
import { wrapRouter } from '../security/asyncRouter.js';
import { audit, notifySociety } from '../utils.js';

const router = wrapRouter(Router());
router.use(authRequired);

async function pollRows(societyId, userId, role = 'resident') {
  await run("UPDATE polls SET status='closed' WHERE society_id = ? AND status='active' AND ends_at < ?", [societyId, new Date().toISOString()]);
  const polls = await all(
    `SELECT p.*, u.name AS created_by_name,
            (SELECT COUNT(*) FROM users us WHERE us.society_id = p.society_id AND us.role IN ('resident','tenant','committee') AND us.is_active = 1) AS eligible_voters
     FROM polls p LEFT JOIN users u ON u.id = p.created_by
     WHERE p.society_id = ? ORDER BY CASE p.status WHEN 'active' THEN 0 ELSE 1 END, p.created_at DESC`,
    [societyId]
  );

  const enriched = [];
  for (const p of polls) {
    const votes = await all('SELECT option_index, COUNT(*) AS count FROM poll_votes WHERE poll_id = ? GROUP BY option_index', [p.id]);
    const totalVotes = votes.reduce((s, v) => s + Number(v.count || 0), 0);
    const options = JSON.parse(p.options);
    const myVote = await get('SELECT option_index FROM poll_votes WHERE poll_id = ? AND user_id = ?', [p.id, userId]);
    const showVoters = !p.is_anonymous && ['admin', 'committee'].includes(role);
    const voterNames = !showVoters
      ? []
      : (
          await all(
            `SELECT u.name, f.block, f.flat_number, v.option_index FROM poll_votes v
             JOIN users u ON u.id = v.user_id LEFT JOIN flats f ON f.id = u.flat_id
             WHERE v.poll_id = ? ORDER BY v.created_at DESC LIMIT 100`,
            [p.id]
          )
        ).map((v) => ({ ...v, flat: v.block ? `${v.block}-${v.flat_number}` : null }));

    enriched.push({
      ...p,
      options: options.map((label, index) => {
        const count = Number(votes.find((v) => v.option_index === index)?.count || 0);
        return { index, label, votes: count, percentage: totalVotes ? Math.round((count / totalVotes) * 100) : 0 };
      }),
      my_vote: myVote ? myVote.option_index : null,
      total_votes: totalVotes,
      participation: Math.round((totalVotes / Math.max(1, p.eligible_voters)) * 100),
      voter_names: voterNames,
      can_vote: p.status === 'active' && !myVote,
    });
  }
  return enriched;
}

/* GET /api/polls */
router.get('/', async (req, res) => {
  if (!req.user.society_id) return res.json({ polls: [] });
  res.json({ polls: await pollRows(req.user.society_id, req.user.id, req.user.role) });
});

/* POST /api/polls */
router.post('/', requireRole('admin', 'committee'), async (req, res) => {
  const { question, description, options, is_anonymous = false, ends_at } = req.body || {};
  if (!question) return res.status(400).json({ error: 'Poll question is required' });
  const cleanOptions = (Array.isArray(options) ? options : []).map((o) => String(o).trim()).filter(Boolean);
  if (cleanOptions.length < 2) return res.status(400).json({ error: 'At least two options are required' });
  if (cleanOptions.length > 8) return res.status(400).json({ error: 'Maximum 8 options allowed' });
  const end = ends_at || new Date(Date.now() + 7 * 86400000).toISOString();
  if (new Date(end) < new Date()) return res.status(400).json({ error: 'End date must be in the future' });
  const id = await insert(
    `INSERT INTO polls (society_id, question, description, options, is_anonymous, starts_at, ends_at, created_by, status)
     VALUES (?,?,?,?,?,?,?,?, 'active')`,
    [req.user.society_id, question, description || '', JSON.stringify(cleanOptions), is_anonymous ? 1 : 0, new Date().toISOString(), end, req.user.id]
  );
  await notifySociety(req.user.society_id, {
    title: '🗳️ New poll is live',
    message: question,
    type: 'poll',
    priority: 'normal',
    link: '/polls',
  });
  await audit(req, 'CREATE_POLL', 'polls', id, `Created poll: ${question}`);
  const rows = await pollRows(req.user.society_id, req.user.id, req.user.role);
  res.status(201).json({ poll: rows.find((p) => p.id === id), message: 'Poll published' });
});

/* POST /api/polls/:id/vote */
router.post('/:id/vote', requireRole('resident', 'tenant', 'committee', 'admin'), async (req, res) => {
  const poll = await get('SELECT * FROM polls WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!poll) return res.status(404).json({ error: 'Poll not found' });
  if (poll.status !== 'active' || new Date(poll.ends_at) < new Date()) {
    return res.status(400).json({ error: 'This poll is closed' });
  }
  const existing = await get('SELECT * FROM poll_votes WHERE poll_id = ? AND user_id = ?', [poll.id, req.user.id]);
  if (existing) return res.status(400).json({ error: 'You have already voted in this poll' });
  const options = JSON.parse(poll.options);
  const optionIndex = Number(req.body?.option_index);
  if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= options.length) {
    return res.status(400).json({ error: 'Invalid option' });
  }
  await insert('INSERT INTO poll_votes (poll_id, user_id, option_index) VALUES (?,?,?)', [poll.id, req.user.id, optionIndex]);
  await audit(req, 'VOTE_POLL', 'polls', poll.id, `Voted option ${optionIndex + 1}`);
  const rows = await pollRows(req.user.society_id, req.user.id, req.user.role);
  res.status(201).json({ poll: rows.find((p) => p.id === poll.id), message: 'Vote recorded successfully' });
});

/* POST /api/polls/:id/close */
router.post('/:id/close', requireRole('admin', 'committee'), async (req, res) => {
  const poll = await get('SELECT * FROM polls WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!poll) return res.status(404).json({ error: 'Poll not found' });
  await run("UPDATE polls SET status='closed' WHERE id = ?", [poll.id]);
  await audit(req, 'CLOSE_POLL', 'polls', poll.id, `Closed poll: ${poll.question}`);
  await notifySociety(req.user.society_id, {
    title: 'Poll closed — results are in',
    message: poll.question,
    type: 'poll',
    priority: 'low',
    link: '/polls',
  });
  const rows = await pollRows(req.user.society_id, req.user.id, req.user.role);
  res.json({ poll: rows.find((p) => p.id === poll.id), message: 'Poll closed' });
});

/* DELETE /api/polls/:id */
router.delete('/:id', requireRole('admin'), async (req, res) => {
  const poll = await get('SELECT * FROM polls WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!poll) return res.status(404).json({ error: 'Poll not found' });
  await run('DELETE FROM poll_votes WHERE poll_id = ?', [poll.id]);
  await run('DELETE FROM polls WHERE id = ?', [poll.id]);
  await audit(req, 'DELETE_POLL', 'polls', poll.id, `Deleted poll: ${poll.question}`);
  res.json({ message: 'Poll deleted' });
});

export default router;
