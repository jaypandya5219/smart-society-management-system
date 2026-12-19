import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BedDouble, Building2, CalendarDays, Car, CheckCircle2, Clock3, CreditCard,
  CircleDot, Dumbbell, Info, Loader2, PartyPopper, Plus, RefreshCw, Sparkles, Star,
  Trash2, Trophy, Users, Waves, X, Zap,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { cn, dateFmt, inr, statusVariant, titleCase, todayInput } from '../lib/utils';
import {
  Badge, Button, Card, DetailRow, EmptyState, Field, InfoBanner, Input, Modal,
  PageHeader, PageLoader, ProgressBar, SectionHeader, Select, StatCard, Tabs, Textarea,
} from '../components/ui';
import { BarsChart } from '../components/Charts';

const amenityIcons = {
  Building2, Waves, Dumbbell, PartyPopper, Trophy, BedDouble, Car, CircleDot,
};

const iconChoices = ['Building2', 'Waves', 'Dumbbell', 'PartyPopper', 'Trophy', 'BedDouble', 'Car', 'CircleDot'];

const amenityThemes = [
  'from-emerald-500 to-teal-700',
  'from-sky-500 to-blue-700',
  'from-violet-500 to-purple-700',
  'from-amber-500 to-orange-600',
  'from-rose-500 to-pink-700',
  'from-cyan-500 to-teal-700',
];

function addHours(time, hours) {
  const [h, m] = String(time).split(':').map(Number);
  const next = Math.min(23, h + hours);
  return `${String(next).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}`;
}

export default function Amenities() {
  const { user, toast, systemPulse } = useApp();
  const isManager = ['admin', 'committee'].includes(user?.role);
  const isAdmin = user?.role === 'admin';
  const canBook = ['resident', 'tenant', 'admin'].includes(user?.role);

  const [amenities, setAmenities] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [summary, setSummary] = useState({});
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState('explore');
  const [tick, setTick] = useState(0);

  const [bookingAmenity, setBookingAmenity] = useState(null);
  const [bookingDate, setBookingDate] = useState(todayInput());
  const [slots, setSlots] = useState([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selectedStart, setSelectedStart] = useState('');
  const [duration, setDuration] = useState(1);
  const [guests, setGuests] = useState(1);
  const [purpose, setPurpose] = useState('');
  const [creating, setCreating] = useState(false);

  const [payBooking, setPayBooking] = useState(null);
  const [paying, setPaying] = useState(false);
  const [cancelBooking, setCancelBooking] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const [forecast, setForecast] = useState(null);
  const [forecastLoading, setForecastLoading] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [amenityForm, setAmenityForm] = useState({
    name: '', description: '', capacity: 20, opening_time: '06:00', closing_time: '22:00',
    price: 0, rules: '', icon: 'Building2',
  });
  const [savingAmenity, setSavingAmenity] = useState(false);

  const load = useCallback(async () => {
    try {
      const [amenityData, bookingData] = await Promise.all([
        api.get('/amenities'),
        api.get('/amenities/bookings'),
      ]);
      setAmenities(amenityData.amenities || []);
      setBookings(bookingData.bookings || []);
      setSummary(bookingData.summary || {});
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);

  useEffect(() => {
    load();
  }, [load, systemPulse]);

  useEffect(() => {
    if (!bookingAmenity) return;
    let mounted = true;
    setSlotsLoading(true);
    setSelectedStart('');
    api.get(`/amenities/slots?amenity_id=${bookingAmenity.id}&date=${bookingDate}`)
      .then((result) => { if (mounted) setSlots(result.slots || []); })
      .catch((err) => { toast(err.message, 'error'); if (mounted) setSlots([]); })
      .finally(() => { if (mounted) setSlotsLoading(false); });
    return () => { mounted = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingAmenity, bookingDate]);

  const openBooking = (amenity) => {
    setBookingAmenity(amenity);
    setBookingDate(todayInput());
    setSelectedStart('');
    setDuration(1);
    setGuests(1);
    setPurpose('');
  };

  const closeBooking = () => {
    setBookingAmenity(null);
    setSlots([]);
    setSelectedStart('');
  };

  const selectedEnd = selectedStart ? addHours(selectedStart, duration) : '';
  const computedAmount = bookingAmenity ? Math.round(bookingAmenity.price * duration) : 0;

  const conflict = useMemo(() => {
    if (!selectedStart || !selectedEnd) return null;
    return slots.find((s) => s.status === 'booked' && s.start < selectedEnd && s.end > selectedStart);
  }, [slots, selectedStart, selectedEnd]);

  const startSlot = slots.find((s) => s.start === selectedStart);

  const createBooking = async () => {
    if (!selectedStart) {
      toast('Choose a time slot on the grid', 'error');
      return;
    }
    if (conflict) {
      toast('That range overlaps an existing booking. Pick another slot.', 'error');
      return;
    }
    if (Number(guests) > bookingAmenity.capacity) {
      toast(`Capacity is ${bookingAmenity.capacity} guests`, 'error');
      return;
    }
    setCreating(true);
    try {
      const result = await api.post('/amenities/bookings', {
        amenity_id: bookingAmenity.id,
        booking_date: bookingDate,
        start_time: selectedStart,
        end_time: selectedEnd,
        guests: Number(guests),
        purpose,
      });
      toast(result.message || 'Amenity booked', 'success');
      closeBooking();
      setTick((t) => t + 1);
      if (result.booking?.payment_status === 'unpaid' && result.booking.amount > 0) {
        setPayBooking(result.booking);
      }
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setCreating(false);
    }
  };

  const pay = async () => {
    if (!payBooking) return;
    setPaying(true);
    try {
      const result = await api.post(`/amenities/bookings/${payBooking.id}/pay`, { method: 'UPI' });
      toast(result.message || 'Amenity payment successful', 'success');
      setPayBooking(null);
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setPaying(false);
    }
  };

  const cancel = async () => {
    if (!cancelBooking) return;
    setCancelling(true);
    try {
      const result = await api.post(`/amenities/bookings/${cancelBooking.id}/cancel`);
      toast(result.message || 'Booking cancelled', 'info');
      setCancelBooking(null);
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setCancelling(false);
    }
  };

  const openForecast = async (amenity) => {
    setForecastLoading(true);
    setForecast({ amenity, days: [], bestSlots: [] });
    try {
      const result = await api.get(`/amenities/forecast/${amenity.id}`);
      setForecast(result.forecast);
    } catch (err) {
      toast(err.message, 'error');
      setForecast(null);
    } finally {
      setForecastLoading(false);
    }
  };

  const addAmenity = async () => {
    if (!amenityForm.name.trim()) {
      toast('Amenity name is required', 'error');
      return;
    }
    setSavingAmenity(true);
    try {
      const result = await api.post('/amenities', amenityForm);
      toast(result.message || 'Amenity added', 'success');
      setAddOpen(false);
      setAmenityForm({ name: '', description: '', capacity: 20, opening_time: '06:00', closing_time: '22:00', price: 0, rules: '', icon: 'Building2' });
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSavingAmenity(false);
    }
  };

  const upcoming = bookings.filter((b) => b.status === 'confirmed');
  const tabs = [
    { id: 'explore', label: 'Explore amenities', count: amenities.length },
    { id: 'bookings', label: isManager ? 'All bookings' : 'My bookings', count: bookings.length },
  ];

  if (loading) return <PageLoader rows={3} />;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Community amenities"
        title="Amenities & Bookings"
        description="Reserve the clubhouse, pool, gym and more. Slot conflicts are blocked automatically and AI predicts the quietest times."
        actions={
          <>
            {isAdmin ? <Button variant="secondary" icon={Plus} onClick={() => setAddOpen(true)}>Add amenity</Button> : null}
            <Button variant="secondary" icon={RefreshCw} onClick={() => setTick((t) => t + 1)}>Refresh</Button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={isManager ? 'Upcoming bookings' : 'Your upcoming'} value={summary.upcoming || 0} icon={CalendarDays} accent="brand" sub="Confirmed slots ahead" />
        <StatCard label="Hours booked" value={`${summary.hours || 0}h`} icon={Clock3} accent="sky" sub="Across active bookings" />
        <StatCard label="Total spent" value={inr(summary.spent || 0)} icon={CreditCard} accent="violet" sub="Paid amenity bookings" />
        <StatCard label="Payment pending" value={summary.unpaid || 0} icon={Zap} accent={summary.unpaid ? 'amber' : 'brand'} sub={summary.unpaid ? 'Pay before your slot' : 'Everything settled'} />
      </div>

      <Tabs tabs={tabs} active={view} onChange={setView} className="w-fit" />

      {view === 'explore' ? (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {amenities.map((amenity, index) => {
              const Icon = amenityIcons[amenity.icon] || Building2;
              const mine = bookings.filter((b) => Number(b.amenity_id) === Number(amenity.id) && b.status === 'confirmed');
              return (
                <Card key={amenity.id} className="overflow-hidden" hover>
                  <div className={cn('relative h-24 bg-gradient-to-br p-4 text-white', amenityThemes[index % amenityThemes.length])}>
                    <div className="pointer-events-none absolute -right-3 -top-6 opacity-20">
                      <Icon className="h-24 w-24" />
                    </div>
                    <div className="relative flex items-start justify-between">
                      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/15 backdrop-blur">
                        <Icon className="h-5 w-5" />
                      </div>
                      <Badge className="border-white/20 bg-white/15 text-white">{amenity.upcoming_bookings || 0} upcoming</Badge>
                    </div>
                    <p className="relative mt-2.5 text-[15px] font-extrabold">{amenity.name}</p>
                  </div>
                  <div className="p-4">
                    <p className="line-clamp-2 min-h-[32px] text-[10.5px] leading-relaxed text-slate-500">{amenity.description}</p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[9.5px] font-medium text-slate-500">
                      <span className="flex items-center gap-1"><Clock3 className="h-3 w-3 text-slate-400" /> {amenity.opening_time} – {amenity.closing_time}</span>
                      <span className="flex items-center gap-1"><Users className="h-3 w-3 text-slate-400" /> {amenity.capacity} guests</span>
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3">
                      <div>
                        <p className="text-[16px] font-extrabold tracking-tight text-slate-900">{amenity.price ? `${inr(amenity.price)}` : 'Free'}</p>
                        <p className="text-[8.5px] font-semibold uppercase tracking-wider text-slate-400">{amenity.price ? 'per hour' : 'included in dues'}</p>
                      </div>
                      <div className="flex gap-1.5">
                        <Button size="sm" variant="secondary" icon={Sparkles} onClick={() => openForecast(amenity)}>Forecast</Button>
                        {canBook ? <Button size="sm" onClick={() => openBooking(amenity)}>Book</Button> : null}
                      </div>
                    </div>
                    {mine.length ? (
                      <p className="mt-2 rounded-lg bg-brand-50 px-2 py-1.5 text-[9px] font-semibold text-brand-800">
                        You have {mine.length} upcoming booking{mine.length > 1 ? 's' : ''} here.
                      </p>
                    ) : null}
                  </div>
                </Card>
              );
            })}
          </div>

          <Card className="card-pad">
            <SectionHeader title="Rules & etiquette" subtitle="Keep shared spaces enjoyable for everyone" action={<Badge variant="brand"><Info className="h-3 w-3" /> Society policy</Badge>} />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[
                'Book only the slots you will use. Cancel at least 2 hours ahead.',
                'Paid amenities must be settled before the slot begins.',
                'Carry your resident ID and show the booking at the gate.',
                'Guests remain the responsibility of the booking resident.',
                'Music must be switched off by 10 PM in all common areas.',
                'Damage to shared property is recovered from the flat.',
              ].map((rule) => (
                <div key={rule} className="flex items-start gap-2 rounded-xl bg-slate-50 p-3">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600" />
                  <p className="text-[10px] leading-relaxed text-slate-500">{rule}</p>
                </div>
              ))}
            </div>
          </Card>
        </>
      ) : (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="section-title">{isManager ? 'All amenity bookings' : 'My bookings'}</h2>
              <p className="text-[10px] text-slate-500">{isManager ? 'Review bookings across the society' : 'Your reservations and their payment status'}</p>
            </div>
            <Badge variant="brand">{bookings.length} total</Badge>
          </div>
          {bookings.length === 0 ? (
            <EmptyState icon={CalendarDays} title="No bookings yet" message="Explore the amenities and reserve your first slot." action={<Button size="sm" variant="soft" onClick={() => setView('explore')}>Explore amenities</Button>} />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Amenity</th>
                    {isManager ? <th>Booked by</th> : null}
                    <th>Date & time</th>
                    <th>Guests</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {bookings.map((booking) => (
                    <tr key={booking.id}>
                      <td>
                        <p className="whitespace-nowrap text-[11.5px] font-bold text-slate-800">{booking.amenity_name}</p>
                        <p className="text-[9px] text-slate-400">{booking.purpose || 'General booking'}</p>
                      </td>
                      {isManager ? (
                        <td>
                          <p className="text-[10.5px] font-semibold text-slate-700">{booking.user_name || 'Resident'}</p>
                          <p className="text-[9px] text-slate-400">{booking.flat || '—'}</p>
                        </td>
                      ) : null}
                      <td className="whitespace-nowrap">
                        <p className="text-[10.5px] font-semibold text-slate-700">{dateFmt(booking.booking_date, 'short')}</p>
                        <p className="text-[9px] text-slate-400">{booking.start_time} – {booking.end_time}</p>
                      </td>
                      <td className="text-[10.5px]">{booking.guests}</td>
                      <td>
                        <p className="text-[11px] font-extrabold text-slate-800">{inr(booking.amount)}</p>
                        <p className={cn('text-[8.5px] font-bold uppercase tracking-wider', booking.payment_status === 'paid' ? 'text-emerald-600' : booking.payment_status === 'refunded' ? 'text-sky-600' : 'text-amber-600')}>{booking.payment_status}</p>
                      </td>
                      <td><Badge variant={statusVariant(booking.status)} dot>{titleCase(booking.status)}</Badge></td>
                      <td>
                        <div className="flex items-center justify-end gap-1.5">
                          {booking.status === 'confirmed' && booking.payment_status === 'unpaid' && canBook ? (
                            <Button size="sm" icon={CreditCard} onClick={() => setPayBooking(booking)}>Pay</Button>
                          ) : null}
                          {booking.status === 'confirmed' ? (
                            <Button size="sm" variant="secondary" onClick={() => setCancelBooking(booking)}>Cancel</Button>
                          ) : (
                            <span className="text-[9px] text-slate-400">—</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Booking modal */}
      <Modal
        open={Boolean(bookingAmenity)}
        onClose={closeBooking}
        title={`Book ${bookingAmenity?.name || 'amenity'}`}
        description={`${bookingAmenity?.opening_time} – ${bookingAmenity?.closing_time} · Capacity ${bookingAmenity?.capacity} · ${bookingAmenity?.price ? `${inr(bookingAmenity.price)}/hour` : 'Free for residents'}`}
        icon={CalendarDays}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={closeBooking}>Cancel</Button>
            <Button loading={creating} disabled={!selectedStart || Boolean(conflict)} onClick={createBooking} icon={CreditCard}>
              Confirm booking {computedAmount ? `· ${inr(computedAmount)}` : ''}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Booking date" required>
              <input type="date" min={todayInput()} className="input" value={bookingDate} onChange={(e) => setBookingDate(e.target.value)} />
            </Field>
            <Field label="Duration" required>
              <Select value={duration} onChange={(e) => setDuration(Number(e.target.value))} disabled={!selectedStart}>
                {[1, 2, 3, 4].map((h) => <option key={h} value={h}>{h} hour{h > 1 ? 's' : ''}</option>)}
              </Select>
            </Field>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="label mb-0">Choose a start time</p>
              {selectedStart ? (
                <Badge variant="brand">{selectedStart} – {selectedEnd}</Badge>
              ) : (
                <span className="text-[9px] font-medium text-slate-400">Tap an available hour</span>
              )}
            </div>
            {slotsLoading ? (
              <div className="flex h-28 items-center justify-center rounded-xl bg-slate-50"><Loader2 className="h-5 w-5 animate-spin text-brand-600" /></div>
            ) : slots.length === 0 ? (
              <EmptyState icon={Clock3} title="No slots for this date" message="Choose another date or contact the society office." />
            ) : (
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
                {slots.map((slot) => {
                  const isSelected = selectedStart === slot.start;
                  const inRange = selectedStart && selectedEnd && slot.start >= selectedStart && slot.start < selectedEnd;
                  const disabled = slot.status !== 'available';
                  return (
                    <button
                      key={slot.start}
                      type="button"
                      disabled={disabled}
                      onClick={() => setSelectedStart(slot.start)}
                      className={cn(
                        'relative rounded-xl border px-2 py-2.5 text-center transition',
                        slot.status === 'booked' && 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400',
                        slot.status === 'past' && 'cursor-not-allowed border-slate-100 bg-slate-50 text-slate-300',
                        slot.status === 'available' && 'border-slate-200 text-slate-700 hover:border-brand-300 hover:bg-brand-50/50',
                        inRange && 'border-brand-400 bg-brand-50 text-brand-800 ring-2 ring-brand-500/10',
                        isSelected && 'border-brand-500 bg-brand-600 text-white hover:bg-brand-600 hover:text-white'
                      )}
                    >
                      <p className="text-[10.5px] font-bold">{slot.start}</p>
                      <p className={cn('text-[7.5px] font-semibold uppercase tracking-wider', isSelected ? 'text-white/70' : 'text-slate-400')}>
                        {slot.status === 'booked' ? 'booked' : slot.status === 'past' ? 'passed' : 'available'}
                      </p>
                      {slot.booking?.mine ? <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-amber-400" /> : null}
                    </button>
                  );
                })}
              </div>
            )}
            {conflict ? (
              <p className="mt-2 flex items-center gap-1.5 text-[10px] font-semibold text-rose-600"><X className="h-3 w-3" /> This range overlaps a {conflict.booking?.user || 'resident'} booking ({conflict.start}–{conflict.end}). Pick another duration.</p>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Number of guests" type="number" min="1" max={bookingAmenity?.capacity || 1} value={guests} onChange={(e) => setGuests(e.target.value)} icon={Users} />
            <Input label="Purpose (optional)" placeholder="e.g. Birthday celebration" value={purpose} onChange={(e) => setPurpose(e.target.value)} />
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Booking summary</p>
                <p className="mt-1 text-[12px] font-bold text-slate-800">{bookingAmenity?.name} · {dateFmt(bookingDate, 'short')}</p>
                <p className="text-[10px] text-slate-500">{selectedStart ? `${selectedStart} – ${selectedEnd} · ${duration} hour${duration > 1 ? 's' : ''} · ${guests} guest${Number(guests) > 1 ? 's' : ''}` : 'Pick a slot to continue'}</p>
              </div>
              <div className="text-right">
                <p className="text-2xl font-extrabold text-slate-900">{computedAmount ? inr(computedAmount) : 'Free'}</p>
                {computedAmount ? <p className="text-[8.5px] font-semibold text-slate-400">Pay after confirming</p> : <p className="text-[8.5px] font-semibold text-emerald-600">No payment needed</p>}
              </div>
            </div>
          </div>

          {bookingAmenity?.rules ? (
            <div className="rounded-xl border border-amber-100 bg-amber-50/50 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-amber-800">Amenity rules</p>
              <p className="mt-1 text-[10px] leading-relaxed text-amber-700">{bookingAmenity.rules}</p>
            </div>
          ) : null}
        </div>
      </Modal>

      {/* Pay booking */}
      <Modal
        open={Boolean(payBooking)}
        onClose={() => setPayBooking(null)}
        title="Pay for your booking"
        description={payBooking ? `${payBooking.amenity_name} · ${dateFmt(payBooking.booking_date, 'short')} · ${payBooking.start_time}–${payBooking.end_time}` : undefined}
        icon={CreditCard}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPayBooking(null)}>Later</Button>
            <Button loading={paying} onClick={pay} icon={CreditCard}>Pay {inr(payBooking?.amount || 0)}</Button>
          </>
        }
      >
        <div className="space-y-3 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600"><CreditCard className="h-7 w-7" /></div>
          <p className="text-3xl font-extrabold tracking-tight text-slate-900">{inr(payBooking?.amount || 0)}</p>
          <p className="text-[11px] text-slate-500">Simulated UPI payment · Instant confirmation</p>
          <div className="rounded-xl border border-slate-200 p-3 text-left">
            <DetailRow label="Amenity" value={payBooking?.amenity_name || '—'} />
            <DetailRow label="Slot" value={payBooking ? `${payBooking.start_time} – ${payBooking.end_time}` : '—'} />
            <DetailRow label="Guests" value={payBooking?.guests || 1} />
          </div>
          <p className="text-[9.5px] leading-relaxed text-slate-400">No real money moves. Your booking is confirmed instantly and a receipt is stored in the booking record.</p>
        </div>
      </Modal>

      {/* Cancel booking */}
      <Modal
        open={Boolean(cancelBooking)}
        onClose={() => setCancelBooking(null)}
        title="Cancel this booking?"
        description={cancelBooking ? `${cancelBooking.amenity_name} · ${dateFmt(cancelBooking.booking_date, 'short')}` : undefined}
        icon={Trash2}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancelBooking(null)}>Keep booking</Button>
            <Button variant="danger" loading={cancelling} onClick={cancel}>Cancel booking</Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm leading-relaxed text-slate-600">Bookings can only be cancelled at least 2 hours before the start time. Paid bookings are refunded automatically.</p>
          <InfoBanner tone="warning" title="Cancellation policy">Frequent last-minute cancellations may be reviewed by the committee.</InfoBanner>
        </div>
      </Modal>

      {/* Forecast */}
      <Modal
        open={Boolean(forecast)}
        onClose={() => setForecast(null)}
        title={`AI demand forecast · ${forecast?.amenity?.name || ''}`}
        description="Predicted from the last 60 days of booking patterns"
        icon={Sparkles}
        size="lg"
        footer={<Button variant="secondary" onClick={() => setForecast(null)}>Close</Button>}
      >
        {forecastLoading ? (
          <PageLoader rows={1} />
        ) : forecast ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { label: 'Utilization', value: `${forecast.utilization || 0}%` },
                { label: 'Avg bookings', value: forecast.avgBookings || 0 },
                { label: 'Peak hour', value: forecast.peakHour != null ? `${String(forecast.peakHour).padStart(2, '0')}:00` : '—' },
                { label: 'Days shown', value: forecast.days?.length || 0 },
              ].map((s) => (
                <div key={s.label} className="rounded-xl bg-slate-50 p-3 text-center">
                  <p className="text-lg font-extrabold text-slate-900">{s.value}</p>
                  <p className="text-[8.5px] font-bold uppercase tracking-wider text-slate-400">{s.label}</p>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-brand-100 bg-brand-50/50 p-3">
              <p className="flex items-center gap-1.5 text-[11px] font-bold text-brand-900"><Sparkles className="h-3.5 w-3.5" /> Quietest upcoming slots</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {(forecast.bestSlots || []).map((slot) => (
                  <Badge key={`${slot.date}-${slot.hour}`} variant="brand">{slot.weekday} · {slot.label} · {slot.demand}% demand</Badge>
                ))}
              </div>
            </div>

            <div className="space-y-4">
              {(forecast.days || []).map((day) => (
                <div key={day.date}>
                  <div className="mb-1.5 flex items-center justify-between">
                    <p className="text-[11px] font-bold text-slate-800">{day.weekday} · {dateFmt(day.date, 'short')}</p>
                    <span className="text-[8.5px] font-semibold uppercase tracking-wider text-slate-400">Demand</span>
                  </div>
                  <div className="space-y-1">
                    {day.slots.map((slot) => (
                      <div key={slot.hour} className="flex items-center gap-2">
                        <span className="w-11 text-[9.5px] font-semibold text-slate-500">{slot.label}</span>
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                          <div className={cn('h-full rounded-full', slot.level === 'high' ? 'bg-rose-400' : slot.level === 'medium' ? 'bg-amber-400' : 'bg-emerald-400')} style={{ width: `${slot.demand}%` }} />
                        </div>
                        <span className="w-8 text-right text-[8.5px] font-bold text-slate-400">{slot.demand}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <p className="text-center text-[9px] text-slate-400">{forecast.note}</p>
          </div>
        ) : null}
      </Modal>

      {/* Add amenity */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add an amenity"
        description="New amenities become bookable immediately for residents."
        icon={Plus}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button loading={savingAmenity} onClick={addAmenity}>Add amenity</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Amenity name" required placeholder="e.g. Squash Court" value={amenityForm.name} onChange={(e) => setAmenityForm((f) => ({ ...f, name: e.target.value }))} />
            <Select label="Icon" value={amenityForm.icon} onChange={(e) => setAmenityForm((f) => ({ ...f, icon: e.target.value }))}>
              {iconChoices.map((i) => <option key={i} value={i}>{i}</option>)}
            </Select>
          </div>
          <Textarea label="Description" rows={2} value={amenityForm.description} onChange={(e) => setAmenityForm((f) => ({ ...f, description: e.target.value }))} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Capacity" type="number" min="1" value={amenityForm.capacity} onChange={(e) => setAmenityForm((f) => ({ ...f, capacity: e.target.value }))} />
            <Input label="Price per hour (₹)" type="number" min="0" value={amenityForm.price} onChange={(e) => setAmenityForm((f) => ({ ...f, price: e.target.value }))} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Opening time"><input type="time" className="input" value={amenityForm.opening_time} onChange={(e) => setAmenityForm((f) => ({ ...f, opening_time: e.target.value }))} /></Field>
            <Field label="Closing time"><input type="time" className="input" value={amenityForm.closing_time} onChange={(e) => setAmenityForm((f) => ({ ...f, closing_time: e.target.value }))} /></Field>
          </div>
          <Textarea label="Rules" rows={2} value={amenityForm.rules} onChange={(e) => setAmenityForm((f) => ({ ...f, rules: e.target.value }))} />
        </div>
      </Modal>
    </div>
  );
}
