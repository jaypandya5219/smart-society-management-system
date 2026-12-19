import Redis from 'ioredis';

const isProduction = process.env.NODE_ENV === 'production';
const redisUrl = (process.env.REDIS_URL || '').trim();
const allowMemoryInProd = ['1', 'true', 'yes'].includes(
  String(process.env.ALLOW_IN_MEMORY_STORE || '').toLowerCase()
);

if (isProduction && !redisUrl && !allowMemoryInProd) {
  throw new Error(
    'REDIS_URL is required when NODE_ENV=production for distributed rate limiting and Socket.io clustering. Set REDIS_URL=redis://... (or ALLOW_IN_MEMORY_STORE=true for single-node evaluation).'
  );
}

let client = null;
let pubClient = null;
let subClient = null;
let redisReady = false;

export function isRedisConfigured() {
  return Boolean(redisUrl);
}

export function isRedisReady() {
  return Boolean(client && redisReady && client.status === 'ready');
}

function makeRedis(name) {
  const instance = new Redis(redisUrl, {
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
    retryStrategy(times) {
      return Math.min(times * 250, 5000);
    },
  });
  instance.on('ready', () => {
    if (name === 'primary') redisReady = true;
  });
  instance.on('error', (err) => {
    if (name === 'primary') redisReady = false;
    console.warn(`Redis (${name}) error:`, err.message);
  });
  instance.on('end', () => {
    if (name === 'primary') redisReady = false;
  });
  return instance;
}

export async function initRedis() {
  if (!redisUrl) return null;
  if (!client) {
    client = makeRedis('primary');
    try {
      await client.ping();
      redisReady = true;
    } catch (err) {
      console.warn('Redis unavailable at startup; continuing with fallback until connected:', err.message);
    }
  }
  return client;
}

export function getRedisClient() {
  return isRedisReady() ? client : null;
}

export async function getSocketRedisClients() {
  if (!redisUrl) return null;
  if (!pubClient) pubClient = makeRedis('socket-pub');
  if (!subClient) subClient = pubClient.duplicate();
  try {
    await Promise.all([pubClient.ping(), subClient.ping()]);
    return { pubClient, subClient };
  } catch (err) {
    console.warn('Socket.io Redis adapter skipped (Redis unreachable):', err.message);
    return null;
  }
}

export async function redisHealth() {
  if (!redisUrl) {
    return { ok: true, mode: 'in-memory', configured: false };
  }
  try {
    const start = Date.now();
    await client.ping();
    return { ok: true, mode: 'redis', configured: true, latencyMs: Date.now() - start };
  } catch (err) {
    return { ok: false, mode: 'redis', configured: true, error: err.message };
  }
}

export async function closeRedis() {
  const targets = [client, pubClient, subClient].filter(Boolean);
  client = null;
  pubClient = null;
  subClient = null;
  redisReady = false;
  await Promise.allSettled(targets.map((c) => c.quit()));
}
