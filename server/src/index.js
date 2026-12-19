import './env.js';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { Server } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import {
  closeDb,
  dbEngine,
  dbHealth,
  ensureMembershipsSeeded,
  get,
  initSchema,
} from './db.js';
import { closeRedis, getSocketRedisClients, initRedis, redisHealth } from './redis.js';
import { ACCESS_COOKIE, loadUserWithSociety, verifyToken } from './auth.js';
import { setIo } from './realtime.js';
import { asyncHandler } from './security/asyncRouter.js';
import { validateRequest } from './security/validation.js';
import { generalApiLimiter, publicLimiter } from './security/rateLimit.js';
import { mailerHealth } from './services/mailer.js';
import { getPaymentConfig, isRazorpayConfigured } from './services/payments.js';

import authRoutes from './routes/auth.js';
import visitorRoutes from './routes/visitors.js';
import billingRoutes from './routes/billing.js';
import complaintRoutes from './routes/complaints.js';
import noticeRoutes from './routes/notices.js';
import amenityRoutes from './routes/amenities.js';
import pollRoutes from './routes/polls.js';
import communityRoutes from './routes/community.js';
import notificationRoutes from './routes/notifications.js';
import emergencyRoutes from './routes/emergency.js';
import parkingRoutes from './routes/parking.js';
import adminRoutes from './routes/admin.js';
import dashboardRoutes from './routes/dashboard.js';
import aiRoutes from './routes/ai.js';
import mediaRoutes from './routes/media.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProduction = process.env.NODE_ENV === 'production';

/* ------------------------------------------------------------------ */
/* Network policy                                                      */
/* ------------------------------------------------------------------ */
const DEFAULT_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5000',
  'http://127.0.0.1:5000',
];
const configuredOrigins = (process.env.CLIENT_ORIGIN || '')
  .split(',')
  .map((origin) => origin.trim().replace(/\/$/, ''))
  .filter(Boolean);

if (isProduction && !configuredOrigins.length) {
  throw new Error('CLIENT_ORIGIN is required when NODE_ENV=production (comma-separated https origins).');
}
if (configuredOrigins.includes('*')) {
  throw new Error('CLIENT_ORIGIN must be an explicit allow-list, not "*".');
}
const allowedOrigins = configuredOrigins.length ? configuredOrigins : DEFAULT_ORIGINS;

function originAllowed(origin) {
  if (!origin) return true;
  return allowedOrigins.includes(origin.replace(/\/$/, ''));
}

function parseCookieHeader(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

const corsOptions = {
  origin(origin, callback) {
    callback(null, originAllowed(origin));
  },
  credentials: true,
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
  exposedHeaders: ['X-Request-Id', 'RateLimit-Limit', 'RateLimit-Remaining', 'RateLimit-Reset', 'Retry-After'],
  maxAge: 600,
};

export const app = express();
export const server = http.createServer(app);
export const io = new Server(server, {
  cors: {
    origin: (origin, callback) => callback(null, originAllowed(origin)),
    methods: ['GET', 'POST'],
    credentials: true,
  },
  maxHttpBufferSize: 100_000,
  pingTimeout: 25_000,
  pingInterval: 20_000,
  allowEIO3: false,
});
setIo(io);

io.use(async (socket, next) => {
  try {
    let token = socket.handshake.auth?.token;
    if (!token && socket.handshake.headers?.cookie) {
      const cookies = parseCookieHeader(socket.handshake.headers.cookie);
      token = cookies[ACCESS_COOKIE];
    }
    if (!token || typeof token !== 'string' || token.length > 4096) {
      return next(new Error('Authentication required'));
    }
    const payload = verifyToken(token);
    const user = await loadUserWithSociety(payload.sub, payload.societyId);
    if (!user || !user.is_active) return next(new Error('Account is not active'));

    socket.userId = user.id;
    socket.societyId = user.society_id;
    socket.userRole = user.role;
    return next();
  } catch {
    return next(new Error('Invalid session'));
  }
});

io.on('connection', (socket) => {
  socket.join(`user:${socket.userId}`);
  if (socket.societyId) socket.join(`society:${socket.societyId}`);
  socket.emit('connected', { message: 'Real-time connection established' });
  socket.on('disconnect', () => {});
});

app.disable('x-powered-by');
if (process.env.TRUST_PROXY) {
  const hopCount = Number(process.env.TRUST_PROXY);
  app.set('trust proxy', Number.isInteger(hopCount) && hopCount >= 1 ? hopCount : process.env.TRUST_PROXY);
}

/* ------------------------------------------------------------------ */
/* Secure defaults, request IDs and structured request logging         */
/* ------------------------------------------------------------------ */
const razorpayEnabled = isRazorpayConfigured();
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      formAction: ["'self'"],
      frameAncestors: ["'self'"],
      frameSrc: razorpayEnabled ? ["'self'", 'https://api.razorpay.com'] : ["'self'"],
      imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
      objectSrc: ["'none'"],
      scriptSrc: razorpayEnabled ? ["'self'", 'https://checkout.razorpay.com'] : ["'self'"],
      scriptSrcAttr: ["'none'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      connectSrc: razorpayEnabled
        ? ["'self'", 'ws:', 'wss:', 'https://api.razorpay.com', 'https://lumberjack.razorpay.com']
        : ["'self'", 'ws:', 'wss:'],
      upgradeInsecureRequests: null,
    },
  },
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'same-origin' },
  hsts: isProduction ? { maxAge: 31_536_000, includeSubDomains: true, preload: true } : false,
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
}));

app.use((req, res, next) => {
  const supplied = req.get('x-request-id');
  const validSupplied = typeof supplied === 'string' && /^[A-Za-z0-9._-]{8,64}$/.test(supplied);
  req.id = validSupplied ? supplied : crypto.randomUUID();
  res.setHeader('X-Request-Id', req.id);
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

  if (process.env.NODE_ENV !== 'test') {
    const started = process.hrtime.bigint();
    res.on('finish', () => {
      const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
      const requestPath = (req.originalUrl || req.url || '').split('?')[0];
      console.log(
        `${new Date().toISOString()} ${req.method} ${requestPath} ${res.statusCode} ${elapsedMs.toFixed(1)}ms req=${req.id}`
      );
    });
  }
  next();
});

app.use(cors(corsOptions));
app.use(cookieParser());
app.use(express.json({
  limit: '8mb',
  strict: true,
  verify(req, _res, buf) {
    if ((req.originalUrl || '').startsWith('/api/billing/webhook')) {
      req.rawBody = buf;
    }
  },
}));

/* Every /api request passes through rate limiting and strict validation. */
app.use('/api', generalApiLimiter);
app.use(validateRequest);

/* ------------------------------------------------------------------ */
/* API routes                                                          */
/* ------------------------------------------------------------------ */
app.get('/api/health', publicLimiter, asyncHandler(async (req, res) => {
  const societies = (await get('SELECT COUNT(*) AS c FROM societies'))?.c || 0;
  const users = (await get('SELECT COUNT(*) AS c FROM users'))?.c || 0;
  res.json({
    ok: true,
    service: 'Smart Society API',
    version: '2.0.0',
    engine: dbEngine,
    time: new Date().toISOString(),
    societies,
    users,
  });
}));

app.get('/api/ready', publicLimiter, asyncHandler(async (req, res) => {
  const [db, redis, mail] = await Promise.all([dbHealth(), redisHealth(), mailerHealth()]);
  const ready = Boolean(db.ok && (redis.ok || !redis.configured));
  res.status(ready ? 200 : 503).json({
    ready,
    db,
    redis,
    mail,
    payment: getPaymentConfig().provider,
    time: new Date().toISOString(),
  });
}));

app.use('/api/auth', authRoutes);
app.use('/api/visitors', visitorRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api/complaints', complaintRoutes);
app.use('/api/notices', noticeRoutes);
app.use('/api/amenities', amenityRoutes);
app.use('/api/polls', pollRoutes);
app.use('/api/community', communityRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/emergency', emergencyRoutes);
app.use('/api/parking', parkingRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/media', mediaRoutes);

app.use('/api', (req, res) => res.status(404).json({ error: 'API endpoint not found', code: 'NOT_FOUND' }));

/* ------------------------------------------------------------------ */
/* Built client                                                        */
/* ------------------------------------------------------------------ */
const clientDist = path.join(__dirname, '..', '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist, {
    index: false,
    dotfiles: 'deny',
    fallthrough: true,
    setHeaders(res, filePath) {
      if (filePath.endsWith('.html')) {
        res.setHeader('Cache-Control', 'no-store');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
    },
  }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
    return res.sendFile(path.join(clientDist, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res.json({
      message: 'Smart Society API is running.',
      docs: 'Use the Vite dev server at http://localhost:5173 for the UI.',
      health: '/api/health',
      ready: '/api/ready',
    });
  });
}

/* ------------------------------------------------------------------ */
/* Safe error handling: logs carry detail, responses never do          */
/* ------------------------------------------------------------------ */
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);

  const requestId = req.id || crypto.randomUUID();
  const requestPath = (req.originalUrl || req.url || '').split('?')[0];

  if (err.type === 'entity.too.large') {
    console.warn(`${new Date().toISOString()} payload_too_large ${req.method} ${requestPath} req=${requestId}`);
    return res.status(413).json({
      error: 'That file is too large. Please choose a smaller image.',
      code: 'PAYLOAD_TOO_LARGE',
      requestId,
    });
  }
  if (err instanceof SyntaxError && 'body' in err) {
    console.warn(`${new Date().toISOString()} invalid_json ${req.method} ${requestPath} req=${requestId}`);
    return res.status(400).json({ error: 'Invalid request body', code: 'INVALID_JSON', requestId });
  }
  if (err.status && Number(err.status) >= 400 && Number(err.status) < 500) {
    return res.status(Number(err.status)).json({
      error: err.message,
      code: err.code || 'REQUEST_ERROR',
      requestId,
    });
  }
  if (err.status && Number(err.status) >= 500 && Number(err.status) < 599) {
    console.error(`${new Date().toISOString()} service_error ${req.method} ${requestPath} req=${requestId}: ${err.message}`);
    return res.status(Number(err.status)).json({
      error: err.message,
      code: err.code || 'SERVICE_ERROR',
      requestId,
    });
  }

  console.error(`${new Date().toISOString()} unhandled_error ${req.method} ${requestPath} req=${requestId}`);
  console.error(err.stack || err);
  return res.status(500).json({
    error: 'Something went wrong. Please try again.',
    code: 'INTERNAL_ERROR',
    requestId,
  });
});

/* ------------------------------------------------------------------ */
/* Lifecycle                                                           */
/* ------------------------------------------------------------------ */
export async function initializeBackend({ autoSeed = true } = {}) {
  await initSchema();

  const existing = await get('SELECT COUNT(*) AS c FROM users');
  const shouldSeed =
    process.env.AUTO_SEED === 'true' ||
    (autoSeed && !isProduction && process.env.NODE_ENV !== 'test' && (existing?.c || 0) === 0);

  if (shouldSeed && (existing?.c || 0) === 0) {
    console.log('⏳ Empty database detected — seeding initial demo dataset...');
    const { seedDatabase } = await import('./seed.js');
    await seedDatabase({ force: false });
  }

  await ensureMembershipsSeeded();
  await initRedis();

  const redisClients = await getSocketRedisClients();
  if (redisClients) {
    io.adapter(createAdapter(redisClients.pubClient, redisClients.subClient));
  }
}

export async function startServer({ port = Number(process.env.PORT) || 5000, autoSeed = true } = {}) {
  await initializeBackend({ autoSeed });
  await new Promise((resolve) => server.listen(port, resolve));

  if (process.env.NODE_ENV !== 'test') {
    console.log('');
    console.log('  ╭─────────────────────────────────────────────────────╮');
    console.log('  │   🏘️  SMART SOCIETY MANAGEMENT SYSTEM                │');
    console.log('  │   Production-Ready Multi-Society SaaS Platform      │');
    console.log('  ╰─────────────────────────────────────────────────────╯');
    console.log(`  API ready     →  http://localhost:${port}/api/health`);
    console.log(`  Readiness     →  http://localhost:${port}/api/ready`);
    console.log(`  DB engine     →  ${dbEngine}`);
    console.log(`  Environment   →  ${process.env.NODE_ENV || 'development'}`);
    console.log(`  CORS origins  →  ${allowedOrigins.join(', ')}`);
    console.log(`  JWT secret    →  ${process.env.JWT_SECRET ? 'configured' : 'ephemeral (development)'}`);
    console.log('');
  }
  return server;
}

export async function stopServer() {
  io.close();
  if (server.listening) {
    await new Promise((resolve) => server.close(resolve));
  }
  await closeRedis();
  await closeDb();
}

let shuttingDown = false;
async function handleShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n${signal} received. Shutting down gracefully...`);
  await stopServer();
  process.exit(0);
}

if (process.argv[1] && process.argv[1].endsWith('index.js')) {
  process.on('SIGINT', () => handleShutdown('SIGINT'));
  process.on('SIGTERM', () => handleShutdown('SIGTERM'));
  startServer().catch((err) => {
    console.error('❌ Failed to start server:', err);
    process.exit(1);
  });
}

export default server;
