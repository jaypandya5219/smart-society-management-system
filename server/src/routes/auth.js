import crypto from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { all, get, insert, run, transaction } from '../db.js';
import {
  REFRESH_COOKIE,
  authRequired,
  clearSessionCookies,
  extractAccessToken,
  getUserMemberships,
  isProduction,
  issueSession,
  loadUserWithSociety,
  publicUser,
  revokeAllUserRefreshTokens,
  revokeRefreshToken,
  rotateRefreshSession,
  verifyToken,
} from '../auth.js';
import { wrapRouter } from '../security/asyncRouter.js';
import { authLimiter, clearAuthLimit, publicLimiter } from '../security/rateLimit.js';
import { PASSWORD_REQUIREMENTS } from '../security/passwords.js';
import { audit, notify, smartPriority } from '../utils.js';
import { sendOtpEmail, sendPasswordResetEmail, sendWelcomeEmail } from '../services/mailer.js';
import { getPaymentConfig } from '../services/payments.js';
import { isDiskStorageEnabled, persistMediaIfDataUrl } from '../services/storage.js';

const router = wrapRouter(Router());
const MAX_OTP_ATTEMPTS = 5;

function hashOtp(otp) {
  return crypto.createHash('sha256').update(String(otp || '')).digest('hex');
}

function timingSafeHexEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function formatAuthUser(userId, societyId = null) {
  const user = await loadUserWithSociety(userId, societyId);
  if (!user) return null;
  const clean = publicUser(user);
  clean.unread_notifications = (await get(
    'SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0',
    [user.id]
  ))?.c || 0;
  clean.flat = user.flat_number
    ? { id: user.flat_id, block: user.block, flat_number: user.flat_number, type: user.flat_type }
    : null;
  return clean;
}

/* GET /api/auth/config */
router.get('/config', publicLimiter, (req, res) => {
  res.json({
    demoMode: !isProduction,
    payment: getPaymentConfig(),
    mediaStorage: isDiskStorageEnabled() ? 'disk' : 'inline',
  });
});

/* POST /api/auth/login */
router.post('/login', authLimiter, async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });

  const user = await get('SELECT * FROM users WHERE lower(email) = lower(?)', [String(email).trim()]);
  if (!user || !bcrypt.compareSync(password, user.password)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  if (!user.is_active) return res.status(403).json({ error: 'This account has been deactivated' });

  await clearAuthLimit(req);
  await run('UPDATE users SET last_login = ? WHERE id = ?', [new Date().toISOString(), user.id]);
  const clean = await formatAuthUser(user.id);
  await issueSession(res, clean, req);
  await audit({ ...req, user: clean }, 'LOGIN', 'users', user.id, 'Password sign-in');
  res.json({ user: clean });
});

/* POST /api/auth/refresh */
router.post('/refresh', publicLimiter, async (req, res) => {
  const rawRefresh = req.cookies?.[REFRESH_COOKIE];
  const session = await rotateRefreshSession(rawRefresh, res, req);
  if (!session) {
    return res.status(401).json({ error: 'Session expired. Please sign in again.' });
  }
  const clean = await formatAuthUser(session.user.id, session.user.society_id);
  res.json({ user: clean });
});

/* POST /api/auth/logout */
router.post('/logout', async (req, res) => {
  const rawRefresh = req.cookies?.[REFRESH_COOKIE];
  if (rawRefresh) await revokeRefreshToken(rawRefresh);
  try {
    const access = extractAccessToken(req);
    if (access) {
      const payload = verifyToken(access);
      await audit({ user: { id: payload.sub, society_id: payload.societyId } }, 'LOGOUT', 'users', payload.sub, 'Signed out');
    }
  } catch {
    /* access token may already be expired */
  }
  clearSessionCookies(res, req);
  res.json({ ok: true, message: 'Signed out successfully' });
});

/* GET /api/auth/memberships */
router.get('/memberships', authRequired, async (req, res) => {
  let memberships = await getUserMemberships(req.user.id);
  if (req.user.role === 'superadmin') {
    const societies = await all('SELECT id AS society_id, name AS society_name, code AS society_code, city AS society_city FROM societies ORDER BY name');
    memberships = societies.map((s) => ({
      ...s,
      user_id: req.user.id,
      role: 'superadmin',
      flat_id: null,
      is_default: Number(s.society_id) === Number(req.user.society_id) ? 1 : 0,
    }));
  }
  res.json({ memberships, active_society_id: req.user.society_id });
});

/* POST /api/auth/switch-society */
router.post('/switch-society', authRequired, async (req, res) => {
  const targetId = Number(req.body?.society_id);
  if (!Number.isInteger(targetId) || targetId <= 0) {
    return res.status(400).json({ error: 'Valid society_id is required' });
  }
  const clean = await formatAuthUser(req.user.id, targetId);
  if (!clean || Number(clean.society_id) !== targetId) {
    return res.status(403).json({ error: 'No active membership in the requested society' });
  }
  await issueSession(res, clean, req);
  await audit({ ...req, user: clean }, 'SWITCH_SOCIETY', 'societies', targetId, `Switched society to ${clean.society_name}`);
  res.json({ user: clean, message: `Switched to ${clean.society_name}` });
});

/* GET /api/auth/register-options?society_id= */
router.get('/register-options', publicLimiter, async (req, res) => {
  const societies = await all('SELECT id, name, code, city, blocks FROM societies ORDER BY name');
  const societyId = Number(req.query.society_id);
  let flats = [];
  if (societyId) {
    flats = await all(
      `SELECT id, block, flat_number, floor, type, area, maintenance_amount
       FROM flats WHERE society_id = ? AND status = 'vacant'
       ORDER BY block, floor, flat_number`,
      [societyId]
    );
  }
  res.json({ societies, flats });
});

/* POST /api/auth/register */
router.post('/register', authLimiter, async (req, res) => {
  const { name, email, phone, password, society_code, flat_id, occupation } = req.body || {};
  if (!name || !email || !password || !society_code || !flat_id) {
    return res.status(400).json({ error: 'Name, email, password, society code and flat are required' });
  }
  if (String(password).length < 8) return res.status(400).json({ error: PASSWORD_REQUIREMENTS });

  const society = await get('SELECT * FROM societies WHERE upper(code) = upper(?)', [society_code.trim()]);
  if (!society) return res.status(400).json({ error: 'Invalid society code' });
  const flat = await get("SELECT * FROM flats WHERE id = ? AND society_id = ? AND status = 'vacant'", [flat_id, society.id]);
  if (!flat) return res.status(400).json({ error: 'That flat is not available for registration' });
  if (await get('SELECT id FROM users WHERE lower(email) = lower(?)', [email.trim()])) {
    return res.status(409).json({ error: 'An account with this email already exists' });
  }

  const pwd = bcrypt.hashSync(String(password), 10);
  const userId = await transaction(async () => {
    const newId = await insert(
      `INSERT INTO users (society_id, name, email, phone, password, role, flat_id, occupation, is_active, last_login)
       VALUES (?,?,?,?,?, 'resident', ?, ?,1,?)`,
      [society.id, name.trim(), email.trim().toLowerCase(), phone || null, pwd, flat.id, occupation || null, new Date().toISOString()]
    );
    await run(
      `INSERT INTO user_memberships (user_id, society_id, role, flat_id, is_default, is_active)
       VALUES (?, ?, 'resident', ?, 1, 1)
       ON CONFLICT (user_id, society_id) DO NOTHING`,
      [newId, society.id, flat.id]
    );
    await run("UPDATE flats SET status='occupied', owner_id=?, owner_name=? WHERE id=?", [newId, name.trim(), flat.id]);
    await run('UPDATE societies SET total_flats = (SELECT COUNT(*) FROM flats WHERE society_id = ?) WHERE id = ?', [society.id, society.id]);
    return newId;
  });

  const clean = await formatAuthUser(userId);
  await issueSession(res, clean, req);

  await notify([userId], {
    societyId: society.id,
    title: `Welcome to ${society.name}! 🎉`,
    message: `Your resident account for flat ${flat.block}-${flat.flat_number} is ready. Explore visitors, bills and community services.`,
    type: 'system',
    priority: 'normal',
    link: '/dashboard',
  });
  const admins = (await all("SELECT id FROM users WHERE society_id = ? AND role IN ('admin','committee')", [society.id])).map((u) => u.id);
  await notify(admins, {
    societyId: society.id,
    title: 'New resident registered',
    message: `${name} joined flat ${flat.block}-${flat.flat_number}.`,
    type: 'general',
    priority: smartPriority('general'),
    link: '/residents',
  });

  sendWelcomeEmail({ to: clean.email, name: clean.name, societyName: society.name, role: 'resident' }).catch(() => {});

  res.status(201).json({ user: clean });
});

/* POST /api/auth/otp/request */
router.post('/otp/request', authLimiter, async (req, res) => {
  const { target, purpose = 'login' } = req.body || {};
  if (!target) return res.status(400).json({ error: 'Email or phone is required' });
  const user = await get('SELECT * FROM users WHERE lower(email) = lower(?) OR phone = ?', [target, target]);

  if (!user) {
    if (isProduction) {
      return res.json({ message: 'If an account matches that email or phone, an OTP has been sent.' });
    }
    return res.status(404).json({ error: 'No account found with that email or phone' });
  }

  const otpCode = String(crypto.randomInt(100000, 1000000));
  const expiresAt = new Date(Date.now() + 10 * 60000).toISOString();
  await insert('INSERT INTO otps (target, code, purpose, expires_at, attempts) VALUES (?,?,?,?,0)', [
    target.trim().toLowerCase(),
    hashOtp(otpCode),
    purpose,
    expiresAt,
  ]);

  if (user.email) {
    await sendOtpEmail({ to: user.email, name: user.name, otp: otpCode, purpose }).catch(() => {});
  }

  const response = {
    message: `A 6-digit OTP has been sent. It is valid for 10 minutes.`,
  };
  if (!isProduction) {
    response.demoMode = true;
    response.devOtp = otpCode;
  }
  res.json(response);
});

async function verifyStoredOtp(target, code, purpose) {
  const normalizedTarget = String(target || '').trim().toLowerCase();
  const otp = await get(
    `SELECT * FROM otps WHERE lower(target) = ? AND used = 0 AND purpose = ?
     AND expires_at > ? ORDER BY id DESC LIMIT 1`,
    [normalizedTarget, purpose, new Date().toISOString()]
  );
  if (!otp) return { ok: false, error: 'Invalid or expired OTP', status: 400 };
  if ((otp.attempts || 0) >= MAX_OTP_ATTEMPTS) {
    return { ok: false, error: 'Maximum OTP attempts exceeded. Request a new code.', status: 429 };
  }
  const candidateHash = hashOtp(String(code || '').trim());
  if (!timingSafeHexEqual(candidateHash, otp.code)) {
    await run('UPDATE otps SET attempts = attempts + 1 WHERE id = ?', [otp.id]);
    return { ok: false, error: 'Invalid or expired OTP', status: 400 };
  }
  await run('UPDATE otps SET used = 1 WHERE id = ?', [otp.id]);
  return { ok: true };
}

/* POST /api/auth/otp/verify */
router.post('/otp/verify', authLimiter, async (req, res) => {
  const { target, code } = req.body || {};
  if (!target || !code) return res.status(400).json({ error: 'Target and OTP are required' });
  const check = await verifyStoredOtp(target, code, 'login');
  if (!check.ok) return res.status(check.status).json({ error: check.error });

  const user = await get('SELECT * FROM users WHERE lower(email) = lower(?) OR phone = ?', [target, target]);
  if (!user) return res.status(404).json({ error: 'Account not found' });
  if (!user.is_active) return res.status(403).json({ error: 'This account has been deactivated' });

  await clearAuthLimit(req);
  await run('UPDATE users SET last_login = ? WHERE id = ?', [new Date().toISOString(), user.id]);
  const clean = await formatAuthUser(user.id);
  await issueSession(res, clean, req);
  await audit({ ...req, user: clean }, 'LOGIN_OTP', 'users', user.id, 'OTP sign-in');
  res.json({ user: clean });
});

/* POST /api/auth/forgot-password */
router.post('/forgot-password', authLimiter, async (req, res) => {
  const { target } = req.body || {};
  const user = await get('SELECT * FROM users WHERE lower(email) = lower(?) OR phone = ?', [target, target]);
  if (!user) {
    if (isProduction) {
      return res.json({ message: 'If an account matches that email or phone, a reset code has been sent.' });
    }
    return res.status(404).json({ error: 'No account found' });
  }
  const otpCode = String(crypto.randomInt(100000, 1000000));
  await insert('INSERT INTO otps (target, code, purpose, expires_at, attempts) VALUES (?,?,?,?,0)', [
    String(target).trim().toLowerCase(),
    hashOtp(otpCode),
    'reset',
    new Date(Date.now() + 10 * 60000).toISOString(),
  ]);
  if (user.email) {
    await sendPasswordResetEmail({ to: user.email, name: user.name, otp: otpCode }).catch(() => {});
  }
  const response = {
    message: 'Password reset code generated and sent to your registered email.',
  };
  if (!isProduction) {
    response.demoMode = true;
    response.devOtp = otpCode;
  }
  res.json(response);
});

/* POST /api/auth/reset-password */
router.post('/reset-password', authLimiter, async (req, res) => {
  const { target, code, password } = req.body || {};
  if (!target || !code || !password) return res.status(400).json({ error: 'All fields are required' });
  if (String(password).length < 8) return res.status(400).json({ error: PASSWORD_REQUIREMENTS });
  const check = await verifyStoredOtp(target, code, 'reset');
  if (!check.ok) return res.status(check.status).json({ error: check.error });

  const user = await get('SELECT id FROM users WHERE lower(email) = lower(?) OR phone = ?', [target, target]);
  if (!user) return res.status(404).json({ error: 'Account not found' });

  await run('UPDATE users SET password = ? WHERE id = ?', [bcrypt.hashSync(password, 10), user.id]);
  await revokeAllUserRefreshTokens(user.id);
  await clearAuthLimit(req);
  res.json({ message: 'Password updated successfully. You can now sign in.' });
});

/* GET /api/auth/me */
router.get('/me', authRequired, async (req, res) => {
  const payload = await formatAuthUser(req.user.id, req.user.society_id);
  res.json({ user: payload });
});

/* PATCH /api/auth/profile */
router.patch('/profile', authRequired, async (req, res) => {
  const allowed = ['name', 'phone', 'emergency_contact', 'occupation', 'gender'];
  const fields = [];
  const values = [];
  for (const key of allowed) {
    if (req.body[key] !== undefined) {
      fields.push(`${key} = ?`);
      values.push(req.body[key]);
    }
  }
  if (req.body.avatar !== undefined) {
    const storedAvatar = req.body.avatar
      ? await persistMediaIfDataUrl(req.body.avatar, { societyId: req.user.society_id, uploadedBy: req.user.id })
      : null;
    fields.push('avatar = ?');
    values.push(storedAvatar);
  }
  if (req.body.notification_prefs && typeof req.body.notification_prefs === 'object') {
    fields.push('notification_prefs = ?');
    values.push(JSON.stringify(req.body.notification_prefs));
  }
  if (!fields.length) return res.status(400).json({ error: 'Nothing to update' });
  values.push(req.user.id);
  await run(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, values);
  await audit(req, 'UPDATE_PROFILE', 'users', req.user.id, 'Updated own profile');
  res.json({ user: await formatAuthUser(req.user.id, req.user.society_id), message: 'Profile updated' });
});

/* POST /api/auth/change-password */
router.post('/change-password', authRequired, async (req, res) => {
  const { current_password, new_password } = req.body || {};
  if (!current_password || !new_password) return res.status(400).json({ error: 'Current and new passwords are required' });
  if (String(new_password).length < 8) return res.status(400).json({ error: PASSWORD_REQUIREMENTS });
  const user = await get('SELECT * FROM users WHERE id = ?', [req.user.id]);
  if (!bcrypt.compareSync(current_password, user.password)) {
    return res.status(400).json({ error: 'Current password is incorrect' });
  }
  await run('UPDATE users SET password = ? WHERE id = ?', [bcrypt.hashSync(new_password, 10), req.user.id]);
  await revokeAllUserRefreshTokens(req.user.id);
  const clean = await formatAuthUser(req.user.id, req.user.society_id);
  await issueSession(res, clean, req);
  await audit(req, 'CHANGE_PASSWORD', 'users', req.user.id, 'Password changed');
  res.json({ message: 'Password changed successfully' });
});

/* GET /api/auth/directory — resident/intercom directory (flat-wise) */
router.get('/directory', authRequired, async (req, res) => {
  if (!req.user.society_id) return res.json({ directory: [] });
  const rows = await all(
    `SELECT f.id AS flat_id, f.block, f.flat_number, f.floor,
            COALESCE(u.name, f.owner_name) AS name, u.phone, u.email, u.role
     FROM flats f
     LEFT JOIN users u ON u.id = COALESCE(f.tenant_id, f.owner_id)
     WHERE f.society_id = ? AND f.status != 'vacant'
     ORDER BY f.block, f.floor, f.flat_number`,
    [req.user.society_id]
  );
  res.json({
    directory: rows.map((r) => ({
      ...r,
      flat: `${r.block}-${r.flat_number}`,
      phone: r.phone,
    })),
  });
});

export default router;
