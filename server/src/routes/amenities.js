import { Router } from 'express';
import { all, dateOnlyStr, get, insert, run } from '../db.js';
import { authRequired, requireRole } from '../auth.js';
import { wrapRouter } from '../security/asyncRouter.js';
import { forecastAmenity } from '../ai.js';
import { audit, notify } from '../utils.js';
import {
  createPaymentOrder,
  getPaymentConfig,
  isDemoPaymentAllowed,
  verifyRazorpayPaymentSignature,
} from '../services/payments.js';

const router = wrapRouter(Router());
router.use(authRequired);

const today = () => dateOnlyStr(0);

async function bookingRows(where, params) {
  const rows = await all(
    `SELECT b.*, a.name AS amenity_name, a.icon, a.opening_time, a.closing_time,
            u.name AS user_name, u.phone AS user_phone, f.block, f.flat_number
     FROM bookings b
     JOIN amenities a ON a.id = b.amenity_id
     LEFT JOIN users u ON u.id = b.user_id
     LEFT JOIN flats f ON f.id = u.flat_id
     WHERE ${where}
     ORDER BY b.booking_date DESC, b.start_time DESC`,
    params
  );
  return rows.map((b) => ({ ...b, flat: b.block ? `${b.block}-${b.flat_number}` : null }));
}

/* GET /api/amenities */
router.get('/', async (req, res) => {
  if (!req.user.society_id) return res.json({ amenities: [] });
  const amenities = await all(
    `SELECT a.*,
            (SELECT COUNT(*) FROM bookings b WHERE b.amenity_id = a.id AND b.booking_date >= ? AND b.status='confirmed') AS upcoming_bookings
     FROM amenities a WHERE a.society_id = ? AND a.is_active = 1 ORDER BY a.id`,
    [today(), req.user.society_id]
  );
  res.json({ amenities });
});

/* GET /api/amenities/bookings */
router.get('/bookings', async (req, res) => {
  if (!req.user.society_id) return res.json({ bookings: [], summary: {} });
  const params = [req.user.society_id];
  let where = 'b.society_id = ?';
  if (['resident', 'tenant'].includes(req.user.role)) {
    where += ' AND b.user_id = ?';
    params.push(req.user.id);
  } else if (req.query.scope === 'mine') {
    where += ' AND b.user_id = ?';
    params.push(req.user.id);
  }
  if (req.query.date) {
    where += ' AND b.booking_date = ?';
    params.push(req.query.date);
  }
  if (req.query.amenity_id) {
    where += ' AND b.amenity_id = ?';
    params.push(req.query.amenity_id);
  }
  if (req.query.status) {
    where += ' AND b.status = ?';
    params.push(req.query.status);
  }
  const bookings = await bookingRows(where, params);
  const currentDay = today();
  const upcoming = bookings.filter((b) => b.booking_date >= currentDay && b.status === 'confirmed');
  const summary = {
    upcoming: upcoming.length,
    total: bookings.length,
    spent: Math.round(bookings.filter((b) => b.payment_status === 'paid').reduce((s, b) => s + Number(b.amount || 0), 0)),
    hours: Math.round(bookings.filter((b) => b.status !== 'cancelled').reduce((s, b) => s + (parseInt(b.end_time, 10) - parseInt(b.start_time, 10)), 0)),
    unpaid: upcoming.filter((b) => b.payment_status === 'unpaid').length,
  };
  res.json({ bookings, summary, paymentConfig: getPaymentConfig() });
});

/* GET /api/amenities/slots?amenity_id=&date= */
router.get('/slots', async (req, res) => {
  const amenity = await get('SELECT * FROM amenities WHERE id = ? AND society_id = ?', [req.query.amenity_id, req.user.society_id]);
  if (!amenity) return res.status(404).json({ error: 'Amenity not found' });
  const date = req.query.date || today();
  const toMinutes = (value) => {
    const [h, m] = String(value || '00:00').split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const toTime = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  const openMinutes = toMinutes(amenity.opening_time || '06:00');
  const closeMinutes = toMinutes(amenity.closing_time || '22:00');
  const booked = await all(
    `SELECT b.*, u.name AS user_name FROM bookings b LEFT JOIN users u ON u.id = b.user_id
     WHERE b.amenity_id = ? AND b.booking_date = ? AND b.status != 'cancelled'`,
    [amenity.id, date]
  );
  const slots = [];
  for (let minute = openMinutes; minute + 60 <= closeMinutes; minute += 60) {
    const start = toTime(minute);
    const end = toTime(minute + 60);
    const booking = booked.find((b) => b.start_time < end && b.end_time > start);
    const isPast = new Date(`${date}T${start}:00`) < new Date();
    slots.push({
      start,
      end,
      status: booking ? 'booked' : isPast ? 'past' : 'available',
      booking: booking ? { id: booking.id, user: booking.user_name, mine: booking.user_id === req.user.id, purpose: booking.purpose } : null,
    });
  }
  res.json({ amenity, date, slots });
});

/* POST /api/amenities/bookings */
router.post('/bookings', requireRole('resident', 'tenant', 'admin'), async (req, res) => {
  const { amenity_id, booking_date, start_time, end_time, guests = 1, purpose } = req.body || {};
  if (!amenity_id || !booking_date || !start_time || !end_time) {
    return res.status(400).json({ error: 'Amenity, date, start time and end time are required' });
  }
  const amenity = await get('SELECT * FROM amenities WHERE id = ? AND society_id = ? AND is_active = 1', [amenity_id, req.user.society_id]);
  if (!amenity) return res.status(404).json({ error: 'Amenity not found' });
  if (booking_date < today()) return res.status(400).json({ error: 'Cannot book a past date' });
  if (start_time >= end_time) return res.status(400).json({ error: 'End time must be after start time' });
  const open = amenity.opening_time || '06:00';
  const close = amenity.closing_time || '22:00';
  if (start_time < open || end_time > close) {
    return res.status(400).json({ error: `${amenity.name} is available between ${open} and ${close}` });
  }
  const startHour = parseInt(start_time.split(':')[0], 10);
  const endHour = parseInt(end_time.split(':')[0], 10);
  if (endHour - startHour > 6) return res.status(400).json({ error: 'Maximum booking duration is 6 hours' });
  if (Number(guests) > amenity.capacity) {
    return res.status(400).json({ error: `Maximum capacity is ${amenity.capacity} guests` });
  }
  const conflict = await get(
    `SELECT b.*, u.name AS user_name FROM bookings b LEFT JOIN users u ON u.id = b.user_id
     WHERE b.amenity_id = ? AND b.booking_date = ? AND b.status != 'cancelled'
       AND b.start_time < ? AND b.end_time > ?`,
    [amenity.id, booking_date, end_time, start_time]
  );
  if (conflict) {
    return res.status(409).json({ error: `That slot overlaps with an existing booking (${conflict.start_time}–${conflict.end_time}).` });
  }
  const hours = Math.max(1, Math.round((new Date(`2000-01-01T${end_time}`) - new Date(`2000-01-01T${start_time}`)) / 3600000));
  const amount = Number(amenity.price || 0) * hours;
  const id = await insert(
    `INSERT INTO bookings (society_id, amenity_id, user_id, booking_date, start_time, end_time, guests, purpose, amount, status, payment_status)
     VALUES (?,?,?,?,?,?,?,?,?, 'confirmed', ?)`,
    [req.user.society_id, amenity.id, req.user.id, booking_date, start_time, end_time, Number(guests) || 1, purpose || null, amount, amount === 0 ? 'paid' : 'unpaid']
  );
  await notify([req.user.id], {
    societyId: req.user.society_id,
    title: `Booking confirmed: ${amenity.name}`,
    message: `${booking_date} · ${start_time} – ${end_time}${amount ? ` · ₹${amount} payment due` : ' · Free amenity'}.`,
    type: 'amenity',
    priority: 'normal',
    link: '/amenities',
  });
  await audit(req, 'BOOK_AMENITY', 'bookings', id, `${amenity.name} on ${booking_date} ${start_time}-${end_time}`);
  const [booking] = await bookingRows('b.id = ?', [id]);
  res.status(201).json({ booking, message: 'Amenity booked successfully' });
});

/* POST /api/amenities/bookings/:id/cancel */
router.post('/bookings/:id/cancel', async (req, res) => {
  const booking = await get('SELECT * FROM bookings WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!booking) return res.status(404).json({ error: 'Booking not found' });
  if (booking.user_id !== req.user.id && !['admin', 'committee'].includes(req.user.role)) {
    return res.status(403).json({ error: 'You cannot cancel this booking' });
  }
  if (booking.status === 'cancelled') return res.status(400).json({ error: 'Booking is already cancelled' });
  if (booking.user_id === req.user.id) {
    const startAt = new Date(`${booking.booking_date}T${booking.start_time}:00`);
    if (startAt - new Date() < 2 * 3600000) {
      return res.status(400).json({ error: 'Bookings can only be cancelled at least 2 hours before the start time' });
    }
  }
  await run("UPDATE bookings SET status='cancelled', payment_status = CASE WHEN payment_status='paid' THEN 'refunded' ELSE payment_status END WHERE id=?", [booking.id]);
  const amenity = await get('SELECT name FROM amenities WHERE id = ?', [booking.amenity_id]);
  await notify([booking.user_id, req.user.id], {
    societyId: booking.society_id,
    title: 'Booking cancelled',
    message: `${amenity?.name || 'Amenity'} booking on ${booking.booking_date} was cancelled.${booking.payment_status === 'paid' ? ' Refund initiated.' : ''}`,
    type: 'amenity',
    priority: 'low',
    link: '/amenities',
  });
  await audit(req, 'CANCEL_BOOKING', 'bookings', booking.id, `Cancelled ${amenity?.name}`);
  res.json({ message: `Booking cancelled${booking.payment_status === 'paid' ? ' — refund initiated' : ''}` });
});

/* POST /api/amenities/bookings/:id/order */
router.post('/bookings/:id/order', requireRole('resident', 'tenant', 'admin'), async (req, res) => {
  const booking = await get('SELECT * FROM bookings WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!booking) return res.status(404).json({ error: 'Booking not found' });
  if (booking.user_id !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'You cannot pay for this booking' });
  }
  if (booking.payment_status === 'paid') return res.status(400).json({ error: 'Booking is already paid' });
  if (Number(booking.amount) <= 0) return res.status(400).json({ error: 'Free amenities do not require payment' });

  const order = await createPaymentOrder({
    amountInRupees: booking.amount,
    receipt: `bkg_${booking.id}_${Date.now()}`,
    notes: { society_id: String(booking.society_id), booking_id: String(booking.id) },
  });

  await insert(
    `INSERT INTO payment_transactions (society_id, booking_id, user_id, provider, order_id, amount, currency, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'created')`,
    [booking.society_id, booking.id, req.user.id, order.provider, order.orderId, booking.amount, order.currency]
  );

  res.json({ order, paymentConfig: getPaymentConfig() });
});

/* POST /api/amenities/bookings/:id/verify */
router.post('/bookings/:id/verify', requireRole('resident', 'tenant', 'admin'), async (req, res) => {
  const booking = await get('SELECT * FROM bookings WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!booking) return res.status(404).json({ error: 'Booking not found' });
  if (booking.user_id !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'You cannot verify payment for this booking' });
  }
  if (booking.payment_status === 'paid') {
    const [existing] = await bookingRows('b.id = ?', [booking.id]);
    return res.json({ message: 'Booking already paid', booking: existing });
  }

  const { razorpay_order_id, razorpay_payment_id, razorpay_signature, method = 'Razorpay' } = req.body || {};
  const txn = await get('SELECT * FROM payment_transactions WHERE order_id = ? AND booking_id = ?', [
    razorpay_order_id,
    booking.id,
  ]);
  if (!txn) return res.status(404).json({ error: 'Payment order not found' });

  if (txn.provider === 'razorpay') {
    const valid = verifyRazorpayPaymentSignature({
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
      signature: razorpay_signature,
    });
    if (!valid) return res.status(400).json({ error: 'Invalid payment signature' });
  } else if (!isDemoPaymentAllowed()) {
    return res.status(403).json({ error: 'Demo payment verification is disabled in production' });
  }

  const paymentId = razorpay_payment_id || `demo_pay_${Date.now()}`;
  const now = new Date().toISOString();
  await run(
    `UPDATE payment_transactions SET status = 'captured', payment_id = ?, signature = ?, method = ?, updated_at = ? WHERE id = ?`,
    [paymentId, razorpay_signature || null, method, now, txn.id]
  );
  await run("UPDATE bookings SET payment_status='paid' WHERE id=?", [booking.id]);
  await audit(req, 'PAY_AMENITY', 'bookings', booking.id, `Verified ₹${booking.amount} (${paymentId})`);

  const [updated] = await bookingRows('b.id = ?', [booking.id]);
  res.json({ message: 'Amenity payment verified', booking: updated });
});

/* POST /api/amenities/bookings/:id/pay */
router.post('/bookings/:id/pay', requireRole('resident', 'tenant', 'admin'), async (req, res) => {
  const booking = await get('SELECT * FROM bookings WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!booking) return res.status(404).json({ error: 'Booking not found' });
  if (booking.user_id !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'You cannot pay for this booking' });
  }
  if (booking.payment_status === 'paid') return res.status(400).json({ error: 'Booking is already paid' });

  const method = req.body?.method || 'UPI';
  const manualRef = req.body?.manual_ref ? String(req.body.manual_ref).trim() : '';
  const isManualAdmin = req.user.role === 'admin' && Boolean(manualRef);

  if (!isManualAdmin && !isDemoPaymentAllowed()) {
    return res.status(400).json({
      error: 'Direct simulated payment is disabled in production. Complete Razorpay checkout or have an admin record a manual UTR/cash reference.',
      code: 'PAYMENT_VERIFICATION_REQUIRED',
    });
  }

  const now = new Date().toISOString();
  await insert(
    `INSERT INTO payment_transactions (society_id, booking_id, user_id, provider, order_id, payment_id, amount, status, method, manual_ref)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'captured', ?, ?)`,
    [
      booking.society_id,
      booking.id,
      req.user.id,
      isManualAdmin ? 'manual' : 'demo',
      `${isManualAdmin ? 'man' : 'demo'}_bkg_${booking.id}_${Date.now()}`,
      manualRef || `DEMO-${Date.now()}`,
      booking.amount,
      method,
      manualRef || null,
    ]
  );
  await run("UPDATE bookings SET payment_status='paid' WHERE id=?", [booking.id]);
  await audit(req, 'PAY_AMENITY', 'bookings', booking.id, `Paid ₹${booking.amount} via ${method}${manualRef ? ` (${manualRef})` : ''}`);
  const [updated] = await bookingRows('b.id = ?', [booking.id]);
  res.json({ message: 'Amenity payment successful', booking: updated });
});

/* GET /api/amenities/forecast/:id */
router.get('/forecast/:id', async (req, res) => {
  const forecast = await forecastAmenity(req.user.society_id, Number(req.params.id));
  if (!forecast) return res.status(404).json({ error: 'Amenity not found' });
  res.json({ forecast });
});

/* POST /api/amenities */
router.post('/', requireRole('admin'), async (req, res) => {
  const { name, description, capacity, opening_time, closing_time, price, rules, icon } = req.body || {};
  if (!name) return res.status(400).json({ error: 'Amenity name is required' });
  const id = await insert(
    'INSERT INTO amenities (society_id, name, description, capacity, opening_time, closing_time, price, rules, icon) VALUES (?,?,?,?,?,?,?,?,?)',
    [req.user.society_id, name, description || '', Number(capacity) || 20, opening_time || '06:00', closing_time || '22:00', Number(price) || 0, rules || '', icon || 'Building2']
  );
  await audit(req, 'ADD_AMENITY', 'amenities', id, `Added ${name}`);
  res.status(201).json({ amenity: await get('SELECT * FROM amenities WHERE id = ?', [id]), message: 'Amenity added' });
});

/* PATCH /api/amenities/:id */
router.patch('/:id', requireRole('admin'), async (req, res) => {
  const amenity = await get('SELECT * FROM amenities WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!amenity) return res.status(404).json({ error: 'Amenity not found' });
  const fields = [];
  const values = [];
  for (const key of ['name', 'description', 'capacity', 'opening_time', 'closing_time', 'price', 'rules', 'icon', 'is_active']) {
    if (req.body[key] !== undefined) {
      fields.push(`${key} = ?`);
      values.push(req.body[key]);
    }
  }
  if (!fields.length) return res.status(400).json({ error: 'Nothing to update' });
  values.push(amenity.id);
  await run(`UPDATE amenities SET ${fields.join(', ')} WHERE id = ?`, values);
  await audit(req, 'UPDATE_AMENITY', 'amenities', amenity.id, `Updated ${amenity.name}`);
  res.json({ amenity: await get('SELECT * FROM amenities WHERE id = ?', [amenity.id]), message: 'Amenity updated' });
});

export default router;
