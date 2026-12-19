import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ambulance, BellRing, CheckCircle2, Flame, HeartPulse, Lock, MapPin, Phone,
  Plus, RefreshCw, ShieldAlert, Siren, UserRound, Users, Zap,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { cn, dateTimeFmt, timeAgo, titleCase } from '../lib/utils';
import {
  Avatar, Badge, Button, Card, EmptyState, Field, InfoBanner, Input, Modal,
  PageHeader, PageLoader, SearchInput, SectionHeader, Select, StatCard, Tabs,
} from '../components/ui';

const sosTypes = [
  { id: 'Medical', label: 'Medical emergency', icon: HeartPulse, tone: 'bg-rose-50 text-rose-600 border-rose-100' },
  { id: 'Fire', label: 'Fire / smoke', icon: Flame, tone: 'bg-orange-50 text-orange-600 border-orange-100' },
  { id: 'Security', label: 'Security threat', icon: ShieldAlert, tone: 'bg-violet-50 text-violet-600 border-violet-100' },
  { id: 'Lift', label: 'Lift entrapment', icon: Zap, tone: 'bg-amber-50 text-amber-600 border-amber-100' },
];

const contactIcons = {
  ambulance: Ambulance,
  police: ShieldAlert,
  fire: Flame,
  society: Lock,
  hospital: HeartPulse,
  other: Phone,
};

export default function Emergency() {
  const { user, toast, systemPulse } = useApp();
  const role = user?.role;
  const isManager = ['admin', 'committee'].includes(role);
  const canRespond = ['guard', 'admin', 'committee'].includes(role);
  const canRaise = ['resident', 'tenant', 'guard', 'committee'].includes(role);
  const isAdmin = role === 'admin';

  const [alerts, setAlerts] = useState([]);
  const [activeCount, setActiveCount] = useState(0);
  const [contacts, setContacts] = useState([]);
  const [directory, setDirectory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('sos');
  const [search, setSearch] = useState('');
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState('');

  const [sosOpen, setSosOpen] = useState(false);
  const [sosType, setSosType] = useState('Medical');
  const [sosMessage, setSosMessage] = useState('');
  const [sosLocation, setSosLocation] = useState('');
  const [sending, setSending] = useState(false);

  const [contactOpen, setContactOpen] = useState(false);
  const [contactForm, setContactForm] = useState({ name: '', role: '', phone: '', category: 'society' });
  const [savingContact, setSavingContact] = useState(false);

  const load = useCallback(async () => {
    try {
      const requests = [api.get('/emergency/sos'), api.get('/emergency/contacts'), api.get('/emergency/intercom')];
      const [sosData, contactData, intercomData] = await Promise.all(requests);
      setAlerts(sosData.alerts || []);
      setActiveCount(sosData.active || 0);
      setContacts(contactData.contacts || []);
      setDirectory(intercomData.directory || []);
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

  const activeAlerts = alerts.filter((a) => a.status !== 'resolved');
  const myAlerts = alerts.filter((a) => a.user_id === user?.id);
  const criticalContacts = contacts.filter((c) => ['ambulance', 'police', 'fire', 'hospital'].includes(String(c.category).toLowerCase()));

  const filteredDirectory = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return directory;
    return directory.filter((d) => `${d.name} ${d.flat} ${d.phone || ''}`.toLowerCase().includes(term));
  }, [directory, search]);

  const sendSos = async () => {
    setSending(true);
    try {
      const result = await api.post('/emergency/sos', {
        type: sosType,
        message: sosMessage.trim() || `${sosType} emergency assistance required`,
        location: sosLocation.trim() || (user?.flat_number ? `${user.block}-${user.flat_number}` : 'Main Gate'),
      });
      toast(result.message || 'SOS sent', 'success');
      setSosOpen(false);
      setSosMessage('');
      setSosLocation('');
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSending(false);
    }
  };

  const updateAlert = async (alert, status) => {
    setBusy(`${alert.id}-${status}`);
    try {
      const result = await api.patch(`/emergency/sos/${alert.id}`, { status });
      toast(result.message || `SOS ${status}`, 'success');
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const addContact = async () => {
    if (!contactForm.name.trim() || !contactForm.phone.trim()) {
      toast('Contact name and phone are required', 'error');
      return;
    }
    setSavingContact(true);
    try {
      const result = await api.post('/emergency/contacts', contactForm);
      toast(result.message || 'Emergency contact added', 'success');
      setContactOpen(false);
      setContactForm({ name: '', role: '', phone: '', category: 'society' });
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSavingContact(false);
    }
  };

  if (loading) return <PageLoader rows={3} />;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Safety first"
        title="Emergency & SOS"
        description="One tap alerts security, the committee and your neighbours. Emergency contacts and the society intercom are always one tap away."
        actions={
          <>
            {canRaise ? (
              <Button variant="danger" icon={Siren} onClick={() => setSosOpen(true)}>Send SOS alert</Button>
            ) : null}
            {isAdmin ? <Button variant="secondary" icon={Plus} onClick={() => setContactOpen(true)}>Add contact</Button> : null}
            <Button variant="secondary" icon={RefreshCw} onClick={() => setTick((t) => t + 1)}>Refresh</Button>
          </>
        }
      />

      {activeAlerts.length > 0 && canRespond ? (
        <div className="animate-pulse-soft rounded-2xl border-2 border-rose-200 bg-gradient-to-r from-rose-50 to-white p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
                <BellRing className="h-5 w-5" />
              </span>
              <div>
                <p className="text-sm font-extrabold text-rose-900">{activeAlerts.length} active emergency alert{activeAlerts.length > 1 ? 's' : ''}</p>
                <p className="mt-0.5 text-[11px] text-rose-700">Latest: {activeAlerts[0]?.message} · {activeAlerts[0]?.flat || activeAlerts[0]?.location}</p>
              </div>
            </div>
            <Button size="sm" variant="danger" onClick={() => setTab('alerts')}>Respond now</Button>
          </div>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active alerts" value={activeCount} icon={Siren} accent={activeCount ? 'rose' : 'brand'} sub={activeCount ? 'Awaiting response' : 'No active emergencies'} />
        <StatCard label="Emergency contacts" value={contacts.length} icon={Phone} accent="sky" sub="Society and city services" />
        <StatCard label="Intercom flats" value={directory.length} icon={Users} accent="violet" sub="Reach any neighbour directly" />
        <StatCard label="Your SOS history" value={myAlerts.length} icon={ShieldAlert} accent="amber" sub={myAlerts.length ? `Last raised ${timeAgo(myAlerts[0]?.created_at)}` : 'You have never raised an SOS'} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
        <Card className="relative overflow-hidden border-rose-100">
          <div className="absolute inset-0 bg-gradient-to-br from-rose-600 via-rose-700 to-rose-900" />
          <div className="relative p-5 text-white sm:p-6">
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 backdrop-blur"><Siren className="h-4.5 w-4.5 h-[18px] w-[18px]" /></span>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-rose-100">Emergency response</p>
                <p className="text-[15px] font-extrabold">Help is one tap away</p>
              </div>
            </div>
            <p className="mt-3 max-w-md text-[11.5px] leading-relaxed text-rose-100">
              Sending an SOS instantly notifies the security desk, society admin and committee with your flat and location. Only use it for genuine emergencies.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              {sosTypes.map((type) => (
                <button
                  key={type.id}
                  onClick={() => { setSosType(type.id); setSosOpen(true); }}
                  className="flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3 py-2.5 text-left backdrop-blur transition hover:bg-white/20"
                >
                  <type.icon className="h-4 w-4 shrink-0" />
                  <span className="text-[10.5px] font-bold">{type.label}</span>
                </button>
              ))}
            </div>
            <div className="mt-4 flex items-center gap-2 border-t border-white/15 pt-3">
              <Phone className="h-3.5 w-3.5 text-rose-200" />
              <p className="text-[10px] text-rose-100">
                Society security: <a href="tel:+919800000001" className="font-bold text-white underline underline-offset-2">+91 98000 00001</a>
                {' · '}National emergency: <span className="font-bold text-white">112</span>
              </p>
            </div>
          </div>
        </Card>

        <Card className="card-pad">
          <SectionHeader
            title="Priority contacts"
            subtitle="Keep these numbers handy"
            action={<Badge variant="danger"><Phone className="h-3 w-3" /> 24×7</Badge>}
          />
          <div className="grid gap-2 sm:grid-cols-2">
            {(criticalContacts.length ? criticalContacts : contacts.slice(0, 4)).map((contact) => {
              const Icon = contactIcons[String(contact.category).toLowerCase()] || Phone;
              return (
                <a
                  key={contact.id}
                  href={`tel:${contact.phone}`}
                  className="group flex items-start gap-2.5 rounded-xl border border-slate-100 bg-slate-50/50 p-3 transition hover:border-rose-200 hover:bg-rose-50/40"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-rose-600 shadow-sm">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[11px] font-bold text-slate-800">{contact.name}</p>
                    <p className="truncate text-[9px] text-slate-500">{contact.role || titleCase(contact.category)}</p>
                    <p className="mt-0.5 font-mono text-[10px] font-bold text-rose-700 group-hover:underline">{contact.phone}</p>
                  </div>
                </a>
              );
            })}
            {contacts.length === 0 ? <p className="text-[10.5px] text-slate-400">No contacts configured yet.</p> : null}
          </div>
          <div className="mt-3 rounded-xl border border-amber-100 bg-amber-50/60 px-3 py-2.5">
            <p className="text-[9.5px] leading-relaxed text-amber-800">
              <span className="font-bold">For life-threatening emergencies, call 112 first.</span> The society SOS is monitored by the guard desk but is not a replacement for public emergency services.
            </p>
          </div>
        </Card>
      </div>

      <Tabs
        tabs={[
          { id: 'sos', label: 'SOS history', count: alerts.length },
          { id: 'contacts', label: 'Emergency contacts', count: contacts.length },
          { id: 'intercom', label: 'Intercom directory', count: directory.length },
        ]}
        active={tab}
        onChange={setTab}
        className="w-fit"
      />

      {tab === 'sos' ? (
        <div className="space-y-4">
          {activeAlerts.length > 0 && canRespond ? (
            <Card className="border-rose-100">
              <div className="border-b border-rose-100 bg-rose-50/60 px-5 py-3">
                <p className="flex items-center gap-1.5 text-[11.5px] font-extrabold text-rose-900"><BellRing className="h-4 w-4" /> Needs response ({activeAlerts.length})</p>
              </div>
              <div className="divide-y divide-slate-100">
                {activeAlerts.map((alert) => (
                  <div key={alert.id} className="p-4 sm:px-5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex items-start gap-3">
                        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600"><Siren className="h-4 w-4" /></span>
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-[12px] font-extrabold text-slate-900">{alert.flat || alert.location}</p>
                            <Badge variant={alert.status === 'active' ? 'danger' : 'info'} dot>{titleCase(alert.status)}</Badge>
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-600">{alert.message}</p>
                          <p className="mt-0.5 text-[9px] text-slate-400">{alert.user_name || 'Resident'} · {timeAgo(alert.created_at)} · {alert.location}</p>
                        </div>
                      </div>
                      <div className="flex shrink-0 gap-1.5">
                        {alert.status === 'active' ? (
                          <Button size="sm" variant="secondary" loading={busy === `${alert.id}-acknowledged`} onClick={() => updateAlert(alert, 'acknowledged')}>Acknowledge</Button>
                        ) : null}
                        <Button size="sm" variant="danger" loading={busy === `${alert.id}-resolved`} onClick={() => updateAlert(alert, 'resolved')}>Resolve</Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="section-title">SOS alert history</h2>
                <p className="text-[10px] text-slate-500">{isManager || role === 'guard' ? 'Every emergency raised in the society' : 'Emergencies you have raised'}</p>
              </div>
              <Badge variant="brand">{alerts.length} alerts</Badge>
            </div>
            {alerts.length === 0 ? (
              <EmptyState icon={ShieldAlert} title="No SOS alerts" message="That is good news. In an emergency, use the red SOS panel above." />
            ) : (
              <div className="divide-y divide-slate-100">
                {alerts.map((alert) => (
                  <div key={alert.id} className="flex items-start gap-3 px-5 py-3.5">
                    <span className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', alert.status === 'resolved' ? 'bg-emerald-50 text-emerald-600' : alert.status === 'acknowledged' ? 'bg-sky-50 text-sky-600' : 'bg-rose-50 text-rose-600')}>
                      {alert.status === 'resolved' ? <CheckCircle2 className="h-4 w-4" /> : <Siren className="h-4 w-4" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-[11.5px] font-bold text-slate-800">{alert.flat || alert.location}</p>
                        <Badge variant={alert.status === 'resolved' ? 'success' : alert.status === 'acknowledged' ? 'info' : 'danger'} dot>{titleCase(alert.status)}</Badge>
                      </div>
                      <p className="text-[10.5px] text-slate-500">{alert.message}</p>
                      <p className="mt-0.5 text-[9px] text-slate-400">
                        {alert.user_name || 'Resident'} · {dateTimeFmt(alert.created_at)}
                        {alert.acknowledged_by_name ? ` · ${alert.status === 'resolved' ? 'resolved' : 'acknowledged'} by ${alert.acknowledged_by_name}` : ''}
                      </p>
                    </div>
                    {canRespond && alert.status !== 'resolved' ? (
                      <Button size="sm" variant="ghost" loading={busy === `${alert.id}-resolved`} onClick={() => updateAlert(alert, 'resolved')}>Resolve</Button>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {tab === 'contacts' ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {contacts.length === 0 ? (
            <Card className="md:col-span-2 xl:col-span-3">
              <EmptyState icon={Phone} title="No emergency contacts" message="The society admin can add security, ambulance, fire and maintenance contacts." />
            </Card>
          ) : contacts.map((contact) => {
            const Icon = contactIcons[String(contact.category).toLowerCase()] || Phone;
            return (
              <Card key={contact.id} className="card-pad" hover>
                <div className="flex items-start justify-between gap-2">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-rose-50 text-rose-600"><Icon className="h-5 w-5" /></span>
                  <Badge variant="neutral">{titleCase(contact.category)}</Badge>
                </div>
                <p className="mt-3 text-[13px] font-extrabold text-slate-900">{contact.name}</p>
                <p className="text-[10px] text-slate-500">{contact.role || 'Emergency contact'}</p>
                <a href={`tel:${contact.phone}`} className="mt-3 flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2.5 transition hover:border-rose-200 hover:bg-rose-50/40">
                  <span className="flex items-center gap-2 font-mono text-[11.5px] font-bold text-slate-700"><Phone className="h-3.5 w-3.5 text-rose-500" /> {contact.phone}</span>
                  <span className="text-[9px] font-bold text-rose-700">Call</span>
                </a>
              </Card>
            );
          })}
        </div>
      ) : null}

      {tab === 'intercom' ? (
        <Card className="overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="section-title">Society intercom</h2>
              <p className="text-[10px] text-slate-500">Call any occupied flat directly</p>
            </div>
            <SearchInput value={search} onChange={setSearch} placeholder="Search name or flat..." className="w-full sm:w-64" />
          </div>
          {filteredDirectory.length === 0 ? (
            <EmptyState icon={Users} title="No residents found" message="Try a different flat number or name." />
          ) : (
            <div className="grid gap-2 p-4 sm:grid-cols-2 xl:grid-cols-3">
              {filteredDirectory.map((entry) => (
                <div key={entry.flat_id} className="flex items-center gap-2.5 rounded-xl border border-slate-100 px-3 py-2.5">
                  <Avatar name={entry.name || entry.flat} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] font-bold text-slate-800">{entry.name || 'Vacant / owner'}</p>
                    <p className="text-[9px] text-slate-400">{entry.flat} · {titleCase(entry.role || 'resident')}</p>
                  </div>
                  {entry.phone ? (
                    <a href={`tel:${entry.phone}`} className="rounded-lg border border-slate-200 p-1.5 text-slate-500 transition hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700" title={`Call ${entry.phone}`}>
                      <Phone className="h-3.5 w-3.5" />
                    </a>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </Card>
      ) : null}

      {/* SOS modal */}
      <Modal
        open={sosOpen}
        onClose={() => setSosOpen(false)}
        title="Send an SOS alert"
        description="Security and the committee will be alerted immediately with your location."
        icon={Siren}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setSosOpen(false)}>Cancel</Button>
            <Button variant="danger" loading={sending} onClick={sendSos} icon={Siren}>Send SOS now</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <p className="label">Emergency type <span className="text-rose-500">*</span></p>
            <div className="grid grid-cols-2 gap-2">
              {sosTypes.map((type) => (
                <button
                  key={type.id}
                  type="button"
                  onClick={() => setSosType(type.id)}
                  className={cn(
                    'flex items-center gap-2 rounded-xl border p-3 text-left transition',
                    sosType === type.id ? 'border-rose-400 bg-rose-50 ring-2 ring-rose-500/10' : 'border-slate-200 hover:border-slate-300'
                  )}
                >
                  <type.icon className={cn('h-4 w-4', sosType === type.id ? 'text-rose-600' : 'text-slate-400')} />
                  <span className={cn('text-[11px] font-bold', sosType === type.id ? 'text-rose-900' : 'text-slate-700')}>{type.label}</span>
                </button>
              ))}
            </div>
          </div>
          <Field label="Your location" required hint="Auto-filled from your flat. Add a more specific spot if you can.">
            <input
              className="input"
              placeholder={user?.flat_number ? `${user.block}-${user.flat_number}` : 'Main gate'}
              value={sosLocation}
              onChange={(e) => setSosLocation(e.target.value)}
            />
          </Field>
          <div>
            <p className="label">What is happening? (optional)</p>
            <textarea
              rows={3}
              className="textarea"
              maxLength={300}
              placeholder="Briefly describe the emergency so responders can prepare..."
              value={sosMessage}
              onChange={(e) => setSosMessage(e.target.value)}
            />
          </div>
          <InfoBanner tone="danger" title="Use only for real emergencies">
            This alerts the guard desk, admin and committee instantly. Misuse may be reviewed by the committee. For a life-threatening emergency, call 112 as well.
          </InfoBanner>
        </div>
      </Modal>

      {/* Add contact */}
      <Modal
        open={contactOpen}
        onClose={() => setContactOpen(false)}
        title="Add an emergency contact"
        description="These numbers are shown to every resident during an emergency."
        icon={Phone}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setContactOpen(false)}>Cancel</Button>
            <Button loading={savingContact} onClick={addContact}>Save contact</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Contact name" required placeholder="e.g. City Ambulance" value={contactForm.name} onChange={(e) => setContactForm((f) => ({ ...f, name: e.target.value }))} />
            <Input label="Phone" required placeholder="e.g. 108" value={contactForm.phone} onChange={(e) => setContactForm((f) => ({ ...f, phone: e.target.value }))} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Role / description" placeholder="e.g. Emergency ambulance" value={contactForm.role} onChange={(e) => setContactForm((f) => ({ ...f, role: e.target.value }))} />
            <Select label="Category" value={contactForm.category} onChange={(e) => setContactForm((f) => ({ ...f, category: e.target.value }))}>
              <option value="society">Society</option>
              <option value="ambulance">Ambulance</option>
              <option value="police">Police</option>
              <option value="fire">Fire</option>
              <option value="hospital">Hospital</option>
              <option value="other">Other</option>
            </Select>
          </div>
        </div>
      </Modal>
    </div>
  );
}
