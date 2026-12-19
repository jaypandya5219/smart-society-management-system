import { Router } from 'express';
import { get } from '../db.js';
import { authRequired, requireRole } from '../auth.js';
import { wrapRouter } from '../security/asyncRouter.js';
import { aiLimiter } from '../security/rateLimit.js';
import { adminInsights, assessRisk, chatbotReply, faceMatch, forecastAmenity, frequencyAnalytics } from '../ai.js';

const router = wrapRouter(Router());
router.use(authRequired);
router.use(aiLimiter);

/* POST /api/ai/chat */
router.post('/chat', async (req, res) => {
  const message = String(req.body?.message || '').trim();
  if (!message) return res.status(400).json({ error: 'Ask me something about your society' });
  if (message.length > 500) return res.status(400).json({ error: 'Message is too long' });
  const reply = await chatbotReply(req.user, message);
  res.json(reply);
});

/* GET /api/ai/insights */
router.get('/insights', requireRole('admin', 'committee'), async (req, res) => {
  res.json({ insights: await adminInsights(req.user.society_id) });
});

/* POST /api/ai/risk-preview */
router.post('/risk-preview', requireRole('guard', 'admin', 'committee'), async (req, res) => {
  const { phone, name, category = 'guest', flat_id, visit_time } = req.body || {};
  const flat = flat_id ? await get('SELECT * FROM flats WHERE id = ? AND society_id = ?', [flat_id, req.user.society_id]) : null;
  const risk = await assessRisk({
    societyId: req.user.society_id,
    phone,
    name,
    category,
    flatId: flat?.id,
    at: visit_time ? new Date(visit_time) : new Date(),
  });
  const history = risk.knownVisitor
    ? {
        name: risk.knownVisitor.name,
        phone: risk.knownVisitor.phone,
        flat: risk.knownVisitor.block ? `${risk.knownVisitor.block}-${risk.knownVisitor.flat_number}` : null,
        lastVisit: risk.knownVisitor.created_at,
        status: risk.knownVisitor.status,
      }
    : null;
  res.json({
    risk: {
      score: risk.score,
      level: risk.level,
      reasons: risk.reasons,
      recommendation: risk.recommendation,
      isReturning: risk.isReturning,
      historyCount: risk.historyCount,
      blacklisted: risk.blacklisted,
      knownVisitor: history,
    },
  });
});

/* POST /api/ai/face-match */
router.post('/face-match', requireRole('guard', 'admin'), async (req, res) => {
  const result = await faceMatch(req.user.society_id, req.body?.image_hash);
  res.json(result);
});

/* GET /api/ai/forecast/:amenityId */
router.get('/forecast/:amenityId', async (req, res) => {
  const amenity = await get('SELECT * FROM amenities WHERE id = ? AND society_id = ?', [req.params.amenityId, req.user.society_id]);
  if (!amenity) return res.status(404).json({ error: 'Amenity not found' });
  res.json({ forecast: await forecastAmenity(req.user.society_id, amenity.id) });
});

/* GET /api/ai/frequent-visitors */
router.get('/frequent-visitors', requireRole('admin', 'committee', 'guard'), async (req, res) => {
  res.json({ visitors: await frequencyAnalytics(req.user.society_id) });
});

/* GET /api/ai/meta */
router.get('/meta', (req, res) => {
  res.json({
    name: 'Niva',
    tagline: 'Society intelligence, on demand.',
    suggestions: [
      'What is my maintenance due?',
      'How do I pre-approve a visitor?',
      'Show me available amenities',
      'What are the society rules?',
      'Show emergency contacts',
      'How is gate traffic today?',
    ],
    capabilities: [
      'Personalised billing and complaint answers',
      'Visitor approval guidance and gate rules',
      'Amenity availability and booking help',
      'Anomaly detection and security insights',
      'Demand forecasting for shared spaces',
      'Perceptual image matching for returning visitors',
    ],
  });
});

export default router;
