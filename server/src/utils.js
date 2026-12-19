import crypto from 'node:crypto';
import { all, get, insert } from './db.js';
import { emitUser } from './realtime.js';

export const uid = (prefix = '') =>
  prefix + Math.random().toString(36).slice(2, 8).toUpperCase() + Date.now().toString(36).slice(-3).toUpperCase();

export const code = (prefix) =>
  `${prefix}-${Math.floor(100000 + Math.random() * 900000)}`;

export function computeAuditHash({ prevHash, societyId, userId, action, entity, entityId, details, createdAt }) {
  const payload = JSON.stringify({
    prevHash: prevHash || 'GENESIS',
    societyId: societyId ?? null,
    userId: userId ?? null,
    action: String(action || ''),
    entity: entity ?? null,
    entityId: entityId ?? null,
    details: String(details || ''),
    createdAt: String(createdAt || ''),
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

export async function audit(req, action, entity, entityId = null, details = '') {
  try {
    const societyId = req?.user?.society_id || null;
    const userId = req?.user?.id || null;
    const last = societyId != null
      ? await get('SELECT row_hash FROM audit_logs WHERE society_id = ? AND row_hash IS NOT NULL ORDER BY id DESC LIMIT 1', [societyId])
      : await get('SELECT row_hash FROM audit_logs WHERE society_id IS NULL AND row_hash IS NOT NULL ORDER BY id DESC LIMIT 1');

    const prevHash = last?.row_hash || 'GENESIS';
    const createdAt = new Date().toISOString();
    const safeDetails = String(details || '');
    const rowHash = computeAuditHash({
      prevHash,
      societyId,
      userId,
      action,
      entity,
      entityId,
      details: safeDetails,
      createdAt,
    });

    await insert(
      `INSERT INTO audit_logs (society_id, user_id, action, entity, entity_id, details, prev_hash, row_hash, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [societyId, userId, action, entity, entityId, safeDetails, prevHash, rowHash, createdAt]
    );
  } catch (err) {
    console.error('audit error', err.message);
  }
}

export async function verifyAuditChain(societyId) {
  const rows = societyId != null
    ? await all('SELECT * FROM audit_logs WHERE society_id = ? ORDER BY id ASC', [societyId])
    : await all('SELECT * FROM audit_logs WHERE society_id IS NULL ORDER BY id ASC');

  let prevHash = 'GENESIS';
  let checked = 0;
  let legacyRows = 0;

  for (const row of rows) {
    if (!row.row_hash) {
      legacyRows += 1;
      continue;
    }
    checked += 1;
    if (row.prev_hash !== prevHash) {
      return { valid: false, checked, legacyRows, brokenAtId: row.id, reason: 'prev_hash mismatch' };
    }
    const expected = computeAuditHash({
      prevHash: row.prev_hash,
      societyId: row.society_id,
      userId: row.user_id,
      action: row.action,
      entity: row.entity,
      entityId: row.entity_id,
      details: row.details,
      createdAt: row.created_at,
    });
    if (row.row_hash !== expected) {
      return { valid: false, checked, legacyRows, brokenAtId: row.id, reason: 'row_hash mismatch' };
    }
    prevHash = row.row_hash;
  }

  return { valid: true, checked, legacyRows, brokenAtId: null, headHash: prevHash };
}

export async function notify(userIds, { societyId = null, title, message = '', type = 'general', priority = 'normal', link = null }) {
  const ids = [...new Set((Array.isArray(userIds) ? userIds : [userIds]).filter(Boolean))];
  for (const userId of ids) {
    const notificationId = await insert(
      `INSERT INTO notifications (user_id, society_id, title, message, type, priority, link)
       VALUES (?,?,?,?,?,?,?)`,
      [userId, societyId, title, message, type, priority, link]
    );
    emitUser(userId, 'notification:new', {
      id: notificationId,
      user_id: userId,
      society_id: societyId,
      title,
      message,
      type,
      priority,
      link,
      is_read: 0,
      created_at: new Date().toISOString(),
    });
  }
  return ids.length;
}

export async function notifySociety(societyId, payload) {
  const rows = await all(
    `SELECT DISTINCT u.id
     FROM users u
     LEFT JOIN user_memberships m ON m.user_id = u.id AND m.society_id = ? AND m.is_active = 1
     WHERE u.is_active = 1
       AND u.role NOT IN ('superadmin')
       AND (u.society_id = ? OR m.society_id = ?)`,
    [societyId, societyId, societyId]
  );
  return notify(rows.map((u) => u.id), { ...payload, societyId });
}

export async function notifyRoles(societyId, roles, payload) {
  const placeholders = roles.map(() => '?').join(',');
  const rows = await all(
    `SELECT DISTINCT u.id
     FROM users u
     LEFT JOIN user_memberships m ON m.user_id = u.id AND m.society_id = ? AND m.is_active = 1
     WHERE u.is_active = 1
       AND ((u.society_id = ? AND u.role IN (${placeholders})) OR (m.society_id = ? AND m.role IN (${placeholders})))`,
    [societyId, societyId, ...roles, societyId, ...roles]
  );
  return notify(rows.map((u) => u.id), { ...payload, societyId });
}

export async function paginate(query, page = 1, limit = 20) {
  const p = Math.max(1, Number(page) || 1);
  const l = Math.min(100, Math.max(1, Number(limit) || 20));
  return all(`${query} LIMIT ? OFFSET ?`, [l, (p - 1) * l]);
}

export const priorityRank = { critical: 4, high: 3, normal: 2, low: 1 };

export function smartPriority(type) {
  const map = {
    sos: 'critical',
    visitor: 'high',
    complaint: 'high',
    bill: 'normal',
    notice: 'normal',
    amenity: 'low',
    community: 'low',
    security: 'high',
    system: 'low',
  };
  return map[type] || 'normal';
}

export function csvResponse(res, filename, rows) {
  if (!rows.length) {
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send('No data');
  }
  const headers = Object.keys(rows[0]);
  const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const content = [headers.join(','), ...rows.map((row) => headers.map((h) => escape(row[h])).join(','))].join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(content);
}

export function daysAgo(n) {
  return new Date(Date.now() - n * 86400000).toISOString();
}

export function getFlatLabel(flat) {
  return flat ? `${flat.block}-${flat.flat_number}` : '—';
}

export async function residentIdsForFlat(flatId) {
  if (!flatId) return [];
  const rows = await all(
    `SELECT DISTINCT u.id
     FROM users u
     LEFT JOIN user_memberships m ON m.user_id = u.id AND m.flat_id = ? AND m.is_active = 1
     WHERE u.is_active = 1
       AND ((u.flat_id = ? AND u.role IN ('resident','tenant')) OR (m.flat_id = ? AND m.role IN ('resident','tenant')))`,
    [flatId, flatId, flatId]
  );
  return rows.map((r) => r.id);
}

export function visitorPassLink(visitorId) {
  return `/visitors?pass=${visitorId}`;
}
