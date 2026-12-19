# Security Policy & Hardening Notes

**Project:** Smart Society Management System — Multi-Society AI-Powered Community & Gate Platform  
**Mode:** Production-Ready Multi-Tenant SaaS (PostgreSQL + RLS + Redis + Cookie Sessions)

This document records the security controls implemented across the SmartSociety backend and frontend, dependency audit posture, and the production deployment checklist.

---

## Reporting a vulnerability

1. Do **not** open a public issue with exploit details.
2. Notify the maintainer privately with the affected endpoint, reproduction steps, impact, and suggested remediation.
3. Never test against real resident data.

---

## 1. Authentication, sessions, and multi-society isolation

| Control | Implementation |
|---|---|
| Password storage | `bcryptjs` (10 rounds); plaintext passwords are never stored or logged |
| Access & refresh tokens | Short-lived access JWT (`JWT_ACCESS_EXPIRY`, default `15m`) + rotating 48-byte `refresh_tokens` stored SHA-256 hashed in DB (`JWT_REFRESH_DAYS`, default `30d`) |
| Token transport | `HttpOnly`, `SameSite=Lax`, environment-aware `Secure` cookies (`ss_access`, `ss_refresh`). No JWTs are persisted in `localStorage` |
| Refresh reuse detection | Re-using a revoked refresh token immediately revokes every active refresh token for that account |
| Multi-society memberships | Users belong to one or more societies via `user_memberships`; `POST /api/auth/switch-society` validates active membership server-side before re-issuing session cookies |
| PostgreSQL Row-Level Security | `society_isolation` RLS policies on tenant tables plus `withSociety()` scoped transactions; every SQL query also scopes explicitly by `req.user.society_id` |
| Socket.io auth | Handshake reads `ss_access` cookie (`withCredentials: true`) or explicit bearer auth, re-verifies account active status, and isolates rooms to `user:{id}` and `society:{society_id}` |
| OTP & password resets | 6-digit codes generated with `crypto.randomInt`, SHA-256 hashed before DB persistence, locked after 5 failed attempts; `devOtp` & user existence are suppressed in `NODE_ENV=production` |
| Auth rate limiting | Per-IP and per-account exponential-backoff buckets backed by atomic Redis Lua scripts in production (`AUTH_RATE_*`) |

### Production fail-fast guards
When `NODE_ENV=production`:
- Startup refuses to boot unless `JWT_SECRET` (at least 32 chars), `CLIENT_ORIGIN` (explicit origin allow-list, never `*`), `DATABASE_URL` (PostgreSQL, unless `ALLOW_SQLITE_IN_PROD=true`), and `REDIS_URL` (unless `ALLOW_IN_MEMORY_STORE=true`) are configured.
- Demo quick-login buttons, demo default credentials, and inline `devOtp` disclosure are automatically disabled on both server and UI.

---

## 2. Input validation (100% route parity)

Every `/api` request passes through centralized strict Zod validation (`server/src/security/validation.js`) before any route handler executes:
- Unknown body and query keys are rejected cleanly (`400 VALIDATION_ERROR`).
- Path IDs accept positive integers only (`1`–`2147483647`); media keys are strictly pattern-restricted.
- Uploaded data URLs validate declared MIME type (`png`/`jpeg`/`webp`/`gif`), binary magic bytes, and decoded byte size (`<= 2 MB` disk persistence limit).
- Razorpay `/api/billing/webhook` captures exact raw bytes (`req.rawBody`) prior to JSON handlers and verifies HMAC-SHA256 signatures via `crypto.timingSafeEqual` against `RAZORPAY_WEBHOOK_SECRET`.

---

## 3. Transport, headers, and media isolation

- **Helmet CSP**: `default-src 'self'`, `object-src 'none'`, `script-src-attr 'none'`, optional Razorpay Checkout domain strictly added only when `RAZORPAY_KEY_ID` & `RAZORPAY_KEY_SECRET` are set.
- **Private media disk storage**: Validated base64 uploads (avatars, visitor photos, complaint images, community attachments) are stored outside static web roots (`MEDIA_DIR`, default `server/uploads`), indexed in `media_files` with SHA-256 digests, and served strictly through authenticated society-scoped `GET /api/media/:key` with `X-Content-Type-Options: nosniff`.
- **HSTS** is enabled automatically in production (`max-age=31536000; includeSubDomains; preload`).

---

## 4. Payments & tamper-evident audit logging

- **Razorpay integration**: `POST /api/billing/:id/order` & `/verify` (and amenity equivalents) create gateway orders, record ledgers in `payment_transactions`, and verify HMAC-SHA256 signatures (`order_id|payment_id`) in constant time.
- **Production payment guard**: Simulated `/pay` calls are rejected in `NODE_ENV=production` unless either an admin records a manual UTR/cash/cheque settlement (`manual_ref`) or `ALLOW_DEMO_PAYMENTS=true` is explicitly set.
- **Hash-chained `audit_logs`**: Every audit log entry links `prev_hash` to the society's prior `row_hash` (`SHA-256`). Admins can cryptographically audit log integrity anytime via `GET /api/admin/audit/verify`.

---

## 5. Production deployment checklist

- [ ] Provision managed **PostgreSQL 16+** (`DATABASE_URL`) and **Redis 7+** (`REDIS_URL`).
- [ ] Generate `JWT_SECRET` (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`).
- [ ] Set exact HTTPS `CLIENT_ORIGIN` values and configure `TRUST_PROXY=1` behind Nginx / Cloud Load Balancer.
- [ ] Set `COOKIE_SECURE=true` over HTTPS deployments.
- [ ] Configure Nodemailer `SMTP_*` credentials for transactional OTP, welcome, reset, and bill reminder emails.
- [ ] Configure `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` (or leave unconfigured for strict manual UTR/cash settlement only).
- [ ] Mount persistent volumes for `MEDIA_DIR` and configure automated PostgreSQL backups + restore drills.
- [ ] Run `npm test && npm run build && npm audit && npm audit --prefix server && npm audit --prefix client` before every release.
