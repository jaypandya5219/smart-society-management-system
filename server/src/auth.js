import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { all, get, insert, nowIso, run } from './db.js';
import { authenticatedLimiter } from './security/rateLimit.js';

/**
 * JWT signing keys are never hardcoded. Production must provide a strong
 * JWT_SECRET; development falls back to a per-process random key so a fresh
 * clone still runs without committing a shared secret.
 */
const configuredSecret = (process.env.JWT_SECRET || '').trim();
export const isProduction = process.env.NODE_ENV === 'production';

if (isProduction && !configuredSecret) {
  throw new Error('JWT_SECRET is required when NODE_ENV=production. Generate one with: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"');
}
if (configuredSecret && configuredSecret.length < 32) {
  if (isProduction) throw new Error('JWT_SECRET must be at least 32 characters long');
  console.warn('⚠️  JWT_SECRET is shorter than 32 characters. Use a stronger value before deployment.');
}
if (!configuredSecret) {
  console.warn('⚠️  JWT_SECRET is not set. Using an ephemeral development key; sessions reset when the server restarts.');
}

export const JWT_SECRET = configuredSecret || crypto.randomBytes(48).toString('hex');
export const ACCESS_COOKIE = 'ss_access';
export const REFRESH_COOKIE = 'ss_refresh';
export const ACCESS_TOKEN_EXPIRY = process.env.JWT_ACCESS_EXPIRY || '15m';
export const ACCESS_COOKIE_MAX_AGE_MS = Number.parseInt(process.env.JWT_ACCESS_COOKIE_MS || String(15 * 60 * 1000), 10);
export const REFRESH_TTL_DAYS = Math.max(1, Number.parseInt(process.env.JWT_REFRESH_DAYS || '30', 10) || 30);

export function signToken(user, expiresIn = ACCESS_TOKEN_EXPIRY) {
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
      societyId: user.society_id,
      flatId: user.flat_id ?? null,
      name: user.name,
    },
    JWT_SECRET,
    { expiresIn }
  );
}

export function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

export function hashRefreshToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

export function shouldUseSecureCookie(req) {
  if (process.env.COOKIE_SECURE === 'true') return true;
  if (process.env.COOKIE_SECURE === 'false') return false;
  if (!isProduction) return false;
  if (req?.secure || req?.headers?.['x-forwarded-proto'] === 'https') return true;
  return (process.env.CLIENT_ORIGIN || '').split(',').some((o) => o.trim().startsWith('https://'));
}

export function extractAccessToken(req) {
  const cookieToken = req.cookies?.[ACCESS_COOKIE];
  if (cookieToken && typeof cookieToken === 'string') return cookieToken;
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : null;
}

export async function getUserMemberships(userId) {
  return all(
    `SELECT m.id, m.user_id, m.society_id, m.role, m.flat_id, m.is_default, m.is_active,
            s.name AS society_name, s.code AS society_code, s.city AS society_city,
            f.block, f.flat_number, f.type AS flat_type
     FROM user_memberships m
     JOIN societies s ON s.id = m.society_id
     LEFT JOIN flats f ON f.id = m.flat_id
     WHERE m.user_id = ? AND m.is_active = 1
     ORDER BY m.is_default DESC, m.id ASC`,
    [userId]
  );
}

export async function loadUserWithSociety(userId, preferredSocietyId = null) {
  const baseUser = await get('SELECT * FROM users WHERE id = ?', [userId]);
  if (!baseUser) return null;

  const memberships = await getUserMemberships(userId);
  let active = null;

  if (preferredSocietyId != null) {
    const targetId = Number(preferredSocietyId);
    active = memberships.find((m) => Number(m.society_id) === targetId) || null;
    // Allow superadmin to switch/inspect any society cleanly even without explicit membership.
    if (!active && baseUser.role === 'superadmin') {
      const soc = await get('SELECT id, name, code, city FROM societies WHERE id = ?', [targetId]);
      if (soc) {
        active = {
          society_id: soc.id,
          role: 'superadmin',
          flat_id: null,
          society_name: soc.name,
          society_code: soc.code,
          society_city: soc.city,
          block: null,
          flat_number: null,
          flat_type: null,
        };
      }
    }
  }

  if (!active && memberships.length > 0) {
    active = memberships.find((m) => Number(m.society_id) === Number(baseUser.society_id)) || memberships[0];
  }

  if (!active && baseUser.society_id) {
    const row = await get(
      `SELECT f.block, f.flat_number, f.type AS flat_type,
              s.name AS society_name, s.code AS society_code, s.city AS society_city
       FROM societies s
       LEFT JOIN flats f ON f.id = ?
       WHERE s.id = ?`,
      [baseUser.flat_id || null, baseUser.society_id]
    );
    active = row
      ? { society_id: baseUser.society_id, role: baseUser.role, flat_id: baseUser.flat_id, ...row }
      : null;
  }

  const user = { ...baseUser };
  delete user.password;
  user.notification_prefs = safeJson(user.notification_prefs, {});
  if (active) {
    user.society_id = active.society_id;
    user.role = active.role || user.role;
    user.flat_id = active.flat_id ?? null;
    user.society_name = active.society_name;
    user.society_code = active.society_code;
    user.society_city = active.society_city;
    user.block = active.block ?? null;
    user.flat_number = active.flat_number ?? null;
    user.flat_type = active.flat_type ?? null;
  }
  user.memberships = memberships;
  return user;
}

export function setSessionCookies(res, accessToken, refreshToken, req) {
  const secure = shouldUseSecureCookie(req);
  const refreshMaxAge = REFRESH_TTL_DAYS * 86_400_000;
  res.cookie(ACCESS_COOKIE, accessToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: ACCESS_COOKIE_MAX_AGE_MS,
  });
  if (refreshToken) {
    res.cookie(REFRESH_COOKIE, refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure,
      path: '/api/auth',
      maxAge: refreshMaxAge,
    });
  }
}

export function clearSessionCookies(res, req) {
  const secure = shouldUseSecureCookie(req);
  res.clearCookie(ACCESS_COOKIE, { httpOnly: true, sameSite: 'lax', secure, path: '/' });
  res.clearCookie(REFRESH_COOKIE, { httpOnly: true, sameSite: 'lax', secure, path: '/api/auth' });
}

export async function issueSession(res, user, req) {
  const accessToken = signToken(user);
  const rawRefresh = crypto.randomBytes(48).toString('hex');
  const tokenHash = hashRefreshToken(rawRefresh);
  const expiresAt = new Date(Date.now() + REFRESH_TTL_DAYS * 86_400_000).toISOString();

  await insert(
    `INSERT INTO refresh_tokens (user_id, token_hash, society_id, user_agent, ip, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      user.id,
      tokenHash,
      user.society_id ?? null,
      String(req?.headers?.['user-agent'] || '').slice(0, 250),
      String(req?.ip || req?.socket?.remoteAddress || '').slice(0, 64),
      expiresAt,
    ]
  );

  setSessionCookies(res, accessToken, rawRefresh, req);
  return { accessToken, refreshToken: rawRefresh };
}

export async function rotateRefreshSession(rawRefresh, res, req) {
  if (!rawRefresh || typeof rawRefresh !== 'string') return null;
  const tokenHash = hashRefreshToken(rawRefresh);
  const row = await get('SELECT * FROM refresh_tokens WHERE token_hash = ?', [tokenHash]);
  if (!row) return null;

  if (row.revoked_at) {
    // Token reuse detected — revoke every refresh session for this account immediately.
    await run('UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [nowIso(), row.user_id]);
    clearSessionCookies(res, req);
    return null;
  }

  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await run('UPDATE refresh_tokens SET revoked_at = ? WHERE id = ?', [nowIso(), row.id]);
    clearSessionCookies(res, req);
    return null;
  }

  await run('UPDATE refresh_tokens SET revoked_at = ? WHERE id = ?', [nowIso(), row.id]);
  const user = await loadUserWithSociety(row.user_id, row.society_id);
  if (!user || !user.is_active) {
    clearSessionCookies(res, req);
    return null;
  }

  const session = await issueSession(res, user, req);
  return { user, ...session };
}

export async function revokeRefreshToken(rawRefresh) {
  if (!rawRefresh || typeof rawRefresh !== 'string') return;
  await run(
    'UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL',
    [nowIso(), hashRefreshToken(rawRefresh)]
  );
}

export async function revokeAllUserRefreshTokens(userId) {
  await run(
    'UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL',
    [nowIso(), userId]
  );
}

export async function authRequired(req, res, next) {
  let user;
  try {
    const token = extractAccessToken(req);
    if (!token) return res.status(401).json({ error: 'Authentication required' });

    const payload = verifyToken(token);
    user = await loadUserWithSociety(payload.sub, payload.societyId);
    if (!user) return res.status(401).json({ error: 'Account not found' });
    if (!user.is_active) return res.status(403).json({ error: 'Account is deactivated' });

    req.user = user;
  } catch {
    return res.status(401).json({ error: 'Session expired. Please sign in again.' });
  }

  return authenticatedLimiter(req, res, next);
}

export const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return res.status(403).json({ error: 'You do not have permission to perform this action' });
  }
  next();
};

export const canManageSociety = requireRole('admin', 'committee');
export const canAdmin = requireRole('admin');

export function publicUser(user) {
  if (!user) return null;
  const { password, ...rest } = user;
  if (typeof rest.notification_prefs === 'string') {
    rest.notification_prefs = safeJson(rest.notification_prefs, {});
  }
  return rest;
}

export function safeJson(value, fallback = null) {
  try {
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}
