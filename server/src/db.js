import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProduction = process.env.NODE_ENV === 'production';
const databaseUrl = (process.env.DATABASE_URL || '').trim();
const allowSqliteInProd = ['1', 'true', 'yes'].includes(String(process.env.ALLOW_SQLITE_IN_PROD || '').toLowerCase());

if (isProduction && !databaseUrl && !allowSqliteInProd) {
  throw new Error(
    'DATABASE_URL (PostgreSQL) is required when NODE_ENV=production. Set DATABASE_URL=postgresql://... (or ALLOW_SQLITE_IN_PROD=true for single-node evaluation).'
  );
}

export const dbEngine = databaseUrl ? 'postgres' : 'sqlite';

// Parse PostgreSQL BIGINT (OID 20) and NUMERIC (OID 1700) into JS numbers to match SQLite semantics.
pg.types.setTypeParser(20, (val) => (val === null ? null : Number(val)));
pg.types.setTypeParser(1700, (val) => (val === null ? null : Number(val)));

const txStorage = new AsyncLocalStorage();

let pgPool = null;
let sqliteDb = null;
let sqliteTxChain = Promise.resolve();

if (dbEngine === 'postgres') {
  const sslMode = String(process.env.DB_SSL || '').toLowerCase();
  const ssl =
    sslMode === 'true' || sslMode === 'require'
      ? { rejectUnauthorized: sslMode !== 'no-verify' }
      : sslMode === 'no-verify'
        ? { rejectUnauthorized: false }
        : false;

  pgPool = new pg.Pool({
    connectionString: databaseUrl,
    ssl,
    max: Math.max(2, Number(process.env.DB_POOL_MAX) || 20),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  pgPool.on('error', (err) => {
    console.error('Unexpected PostgreSQL pool error:', err.message);
  });
} else {
  const configuredSqlite = (process.env.SQLITE_PATH || '').trim();
  const sqliteFile = configuredSqlite
    ? (configuredSqlite === ':memory:' ? ':memory:' : path.resolve(configuredSqlite))
    : path.join(__dirname, '..', 'data', 'society.db');
  if (sqliteFile !== ':memory:') {
    fs.mkdirSync(path.dirname(sqliteFile), { recursive: true });
  }
  sqliteDb = new DatabaseSync(sqliteFile);
  sqliteDb.exec('PRAGMA journal_mode = WAL;');
  sqliteDb.exec('PRAGMA foreign_keys = OFF;');
}

/**
 * Convert `?` placeholders outside single-quoted string literals to `$1, $2, ...`.
 */
export function convertPlaceholders(sql) {
  let index = 0;
  let out = '';
  let inSingleQuote = false;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (ch === "'") {
      out += ch;
      if (inSingleQuote && sql[i + 1] === "'") {
        out += "'";
        i += 1;
      } else {
        inSingleQuote = !inSingleQuote;
      }
      continue;
    }
    if (ch === '?' && !inSingleQuote) {
      index += 1;
      out += `$${index}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function normalizeParams(params = []) {
  return params.map((value) => (value === undefined ? null : value));
}

export async function all(sql, params = []) {
  const cleanParams = normalizeParams(params);
  if (dbEngine === 'postgres') {
    const store = txStorage.getStore();
    const runner = store?.pgClient || pgPool;
    const result = await runner.query(convertPlaceholders(sql), cleanParams);
    return result.rows;
  }
  return sqliteDb.prepare(sql).all(...cleanParams);
}

export async function get(sql, params = []) {
  const cleanParams = normalizeParams(params);
  if (dbEngine === 'postgres') {
    const store = txStorage.getStore();
    const runner = store?.pgClient || pgPool;
    const result = await runner.query(convertPlaceholders(sql), cleanParams);
    return result.rows[0] || undefined;
  }
  return sqliteDb.prepare(sql).get(...cleanParams);
}

export async function run(sql, params = []) {
  const cleanParams = normalizeParams(params);
  if (dbEngine === 'postgres') {
    const store = txStorage.getStore();
    const runner = store?.pgClient || pgPool;
    const result = await runner.query(convertPlaceholders(sql), cleanParams);
    return { changes: result.rowCount || 0 };
  }
  const info = sqliteDb.prepare(sql).run(...cleanParams);
  return { changes: Number(info.changes || 0), lastInsertRowid: Number(info.lastInsertRowid || 0) };
}

export async function insert(sql, params = []) {
  const cleanParams = normalizeParams(params);
  if (dbEngine === 'postgres') {
    const store = txStorage.getStore();
    const runner = store?.pgClient || pgPool;
    const trimmed = sql.trim().replace(/;$/, '');
    const withReturning = /\bRETURNING\b/i.test(trimmed) ? trimmed : `${trimmed} RETURNING id`;
    const result = await runner.query(convertPlaceholders(withReturning), cleanParams);
    const row = result.rows[0];
    return row && row.id !== undefined ? Number(row.id) : null;
  }
  return Number(sqliteDb.prepare(sql).run(...cleanParams).lastInsertRowid);
}

export async function execRaw(sql) {
  if (dbEngine === 'postgres') {
    const store = txStorage.getStore();
    const runner = store?.pgClient || pgPool;
    await runner.query(sql);
    return;
  }
  sqliteDb.exec(sql);
}

export async function transaction(fn) {
  if (dbEngine === 'postgres') {
    const existing = txStorage.getStore();
    if (existing?.pgClient) {
      return fn();
    }
    const client = await pgPool.connect();
    try {
      await client.query('BEGIN');
      const result = await txStorage.run({ pgClient: client }, fn);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        /* ignore rollback failure */
      }
      throw err;
    } finally {
      client.release();
    }
  }

  const runInQueue = async () => {
    sqliteDb.exec('BEGIN');
    try {
      const result = await fn();
      sqliteDb.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        sqliteDb.exec('ROLLBACK');
      } catch {
        /* ignore */
      }
      throw err;
    }
  };
  const next = sqliteTxChain.then(runInQueue, runInQueue);
  sqliteTxChain = next.catch(() => {});
  return next;
}

/**
 * Execute work inside a society-scoped PostgreSQL transaction so RLS policies
 * enforce tenant boundaries even at the database layer.
 */
export async function withSociety(societyId, fn) {
  if (dbEngine === 'postgres' && societyId) {
    return transaction(async () => {
      const store = txStorage.getStore();
      await store.pgClient.query("SELECT set_config('app.current_society_id', $1, true)", [String(societyId)]);
      return fn();
    });
  }
  return fn();
}

export async function dbHealth() {
  if (dbEngine === 'postgres') {
    await pgPool.query('SELECT 1');
    return { ok: true, engine: 'postgres' };
  }
  sqliteDb.prepare('SELECT 1').get();
  return { ok: true, engine: 'sqlite' };
}

export async function closeDb() {
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
  if (sqliteDb) {
    try {
      sqliteDb.close();
    } catch {
      /* ignore already closed */
    }
    sqliteDb = null;
  }
}

/* ------------------------------------------------------------------ */
/* Portable date / timestamp helpers (SQLite + PostgreSQL identical)   */
/* ------------------------------------------------------------------ */
export const nowIso = () => new Date().toISOString();

export function daysAgoIso(days) {
  return new Date(Date.now() - Number(days) * 86_400_000).toISOString();
}

export function dateOnlyStr(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + Number(offsetDays));
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

export function dayRangeIso(offsetDays = 0) {
  const start = new Date();
  start.setDate(start.getDate() + Number(offsetDays));
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start: start.toISOString(), end: end.toISOString() };
}

/* ------------------------------------------------------------------ */
/* Schema Initialization (SQLite + PostgreSQL)                         */
/* ------------------------------------------------------------------ */
const SQLITE_SCHEMA = `
CREATE TABLE IF NOT EXISTS societies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  code TEXT UNIQUE NOT NULL,
  address TEXT, city TEXT, state TEXT, pincode TEXT,
  total_flats INTEGER DEFAULT 0,
  blocks TEXT DEFAULT 'A,B,C',
  tagline TEXT,
  rules TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  society_id INTEGER,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  phone TEXT,
  password TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'resident',
  flat_id INTEGER,
  avatar TEXT,
  gender TEXT,
  occupation TEXT,
  emergency_contact TEXT,
  is_active INTEGER DEFAULT 1,
  notification_prefs TEXT DEFAULT '{}',
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_login TEXT
);

CREATE TABLE IF NOT EXISTS user_memberships (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  society_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'resident',
  flat_id INTEGER,
  is_default INTEGER DEFAULT 0,
  is_active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(user_id, society_id)
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  token_hash TEXT UNIQUE NOT NULL,
  society_id INTEGER,
  user_agent TEXT,
  ip TEXT,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS flats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  society_id INTEGER NOT NULL,
  block TEXT NOT NULL,
  flat_number TEXT NOT NULL,
  floor INTEGER,
  type TEXT,
  area INTEGER,
  status TEXT DEFAULT 'vacant',
  owner_id INTEGER,
  tenant_id INTEGER,
  owner_name TEXT,
  tenant_name TEXT,
  maintenance_amount REAL DEFAULT 2500,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(society_id, block, flat_number)
);

CREATE TABLE IF NOT EXISTS visitors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  society_id INTEGER NOT NULL,
  flat_id INTEGER,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  purpose TEXT,
  category TEXT DEFAULT 'guest',
  photo TEXT,
  company TEXT,
  vehicle_number TEXT,
  scheduled_from TEXT,
  scheduled_to TEXT,
  entry_time TEXT,
  exit_time TEXT,
  approval_status TEXT DEFAULT 'pending',
  status TEXT DEFAULT 'expected',
  pass_code TEXT,
  is_pre_approved INTEGER DEFAULT 0,
  risk_score INTEGER DEFAULT 0,
  risk_level TEXT DEFAULT 'low',
  risk_reasons TEXT DEFAULT '[]',
  approved_by INTEGER,
  rejection_reason TEXT,
  notes TEXT,
  image_hash TEXT,
  created_by INTEGER,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS maintenance_bills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  society_id INTEGER NOT NULL,
  flat_id INTEGER NOT NULL,
  period TEXT NOT NULL,
  amount REAL NOT NULL,
  utilities REAL DEFAULT 0,
  late_fee REAL DEFAULT 0,
  total REAL NOT NULL,
  status TEXT DEFAULT 'unpaid',
  due_date TEXT,
  paid_at TEXT,
  payment_method TEXT,
  txn_id TEXT,
  receipt_no TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(flat_id, period)
);

CREATE TABLE IF NOT EXISTS payment_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  society_id INTEGER NOT NULL,
  bill_id INTEGER,
  booking_id INTEGER,
  user_id INTEGER,
  provider TEXT NOT NULL DEFAULT 'razorpay',
  order_id TEXT UNIQUE,
  payment_id TEXT,
  signature TEXT,
  amount REAL NOT NULL,
  currency TEXT DEFAULT 'INR',
  status TEXT DEFAULT 'created',
  method TEXT,
  manual_ref TEXT,
  meta_json TEXT DEFAULT '{}',
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  society_id INTEGER NOT NULL,
  category TEXT,
  title TEXT NOT NULL,
  description TEXT,
  amount REAL NOT NULL,
  expense_date TEXT,
  vendor TEXT,
  created_by INTEGER,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS complaints (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  society_id INTEGER NOT NULL,
  flat_id INTEGER,
  user_id INTEGER,
  ticket_no TEXT UNIQUE,
  category TEXT,
  title TEXT NOT NULL,
  description TEXT,
  priority TEXT DEFAULT 'medium',
  status TEXT DEFAULT 'open',
  assigned_to TEXT,
  photo TEXT,
  rating INTEGER,
  feedback TEXT,
  sla_hours INTEGER DEFAULT 48,
  due_at TEXT,
  resolved_at TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  society_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  category TEXT DEFAULT 'general',
  is_pinned INTEGER DEFAULT 0,
  attachment TEXT,
  posted_by INTEGER,
  expires_at TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS notice_reads (
  notice_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  read_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (notice_id, user_id)
);

CREATE TABLE IF NOT EXISTS amenities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  society_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  icon TEXT,
  description TEXT,
  capacity INTEGER,
  opening_time TEXT DEFAULT '06:00',
  closing_time TEXT DEFAULT '22:00',
  price REAL DEFAULT 0,
  rules TEXT,
  is_active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  society_id INTEGER NOT NULL,
  amenity_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  booking_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  guests INTEGER DEFAULT 1,
  purpose TEXT,
  amount REAL DEFAULT 0,
  status TEXT DEFAULT 'confirmed',
  payment_status TEXT DEFAULT 'unpaid',
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS polls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  society_id INTEGER NOT NULL,
  question TEXT NOT NULL,
  description TEXT,
  options TEXT NOT NULL,
  is_anonymous INTEGER DEFAULT 0,
  starts_at TEXT,
  ends_at TEXT,
  created_by INTEGER,
  status TEXT DEFAULT 'active',
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS poll_votes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  poll_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  option_index INTEGER NOT NULL,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(poll_id, user_id)
);

CREATE TABLE IF NOT EXISTS vehicles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  society_id INTEGER NOT NULL,
  flat_id INTEGER,
  user_id INTEGER,
  vehicle_number TEXT NOT NULL,
  type TEXT DEFAULT 'car',
  model TEXT,
  color TEXT,
  parking_slot TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS parking_slots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  society_id INTEGER NOT NULL,
  slot_number TEXT NOT NULL,
  type TEXT DEFAULT 'car',
  status TEXT DEFAULT 'available',
  flat_id INTEGER,
  visitor_id INTEGER,
  UNIQUE(society_id, slot_number)
);

CREATE TABLE IF NOT EXISTS parking_bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  society_id INTEGER NOT NULL,
  slot_id INTEGER NOT NULL,
  user_id INTEGER,
  guest_name TEXT,
  vehicle_number TEXT,
  from_time TEXT,
  to_time TEXT,
  status TEXT DEFAULT 'active',
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS violations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  society_id INTEGER NOT NULL,
  reported_by INTEGER,
  vehicle_number TEXT NOT NULL,
  description TEXT,
  location TEXT,
  status TEXT DEFAULT 'open',
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS community_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  society_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  category TEXT DEFAULT 'discussion',
  price REAL,
  item_type TEXT,
  image TEXT,
  is_pinned INTEGER DEFAULT 0,
  likes TEXT DEFAULT '[]',
  status TEXT DEFAULT 'active',
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  society_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  event_date TEXT,
  start_time TEXT,
  end_time TEXT,
  venue TEXT,
  created_by INTEGER,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS event_rsvps (
  event_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (event_id, user_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  society_id INTEGER,
  title TEXT NOT NULL,
  message TEXT,
  type TEXT DEFAULT 'general',
  priority TEXT DEFAULT 'normal',
  link TEXT,
  is_read INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS emergency_contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  society_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  role TEXT,
  phone TEXT NOT NULL,
  category TEXT DEFAULT 'society'
);

CREATE TABLE IF NOT EXISTS sos_alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  society_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  flat_id INTEGER,
  message TEXT,
  location TEXT,
  status TEXT DEFAULT 'active',
  acknowledged_by INTEGER,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS patrol_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  society_id INTEGER NOT NULL,
  guard_id INTEGER NOT NULL,
  checkpoint TEXT NOT NULL,
  status TEXT DEFAULT 'ok',
  notes TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS blacklist (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  society_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  reason TEXT,
  added_by INTEGER,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  society_id INTEGER,
  user_id INTEGER,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id INTEGER,
  details TEXT,
  prev_hash TEXT,
  row_hash TEXT,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS otps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target TEXT NOT NULL,
  code TEXT NOT NULL,
  purpose TEXT DEFAULT 'login',
  expires_at TEXT NOT NULL,
  used INTEGER DEFAULT 0,
  attempts INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS media_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  storage_key TEXT UNIQUE NOT NULL,
  society_id INTEGER,
  uploaded_by INTEGER,
  mime_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_visitors_society ON visitors(society_id);
CREATE INDEX IF NOT EXISTS idx_visitors_flat ON visitors(flat_id);
CREATE INDEX IF NOT EXISTS idx_visitors_status ON visitors(status);
CREATE INDEX IF NOT EXISTS idx_visitors_phone ON visitors(phone);
CREATE INDEX IF NOT EXISTS idx_bills_flat ON maintenance_bills(flat_id);
CREATE INDEX IF NOT EXISTS idx_bills_society_status ON maintenance_bills(society_id, status);
CREATE INDEX IF NOT EXISTS idx_complaints_society ON complaints(society_id);
CREATE INDEX IF NOT EXISTS idx_notices_society ON notices(society_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_bookings_amenity ON bookings(amenity_id);
CREATE INDEX IF NOT EXISTS idx_memberships_user ON user_memberships(user_id);
CREATE INDEX IF NOT EXISTS idx_refresh_user ON refresh_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_payments_society ON payment_transactions(society_id);
CREATE INDEX IF NOT EXISTS idx_audit_society ON audit_logs(society_id, id);
`;

const POSTGRES_SCHEMA = `
CREATE TABLE IF NOT EXISTS societies (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT UNIQUE NOT NULL,
  address TEXT, city TEXT, state TEXT, pincode TEXT,
  total_flats INTEGER DEFAULT 0,
  blocks TEXT DEFAULT 'A,B,C',
  tagline TEXT,
  rules TEXT,
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  society_id INTEGER REFERENCES societies(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  phone TEXT,
  password TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'resident',
  flat_id INTEGER,
  avatar TEXT,
  gender TEXT,
  occupation TEXT,
  emergency_contact TEXT,
  is_active SMALLINT DEFAULT 1,
  notification_prefs TEXT DEFAULT '{}',
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  last_login TEXT
);

CREATE TABLE IF NOT EXISTS user_memberships (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  society_id INTEGER NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'resident',
  flat_id INTEGER,
  is_default SMALLINT DEFAULT 0,
  is_active SMALLINT DEFAULT 1,
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  UNIQUE(user_id, society_id)
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  society_id INTEGER,
  user_agent TEXT,
  ip TEXT,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

CREATE TABLE IF NOT EXISTS flats (
  id SERIAL PRIMARY KEY,
  society_id INTEGER NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  block TEXT NOT NULL,
  flat_number TEXT NOT NULL,
  floor INTEGER,
  type TEXT,
  area INTEGER,
  status TEXT DEFAULT 'vacant',
  owner_id INTEGER,
  tenant_id INTEGER,
  owner_name TEXT,
  tenant_name TEXT,
  maintenance_amount DOUBLE PRECISION DEFAULT 2500,
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  UNIQUE(society_id, block, flat_number)
);

CREATE TABLE IF NOT EXISTS visitors (
  id SERIAL PRIMARY KEY,
  society_id INTEGER NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  flat_id INTEGER,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  purpose TEXT,
  category TEXT DEFAULT 'guest',
  photo TEXT,
  company TEXT,
  vehicle_number TEXT,
  scheduled_from TEXT,
  scheduled_to TEXT,
  entry_time TEXT,
  exit_time TEXT,
  approval_status TEXT DEFAULT 'pending',
  status TEXT DEFAULT 'expected',
  pass_code TEXT,
  is_pre_approved SMALLINT DEFAULT 0,
  risk_score INTEGER DEFAULT 0,
  risk_level TEXT DEFAULT 'low',
  risk_reasons TEXT DEFAULT '[]',
  approved_by INTEGER,
  rejection_reason TEXT,
  notes TEXT,
  image_hash TEXT,
  created_by INTEGER,
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

CREATE TABLE IF NOT EXISTS maintenance_bills (
  id SERIAL PRIMARY KEY,
  society_id INTEGER NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  flat_id INTEGER NOT NULL,
  period TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL,
  utilities DOUBLE PRECISION DEFAULT 0,
  late_fee DOUBLE PRECISION DEFAULT 0,
  total DOUBLE PRECISION NOT NULL,
  status TEXT DEFAULT 'unpaid',
  due_date TEXT,
  paid_at TEXT,
  payment_method TEXT,
  txn_id TEXT,
  receipt_no TEXT,
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  UNIQUE(flat_id, period)
);

CREATE TABLE IF NOT EXISTS payment_transactions (
  id SERIAL PRIMARY KEY,
  society_id INTEGER NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  bill_id INTEGER,
  booking_id INTEGER,
  user_id INTEGER,
  provider TEXT NOT NULL DEFAULT 'razorpay',
  order_id TEXT UNIQUE,
  payment_id TEXT,
  signature TEXT,
  amount DOUBLE PRECISION NOT NULL,
  currency TEXT DEFAULT 'INR',
  status TEXT DEFAULT 'created',
  method TEXT,
  manual_ref TEXT,
  meta_json TEXT DEFAULT '{}',
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  updated_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

CREATE TABLE IF NOT EXISTS expenses (
  id SERIAL PRIMARY KEY,
  society_id INTEGER NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  category TEXT,
  title TEXT NOT NULL,
  description TEXT,
  amount DOUBLE PRECISION NOT NULL,
  expense_date TEXT,
  vendor TEXT,
  created_by INTEGER,
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

CREATE TABLE IF NOT EXISTS complaints (
  id SERIAL PRIMARY KEY,
  society_id INTEGER NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  flat_id INTEGER,
  user_id INTEGER,
  ticket_no TEXT UNIQUE,
  category TEXT,
  title TEXT NOT NULL,
  description TEXT,
  priority TEXT DEFAULT 'medium',
  status TEXT DEFAULT 'open',
  assigned_to TEXT,
  photo TEXT,
  rating INTEGER,
  feedback TEXT,
  sla_hours INTEGER DEFAULT 48,
  due_at TEXT,
  resolved_at TEXT,
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

CREATE TABLE IF NOT EXISTS notices (
  id SERIAL PRIMARY KEY,
  society_id INTEGER NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  category TEXT DEFAULT 'general',
  is_pinned SMALLINT DEFAULT 0,
  attachment TEXT,
  posted_by INTEGER,
  expires_at TEXT,
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

CREATE TABLE IF NOT EXISTS notice_reads (
  notice_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  read_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  PRIMARY KEY (notice_id, user_id)
);

CREATE TABLE IF NOT EXISTS amenities (
  id SERIAL PRIMARY KEY,
  society_id INTEGER NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  icon TEXT,
  description TEXT,
  capacity INTEGER,
  opening_time TEXT DEFAULT '06:00',
  closing_time TEXT DEFAULT '22:00',
  price DOUBLE PRECISION DEFAULT 0,
  rules TEXT,
  is_active SMALLINT DEFAULT 1,
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

CREATE TABLE IF NOT EXISTS bookings (
  id SERIAL PRIMARY KEY,
  society_id INTEGER NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  amenity_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  booking_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  guests INTEGER DEFAULT 1,
  purpose TEXT,
  amount DOUBLE PRECISION DEFAULT 0,
  status TEXT DEFAULT 'confirmed',
  payment_status TEXT DEFAULT 'unpaid',
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

CREATE TABLE IF NOT EXISTS polls (
  id SERIAL PRIMARY KEY,
  society_id INTEGER NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  description TEXT,
  options TEXT NOT NULL,
  is_anonymous SMALLINT DEFAULT 0,
  starts_at TEXT,
  ends_at TEXT,
  created_by INTEGER,
  status TEXT DEFAULT 'active',
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

CREATE TABLE IF NOT EXISTS poll_votes (
  id SERIAL PRIMARY KEY,
  poll_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  option_index INTEGER NOT NULL,
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  UNIQUE(poll_id, user_id)
);

CREATE TABLE IF NOT EXISTS vehicles (
  id SERIAL PRIMARY KEY,
  society_id INTEGER NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  flat_id INTEGER,
  user_id INTEGER,
  vehicle_number TEXT NOT NULL,
  type TEXT DEFAULT 'car',
  model TEXT,
  color TEXT,
  parking_slot TEXT,
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

CREATE TABLE IF NOT EXISTS parking_slots (
  id SERIAL PRIMARY KEY,
  society_id INTEGER NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  slot_number TEXT NOT NULL,
  type TEXT DEFAULT 'car',
  status TEXT DEFAULT 'available',
  flat_id INTEGER,
  visitor_id INTEGER,
  UNIQUE(society_id, slot_number)
);

CREATE TABLE IF NOT EXISTS parking_bookings (
  id SERIAL PRIMARY KEY,
  society_id INTEGER NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  slot_id INTEGER NOT NULL,
  user_id INTEGER,
  guest_name TEXT,
  vehicle_number TEXT,
  from_time TEXT,
  to_time TEXT,
  status TEXT DEFAULT 'active',
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

CREATE TABLE IF NOT EXISTS violations (
  id SERIAL PRIMARY KEY,
  society_id INTEGER NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  reported_by INTEGER,
  vehicle_number TEXT NOT NULL,
  description TEXT,
  location TEXT,
  status TEXT DEFAULT 'open',
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

CREATE TABLE IF NOT EXISTS community_posts (
  id SERIAL PRIMARY KEY,
  society_id INTEGER NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  category TEXT DEFAULT 'discussion',
  price DOUBLE PRECISION,
  item_type TEXT,
  image TEXT,
  is_pinned SMALLINT DEFAULT 0,
  likes TEXT DEFAULT '[]',
  status TEXT DEFAULT 'active',
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

CREATE TABLE IF NOT EXISTS comments (
  id SERIAL PRIMARY KEY,
  post_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

CREATE TABLE IF NOT EXISTS events (
  id SERIAL PRIMARY KEY,
  society_id INTEGER NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  event_date TEXT,
  start_time TEXT,
  end_time TEXT,
  venue TEXT,
  created_by INTEGER,
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

CREATE TABLE IF NOT EXISTS event_rsvps (
  event_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  PRIMARY KEY (event_id, user_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL,
  society_id INTEGER,
  title TEXT NOT NULL,
  message TEXT,
  type TEXT DEFAULT 'general',
  priority TEXT DEFAULT 'normal',
  link TEXT,
  is_read SMALLINT DEFAULT 0,
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

CREATE TABLE IF NOT EXISTS emergency_contacts (
  id SERIAL PRIMARY KEY,
  society_id INTEGER NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  role TEXT,
  phone TEXT NOT NULL,
  category TEXT DEFAULT 'society'
);

CREATE TABLE IF NOT EXISTS sos_alerts (
  id SERIAL PRIMARY KEY,
  society_id INTEGER NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL,
  flat_id INTEGER,
  message TEXT,
  location TEXT,
  status TEXT DEFAULT 'active',
  acknowledged_by INTEGER,
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS patrol_logs (
  id SERIAL PRIMARY KEY,
  society_id INTEGER NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  guard_id INTEGER NOT NULL,
  checkpoint TEXT NOT NULL,
  status TEXT DEFAULT 'ok',
  notes TEXT,
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

CREATE TABLE IF NOT EXISTS blacklist (
  id SERIAL PRIMARY KEY,
  society_id INTEGER NOT NULL REFERENCES societies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT,
  reason TEXT,
  added_by INTEGER,
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  society_id INTEGER,
  user_id INTEGER,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id INTEGER,
  details TEXT,
  prev_hash TEXT,
  row_hash TEXT,
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

CREATE TABLE IF NOT EXISTS otps (
  id SERIAL PRIMARY KEY,
  target TEXT NOT NULL,
  code TEXT NOT NULL,
  purpose TEXT DEFAULT 'login',
  expires_at TEXT NOT NULL,
  used SMALLINT DEFAULT 0,
  attempts INTEGER DEFAULT 0,
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

CREATE TABLE IF NOT EXISTS media_files (
  id SERIAL PRIMARY KEY,
  storage_key TEXT UNIQUE NOT NULL,
  society_id INTEGER,
  uploaded_by INTEGER,
  mime_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

CREATE INDEX IF NOT EXISTS idx_visitors_society ON visitors(society_id);
CREATE INDEX IF NOT EXISTS idx_visitors_flat ON visitors(flat_id);
CREATE INDEX IF NOT EXISTS idx_visitors_status ON visitors(status);
CREATE INDEX IF NOT EXISTS idx_visitors_phone ON visitors(phone);
CREATE INDEX IF NOT EXISTS idx_bills_flat ON maintenance_bills(flat_id);
CREATE INDEX IF NOT EXISTS idx_bills_society_status ON maintenance_bills(society_id, status);
CREATE INDEX IF NOT EXISTS idx_complaints_society ON complaints(society_id);
CREATE INDEX IF NOT EXISTS idx_notices_society ON notices(society_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_bookings_amenity ON bookings(amenity_id);
CREATE INDEX IF NOT EXISTS idx_memberships_user ON user_memberships(user_id);
CREATE INDEX IF NOT EXISTS idx_refresh_user ON refresh_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_payments_society ON payment_transactions(society_id);
CREATE INDEX IF NOT EXISTS idx_audit_society ON audit_logs(society_id, id);
`;

const RLS_TENANT_TABLES = [
  'flats',
  'visitors',
  'maintenance_bills',
  'payment_transactions',
  'expenses',
  'complaints',
  'notices',
  'amenities',
  'bookings',
  'polls',
  'vehicles',
  'parking_slots',
  'parking_bookings',
  'violations',
  'community_posts',
  'events',
  'emergency_contacts',
  'sos_alerts',
  'patrol_logs',
  'blacklist',
];

let schemaInitialized = false;

export async function initSchema() {
  if (schemaInitialized) return;
  if (dbEngine === 'postgres') {
    await pgPool.query(POSTGRES_SCHEMA);
    // Safe Row-Level Security policies for defense-in-depth multi-society isolation.
    for (const table of RLS_TENANT_TABLES) {
      await pgPool.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
      await pgPool.query(`DROP POLICY IF EXISTS society_isolation ON ${table}`);
      await pgPool.query(
        `CREATE POLICY society_isolation ON ${table}
         USING (
           COALESCE(current_setting('app.current_society_id', true), '') = ''
           OR society_id = current_setting('app.current_society_id', true)::integer
         )
         WITH CHECK (
           COALESCE(current_setting('app.current_society_id', true), '') = ''
           OR society_id = current_setting('app.current_society_id', true)::integer
         )`
      );
    }
  } else {
    sqliteDb.exec(SQLITE_SCHEMA);
    // Migrate existing local SQLite databases smoothly if older columns are missing.
    const auditCols = sqliteDb.prepare('PRAGMA table_info(audit_logs)').all().map((c) => c.name);
    if (!auditCols.includes('prev_hash')) sqliteDb.exec('ALTER TABLE audit_logs ADD COLUMN prev_hash TEXT');
    if (!auditCols.includes('row_hash')) sqliteDb.exec('ALTER TABLE audit_logs ADD COLUMN row_hash TEXT');
    const otpCols = sqliteDb.prepare('PRAGMA table_info(otps)').all().map((c) => c.name);
    if (!otpCols.includes('attempts')) sqliteDb.exec('ALTER TABLE otps ADD COLUMN attempts INTEGER DEFAULT 0');
  }
  schemaInitialized = true;
}

export async function ensureMembershipsSeeded() {
  await run(
    `INSERT INTO user_memberships (user_id, society_id, role, flat_id, is_default, is_active)
     SELECT id, society_id, role, flat_id, 1, is_active
     FROM users
     WHERE society_id IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM user_memberships m WHERE m.user_id = users.id AND m.society_id = users.society_id
       )`
  );
}
