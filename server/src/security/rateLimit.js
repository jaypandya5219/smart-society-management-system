/**
 * Configurable distributed rate limiting with exponential backoff.
 *
 * Uses Redis atomic Lua script when REDIS_URL is configured (shared across
 * horizontal API replicas), and falls back transparently to an in-memory Map
 * during local development or if Redis is temporarily unavailable.
 *
 * Three planes are protected:
 *   - authentication endpoints  -> per-IP + per-account buckets
 *   - public endpoints          -> per-IP bucket
 *   - authenticated API calls   -> per-user + per-IP buckets
 *
 * Limits never lock an account out permanently. A bucket that exceeds its
 * budget is paused for an exponentially increasing (and capped) cool-down and
 * every response advertises Retry-After so clients can back off gracefully.
 */

import { getRedisClient } from '../redis.js';

const BUCKETS = new Map();
const REDIS_PREFIX = 'ss:rl:';

const integer = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const bool = (value, fallback = true) => {
  if (value === undefined || value === '') return fallback;
  return !['0', 'false', 'no', 'off'].includes(String(value).toLowerCase());
};

export const rateLimitConfig = {
  enabled: bool(process.env.RATE_LIMIT_ENABLED, true),
  authWindowMs: integer(process.env.AUTH_RATE_WINDOW_MS, 15 * 60 * 1000),
  authIpMax: integer(process.env.AUTH_RATE_IP_MAX, 60),
  authAccountMax: integer(process.env.AUTH_RATE_ACCOUNT_MAX, 5),
  authBackoffMs: integer(process.env.AUTH_RATE_BACKOFF_MS, 30 * 1000),
  authBackoffMaxMs: integer(process.env.AUTH_RATE_BACKOFF_MAX_MS, 15 * 60 * 1000),
  publicWindowMs: integer(process.env.PUBLIC_RATE_WINDOW_MS, 15 * 60 * 1000),
  publicMax: integer(process.env.PUBLIC_RATE_MAX, 240),
  authenticatedWindowMs: integer(process.env.AUTHENTICATED_RATE_WINDOW_MS, 15 * 60 * 1000),
  authenticatedUserMax: integer(process.env.AUTHENTICATED_RATE_USER_MAX, 900),
  authenticatedIpMax: integer(process.env.AUTHENTICATED_RATE_IP_MAX, 1800),
  authenticatedBackoffMs: integer(process.env.AUTHENTICATED_RATE_BACKOFF_MS, 15 * 1000),
  authenticatedBackoffMaxMs: integer(process.env.AUTHENTICATED_RATE_BACKOFF_MAX_MS, 5 * 60 * 1000),
  generalWindowMs: integer(process.env.GENERAL_RATE_WINDOW_MS, 15 * 60 * 1000),
  generalMax: integer(process.env.GENERAL_RATE_MAX, 1800),
  aiWindowMs: integer(process.env.AI_RATE_WINDOW_MS, 15 * 60 * 1000),
  aiMax: integer(process.env.AI_RATE_MAX, 120),
  cleanupIntervalMs: integer(process.env.RATE_LIMIT_CLEANUP_MS, 5 * 60 * 1000),
};

export function clientIp(req) {
  const raw = req.ip || req.socket?.remoteAddress || 'unknown';
  return String(raw).replace(/^::ffff:/, '');
}

function accountKey(req) {
  const raw = req.body?.email || req.body?.target || req.body?.admin_email;
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function bucket(key, windowMs, now) {
  let entry = BUCKETS.get(key);
  if (!entry) {
    entry = {
      count: 0,
      resetAt: now + windowMs,
      blockedUntil: 0,
      strikes: 0,
      lastStrikeAt: 0,
      lastSeenAt: now,
    };
    BUCKETS.set(key, entry);
  }
  return entry;
}

function consumeMemory(key, max, windowMs, backoffMs, maxBackoffMs) {
  const now = Date.now();
  const entry = bucket(key, windowMs, now);
  entry.lastSeenAt = now;

  if (entry.blockedUntil > now) {
    return {
      allowed: false,
      limit: max,
      remaining: 0,
      resetAt: entry.blockedUntil,
      retryAfter: Math.max(1, Math.ceil((entry.blockedUntil - now) / 1000)),
    };
  }

  if (now >= entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + windowMs;
    if (entry.strikes > 0 && now - entry.lastStrikeAt > 24 * 60 * 60 * 1000) {
      entry.strikes = Math.max(0, entry.strikes - 1);
      entry.lastStrikeAt = now;
    }
  }

  entry.count += 1;

  if (entry.count > max) {
    entry.strikes += 1;
    entry.lastStrikeAt = now;
    const exponent = Math.min(entry.strikes - 1, 10);
    const delay = Math.min(maxBackoffMs, backoffMs * 2 ** exponent);
    entry.count = 0;
    entry.blockedUntil = now + delay;
    entry.resetAt = entry.blockedUntil;
    return {
      allowed: false,
      limit: max,
      remaining: 0,
      resetAt: entry.blockedUntil,
      retryAfter: Math.max(1, Math.ceil(delay / 1000)),
    };
  }

  return {
    allowed: true,
    limit: max,
    remaining: Math.max(0, max - entry.count),
    resetAt: entry.resetAt,
    retryAfter: 0,
  };
}

// Atomic Redis sliding-window + exponential-backoff Lua script.
const CONSUME_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local max = tonumber(ARGV[2])
local windowMs = tonumber(ARGV[3])
local backoffMs = tonumber(ARGV[4])
local maxBackoffMs = tonumber(ARGV[5])

local vals = redis.call('HMGET', key, 'count', 'resetAt', 'blockedUntil', 'strikes', 'lastStrikeAt')
local count = tonumber(vals[1]) or 0
local resetAt = tonumber(vals[2]) or (now + windowMs)
local blockedUntil = tonumber(vals[3]) or 0
local strikes = tonumber(vals[4]) or 0
local lastStrikeAt = tonumber(vals[5]) or 0

if blockedUntil > now then
  local retry = math.max(1, math.ceil((blockedUntil - now) / 1000))
  return {0, max, 0, blockedUntil, retry}
end

if now >= resetAt then
  count = 0
  resetAt = now + windowMs
  if strikes > 0 and (now - lastStrikeAt) > 86400000 then
    strikes = math.max(0, strikes - 1)
    lastStrikeAt = now
  end
end

count = count + 1
local ttlMs = math.max(windowMs, maxBackoffMs, 86400000)

if count > max then
  strikes = strikes + 1
  lastStrikeAt = now
  local exponent = math.min(strikes - 1, 10)
  local delay = math.min(maxBackoffMs, backoffMs * (2 ^ exponent))
  count = 0
  blockedUntil = now + delay
  resetAt = blockedUntil
  redis.call('HSET', key, 'count', count, 'resetAt', resetAt, 'blockedUntil', blockedUntil, 'strikes', strikes, 'lastStrikeAt', lastStrikeAt)
  redis.call('PEXPIRE', key, ttlMs)
  local retry = math.max(1, math.ceil(delay / 1000))
  return {0, max, 0, blockedUntil, retry}
end

redis.call('HSET', key, 'count', count, 'resetAt', resetAt, 'blockedUntil', blockedUntil, 'strikes', strikes, 'lastStrikeAt', lastStrikeAt)
redis.call('PEXPIRE', key, ttlMs)
return {1, max, math.max(0, max - count), resetAt, 0}
`;

async function consume(key, max, windowMs, backoffMs, maxBackoffMs) {
  const redis = getRedisClient();
  if (redis) {
    try {
      const now = Date.now();
      const res = await redis.eval(
        CONSUME_LUA,
        1,
        `${REDIS_PREFIX}${key}`,
        now,
        max,
        windowMs,
        backoffMs,
        maxBackoffMs
      );
      if (Array.isArray(res) && res.length >= 5) {
        return {
          allowed: Number(res[0]) === 1,
          limit: Number(res[1]),
          remaining: Number(res[2]),
          resetAt: Number(res[3]),
          retryAfter: Number(res[4]),
        };
      }
    } catch (err) {
      if (process.env.NODE_ENV !== 'test') {
        console.warn('[rateLimit] Redis fallback to memory:', err.message);
      }
    }
  }
  return consumeMemory(key, max, windowMs, backoffMs, maxBackoffMs);
}

function headers(res, result) {
  res.setHeader('RateLimit-Limit', String(result.limit));
  res.setHeader('RateLimit-Remaining', String(result.remaining));
  res.setHeader('RateLimit-Reset', String(Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000))));
}

function reject(res, result) {
  headers(res, result);
  res.setHeader('Retry-After', String(result.retryAfter));
  return res.status(429).json({
    error: 'Too many requests. Please wait a moment and try again.',
    code: 'RATE_LIMITED',
    retryAfter: result.retryAfter,
  });
}

function run(req, res, next, specs) {
  if (!rateLimitConfig.enabled) return next();

  Promise.all(
    specs.map(async (spec) => ({
      name: spec.name,
      key: spec.key,
      result: await consume(spec.key, spec.max, spec.windowMs, spec.backoffMs, spec.maxBackoffMs),
    }))
  )
    .then((results) => {
      const blocked = results.find((item) => !item.result.allowed);
      if (blocked) {
        req.rateLimit = { results, blocked: blocked.name };
        return reject(res, blocked.result);
      }

      const tightest = results.reduce((a, b) => (a.result.remaining <= b.result.remaining ? a : b));
      headers(res, tightest.result);
      req.rateLimit = { results, primaryKey: tightest.key, accountKey: null };
      return next();
    })
    .catch(next);
}

/* ---------------------------------------------------------------- */
/* Authentication: strict per-account + per-IP                       */
/* ---------------------------------------------------------------- */
export function authLimiter(req, res, next) {
  const ip = clientIp(req);
  const account = accountKey(req);
  const specs = [
    {
      name: 'auth-ip',
      key: `auth:ip:${ip}`,
      max: rateLimitConfig.authIpMax,
      windowMs: rateLimitConfig.authWindowMs,
      backoffMs: rateLimitConfig.authBackoffMs,
      maxBackoffMs: rateLimitConfig.authBackoffMaxMs,
    },
  ];
  if (account) {
    specs.push({
      name: 'auth-account',
      key: `auth:account:${account}`,
      max: rateLimitConfig.authAccountMax,
      windowMs: rateLimitConfig.authWindowMs,
      backoffMs: rateLimitConfig.authBackoffMs,
      maxBackoffMs: rateLimitConfig.authBackoffMaxMs,
    });
  }
  return run(req, res, next, specs);
}

/** Clear an account's auth bucket after a verified password/OTP. */
export async function clearAuthLimit(req) {
  const account = accountKey(req);
  if (!account) return;
  const bucketKey = `auth:account:${account}`;
  BUCKETS.delete(bucketKey);
  const redis = getRedisClient();
  if (redis) {
    try {
      await redis.del(`${REDIS_PREFIX}${bucketKey}`);
    } catch {
      // Best-effort clear; ignore transient Redis error.
    }
  }
}

/* ---------------------------------------------------------------- */
/* Public: moderate per-IP                                           */
/* ---------------------------------------------------------------- */
export function publicLimiter(req, res, next) {
  return run(req, res, next, [{
    name: 'public-ip',
    key: `public:ip:${clientIp(req)}`,
    max: rateLimitConfig.publicMax,
    windowMs: rateLimitConfig.publicWindowMs,
    backoffMs: rateLimitConfig.authBackoffMs,
    maxBackoffMs: rateLimitConfig.authBackoffMaxMs,
  }]);
}

/* ---------------------------------------------------------------- */
/* Authenticated: per-user + per-IP                                  */
/* ---------------------------------------------------------------- */
export function authenticatedLimiter(req, res, next) {
  const ip = clientIp(req);
  const userId = req.user?.id;
  const specs = [{
    name: 'authenticated-ip',
    key: `api:ip:${ip}`,
    max: rateLimitConfig.authenticatedIpMax,
    windowMs: rateLimitConfig.authenticatedWindowMs,
    backoffMs: rateLimitConfig.authenticatedBackoffMs,
    maxBackoffMs: rateLimitConfig.authenticatedBackoffMaxMs,
  }];
  if (userId) {
    specs.unshift({
      name: 'authenticated-user',
      key: `api:user:${userId}`,
      max: rateLimitConfig.authenticatedUserMax,
      windowMs: rateLimitConfig.authenticatedWindowMs,
      backoffMs: rateLimitConfig.authenticatedBackoffMs,
      maxBackoffMs: rateLimitConfig.authenticatedBackoffMaxMs,
    });
  }
  return run(req, res, next, specs);
}

/* ---------------------------------------------------------------- */
/* General API + expensive AI endpoints                              */
/* ---------------------------------------------------------------- */
export function generalApiLimiter(req, res, next) {
  return run(req, res, next, [{
    name: 'api-ip',
    key: `general:ip:${clientIp(req)}`,
    max: rateLimitConfig.generalMax,
    windowMs: rateLimitConfig.generalWindowMs,
    backoffMs: rateLimitConfig.authenticatedBackoffMs,
    maxBackoffMs: rateLimitConfig.authenticatedBackoffMaxMs,
  }]);
}

export function aiLimiter(req, res, next) {
  const userId = req.user?.id || clientIp(req);
  return run(req, res, next, [{
    name: 'ai-user',
    key: `ai:user:${userId}`,
    max: rateLimitConfig.aiMax,
    windowMs: rateLimitConfig.aiWindowMs,
    backoffMs: rateLimitConfig.authenticatedBackoffMs,
    maxBackoffMs: rateLimitConfig.authenticatedBackoffMaxMs,
  }]);
}

/* ---------------------------------------------------------------- */
/* Housekeeping and test helpers                                     */
/* ---------------------------------------------------------------- */
const cleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of BUCKETS) {
    const quietFor = now - entry.lastSeenAt;
    const stale = entry.blockedUntil < now && entry.resetAt < now && quietFor > 60 * 60 * 1000;
    if (stale) BUCKETS.delete(key);
  }
}, rateLimitConfig.cleanupIntervalMs);
if (typeof cleanup.unref === 'function') cleanup.unref();

export async function resetAllRateLimits() {
  BUCKETS.clear();
  const redis = getRedisClient();
  if (redis) {
    try {
      const keys = await redis.keys(`${REDIS_PREFIX}*`);
      if (keys.length) await redis.del(...keys);
    } catch {
      // Ignore during shutdown/tests.
    }
  }
}

export function rateLimitSnapshot() {
  return [...BUCKETS.entries()].map(([key, value]) => ({ key, ...value }));
}
