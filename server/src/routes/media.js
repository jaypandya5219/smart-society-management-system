import { Router } from 'express';
import { get } from '../db.js';
import { authRequired } from '../auth.js';
import { wrapRouter } from '../security/asyncRouter.js';
import { readStoredMediaBuffer } from '../services/storage.js';

const router = wrapRouter(Router());
router.use(authRequired);

/* GET /api/media/:key — authenticated, society-scoped private media fetch */
router.get('/:key', async (req, res) => {
  const key = String(req.params.key || '').trim();
  const row = await get('SELECT * FROM media_files WHERE storage_key = ?', [key]);
  if (!row) return res.status(404).json({ error: 'Media file not found' });

  if (
    row.society_id != null &&
    req.user.role !== 'superadmin' &&
    Number(row.society_id) !== Number(req.user.society_id)
  ) {
    return res.status(403).json({ error: 'Access denied to media outside your society' });
  }

  let buffer;
  try {
    buffer = await readStoredMediaBuffer(row.society_id, row.storage_key);
  } catch {
    return res.status(404).json({ error: 'Media binary missing' });
  }

  res.setHeader('Content-Type', row.mime_type || 'application/octet-stream');
  res.setHeader('Content-Length', String(buffer.length));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.send(buffer);
});

export default router;
