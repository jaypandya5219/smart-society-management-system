import { Router } from 'express';
import { all, get, insert, run } from '../db.js';
import { authRequired, requireRole } from '../auth.js';
import { wrapRouter } from '../security/asyncRouter.js';
import { audit, notifyRoles } from '../utils.js';

const router = wrapRouter(Router());
router.use(authRequired);

async function expireGuestBookings(societyId) {
  const expired = await all(
    "SELECT * FROM parking_bookings WHERE society_id = ? AND status = 'active' AND to_time < ?",
    [societyId, new Date().toISOString()]
  );
  for (const booking of expired) {
    await run("UPDATE parking_bookings SET status='completed' WHERE id=?", [booking.id]);
    const stillReserved = await get(
      "SELECT id FROM parking_bookings WHERE slot_id = ? AND status = 'active' AND id != ?",
      [booking.slot_id, booking.id]
    );
    if (!stillReserved) await run("UPDATE parking_slots SET status='available', visitor_id=NULL WHERE id = ? AND type='guest'", [booking.slot_id]);
  }
}

/* GET /api/parking */
router.get('/', async (req, res) => {
  const sid = req.user.society_id;
  if (!sid) return res.json({ slots: [], summary: {}, vehicles: [], guestBookings: [], violations: [] });
  await expireGuestBookings(sid);

  const slots = await all(
    `SELECT p.*, f.block, f.flat_number, (f.block || '-' || f.flat_number) AS flat
     FROM parking_slots p LEFT JOIN flats f ON f.id = p.flat_id
     WHERE p.society_id = ? ORDER BY p.type, p.slot_number`,
    [sid]
  );
  const vehicles = await all(
    `SELECT v.*, f.block, f.flat_number, (f.block || '-' || f.flat_number) AS flat,
            u.name AS owner_name
     FROM vehicles v LEFT JOIN flats f ON f.id = v.flat_id LEFT JOIN users u ON u.id = v.user_id
     WHERE v.society_id = ? ${['resident', 'tenant'].includes(req.user.role) ? 'AND v.flat_id = ?' : ''}
     ORDER BY v.type, v.vehicle_number`,
    ['resident', 'tenant'].includes(req.user.role) ? [sid, req.user.flat_id] : [sid]
  );
  const guestBookings = await all(
    `SELECT gb.*, p.slot_number, u.name AS booked_by, (f.block || '-' || f.flat_number) AS flat
     FROM parking_bookings gb
     JOIN parking_slots p ON p.id = gb.slot_id
     LEFT JOIN users u ON u.id = gb.user_id
     LEFT JOIN flats f ON f.id = u.flat_id
     WHERE gb.society_id = ? ${['resident', 'tenant'].includes(req.user.role) ? 'AND gb.user_id = ?' : ''}
     ORDER BY gb.from_time DESC LIMIT 50`,
    ['resident', 'tenant'].includes(req.user.role) ? [sid, req.user.id] : [sid]
  );
  const violations = await all(
    `SELECT v.*, u.name AS reporter_name, f.block, f.flat_number
     FROM violations v LEFT JOIN users u ON u.id = v.reported_by LEFT JOIN flats f ON f.id = u.flat_id
     WHERE v.society_id = ? ORDER BY CASE v.status WHEN 'open' THEN 0 ELSE 1 END, v.created_at DESC LIMIT 30`,
    [sid]
  );
  const summary = {
    total: slots.length,
    car: slots.filter((s) => s.type === 'car').length,
    bike: slots.filter((s) => s.type === 'bike').length,
    guest: slots.filter((s) => s.type === 'guest').length,
    available: slots.filter((s) => s.status === 'available').length,
    occupied: slots.filter((s) => s.status === 'occupied').length,
    reserved: slots.filter((s) => s.status === 'reserved').length,
    availableCar: slots.filter((s) => s.type === 'car' && s.status === 'available').length,
    availableBike: slots.filter((s) => s.type === 'bike' && s.status === 'available').length,
    availableGuest: slots.filter((s) => s.type === 'guest' && s.status === 'available').length,
  };
  const openViolations = violations.filter((v) => v.status === 'open').length;
  res.json({ slots, vehicles, guestBookings, violations, summary: { ...summary, openViolations } });
});

/* POST /api/parking/vehicles */
router.post('/vehicles', requireRole('resident', 'admin'), async (req, res) => {
  const { vehicle_number, type = 'car', model, color } = req.body || {};
  if (!vehicle_number) return res.status(400).json({ error: 'Vehicle number is required' });
  const flatId = req.user.role === 'admin' ? req.body.flat_id : req.user.flat_id;
  if (!flatId) return res.status(400).json({ error: 'A flat is required' });
  const flat = await get('SELECT * FROM flats WHERE id = ? AND society_id = ?', [flatId, req.user.society_id]);
  if (!flat) return res.status(400).json({ error: 'Invalid flat' });
  const existing = await all('SELECT * FROM vehicles WHERE society_id = ? AND flat_id = ?', [req.user.society_id, flatId]);
  if (existing.length >= 4) return res.status(400).json({ error: 'Maximum 4 vehicles per flat' });
  if (existing.some((v) => v.vehicle_number.replace(/\s/g, '').toLowerCase() === vehicle_number.replace(/\s/g, '').toLowerCase())) {
    return res.status(409).json({ error: 'This vehicle is already registered' });
  }
  let slot = null;
  if (req.body.parking_slot) {
    slot = await get("SELECT * FROM parking_slots WHERE society_id = ? AND slot_number = ? AND status = 'available'", [
      req.user.society_id, req.body.parking_slot,
    ]);
    if (!slot) return res.status(400).json({ error: 'Selected parking slot is not available' });
  } else {
    slot = await get("SELECT * FROM parking_slots WHERE society_id = ? AND type = ? AND status = 'available' ORDER BY slot_number LIMIT 1", [
      req.user.society_id, type,
    ]);
  }
  const id = await insert(
    'INSERT INTO vehicles (society_id, flat_id, user_id, vehicle_number, type, model, color, parking_slot) VALUES (?,?,?,?,?,?,?,?)',
    [req.user.society_id, flatId, req.user.id, vehicle_number.toUpperCase(), type, model || null, color || null, slot?.slot_number || null]
  );
  if (slot) await run("UPDATE parking_slots SET status='occupied', flat_id=? WHERE id=?", [flatId, slot.id]);
  await audit(req, 'ADD_VEHICLE', 'vehicles', id, `${vehicle_number} (${type})${slot ? ` → ${slot.slot_number}` : ''}`);
  res.status(201).json({ vehicle: await get('SELECT * FROM vehicles WHERE id = ?', [id]), message: slot ? `Vehicle registered. Slot ${slot.slot_number} allotted.` : 'Vehicle registered. No slot available currently.' });
});

/* DELETE /api/parking/vehicles/:id */
router.delete('/vehicles/:id', requireRole('resident', 'admin'), async (req, res) => {
  const vehicle = await get('SELECT * FROM vehicles WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!vehicle) return res.status(404).json({ error: 'Vehicle not found' });
  if (req.user.role === 'resident' && vehicle.flat_id !== req.user.flat_id) {
    return res.status(403).json({ error: 'This vehicle is not registered to your flat' });
  }
  await run("UPDATE parking_slots SET status='available', flat_id=NULL WHERE society_id = ? AND slot_number = ?", [req.user.society_id, vehicle.parking_slot]);
  await run('DELETE FROM vehicles WHERE id = ?', [vehicle.id]);
  await audit(req, 'REMOVE_VEHICLE', 'vehicles', vehicle.id, `Removed ${vehicle.vehicle_number}`);
  res.json({ message: 'Vehicle removed and slot released' });
});

/* POST /api/parking/guest-bookings */
router.post('/guest-bookings', requireRole('resident', 'tenant', 'committee', 'admin'), async (req, res) => {
  const { guest_name, vehicle_number, from_time, to_time, slot_id } = req.body || {};
  if (!guest_name || !vehicle_number) return res.status(400).json({ error: 'Guest name and vehicle number are required' });
  const start = from_time || new Date(Date.now() + 3600000).toISOString();
  const end = to_time || new Date(Date.now() + 5 * 3600000).toISOString();
  if (new Date(end) <= new Date(start)) return res.status(400).json({ error: 'End time must be after start time' });
  let slot;
  if (slot_id) {
    slot = await get("SELECT * FROM parking_slots WHERE id = ? AND society_id = ? AND type='guest'", [slot_id, req.user.society_id]);
    if (!slot) return res.status(404).json({ error: 'Guest slot not found' });
    const conflict = await get(
      "SELECT id FROM parking_bookings WHERE slot_id = ? AND status='active' AND from_time < ? AND to_time > ?",
      [slot.id, end, start]
    );
    if (conflict) return res.status(409).json({ error: 'That guest slot is already booked for the selected time' });
  } else {
    const slots = await all("SELECT * FROM parking_slots WHERE society_id = ? AND type='guest' ORDER BY slot_number", [req.user.society_id]);
    for (const s of slots) {
      const c = await get("SELECT id FROM parking_bookings WHERE slot_id = ? AND status='active' AND from_time < ? AND to_time > ?", [s.id, end, start]);
      if (!c) {
        slot = s;
        break;
      }
    }
  }
  if (!slot) return res.status(409).json({ error: 'No guest parking slots are available for this time. Please call the security desk.' });
  const id = await insert(
    "INSERT INTO parking_bookings (society_id, slot_id, user_id, guest_name, vehicle_number, from_time, to_time, status) VALUES (?,?,?,?,?,?,?, 'active')",
    [req.user.society_id, slot.id, req.user.id, guest_name, vehicle_number.toUpperCase(), start, end]
  );
  await run("UPDATE parking_slots SET status='reserved', visitor_id=NULL WHERE id=?", [slot.id]);
  await notifyRoles(req.user.society_id, ['guard'], {
    societyId: req.user.society_id,
    title: 'Guest parking booked',
    message: `${guest_name} (${vehicle_number.toUpperCase()}) · Slot ${slot.slot_number} · ${new Date(start).toLocaleString('en-IN')}.`,
    type: 'amenity',
    priority: 'normal',
    link: '/gate',
  });
  await audit(req, 'BOOK_GUEST_PARKING', 'parking_bookings', id, `${guest_name} → ${slot.slot_number}`);
  res.status(201).json({
    booking: await get('SELECT * FROM parking_bookings WHERE id = ?', [id]),
    slot: { id: slot.id, slot_number: slot.slot_number },
    message: `Guest parking booked for slot ${slot.slot_number}`,
  });
});

/* POST /api/parking/guest-bookings/:id/cancel */
router.post('/guest-bookings/:id/cancel', async (req, res) => {
  const booking = await get('SELECT * FROM parking_bookings WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!booking) return res.status(404).json({ error: 'Booking not found' });
  if (booking.user_id !== req.user.id && !['admin', 'committee'].includes(req.user.role)) {
    return res.status(403).json({ error: 'You cannot cancel this booking' });
  }
  await run("UPDATE parking_bookings SET status='cancelled' WHERE id = ?", [booking.id]);
  await run("UPDATE parking_slots SET status='available' WHERE id = ?", [booking.slot_id]);
  await audit(req, 'CANCEL_GUEST_PARKING', 'parking_bookings', booking.id, 'Guest parking cancelled');
  res.json({ message: 'Guest parking cancelled' });
});

/* GET /api/parking/violations */
router.get('/violations', async (req, res) => {
  const rows = await all(
    `SELECT v.*, u.name AS reporter_name FROM violations v LEFT JOIN users u ON u.id = v.reported_by
     WHERE v.society_id = ? ORDER BY v.created_at DESC`,
    [req.user.society_id]
  );
  res.json({ violations: rows });
});

/* POST /api/parking/violations */
router.post('/violations', requireRole('resident', 'tenant', 'guard', 'committee', 'admin'), async (req, res) => {
  const { vehicle_number, description, location } = req.body || {};
  if (!vehicle_number || !description) return res.status(400).json({ error: 'Vehicle number and description are required' });
  const id = await insert('INSERT INTO violations (society_id, reported_by, vehicle_number, description, location) VALUES (?,?,?,?,?)', [
    req.user.society_id, req.user.id, vehicle_number.toUpperCase(), description, location || 'Society premises',
  ]);
  await notifyRoles(req.user.society_id, ['admin', 'guard'], {
    societyId: req.user.society_id,
    title: 'Parking violation reported',
    message: `${vehicle_number.toUpperCase()} · ${location || 'Society premises'} · ${description}`,
    type: 'security',
    priority: 'normal',
    link: '/parking',
  });
  await audit(req, 'REPORT_VIOLATION', 'violations', id, `${vehicle_number} at ${location}`);
  res.status(201).json({ violation: await get('SELECT * FROM violations WHERE id = ?', [id]), message: 'Violation reported to the management' });
});

/* PATCH /api/parking/violations/:id */
router.patch('/violations/:id', requireRole('admin', 'committee', 'guard'), async (req, res) => {
  const violation = await get('SELECT * FROM violations WHERE id = ? AND society_id = ?', [req.params.id, req.user.society_id]);
  if (!violation) return res.status(404).json({ error: 'Violation not found' });
  const status = req.body?.status === 'resolved' ? 'resolved' : 'open';
  await run('UPDATE violations SET status = ? WHERE id = ?', [status, violation.id]);
  await audit(req, 'UPDATE_VIOLATION', 'violations', violation.id, `Marked ${status}`);
  res.json({ violation: await get('SELECT * FROM violations WHERE id = ?', [violation.id]), message: `Violation marked ${status}` });
});

export default router;
