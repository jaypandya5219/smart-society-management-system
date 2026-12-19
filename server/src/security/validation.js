import { z } from 'zod';
import { PASSWORD_REQUIREMENTS, isStrongPassword, PASSWORD_MIN, PASSWORD_MAX } from './passwords.js';

/**
 * Central request validation for every /api route.
 *
 * The middleware runs after express.json() and before any router. Each rule
 * declares a strict body schema and a strict query schema. Unknown keys are
 * rejected, path parameters must be positive integer IDs, and all strings are
 * length/format constrained. Parsed (trimmed/coerced) values are written back
 * to req.body / req.query so route handlers only ever see validated data.
 */

const empty = z.strictObject({});
const ID_PATTERN = /^[1-9]\d{0,9}$/;

const idValue = z.union([
  z.number().int().min(1).max(2_147_483_647),
  z.string().trim().regex(ID_PATTERN, 'Must be a positive integer ID'),
]).transform((value) => Number(value));

const optionalId = z.union([idValue, z.literal(''), z.null()]).optional()
  .transform((value) => (value === '' || value === null || value === undefined ? undefined : value));

const nullableId = z.union([idValue, z.null()]).optional();

const text = (max, min = 1) => z.string().trim().min(min).max(max);
const optionalText = (max) => z.union([z.string().trim().max(max), z.null()]).optional()
  .transform((value) => (value === '' ? null : value));

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const email = z.string().trim().toLowerCase().max(254).regex(EMAIL_RE, 'Enter a valid email address');

const PHONE_RE = /^[+()\d][+()\d\s-]{2,23}$/;
const phone = z.string().trim().max(24).regex(PHONE_RE, 'Enter a valid phone number');
const optionalPhone = z.union([z.string().trim().max(24), z.null()]).optional()
  .transform((value) => (value === '' ? null : value))
  .refine((value) => value === null || value === undefined || PHONE_RE.test(value), {
    message: 'Enter a valid phone number',
  });

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_ONLY_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function realDate(value) {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

const dateOnly = z.string().trim().regex(DATE_ONLY_RE, 'Use YYYY-MM-DD').refine(realDate, 'Enter a real calendar date');
const timeOnly = z.string().trim().regex(TIME_ONLY_RE, 'Use HH:MM (24-hour)');
const period = z.string().trim().regex(PERIOD_RE, 'Use YYYY-MM');
const dateTime = z.string().trim().max(40)
  .refine((value) => value.includes('T') && !Number.isNaN(Date.parse(value)), 'Enter a valid ISO date and time');
const dateOrDateTime = z.union([dateOnly, dateTime]);

const loginPassword = z.string().min(1).max(PASSWORD_MAX);
const newPassword = z.string().min(PASSWORD_MIN).max(PASSWORD_MAX).refine(isStrongPassword, PASSWORD_REQUIREMENTS);
const tempPassword = z.union([z.literal(''), newPassword]).optional();

const booleanLike = z.union([z.boolean(), z.literal(0), z.literal(1)]).transform((value) => Boolean(value));

const numberIn = (min, max, label = 'value') => z.union([
  z.number(),
  z.string().trim().min(1),
]).transform((value) => Number(value)).refine((value) => Number.isFinite(value) && value >= min && value <= max, {
  message: `${label} must be between ${min} and ${max}`,
});

const optionalNumberIn = (min, max, label = 'value') => z.union([
  z.number(),
  z.string().trim(),
  z.null(),
]).optional()
  .transform((value) => (value === '' || value === null || value === undefined ? null : Number(value)))
  .refine((value) => value === null || (Number.isFinite(value) && value >= min && value <= max), {
    message: `${label} must be between ${min} and ${max}`,
  });

const queryInt = (min, max) => z.coerce.number().int().min(min).max(max).optional();

const hash16 = z.string().trim().toLowerCase().regex(/^[0-9a-f]{16}$/, 'Invalid perceptual hash');
const optionalHash16 = z.union([hash16, z.literal('')]).optional()
  .transform((value) => (value ? value : null));

/* ---------------------------------------------------------------- */
/* Image data URLs: MIME + magic-byte + size validation              */
/* ---------------------------------------------------------------- */
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const MAX_IMAGE_CHARS = Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 256;
const IMAGE_DATA_URL_RE = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/i;

function imageDataUrlProblem(value) {
  const match = IMAGE_DATA_URL_RE.exec(value);
  if (!match) return 'Only JPEG, PNG or WebP images are allowed';
  const mime = match[1].toLowerCase();
  let bytes;
  try {
    bytes = Buffer.from(match[2], 'base64');
  } catch {
    return 'Image data is not valid base64';
  }
  if (bytes.length < 32) return 'Image data is empty';
  if (bytes.length > MAX_IMAGE_BYTES) return `Image must be smaller than ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)} MB`;
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
  const isWebp = bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP';
  if (mime === 'jpeg' && !isJpeg) return 'Image content does not match its JPEG type';
  if (mime === 'png' && !isPng) return 'Image content does not match its PNG type';
  if (mime === 'webp' && !isWebp) return 'Image content does not match its WebP type';
  return null;
}

const imageDataUrl = z.union([
  z.string().max(MAX_IMAGE_CHARS),
  z.literal(''),
  z.null(),
]).optional()
  .superRefine((value, ctx) => {
    if (!value) return;
    const problem = imageDataUrlProblem(value);
    if (problem) ctx.addIssue({ code: 'custom', message: problem });
  })
  .transform((value) => (value ? value : null));

const httpsUrl = z.union([
  z.string().trim().max(2048),
  z.literal(''),
  z.null(),
]).optional()
  .superRefine((value, ctx) => {
    if (!value) return;
    try {
      const parsed = new URL(value);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
        ctx.addIssue({ code: 'custom', message: 'Only HTTPS links are allowed' });
      }
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Enter a valid HTTPS link' });
    }
  })
  .transform((value) => (value ? value : null));

const notificationPrefs = z.strictObject({
  visitor_alerts: z.boolean().optional(),
  billing_alerts: z.boolean().optional(),
  complaint_updates: z.boolean().optional(),
  notice_alerts: z.boolean().optional(),
  security_alerts: z.boolean().optional(),
  community_activity: z.boolean().optional(),
  amenity_updates: z.boolean().optional(),
  push_notifications: z.boolean().optional(),
  email_digest: z.boolean().optional(),
  sms_alerts: z.boolean().optional(),
});

/* ---------------------------------------------------------------- */
/* Enumerations                                                      */
/* ---------------------------------------------------------------- */
const ROLES = ['resident', 'tenant', 'committee', 'guard', 'admin'];
const VISITOR_CATEGORIES = ['guest', 'delivery', 'domestic', 'cab', 'service', 'other'];
const VISITOR_STATUSES = ['expected', 'inside', 'exited', 'denied'];
const APPROVAL_STATUSES = ['pending', 'approved', 'auto_approved', 'rejected', 'expired'];
const RISK_LEVELS = ['low', 'medium', 'high'];
const COMPLAINT_STATUSES = ['open', 'assigned', 'in_progress', 'resolved', 'closed', 'escalated'];
const PRIORITIES = ['urgent', 'high', 'medium', 'low'];
const NOTICE_CATEGORIES = ['general', 'maintenance', 'event', 'security', 'urgent'];
const COMMUNITY_CATEGORIES = ['discussion', 'marketplace', 'lost_found', 'event'];
const PAYMENT_METHODS = ['UPI', 'Card', 'NetBanking', 'Net Banking', 'Razorpay', 'Cash', 'Cheque', 'NEFT/IMPS'];
const FLAT_TYPES = ['1 RK', '1 BHK', '2 BHK', '3 BHK', '4 BHK', 'Penthouse', 'Studio'];
const AMENITY_ICONS = ['Building2', 'Waves', 'Dumbbell', 'PartyPopper', 'Trophy', 'BedDouble', 'Car', 'CircleDot'];
const NOTIFICATION_TYPES = [
  'visitor', 'bill', 'payment', 'complaint', 'notice', 'security', 'sos',
  'community', 'amenity', 'poll', 'system', 'general',
];

const filterEnum = (values) => z.enum(['all', ...values, '']).optional();
const optionalBodyEnum = (values) => z.enum(values).optional();

/* ---------------------------------------------------------------- */
/* Shared route schemas                                              */
/* ---------------------------------------------------------------- */
const authTarget = text(254, 3);
const visitorBodyBase = {
  phone: optionalPhone,
  purpose: optionalText(200),
  category: optionalBodyEnum(VISITOR_CATEGORIES),
  vehicle_number: z.union([z.string().trim().max(20).regex(/^[A-Za-z0-9\s-]{3,20}$/, 'Enter a valid vehicle number'), z.literal(''), z.null()]).optional()
    .transform((value) => (value ? value : null)),
  notes: optionalText(500),
};

const route = (method, path, options = {}) => ({
  method,
  path,
  body: options.body || empty,
  query: options.query || empty,
  paramPattern: options.paramPattern || ID_PATTERN,
});

const routes = [
  /* Health & Readiness */
  route('GET', '/api/health'),
  route('GET', '/api/ready'),

  /* Media */
  route('GET', '/api/media/:key', {
    paramPattern: /^[a-zA-Z0-9-]{8,80}\.(png|jpg|jpeg|webp|gif)$/i,
  }),

  /* Authentication */
  route('GET', '/api/auth/config'),
  route('POST', '/api/auth/refresh', {
    body: z.strictObject({ refresh_token: optionalText(256) }),
  }),
  route('POST', '/api/auth/logout'),
  route('GET', '/api/auth/memberships'),
  route('POST', '/api/auth/switch-society', {
    body: z.strictObject({ society_id: idValue }),
  }),
  route('POST', '/api/auth/login', {
    body: z.strictObject({ email, password: loginPassword }),
  }),
  route('GET', '/api/auth/register-options', {
    query: z.strictObject({ society_id: optionalId }),
  }),
  route('POST', '/api/auth/register', {
    body: z.strictObject({
      name: text(120, 2),
      email,
      phone: optionalPhone,
      password: newPassword,
      society_code: text(40, 2),
      flat_id: idValue,
      occupation: optionalText(120),
    }),
  }),
  route('POST', '/api/auth/otp/request', {
    body: z.strictObject({ target: authTarget, purpose: optionalBodyEnum(['login']) }),
  }),
  route('POST', '/api/auth/otp/verify', {
    body: z.strictObject({ target: authTarget, code: z.string().trim().regex(/^\d{6}$/, 'OTP must be 6 digits') }),
  }),
  route('POST', '/api/auth/forgot-password', {
    body: z.strictObject({ target: authTarget }),
  }),
  route('POST', '/api/auth/reset-password', {
    body: z.strictObject({
      target: authTarget,
      code: z.string().trim().regex(/^\d{6}$/, 'Reset code must be 6 digits'),
      password: newPassword,
    }),
  }),
  route('GET', '/api/auth/me'),
  route('PATCH', '/api/auth/profile', {
    body: z.strictObject({
      name: text(120).optional(),
      phone: optionalPhone,
      avatar: imageDataUrl,
      emergency_contact: optionalText(120),
      occupation: optionalText(120),
      gender: optionalBodyEnum(['', 'male', 'female', 'other']),
      notification_prefs: notificationPrefs.optional(),
    }),
  }),
  route('POST', '/api/auth/change-password', {
    body: z.strictObject({ current_password: loginPassword, new_password: newPassword }),
  }),
  route('GET', '/api/auth/directory'),

  /* Visitors */
  route('GET', '/api/visitors', {
    query: z.strictObject({
      status: filterEnum(VISITOR_STATUSES),
      approval_status: filterEnum(APPROVAL_STATUSES),
      category: filterEnum(VISITOR_CATEGORIES),
      risk_level: filterEnum(RISK_LEVELS),
      date: dateOnly.optional(),
      q: optionalText(100),
      limit: queryInt(1, 300),
    }),
  }),
  route('GET', '/api/visitors/analytics'),
  route('GET', '/api/visitors/passes'),
  route('GET', '/api/visitors/blacklist'),
  route('POST', '/api/visitors/blacklist', {
    body: z.strictObject({ name: text(120), phone: optionalPhone, reason: optionalText(500) }),
  }),
  route('DELETE', '/api/visitors/blacklist/:id'),
  route('POST', '/api/visitors/verify', {
    body: z.strictObject({ code: text(4096) }),
  }),
  route('POST', '/api/visitors/preapprove', {
    body: z.strictObject({
      name: text(120),
      ...visitorBodyBase,
      scheduled_from: dateTime,
      scheduled_to: dateTime,
      flat_id: optionalId,
    }).refine((value) => new Date(value.scheduled_to) > new Date(value.scheduled_from), {
      path: ['scheduled_to'],
      message: 'Valid until must be after valid from',
    }),
  }),
  route('POST', '/api/visitors', {
    body: z.strictObject({
      flat_id: idValue,
      name: text(120),
      ...visitorBodyBase,
      company: optionalText(120),
      photo: imageDataUrl,
      image_hash: optionalHash16,
    }),
  }),
  route('GET', '/api/visitors/:id'),
  route('GET', '/api/visitors/:id/qr'),
  route('PATCH', '/api/visitors/:id', {
    body: z.strictObject({ notes: optionalText(500) }),
  }),
  route('POST', '/api/visitors/:id/approve'),
  route('POST', '/api/visitors/:id/reject', {
    body: z.strictObject({ reason: optionalText(300) }),
  }),
  route('POST', '/api/visitors/:id/checkin'),
  route('POST', '/api/visitors/:id/checkout'),

  /* Billing */
  route('GET', '/api/billing', {
    query: z.strictObject({
      status: filterEnum(['paid', 'unpaid', 'overdue']),
      period: period.optional(),
      q: optionalText(100),
    }),
  }),
  route('GET', '/api/billing/finance'),
  route('POST', '/api/billing/expenses', {
    body: z.strictObject({
      category: optionalText(80),
      title: text(120),
      description: optionalText(1000),
      amount: numberIn(1, 10_000_000, 'Amount'),
      expense_date: dateOnly.optional(),
      vendor: optionalText(120),
    }),
  }),
  route('DELETE', '/api/billing/expenses/:id'),
  route('POST', '/api/billing/generate', {
    body: z.strictObject({ period: period.optional() }),
  }),
  route('POST', '/api/billing/remind'),
  route('POST', '/api/billing/webhook', {
    body: z.record(z.string(), z.unknown()),
  }),
  route('POST', '/api/billing/:id/order'),
  route('POST', '/api/billing/:id/verify', {
    body: z.strictObject({
      razorpay_order_id: text(120),
      razorpay_payment_id: optionalText(120),
      razorpay_signature: optionalText(256),
      method: optionalBodyEnum(PAYMENT_METHODS),
    }),
  }),
  route('POST', '/api/billing/:id/pay', {
    body: z.strictObject({
      method: optionalBodyEnum(PAYMENT_METHODS),
      manual_ref: optionalText(120),
    }),
  }),
  route('GET', '/api/billing/:id/receipt'),
  route('GET', '/api/billing/export'),

  /* Complaints */
  route('GET', '/api/complaints', {
    query: z.strictObject({
      status: filterEnum(COMPLAINT_STATUSES),
      priority: filterEnum(PRIORITIES),
      category: optionalText(60),
      q: optionalText(100),
    }),
  }),
  route('GET', '/api/complaints/analytics'),
  route('POST', '/api/complaints', {
    body: z.strictObject({
      title: text(160),
      description: text(5000),
      category: optionalText(60),
      priority: optionalBodyEnum(PRIORITIES),
      photo: imageDataUrl,
      flat_id: optionalId,
    }),
  }),
  route('PATCH', '/api/complaints/:id', {
    body: z.strictObject({
      status: optionalBodyEnum(COMPLAINT_STATUSES),
      assigned_to: optionalText(120),
      priority: optionalBodyEnum(PRIORITIES),
      note: optionalText(1000),
    }),
  }),
  route('POST', '/api/complaints/:id/feedback', {
    body: z.strictObject({
      rating: z.coerce.number().int().min(1).max(5),
      feedback: optionalText(1000),
    }),
  }),

  /* Notices */
  route('GET', '/api/notices', {
    query: z.strictObject({
      category: filterEnum(NOTICE_CATEGORIES),
      q: optionalText(100),
    }),
  }),
  route('POST', '/api/notices', {
    body: z.strictObject({
      title: text(160),
      content: text(5000),
      category: optionalBodyEnum(NOTICE_CATEGORIES),
      is_pinned: booleanLike.optional(),
      attachment: httpsUrl,
      expires_at: z.union([dateOrDateTime, z.literal(''), z.null()]).optional()
        .transform((value) => (value ? value : null)),
    }),
  }),
  route('GET', '/api/notices/:id/readers'),
  route('POST', '/api/notices/:id/read'),
  route('PATCH', '/api/notices/:id', {
    body: z.strictObject({
      title: text(160).optional(),
      content: text(5000).optional(),
      category: optionalBodyEnum(NOTICE_CATEGORIES),
      is_pinned: booleanLike.optional(),
      attachment: httpsUrl,
      expires_at: z.union([dateOrDateTime, z.literal(''), z.null()]).optional()
        .transform((value) => (value ? value : null)),
    }),
  }),
  route('DELETE', '/api/notices/:id'),

  /* Amenities */
  route('GET', '/api/amenities'),
  route('GET', '/api/amenities/bookings', {
    query: z.strictObject({
      scope: optionalBodyEnum(['mine']),
      date: dateOnly.optional(),
      amenity_id: optionalId,
      status: filterEnum(['confirmed', 'cancelled', 'completed']),
    }),
  }),
  route('GET', '/api/amenities/slots', {
    query: z.strictObject({ amenity_id: idValue, date: dateOnly.optional() }),
  }),
  route('POST', '/api/amenities/bookings', {
    body: z.strictObject({
      amenity_id: idValue,
      booking_date: dateOnly,
      start_time: timeOnly,
      end_time: timeOnly,
      guests: z.coerce.number().int().min(1).max(100).optional(),
      purpose: optionalText(200),
    }).refine((value) => value.start_time < value.end_time, {
      path: ['end_time'],
      message: 'End time must be after start time',
    }),
  }),
  route('POST', '/api/amenities/bookings/:id/cancel'),
  route('POST', '/api/amenities/bookings/:id/order'),
  route('POST', '/api/amenities/bookings/:id/verify', {
    body: z.strictObject({
      razorpay_order_id: text(120),
      razorpay_payment_id: optionalText(120),
      razorpay_signature: optionalText(256),
      method: optionalBodyEnum(PAYMENT_METHODS),
    }),
  }),
  route('POST', '/api/amenities/bookings/:id/pay', {
    body: z.strictObject({
      method: optionalBodyEnum(PAYMENT_METHODS),
      manual_ref: optionalText(120),
    }),
  }),
  route('GET', '/api/amenities/forecast/:id'),
  route('POST', '/api/amenities', {
    body: z.strictObject({
      name: text(120),
      description: optionalText(1000),
      capacity: z.coerce.number().int().min(1).max(1000),
      opening_time: timeOnly,
      closing_time: timeOnly,
      price: numberIn(0, 1_000_000, 'Price'),
      rules: optionalText(2000),
      icon: optionalBodyEnum(AMENITY_ICONS),
    }),
  }),
  route('PATCH', '/api/amenities/:id', {
    body: z.strictObject({
      name: text(120).optional(),
      description: optionalText(1000),
      capacity: z.coerce.number().int().min(1).max(1000).optional(),
      opening_time: timeOnly.optional(),
      closing_time: timeOnly.optional(),
      price: numberIn(0, 1_000_000, 'Price').optional(),
      rules: optionalText(2000),
      icon: optionalBodyEnum(AMENITY_ICONS),
      is_active: booleanLike.optional(),
    }),
  }),

  /* Polls */
  route('GET', '/api/polls'),
  route('POST', '/api/polls', {
    body: z.strictObject({
      question: text(200),
      description: optionalText(1000),
      options: z.array(text(200)).min(2).max(8),
      is_anonymous: booleanLike.optional(),
      ends_at: dateTime.optional(),
    }),
  }),
  route('POST', '/api/polls/:id/vote', {
    body: z.strictObject({ option_index: z.coerce.number().int().min(0).max(100) }),
  }),
  route('POST', '/api/polls/:id/close'),
  route('DELETE', '/api/polls/:id'),

  /* Community */
  route('GET', '/api/community/posts', {
    query: z.strictObject({
      category: filterEnum(COMMUNITY_CATEGORIES),
      q: optionalText(100),
    }),
  }),
  route('POST', '/api/community/posts', {
    body: z.strictObject({
      title: text(160),
      content: text(5000),
      category: optionalBodyEnum(COMMUNITY_CATEGORIES),
      price: z.union([z.number(), z.string().trim(), z.null()]).optional()
        .transform((value) => (value === '' || value === null || value === undefined ? null : Number(value)))
        .refine((value) => value === null || (Number.isFinite(value) && value >= 0 && value <= 10_000_000), {
          message: 'Price must be a positive amount',
        }),
      item_type: optionalText(60),
      image: imageDataUrl,
      is_pinned: booleanLike.optional(),
    }),
  }),
  route('POST', '/api/community/posts/:id/like'),
  route('POST', '/api/community/posts/:id/comments', {
    body: z.strictObject({ content: text(1000) }),
  }),
  route('DELETE', '/api/community/posts/:id'),
  route('GET', '/api/community/events'),
  route('POST', '/api/community/events', {
    body: z.strictObject({
      title: text(160),
      description: optionalText(1000),
      event_date: dateOnly,
      start_time: timeOnly.optional(),
      end_time: timeOnly.optional(),
      venue: optionalText(120),
    }),
  }),
  route('POST', '/api/community/events/:id/rsvp'),

  /* Notifications */
  route('GET', '/api/notifications', {
    query: z.strictObject({
      limit: queryInt(1, 100),
      unread: optionalBodyEnum(['true', 'false']),
      type: filterEnum(NOTIFICATION_TYPES),
    }),
  }),
  route('GET', '/api/notifications/preferences'),
  route('PATCH', '/api/notifications/preferences', {
    body: z.strictObject({ preferences: notificationPrefs }),
  }),
  route('POST', '/api/notifications/read-all'),
  route('POST', '/api/notifications/:id/read'),
  route('DELETE', '/api/notifications/:id'),

  /* Emergency */
  route('GET', '/api/emergency/contacts'),
  route('POST', '/api/emergency/contacts', {
    body: z.strictObject({
      name: text(120),
      role: optionalText(120),
      phone,
      category: optionalBodyEnum(['society', 'ambulance', 'police', 'fire', 'hospital', 'other']),
    }),
  }),
  route('GET', '/api/emergency/intercom'),
  route('GET', '/api/emergency/sos', {
    query: z.strictObject({ status: filterEnum(['active', 'acknowledged', 'resolved']) }),
  }),
  route('POST', '/api/emergency/sos', {
    body: z.strictObject({
      message: optionalText(500),
      location: optionalText(200),
      type: optionalBodyEnum(['Medical', 'Fire', 'Security', 'Lift']),
    }),
  }),
  route('PATCH', '/api/emergency/sos/:id', {
    body: z.strictObject({ status: z.enum(['active', 'acknowledged', 'resolved']) }),
  }),
  route('GET', '/api/emergency/patrol'),
  route('POST', '/api/emergency/patrol', {
    body: z.strictObject({
      checkpoint: text(120),
      status: optionalBodyEnum(['ok', 'issue']),
      notes: optionalText(1000),
    }),
  }),

  /* Parking */
  route('GET', '/api/parking'),
  route('POST', '/api/parking/vehicles', {
    body: z.strictObject({
      vehicle_number: z.string().trim().max(20).regex(/^[A-Za-z0-9\s-]{3,20}$/, 'Enter a valid vehicle number'),
      type: optionalBodyEnum(['car', 'bike']),
      model: optionalText(80),
      color: optionalText(80),
      flat_id: optionalId,
      parking_slot: optionalText(20),
    }),
  }),
  route('DELETE', '/api/parking/vehicles/:id'),
  route('POST', '/api/parking/guest-bookings', {
    body: z.strictObject({
      guest_name: text(120),
      vehicle_number: z.string().trim().max(20).regex(/^[A-Za-z0-9\s-]{3,20}$/, 'Enter a valid vehicle number'),
      from_time: dateTime.optional(),
      to_time: dateTime.optional(),
      slot_id: optionalId,
    }),
  }),
  route('POST', '/api/parking/guest-bookings/:id/cancel'),
  route('GET', '/api/parking/violations'),
  route('POST', '/api/parking/violations', {
    body: z.strictObject({
      vehicle_number: z.string().trim().max(20).regex(/^[A-Za-z0-9\s-]{3,20}$/, 'Enter a valid vehicle number'),
      description: text(1000),
      location: optionalText(120),
    }),
  }),
  route('PATCH', '/api/parking/violations/:id', {
    body: z.strictObject({ status: optionalBodyEnum(['open', 'resolved']) }),
  }),

  /* Admin */
  route('GET', '/api/admin/users', {
    query: z.strictObject({
      role: filterEnum(ROLES),
      status: filterEnum(['active', 'inactive']),
      q: optionalText(100),
    }),
  }),
  route('POST', '/api/admin/users', {
    body: z.strictObject({
      name: text(120, 2),
      email,
      phone: optionalPhone,
      password: tempPassword,
      role: optionalBodyEnum(['resident', 'tenant', 'committee', 'guard']),
      flat_id: optionalId,
      occupation: optionalText(120),
    }),
  }),
  route('PATCH', '/api/admin/users/:id', {
    body: z.strictObject({
      name: text(120).optional(),
      phone: optionalPhone,
      occupation: optionalText(120),
      emergency_contact: optionalText(120),
      is_active: booleanLike.optional(),
      role: optionalBodyEnum(['resident', 'tenant', 'committee', 'guard']),
      password: tempPassword,
      flat_id: nullableId,
    }),
  }),
  route('GET', '/api/admin/flats', {
    query: z.strictObject({
      status: filterEnum(['vacant', 'occupied', 'rented']),
      block: optionalText(20),
      q: optionalText(100),
    }),
  }),
  route('POST', '/api/admin/flats', {
    body: z.strictObject({
      block: text(20),
      flat_number: text(20),
      floor: optionalNumberIn(-5, 200, 'Floor'),
      type: optionalBodyEnum(FLAT_TYPES),
      area: optionalNumberIn(1, 100_000, 'Area'),
      maintenance_amount: optionalNumberIn(0, 1_000_000, 'Maintenance amount'),
    }),
  }),
  route('PATCH', '/api/admin/flats/:id', {
    body: z.strictObject({
      flat_number: text(20).optional(),
      type: optionalBodyEnum(FLAT_TYPES),
      area: optionalNumberIn(1, 100_000, 'Area'),
      maintenance_amount: optionalNumberIn(0, 1_000_000, 'Maintenance amount'),
      status: optionalBodyEnum(['vacant', 'occupied', 'rented']),
      owner_id: nullableId,
      tenant_id: nullableId,
    }),
  }),
  route('GET', '/api/admin/analytics'),
  route('GET', '/api/admin/audit/verify'),
  route('GET', '/api/admin/audit', {
    query: z.strictObject({ limit: queryInt(1, 200), action: optionalText(64) }),
  }),
  route('GET', '/api/admin/reports', {
    query: z.strictObject({
      type: optionalBodyEnum(['residents', 'flats', 'visitors', 'complaints', 'expenses']),
    }),
  }),
  route('GET', '/api/admin/societies'),
  route('POST', '/api/admin/societies', {
    body: z.strictObject({
      name: text(120, 2),
      code: z.string().trim().max(20).regex(/^[A-Za-z0-9-]{2,20}$/, 'Use letters, numbers and hyphens only'),
      address: optionalText(200),
      city: optionalText(80),
      state: optionalText(80),
      pincode: z.union([z.string().trim().regex(/^\d{6}$/, 'Pincode must be 6 digits'), z.literal(''), z.null()]).optional()
        .transform((value) => (value ? value : null)),
      blocks: optionalText(120),
      tagline: optionalText(200),
      admin_name: text(120, 2),
      admin_email: email,
      admin_phone: optionalPhone,
      admin_password: tempPassword,
    }),
  }),
  route('PATCH', '/api/admin/societies/:id', {
    body: z.strictObject({
      name: text(120).optional(),
      address: optionalText(200),
      city: optionalText(80),
      state: optionalText(80),
      pincode: z.union([z.string().trim().regex(/^\d{6}$/, 'Pincode must be 6 digits'), z.literal(''), z.null()]).optional()
        .transform((value) => (value ? value : null)),
      blocks: optionalText(120),
      tagline: optionalText(200),
      rules: optionalText(5000),
    }),
  }),
  route('GET', '/api/admin/platform-audit'),

  /* Dashboard */
  route('GET', '/api/dashboard'),

  /* Local AI */
  route('POST', '/api/ai/chat', {
    body: z.strictObject({ message: text(500) }),
  }),
  route('GET', '/api/ai/insights'),
  route('POST', '/api/ai/risk-preview', {
    body: z.strictObject({
      phone: optionalPhone,
      name: optionalText(120),
      category: optionalBodyEnum(VISITOR_CATEGORIES),
      flat_id: optionalId,
      visit_time: dateTime.optional(),
    }),
  }),
  route('POST', '/api/ai/face-match', {
    body: z.strictObject({ image_hash: hash16 }),
  }),
  route('GET', '/api/ai/forecast/:amenityId'),
  route('GET', '/api/ai/frequent-visitors'),
  route('GET', '/api/ai/meta'),
];

/* ---------------------------------------------------------------- */
/* Path matching                                                     */
/* ---------------------------------------------------------------- */
function compile(definition) {
  const segments = definition.path.split('/').filter(Boolean);
  const paramNames = [];
  const pattern = segments.map((segment) => {
    if (segment.startsWith(':')) {
      paramNames.push(segment.slice(1));
      // Match any segment here so invalid IDs reach the explicit 400 below
      // instead of falling through to a route handler as a 404.
      return '([^/]+)';
    }
    return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('/');
  return {
    ...definition,
    paramNames,
    regex: new RegExp(`^/${pattern}/?$`),
    // Static routes win over parameterised routes when both could match.
    specificity: segments.filter((segment) => !segment.startsWith(':')).length,
  };
}

const compiled = routes.map(compile).sort((a, b) => b.specificity - a.specificity || b.path.length - a.path.length);

function match(method, path) {
  for (const item of compiled) {
    if (item.method !== method) continue;
    const result = item.regex.exec(path);
    if (result) return { item, params: result.slice(1) };
  }
  return null;
}

function issueList(error) {
  return error.issues.slice(0, 12).map((issue) => ({
    field: issue.path.length ? issue.path.join('.') : '(root)',
    message: issue.message,
  }));
}

function invalid(res, error, message = 'Invalid request data') {
  return res.status(400).json({ error: message, code: 'VALIDATION_ERROR', details: issueList(error) });
}

/**
 * Express middleware: validate every /api request against the route table.
 */
export function validateRequest(req, res, next) {
  // Work from the original URL: this middleware may be mounted below /api.
  const requestPath = (req.originalUrl || req.url || '').split('?')[0];
  if (!requestPath.startsWith('/api')) return next();
  if (req.method === 'OPTIONS') return next();

  const method = req.method === 'HEAD' ? 'GET' : req.method;
  const found = match(method, requestPath);
  if (!found) return next(); // unknown route; the API 404 handler answers

  const { item, params } = found;

  // Path parameters: validate each parameter segment against the route's pattern.
  if (params.some((value) => !item.paramPattern.test(value))) {
    return res.status(400).json({
      error: 'Invalid request parameter',
      code: 'VALIDATION_ERROR',
      details: item.paramNames.map((name, index) => ({ field: name, message: `Invalid ${name}` })),
    });
  }

  // Body (empty objects are accepted for routes without a body).
  const rawBody = req.body === undefined || req.body === null ? {} : req.body;
  const bodyResult = item.body.safeParse(rawBody);
  if (!bodyResult.success) return invalid(res, bodyResult.error);

  // Query string.
  const queryResult = item.query.safeParse(req.query || {});
  if (!queryResult.success) return invalid(res, queryResult.error);

  // req.body is a normal own property.
  req.body = bodyResult.data;

  // Express 4 exposes req.query through a getter, so define a validated own
  // property that shadows it for downstream routers.
  Object.defineProperty(req, 'query', {
    value: queryResult.data,
    writable: true,
    configurable: true,
    enumerable: true,
  });

  return next();
}

export const validationSchemas = {
  email,
  phone,
  newPassword,
  imageDataUrl,
  httpsUrl,
  notificationPrefs,
  ID_PATTERN,
};

export const validationRouteTable = compiled.map(({ method, path }) => ({ method, path }));
