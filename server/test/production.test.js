import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartsociety-test-'));
const tmpDb = path.join(tmpDir, 'test.db');
const tmpMediaDir = path.join(tmpDir, 'uploads');

process.env.NODE_ENV = 'test';
process.env.SQLITE_PATH = tmpDb;
process.env.MEDIA_DIR = tmpMediaDir;
process.env.MEDIA_STORAGE = 'disk';
process.env.JWT_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.AUTH_RATE_ACCOUNT_MAX = '5';
process.env.RATE_LIMIT_ENABLED = 'true';

const { all, convertPlaceholders, get, run, insert } = await import('../src/db.js');
const { seedDatabase } = await import('../src/seed.js');
const { app, server, startServer, stopServer } = await import('../src/index.js');
const { audit, verifyAuditChain } = await import('../src/utils.js');
const { resetAllRateLimits } = await import('../src/security/rateLimit.js');
const { validationRouteTable } = await import('../src/security/validation.js');
const { verifyRazorpayPaymentSignature, verifyRazorpayWebhookSignature } = await import('../src/services/payments.js');

class CookieClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookies = new Map();
  }

  _storeCookies(response) {
    const rawList = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
    for (const raw of rawList) {
      const [pair, ...attrs] = raw.split(';');
      const eq = pair.indexOf('=');
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const val = pair.slice(eq + 1).trim();
      const maxAgeZero = attrs.some((a) => /max-age\s*=\s*0/i.test(a.trim()));
      if (!val || maxAgeZero) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, val);
      }
    }
  }

  cookieHeader() {
    if (!this.cookies.size) return '';
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  async request(method, reqPath, { body, headers = {} } = {}) {
    const cookieStr = this.cookieHeader();
    const res = await fetch(`${this.baseUrl}${reqPath}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(cookieStr ? { Cookie: cookieStr } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    this._storeCookies(res);
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await res.json() : await res.arrayBuffer();
    return { status: res.status, headers: res.headers, data };
  }
}

let baseUrl = '';

describe('SmartSociety production readiness suite', () => {
  before(async () => {
    await seedDatabase({ force: true });
    await startServer({ port: 0, autoSeed: false });
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await stopServer();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('converts SQLite ? placeholders to PostgreSQL $n while preserving literals', () => {
    const out = convertPlaceholders("SELECT * FROM users WHERE name = 'what?' AND society_id = ? AND role = ?");
    assert.equal(out, "SELECT * FROM users WHERE name = 'what?' AND society_id = $1 AND role = $2");
  });

  it('enforces 100% Zod validation route parity across all mounted routers', () => {
    const discovered = [];
    const stack = app._router?.stack || [];
    for (const layer of stack) {
      if (layer.route && layer.route.path) {
        const methods = Object.keys(layer.route.methods).map((m) => m.toUpperCase());
        for (const method of methods) {
          if (layer.route.path.startsWith('/api/')) {
            discovered.push({ method, path: layer.route.path });
          }
        }
      } else if (layer.name === 'router' && layer.regexp) {
        const match = String(layer.regexp).match(/\\\/api\\\/([a-z-]+)/);
        if (!match) continue;
        const prefix = `/api/${match[1]}`;
        for (const sub of layer.handle?.stack || []) {
          if (!sub.route) continue;
          const suffix = sub.route.path === '/' ? '' : sub.route.path;
          for (const m of Object.keys(sub.route.methods)) {
            discovered.push({ method: m.toUpperCase(), path: `${prefix}${suffix}` });
          }
        }
      }
    }

    assert.ok(discovered.length >= 90, `Expected >= 90 routes, found ${discovered.length}`);
    for (const route of discovered) {
      const normalized = route.path.replace(/:[^/]+/g, ':param');
      const matched = validationRouteTable.some(
        (v) => v.method === route.method && v.path.replace(/:[^/]+/g, ':param') === normalized
      );
      assert.ok(matched, `Missing Zod schema in validation.js for ${route.method} ${route.path}`);
    }
  });

  it('fails fast when NODE_ENV=production misses required PostgreSQL/Redis/JWT env vars', () => {
    const baseEnv = { ...process.env, NODE_ENV: 'production' };
    delete baseEnv.DATABASE_URL;
    delete baseEnv.REDIS_URL;
    delete baseEnv.JWT_SECRET;
    delete baseEnv.ALLOW_SQLITE_IN_PROD;
    delete baseEnv.ALLOW_IN_MEMORY_STORE;

    assert.throws(() => {
      execFileSync(process.execPath, ['--input-type=module', '-e', "await import('./src/db.js')"], {
        cwd: serverRoot,
        env: baseEnv,
        stdio: 'pipe',
      });
    });

    assert.throws(() => {
      execFileSync(process.execPath, ['--input-type=module', '-e', "import { initRedis } from './src/redis.js'; await initRedis()"], {
        cwd: serverRoot,
        env: baseEnv,
        stdio: 'pipe',
      });
    });
  });

  it('reports health and readiness cleanly', async () => {
    const client = new CookieClient(baseUrl);
    const health = await client.request('GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.equal(health.data.engine, 'sqlite');

    const ready = await client.request('GET', '/api/ready');
    assert.equal(ready.status, 200);
    assert.equal(ready.data.ready, true);
    assert.equal(ready.data.db.ok, true);
  });

  it('authenticates via HttpOnly cookies (no raw token in JSON) and rotates refresh tokens', async () => {
    const client = new CookieClient(baseUrl);
    const loginRes = await client.request('POST', '/api/auth/login', {
      body: { email: 'resident@greenvalley.com', password: 'Resident@123' },
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.data.token, undefined, 'Raw JWT must not be exposed in JSON');
    assert.ok(client.cookies.has('ss_access'), 'ss_access cookie expected');
    assert.ok(client.cookies.has('ss_refresh'), 'ss_refresh cookie expected');

    const oldRefresh = client.cookies.get('ss_refresh');
    const me = await client.request('GET', '/api/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.data.user.email, 'resident@greenvalley.com');

    const refreshed = await client.request('POST', '/api/auth/refresh');
    assert.equal(refreshed.status, 200);
    const newRefresh = client.cookies.get('ss_refresh');
    assert.notEqual(newRefresh, oldRefresh, 'Refresh token must rotate');

    // Reusing the already-rotated refresh token triggers reuse detection & revokes session.
    const replayClient = new CookieClient(baseUrl);
    replayClient.cookies.set('ss_refresh', oldRefresh);
    const replayRes = await replayClient.request('POST', '/api/auth/refresh');
    assert.equal(replayRes.status, 401);

    // Subsequent refresh on the valid family fails too because reuse revoked all active tokens.
    const afterReuse = await client.request('POST', '/api/auth/refresh');
    assert.equal(afterReuse.status, 401);
  });

  it('hashes OTPs in DB, enforces max 5 attempts, and validates login', async () => {
    const client = new CookieClient(baseUrl);
    const reqRes = await client.request('POST', '/api/auth/otp/request', {
      body: { target: 'resident@greenvalley.com', purpose: 'login' },
    });
    assert.equal(reqRes.status, 200);
    const devOtp = reqRes.data.devOtp;
    assert.match(devOtp, /^\d{6}$/);

    const stored = await get("SELECT code, attempts FROM otps WHERE target = 'resident@greenvalley.com' ORDER BY id DESC LIMIT 1");
    assert.notEqual(stored.code, devOtp, 'OTP must be hashed, not stored plaintext');
    assert.equal(stored.code.length, 64);

    // Exhaust 5 wrong attempts.
    await resetAllRateLimits();
    for (let i = 0; i < 5; i++) {
      await resetAllRateLimits();
      const bad = await client.request('POST', '/api/auth/otp/verify', {
        body: { target: 'resident@greenvalley.com', code: '000000' },
      });
      assert.equal(bad.status, 400);
    }

    await resetAllRateLimits();
    const locked = await client.request('POST', '/api/auth/otp/verify', {
      body: { target: 'resident@greenvalley.com', code: devOtp },
    });
    assert.equal(locked.status, 429);
  });

  it('supports multi-society switching via user_memberships and blocks non-members', async () => {
    const resident = await get("SELECT id FROM users WHERE email = 'resident@greenvalley.com'");
    const shr = await get("SELECT id FROM societies WHERE code = 'SRH-2024'");
    assert.ok(resident && shr);

    // Give demo resident a second society membership in Sunrise Heights.
    await run(
      "INSERT INTO user_memberships (user_id, society_id, role, is_default, is_active) VALUES (?,?,'resident',0,1) ON CONFLICT (user_id, society_id) DO NOTHING",
      [resident.id, shr.id]
    );

    const client = new CookieClient(baseUrl);
    await resetAllRateLimits();
    await client.request('POST', '/api/auth/login', {
      body: { email: 'resident@greenvalley.com', password: 'Resident@123' },
    });

    const memRes = await client.request('GET', '/api/auth/memberships');
    assert.equal(memRes.status, 200);
    assert.equal(memRes.data.memberships.length, 2);

    const switchOk = await client.request('POST', '/api/auth/switch-society', {
      body: { society_id: shr.id },
    });
    assert.equal(switchOk.status, 200);
    assert.equal(switchOk.data.user.society_id, shr.id);

    // Switching to nonexistent society fails with 403.
    const switchDeny = await client.request('POST', '/api/auth/switch-society', {
      body: { society_id: 999999 },
    });
    assert.equal(switchDeny.status, 403);
  });

  it('stores uploaded media on private disk, enforces magic bytes, and isolates societies', async () => {
    // 1x1 valid transparent PNG
    const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
    const pngDataUrl = `data:image/png;base64,${pngBase64}`;

    const gvrClient = new CookieClient(baseUrl);
    await resetAllRateLimits();
    await gvrClient.request('POST', '/api/auth/login', {
      body: { email: 'resident@greenvalley.com', password: 'Resident@123' },
    });

    const profRes = await gvrClient.request('PATCH', '/api/auth/profile', {
      body: { avatar: pngDataUrl },
    });
    assert.equal(profRes.status, 200);
    const mediaUrl = profRes.data.user.avatar;
    assert.match(mediaUrl, /^\/api\/media\/[a-f0-9-]+\.png$/);

    // Unauthenticated client cannot access private media.
    const unauthClient = new CookieClient(baseUrl);
    const fetchUnauth = await unauthClient.request('GET', mediaUrl);
    assert.equal(fetchUnauth.status, 401);

    // Own society can fetch media with nosniff header.
    const fetchOwn = await gvrClient.request('GET', mediaUrl);
    assert.equal(fetchOwn.status, 200);
    assert.equal(fetchOwn.headers.get('x-content-type-options'), 'nosniff');

    // Cross-society admin cannot access another society's media!
    const shrClient = new CookieClient(baseUrl);
    await resetAllRateLimits();
    await shrClient.request('POST', '/api/auth/login', {
      body: { email: 'admin@sunriseheights.com', password: 'Admin@123' },
    });
    const fetchCross = await shrClient.request('GET', mediaUrl);
    assert.equal(fetchCross.status, 403);
  });

  it('verifies Razorpay HMAC signatures & blocks unverified simulated payment in production', async () => {
    process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret_key_12345';
    process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec_test_key_67890';

    const orderId = 'order_Test123';
    const paymentId = 'pay_Test456';
    const sig = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update(`${orderId}|${paymentId}`).digest('hex');
    assert.equal(verifyRazorpayPaymentSignature({ orderId, paymentId, signature: sig }), true);
    assert.equal(verifyRazorpayPaymentSignature({ orderId, paymentId, signature: '0'.repeat(64) }), false);

    const webhookBody = JSON.stringify({ event: 'payment.captured' });
    const whSig = crypto.createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(webhookBody).digest('hex');
    assert.equal(verifyRazorpayWebhookSignature(webhookBody, whSig), true);
    assert.equal(verifyRazorpayWebhookSignature(webhookBody, 'bad'), false);

    // Bad webhook over HTTP fails 401.
    const client = new CookieClient(baseUrl);
    const whRes = await client.request('POST', '/api/billing/webhook', {
      body: { event: 'payment.captured' },
      headers: { 'x-razorpay-signature': 'tampered' },
    });
    assert.equal(whRes.status, 401);

    // Simulate production payment mode (ALLOW_DEMO_PAYMENTS=false): resident direct /pay is rejected, admin manual_ref settles.
    process.env.ALLOW_DEMO_PAYMENTS = 'false';
    const bill = await get("SELECT id, society_id, flat_id FROM maintenance_bills WHERE status != 'paid' LIMIT 1");
    assert.ok(bill);

    const adminClient = new CookieClient(baseUrl);
    await resetAllRateLimits();
    await adminClient.request('POST', '/api/auth/login', {
      body: { email: 'admin@greenvalley.com', password: 'Admin@123' },
    });

    const blockedPay = await adminClient.request('POST', `/api/billing/${bill.id}/pay`, {
      body: { method: 'UPI' },
    });
    assert.equal(blockedPay.status, 400);
    assert.equal(blockedPay.data.code, 'PAYMENT_VERIFICATION_REQUIRED');

    const manualPay = await adminClient.request('POST', `/api/billing/${bill.id}/pay`, {
      body: { method: 'NEFT/IMPS', manual_ref: 'UTR9988776655' },
    });
    assert.equal(manualPay.status, 200);
    assert.equal(manualPay.data.bill.status, 'paid');

    delete process.env.ALLOW_DEMO_PAYMENTS;
  });

  it('maintains a tamper-evident SHA-256 hash chain on audit_logs', async () => {
    const admin = await get("SELECT id, society_id FROM users WHERE email = 'admin@greenvalley.com'");
    await audit({ user: admin }, 'TEST_CHAIN_1', 'system', 1, 'First linked record');
    await audit({ user: admin }, 'TEST_CHAIN_2', 'system', 2, 'Second linked record');

    const adminClient = new CookieClient(baseUrl);
    await resetAllRateLimits();
    await adminClient.request('POST', '/api/auth/login', {
      body: { email: 'admin@greenvalley.com', password: 'Admin@123' },
    });

    const okVerify = await adminClient.request('GET', '/api/admin/audit/verify');
    assert.equal(okVerify.status, 200);
    assert.equal(okVerify.data.valid, true);
    assert.ok(okVerify.data.checked >= 2);

    // Tamper directly with DB details row -> verifyAuditChain MUST catch the broken row_hash!
    const lastRow = await get("SELECT id FROM audit_logs WHERE society_id = ? AND action = 'TEST_CHAIN_1' ORDER BY id DESC LIMIT 1", [
      admin.society_id,
    ]);
    await run("UPDATE audit_logs SET details = 'TAMPERED DETAILS' WHERE id = ?", [lastRow.id]);

    const badVerify = await adminClient.request('GET', '/api/admin/audit/verify');
    assert.equal(badVerify.status, 200);
    assert.equal(badVerify.data.valid, false);
    assert.equal(badVerify.data.brokenAtId, lastRow.id);

    // Clean up tampered test row so DB state stays consistent.
    const chainCheck = await verifyAuditChain(admin.society_id);
    assert.equal(chainCheck.valid, false);
  });

  it('enforces exponential rate limit backoff on failed logins and clears on logout', async () => {
    await resetAllRateLimits();
    const client = new CookieClient(baseUrl);

    for (let i = 0; i < 5; i++) {
      const res = await client.request('POST', '/api/auth/login', {
        body: { email: 'brute-test@greenvalley.com', password: 'WrongPassword@1' },
      });
      assert.equal(res.status, 401);
    }

    const blocked = await client.request('POST', '/api/auth/login', {
      body: { email: 'brute-test@greenvalley.com', password: 'WrongPassword@1' },
    });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.data.code, 'RATE_LIMITED');
    assert.ok(Number(blocked.headers.get('retry-after')) >= 1);

    await resetAllRateLimits();
    await client.request('POST', '/api/auth/login', {
      body: { email: 'resident@greenvalley.com', password: 'Resident@123' },
    });
    const out = await client.request('POST', '/api/auth/logout');
    assert.equal(out.status, 200);
    assert.equal(client.cookies.has('ss_refresh'), false);
  });

  it('executes all async domain endpoints cleanly across resident, guard, admin, and superadmin roles', async () => {
    const scenarios = [
      {
        email: 'resident@greenvalley.com',
        password: 'Resident@123',
        gets: ['/api/dashboard', '/api/visitors', '/api/visitors/passes', '/api/billing', '/api/complaints', '/api/notices', '/api/polls', '/api/community/posts', '/api/community/events', '/api/amenities', '/api/amenities/bookings', '/api/parking', '/api/emergency/contacts', '/api/notifications'],
        posts: [{ path: '/api/ai/chat', body: { message: 'What is my maintenance due?' } }],
      },
      {
        email: 'guard@greenvalley.com',
        password: 'Guard@123',
        gets: ['/api/dashboard', '/api/visitors', '/api/visitors/analytics', '/api/visitors/blacklist', '/api/parking', '/api/emergency/contacts', '/api/emergency/patrol'],
        posts: [],
      },
      {
        email: 'admin@greenvalley.com',
        password: 'Admin@123',
        gets: ['/api/dashboard', '/api/admin/users', '/api/admin/flats', '/api/admin/analytics', '/api/admin/audit', '/api/billing/finance', '/api/complaints/analytics', '/api/ai/insights', '/api/ai/frequent-visitors'],
        posts: [],
      },
      {
        email: 'superadmin@smartsociety.in',
        password: 'Super@123',
        gets: ['/api/dashboard', '/api/admin/societies', '/api/admin/platform-audit', '/api/auth/memberships'],
        posts: [],
      },
    ];

    for (const role of scenarios) {
      await resetAllRateLimits();
      const c = new CookieClient(baseUrl);
      const login = await c.request('POST', '/api/auth/login', {
        body: { email: role.email, password: role.password },
      });
      assert.equal(login.status, 200, `Login failed for ${role.email}`);

      for (const endpoint of role.gets) {
        const res = await c.request('GET', endpoint);
        assert.equal(res.status, 200, `GET ${endpoint} for ${role.email} returned ${res.status}`);
      }
      for (const postItem of role.posts) {
        const res = await c.request('POST', postItem.path, { body: postItem.body });
        assert.equal(res.status, 200, `POST ${postItem.path} for ${role.email} returned ${res.status}`);
      }
    }
  });
});
