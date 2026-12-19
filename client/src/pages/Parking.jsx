import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, Bike, CalendarClock, Car, CheckCircle2, CircleParking, Clock3,
  CreditCard, Info, Plus, RefreshCw, ShieldAlert, Trash2, UserRound, X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { cn, dateTimeFmt, timeAgo, titleCase, toLocalInput } from '../lib/utils';
import {
  Badge, Button, Card, DetailRow, EmptyState, Field, InfoBanner, Input, Modal,
  PageHeader, PageLoader, ProgressBar, SearchInput, SectionHeader, Select, StatCard,
  Tabs,
} from '../components/ui';

const slotStyles = {
  available: 'border-emerald-200 bg-emerald-50/70 text-emerald-800',
  occupied: 'border-slate-200 bg-slate-100 text-slate-600',
  reserved: 'border-amber-200 bg-amber-50/70 text-amber-800',
};

const guestEmpty = {
  guest_name: '', vehicle_number: '', from_time: toLocalInput(new Date(Date.now() + 3600000).toISOString()),
  to_time: toLocalInput(new Date(Date.now() + 5 * 3600000).toISOString()), slot_id: '',
};

export default function Parking() {
  const { user, toast, systemPulse } = useApp();
  const role = user?.role;
  const isResident = ['resident', 'tenant'].includes(role);
  const canManage = ['admin', 'committee', 'guard'].includes(role);
  const isAdmin = role === 'admin';

  const [data, setData] = useState({ slots: [], vehicles: [], guestBookings: [], violations: [], summary: {} });
  const [flats, setFlats] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('overview');
  const [tick, setTick] = useState(0);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState('');

  const [vehicleOpen, setVehicleOpen] = useState(false);
  const [vehicleForm, setVehicleForm] = useState({ vehicle_number: '', type: 'car', model: '', color: '', flat_id: '' });
  const [savingVehicle, setSavingVehicle] = useState(false);
  const [removeVehicle, setRemoveVehicle] = useState(null);
  const [removing, setRemoving] = useState(false);

  const [guestOpen, setGuestOpen] = useState(false);
  const [guestForm, setGuestForm] = useState(guestEmpty);
  const [savingGuest, setSavingGuest] = useState(false);
  const [cancelGuest, setCancelGuest] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  const [violationOpen, setViolationOpen] = useState(false);
  const [violationForm, setViolationForm] = useState({ vehicle_number: '', description: '', location: 'Visitor parking' });
  const [savingViolation, setSavingViolation] = useState(false);

  const load = useCallback(async () => {
    try {
      const requests = [api.get('/parking')];
      if (isAdmin) requests.push(api.get('/admin/flats?status=all'));
      const [parking, flatData] = await Promise.all(requests);
      setData(parking);
      if (flatData) setFlats(flatData.flats || []);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, isAdmin]);

  useEffect(() => {
    load();
  }, [load, systemPulse]);

  const summary = data.summary || {};
  const slots = data.slots || [];
  const vehicles = data.vehicles || [];
  const guestBookings = data.guestBookings || [];
  const violations = data.violations || [];

  const grouped = useMemo(() => {
    const filtered = slots.filter((s) => !search || s.slot_number.toLowerCase().includes(search.toLowerCase()) || String(s.flat || '').toLowerCase().includes(search.toLowerCase()) || String(s.flat_number || '').toLowerCase().includes(search.toLowerCase()));
    return {
      car: filtered.filter((s) => s.type === 'car'),
      bike: filtered.filter((s) => s.type === 'bike'),
      guest: filtered.filter((s) => s.type === 'guest'),
    };
  }, [slots, search]);

  const addVehicle = async () => {
    if (!vehicleForm.vehicle_number.trim()) {
      toast('Enter the vehicle registration number', 'error');
      return;
    }
    if (isAdmin && !vehicleForm.flat_id) {
      toast('Choose the flat this vehicle belongs to', 'error');
      return;
    }
    setSavingVehicle(true);
    try {
      const payload = { ...vehicleForm };
      if (isAdmin) payload.flat_id = Number(vehicleForm.flat_id);
      const result = await api.post('/parking/vehicles', payload);
      toast(result.message || 'Vehicle registered', 'success');
      setVehicleOpen(false);
      setVehicleForm({ vehicle_number: '', type: 'car', model: '', color: '', flat_id: '' });
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSavingVehicle(false);
    }
  };

  const deleteVehicle = async () => {
    if (!removeVehicle) return;
    setRemoving(true);
    try {
      const result = await api.delete(`/parking/vehicles/${removeVehicle.id}`);
      toast(result.message || 'Vehicle removed', 'info');
      setRemoveVehicle(null);
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setRemoving(false);
    }
  };

  const bookGuest = async () => {
    if (!guestForm.guest_name.trim() || !guestForm.vehicle_number.trim()) {
      toast('Guest name and vehicle number are required', 'error');
      return;
    }
    setSavingGuest(true);
    try {
      const result = await api.post('/parking/guest-bookings', {
        guest_name: guestForm.guest_name.trim(),
        vehicle_number: guestForm.vehicle_number.trim(),
        slot_id: guestForm.slot_id ? Number(guestForm.slot_id) : undefined,
        from_time: new Date(guestForm.from_time).toISOString(),
        to_time: new Date(guestForm.to_time).toISOString(),
      });
      toast(result.message || 'Guest parking booked', 'success');
      setGuestOpen(false);
      setGuestForm(guestEmpty);
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSavingGuest(false);
    }
  };

  const cancelBooking = async () => {
    if (!cancelGuest) return;
    setCancelling(true);
    try {
      const result = await api.post(`/parking/guest-bookings/${cancelGuest.id}/cancel`);
      toast(result.message || 'Guest booking cancelled', 'info');
      setCancelGuest(null);
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setCancelling(false);
    }
  };

  const reportViolation = async () => {
    if (!violationForm.vehicle_number.trim() || !violationForm.description.trim()) {
      toast('Vehicle number and description are required', 'error');
      return;
    }
    setSavingViolation(true);
    try {
      const result = await api.post('/parking/violations', violationForm);
      toast(result.message || 'Violation reported', 'success');
      setViolationOpen(false);
      setViolationForm({ vehicle_number: '', description: '', location: 'Visitor parking' });
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSavingViolation(false);
    }
  };

  const resolveViolation = async (violation) => {
    setBusy(`v-${violation.id}`);
    try {
      const result = await api.patch(`/parking/violations/${violation.id}`, { status: violation.status === 'open' ? 'resolved' : 'open' });
      toast(result.message || 'Violation updated', 'success');
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  if (loading) return <PageLoader rows={3} />;

  const availableGuest = grouped.guest.filter((s) => s.status === 'available');

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Parking management"
        title="Parking & Vehicles"
        description="A live map of every slot, registered vehicles, guest parking passes and violation reports."
        actions={
          <>
            {isResident || isAdmin ? <Button variant="secondary" icon={Car} onClick={() => setVehicleOpen(true)}>Register vehicle</Button> : null}
            {isResident ? <Button icon={CircleParking} onClick={() => { setGuestForm(guestEmpty); setGuestOpen(true); }}>Book guest parking</Button> : null}
            {canManage ? <Button variant="secondary" icon={ShieldAlert} onClick={() => setViolationOpen(true)}>Report violation</Button> : null}
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total slots" value={summary.total || 0} icon={CircleParking} accent="brand" sub={`${summary.car || 0} car · ${summary.bike || 0} bike · ${summary.guest || 0} guest`} />
        <StatCard label="Available now" value={summary.available || 0} icon={CheckCircle2} accent="sky" sub={`${summary.availableGuest || 0} guest slots free`} />
        <StatCard label="In use" value={summary.occupied || 0} icon={Car} accent="violet" sub={`${summary.reserved || 0} reserved for guests`} />
        <StatCard label="Open violations" value={summary.openViolations || 0} icon={AlertTriangle} accent={summary.openViolations ? 'rose' : 'brand'} sub={summary.openViolations ? 'Awaiting resolution' : 'No parking disputes'} />
      </div>

      <Tabs
        tabs={[
          { id: 'overview', label: 'Slot map', count: slots.length },
          { id: 'vehicles', label: isResident ? 'My vehicles' : 'Registered vehicles', count: vehicles.length },
          { id: 'guest', label: 'Guest parking', count: guestBookings.length },
          { id: 'violations', label: 'Violations', count: summary.openViolations || 0 },
        ]}
        active={tab}
        onChange={setTab}
        className="w-fit"
      />

      {tab === 'overview' ? (
        <>
          <Card className="card-pad">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <SectionHeader title="Live parking map" subtitle="Green slots are free, grey are occupied and amber are reserved" className="mb-0" />
              <div className="flex items-center gap-2">
                <SearchInput value={search} onChange={setSearch} placeholder="Search slot or flat..." className="w-full sm:w-56" />
                <button onClick={() => setTick((t) => t + 1)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50" title="Refresh">
                  <RefreshCw className="h-4 w-4" />
                </button>
              </div>
            </div>

            {slots.length === 0 ? (
              <EmptyState icon={CircleParking} title="No parking slots configured" message="The society admin has not added parking inventory yet." />
            ) : (
              <div className="mt-4 space-y-5">
                {[
                  { key: 'car', label: 'Car parking', icon: Car, color: 'text-sky-700' },
                  { key: 'bike', label: 'Two-wheeler parking', icon: Bike, color: 'text-violet-700' },
                  { key: 'guest', label: 'Guest parking', icon: UserRound, color: 'text-amber-700' },
                ].map((group) => (
                  grouped[group.key].length ? (
                    <div key={group.key}>
                      <div className="mb-2 flex items-center justify-between">
                        <p className={cn('flex items-center gap-1.5 text-[11.5px] font-bold', group.color)}>
                          <group.icon className="h-4 w-4" /> {group.label}
                        </p>
                        <span className="text-[9.5px] font-semibold text-slate-400">
                          {grouped[group.key].filter((s) => s.status === 'available').length} free of {grouped[group.key].length}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-8">
                        {grouped[group.key].map((slot) => (
                          <div
                            key={slot.id}
                            className={cn('rounded-xl border p-2.5 text-center transition hover:scale-[1.02]', slotStyles[slot.status] || slotStyles.available)}
                            title={slot.status === 'available' ? 'Available' : `${titleCase(slot.status)}${slot.flat ? ` · ${slot.flat}` : ''}`}
                          >
                            <p className="text-[11px] font-extrabold leading-tight">{slot.slot_number}</p>
                            <p className="mt-0.5 truncate text-[8px] font-semibold uppercase tracking-wide opacity-70">
                              {slot.status === 'available' ? 'free' : slot.flat || slot.status}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null
                ))}
              </div>
            )}
          </Card>

          <InfoBanner tone="info" icon={Info} title="Slot allocation is automatic">
            When you register a vehicle, the system allots the first free slot of that type. Guest slots are released automatically at the end of a booking.
          </InfoBanner>
        </>
      ) : null}

      {tab === 'vehicles' ? (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="section-title">{isResident ? 'My registered vehicles' : 'Society vehicles'}</h2>
              <p className="text-[10px] text-slate-500">A flat can register up to four vehicles</p>
            </div>
            {(isResident || isAdmin) ? <Button size="sm" icon={Plus} onClick={() => setVehicleOpen(true)}>Add vehicle</Button> : null}
          </div>
          {vehicles.length === 0 ? (
            <EmptyState
              icon={Car}
              title="No vehicles registered"
              message={isResident ? 'Register your car or two-wheeler to get a parking slot allotted automatically.' : 'No vehicles are registered in this society yet.'}
              action={(isResident || isAdmin) ? <Button size="sm" variant="soft" icon={Plus} onClick={() => setVehicleOpen(true)}>Register the first vehicle</Button> : null}
            />
          ) : (
            <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
              {vehicles.map((vehicle) => (
                <div key={vehicle.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="flex items-start justify-between gap-2">
                    <span className={cn('flex h-10 w-10 items-center justify-center rounded-xl', vehicle.type === 'bike' ? 'bg-violet-50 text-violet-700' : 'bg-sky-50 text-sky-700')}>
                      {vehicle.type === 'bike' ? <Bike className="h-5 w-5" /> : <Car className="h-5 w-5" />}
                    </span>
                    {vehicle.parking_slot ? <Badge variant="brand">{vehicle.parking_slot}</Badge> : <Badge variant="warning">No slot</Badge>}
                  </div>
                  <p className="mt-2.5 font-mono text-[13px] font-extrabold tracking-wide text-slate-900">{vehicle.vehicle_number}</p>
                  <p className="text-[10px] text-slate-500">{vehicle.model || titleCase(vehicle.type)}{vehicle.color ? ` · ${vehicle.color}` : ''}</p>
                  <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2">
                    <div>
                      <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Flat</p>
                      <p className="text-[10.5px] font-semibold text-slate-700">{vehicle.flat || '—'}</p>
                    </div>
                    {(isResident || isAdmin) && (!isResident || vehicle.flat_id === user?.flat_id) ? (
                      <button onClick={() => setRemoveVehicle(vehicle)} className="rounded-lg p-1.5 text-slate-300 hover:bg-rose-50 hover:text-rose-600" title="Remove vehicle">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      ) : null}

      {tab === 'guest' ? (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="section-title">Guest parking bookings</h2>
              <p className="text-[10px] text-slate-500">{isResident ? 'Reserve a visitor slot before your guest arrives' : 'All guest bookings across the society'}</p>
            </div>
            {isResident ? <Button size="sm" icon={CalendarClock} onClick={() => { setGuestForm(guestEmpty); setGuestOpen(true); }}>Book a slot</Button> : <Badge variant="brand">{availableGuest.length} slots free now</Badge>}
          </div>
          {guestBookings.length === 0 ? (
            <EmptyState icon={CalendarClock} title="No guest bookings" message="Book a guest slot in seconds and share the slot number with your visitor." action={isResident ? <Button size="sm" variant="soft" onClick={() => { setGuestForm(guestEmpty); setGuestOpen(true); }}>Book guest parking</Button> : null} />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Slot</th>{!isResident ? <th>Booked by</th> : null}<th>Guest</th><th>Vehicle</th><th>From</th><th>Until</th><th>Status</th><th className="text-right">Action</th></tr></thead>
                <tbody>
                  {guestBookings.map((booking) => (
                    <tr key={booking.id}>
                      <td className="font-extrabold text-slate-800">{booking.slot_number}</td>
                      {!isResident ? (
                        <td>
                          <p className="text-[10.5px] font-semibold text-slate-700">{booking.booked_by || '—'}</p>
                          <p className="text-[9px] text-slate-400">{booking.flat || '—'}</p>
                        </td>
                      ) : null}
                      <td className="text-[11px] font-semibold text-slate-700">{booking.guest_name}</td>
                      <td className="font-mono text-[10.5px] text-slate-600">{booking.vehicle_number}</td>
                      <td className="whitespace-nowrap text-[10px]">{dateTimeFmt(booking.from_time)}</td>
                      <td className="whitespace-nowrap text-[10px]">{dateTimeFmt(booking.to_time)}</td>
                      <td><Badge variant={booking.status === 'active' ? 'success' : 'neutral'} dot>{titleCase(booking.status)}</Badge></td>
                      <td className="text-right">
                        {booking.status === 'active' && (booking.user_id === user?.id || canManage) ? (
                          <Button size="sm" variant="secondary" onClick={() => setCancelGuest(booking)}>Cancel</Button>
                        ) : <span className="text-[9px] text-slate-400">—</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      {tab === 'violations' ? (
        <div className="space-y-4">
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="section-title">Parking violations</h2>
                <p className="text-[10px] text-slate-500">Reports from residents, guards and committee members</p>
              </div>
              {canManage ? <Button size="sm" variant="secondary" icon={ShieldAlert} onClick={() => setViolationOpen(true)}>Report a violation</Button> : null}
            </div>
            {violations.length === 0 ? (
              <EmptyState icon={ShieldAlert} title="No violations reported" message="Wrong parking and blocked access reports will appear here." />
            ) : (
              <div className="divide-y divide-slate-100">
                {violations.map((violation) => (
                  <div key={violation.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:px-5">
                    <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', violation.status === 'open' ? 'bg-rose-50 text-rose-600' : 'bg-slate-100 text-slate-400')}>
                      <AlertTriangle className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="font-mono text-[11.5px] font-bold text-slate-800">{violation.vehicle_number}</p>
                        <Badge variant={violation.status === 'open' ? 'danger' : 'success'} dot>{titleCase(violation.status)}</Badge>
                      </div>
                      <p className="mt-0.5 text-[10.5px] text-slate-500">{violation.description}</p>
                      <p className="mt-0.5 text-[9px] text-slate-400">{violation.location} · reported by {violation.reporter_name || 'Resident'} · {timeAgo(violation.created_at)}</p>
                    </div>
                    {canManage ? (
                      <Button size="sm" variant={violation.status === 'open' ? 'primary' : 'secondary'} loading={busy === `v-${violation.id}`} onClick={() => resolveViolation(violation)}>
                        {violation.status === 'open' ? 'Mark resolved' : 'Reopen'}
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {/* Add vehicle */}
      <Modal
        open={vehicleOpen}
        onClose={() => setVehicleOpen(false)}
        title="Register a vehicle"
        description="A free slot of the selected type is allotted automatically."
        icon={Car}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setVehicleOpen(false)}>Cancel</Button>
            <Button loading={savingVehicle} onClick={addVehicle}>Register vehicle</Button>
          </>
        }
      >
        <div className="space-y-4">
          {isAdmin ? (
            <Select label="Flat" required value={vehicleForm.flat_id} onChange={(e) => setVehicleForm((f) => ({ ...f, flat_id: e.target.value }))}>
              <option value="">Select a flat</option>
              {flats.map((flat) => <option key={flat.id} value={flat.id}>{flat.label || `${flat.block}-${flat.flat_number}`} · {flat.owner_name || flat.tenant_name || 'Vacant'}</option>)}
            </Select>
          ) : null}
          <Input label="Vehicle number" required placeholder="e.g. KA-01-AB-1234" value={vehicleForm.vehicle_number} onChange={(e) => setVehicleForm((f) => ({ ...f, vehicle_number: e.target.value.toUpperCase() }))} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="Vehicle type" value={vehicleForm.type} onChange={(e) => setVehicleForm((f) => ({ ...f, type: e.target.value }))}>
              <option value="car">Car</option>
              <option value="bike">Two-wheeler</option>
            </Select>
            <Input label="Model" placeholder="e.g. Hyundai Creta" value={vehicleForm.model} onChange={(e) => setVehicleForm((f) => ({ ...f, model: e.target.value }))} />
          </div>
          <Input label="Colour" placeholder="e.g. White" value={vehicleForm.color} onChange={(e) => setVehicleForm((f) => ({ ...f, color: e.target.value }))} />
          <InfoBanner tone="info" title="Automatic slot allotment">
            The first available slot of the selected type will be assigned. You can register up to four vehicles per flat.
          </InfoBanner>
        </div>
      </Modal>

      {/* Remove vehicle */}
      <Modal
        open={Boolean(removeVehicle)}
        onClose={() => setRemoveVehicle(null)}
        title="Remove this vehicle?"
        description={removeVehicle?.vehicle_number}
        icon={Trash2}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setRemoveVehicle(null)}>Keep vehicle</Button>
            <Button variant="danger" loading={removing} onClick={deleteVehicle}>Remove vehicle</Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-slate-600">The vehicle registration will be deleted and its parking slot released immediately.</p>
      </Modal>

      {/* Guest booking */}
      <Modal
        open={guestOpen}
        onClose={() => setGuestOpen(false)}
        title="Book guest parking"
        description={`${availableGuest.length} guest slot${availableGuest.length === 1 ? '' : 's'} available right now`}
        icon={CalendarClock}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setGuestOpen(false)}>Cancel</Button>
            <Button loading={savingGuest} onClick={bookGuest} icon={CircleParking}>Confirm booking</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Guest name" required placeholder="Who is visiting?" value={guestForm.guest_name} onChange={(e) => setGuestForm((f) => ({ ...f, guest_name: e.target.value }))} />
            <Input label="Vehicle number" required placeholder="e.g. MH-12-CD-5678" value={guestForm.vehicle_number} onChange={(e) => setGuestForm((f) => ({ ...f, vehicle_number: e.target.value.toUpperCase() }))} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="From" required>
              <input type="datetime-local" className="input" value={guestForm.from_time} onChange={(e) => setGuestForm((f) => ({ ...f, from_time: e.target.value }))} />
            </Field>
            <Field label="Until" required>
              <input type="datetime-local" className="input" value={guestForm.to_time} onChange={(e) => setGuestForm((f) => ({ ...f, to_time: e.target.value }))} />
            </Field>
          </div>
          <Select label="Preferred slot (optional)" value={guestForm.slot_id} onChange={(e) => setGuestForm((f) => ({ ...f, slot_id: e.target.value }))}>
            <option value="">Auto-assign the first free slot</option>
            {data.slots.filter((s) => s.type === 'guest').map((s) => (
              <option key={s.id} value={s.id}>{s.slot_number} · {s.status === 'available' ? 'free' : s.status}</option>
            ))}
          </Select>
          <InfoBanner tone="success" title="Security is notified automatically">
            The guard desk receives your guest&apos;s vehicle number and slot. The slot is released automatically when the booking ends.
          </InfoBanner>
        </div>
      </Modal>

      {/* Cancel guest booking */}
      <Modal
        open={Boolean(cancelGuest)}
        onClose={() => setCancelGuest(null)}
        title="Cancel guest parking?"
        description={cancelGuest ? `${cancelGuest.guest_name} · ${cancelGuest.vehicle_number} · Slot ${cancelGuest.slot_number}` : undefined}
        icon={X}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancelGuest(null)}>Keep booking</Button>
            <Button variant="danger" loading={cancelling} onClick={cancelBooking}>Cancel booking</Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-slate-600">The guest slot will be released immediately and the security desk will be updated.</p>
      </Modal>

      {/* Report violation */}
      <Modal
        open={violationOpen}
        onClose={() => setViolationOpen(false)}
        title="Report a parking violation"
        description="The management and security desk are notified instantly."
        icon={ShieldAlert}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setViolationOpen(false)}>Cancel</Button>
            <Button loading={savingViolation} onClick={reportViolation}>Submit report</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input label="Vehicle number" required placeholder="e.g. KA-05-XY-9876" value={violationForm.vehicle_number} onChange={(e) => setViolationForm((f) => ({ ...f, vehicle_number: e.target.value.toUpperCase() }))} />
          <Input label="Location" placeholder="e.g. Near Tower B lobby" value={violationForm.location} onChange={(e) => setViolationForm((f) => ({ ...f, location: e.target.value }))} />
          <div>
            <p className="label">What happened? <span className="text-rose-500">*</span></p>
            <textarea rows={3} className="textarea" placeholder="Describe the parking issue..." value={violationForm.description} onChange={(e) => setViolationForm((f) => ({ ...f, description: e.target.value }))} />
          </div>
          <div className="rounded-xl border border-amber-100 bg-amber-50/60 p-3 text-[10px] leading-relaxed text-amber-800">
            False reports may be reviewed by the committee. Please include enough detail for the guard to locate the vehicle.
          </div>
        </div>
      </Modal>
    </div>
  );
}
