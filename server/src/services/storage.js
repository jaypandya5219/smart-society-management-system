/**
 * Private disk media storage service.
 *
 * Extracts validated base64 image uploads (avatars, visitor photos, complaint
 * attachments, community posts) out of SQL rows into private disk storage
 * outside any public static directory, and records metadata + SHA-256 checksum
 * in media_files for authenticated society-scoped download (/api/media/:key).
 *
 * Legacy inline data URLs in already-seeded DB rows remain supported cleanly.
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { insert } from '../db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_MEDIA_DIR = path.resolve(__dirname, '../../uploads');
const MAX_MEDIA_BYTES = 2 * 1024 * 1024; // 2 MB decoded image limit

export function getMediaDir() {
  const configured = process.env.MEDIA_DIR?.trim();
  return configured ? path.resolve(configured) : DEFAULT_MEDIA_DIR;
}

export function isDiskStorageEnabled() {
  return (process.env.MEDIA_STORAGE || 'disk').toLowerCase() === 'disk';
}

const MIME_TO_EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

function hasValidImageMagic(buf, mime) {
  if (!buf || buf.length < 12) return false;
  if (mime === 'image/png') {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mime === 'image/jpeg' || mime === 'image/jpg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === 'image/gif') {
    const header = buf.subarray(0, 6).toString('ascii');
    return header === 'GIF87a' || header === 'GIF89a';
  }
  if (mime === 'image/webp') {
    return buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  return false;
}

export function mediaAbsPath(societyId, storageKey) {
  const safeSocietyDir = String(societyId ?? 'global').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeKey = path.basename(String(storageKey || ''));
  if (!safeKey || safeKey !== storageKey) {
    throw Object.assign(new Error('Invalid media key'), { status: 400 });
  }
  const mediaRoot = getMediaDir();
  const absPath = path.resolve(mediaRoot, safeSocietyDir, safeKey);
  if (!absPath.startsWith(mediaRoot + path.sep)) {
    throw Object.assign(new Error('Invalid media path'), { status: 403 });
  }
  return absPath;
}

/**
 * If value is a data:image/... URL and disk storage is enabled, persist it as a
 * private file and return `/api/media/<storage_key>`. Otherwise return value unchanged.
 */
export async function persistMediaIfDataUrl(value, { societyId = null, uploadedBy = null }) {
  if (!value || typeof value !== 'string') return value || null;
  if (!value.startsWith('data:') || !isDiskStorageEnabled()) return value;

  const match = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(value.trim());
  if (!match) {
    throw Object.assign(new Error('Unsupported media data URL format'), { status: 400 });
  }

  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const ext = MIME_TO_EXT[mimeType];
  const buffer = Buffer.from(match[2], 'base64');

  if (buffer.length === 0 || buffer.length > MAX_MEDIA_BYTES) {
    throw Object.assign(new Error('Image payload exceeds 2 MB limit'), { status: 413 });
  }
  if (!hasValidImageMagic(buffer, mimeType)) {
    throw Object.assign(new Error('Image header bytes do not match declared MIME type'), { status: 400 });
  }

  const storageKey = `${crypto.randomUUID()}.${ext}`;
  const absPath = mediaAbsPath(societyId, storageKey);

  await fs.mkdir(path.dirname(absPath), { recursive: true });
  await fs.writeFile(absPath, buffer);

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  await insert(
    `INSERT INTO media_files (storage_key, society_id, uploaded_by, mime_type, byte_size, sha256)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [storageKey, societyId, uploadedBy, mimeType, buffer.length, sha256]
  );

  return `/api/media/${storageKey}`;
}

export async function readStoredMediaBuffer(societyId, storageKey) {
  const absPath = mediaAbsPath(societyId, storageKey);
  return fs.readFile(absPath);
}

export async function deleteStoredMedia(societyId, storageKey) {
  const absPath = mediaAbsPath(societyId, storageKey);
  await fs.unlink(absPath).catch(() => {});
}
