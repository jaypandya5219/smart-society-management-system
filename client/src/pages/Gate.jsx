import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, ArrowRight, Camera, CheckCircle2, Clock3, DoorOpen, Eye, LogIn,
  LogOut, Nfc, QrCode, RefreshCw, ScanLine, Search, ShieldAlert, ShieldCheck,
  Sparkles, UserCheck, UserPlus, Users, X, XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { cn, dateFmt, dateTimeFmt, perceptualHash, resizeImage, timeAgo, timeFmt, titleCase } from '../lib/utils';
import {
  Avatar, Badge, Button, Card, DetailRow, EmptyState, Field, InfoBanner, Input,
  Modal, PageHeader, PageLoader, RiskPill, SectionHeader, Select, StatCard, Tabs, Textarea,
} from '../components/ui';

const visitorCategories = [
  { id: 'guest', label: 'Guest' },
  { id: 'delivery', label: 'Delivery' },
  { id: 'domestic', label: 'Domestic help' },
  { id: 'cab', label: 'Cab / taxi' },
  { id: 'service', label: 'Service / vendor' },
  { id: 'other', label: 'Other' },
];

const emptyWalk = {
  flat_id: '', name: '', phone: '', purpose: '', category: 'guest', company: '', vehicle_number: '', notes: '', photo: '', image_hash: '',
};

function ScannerModal({ open, onClose, onResult }) {
  const scannerRef = useRef(null);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const [manual, setManual] = useState('');

  useEffect(() => {
    if (!open) return undefined;
    let mounted = true;
    let scanner = null;
    setError('');
    setStarting(true);
    const timer = setTimeout(async () => {
      try {
        const { Html5Qrcode } = await import('html5-qrcode');
        if (!mounted) return;
        scanner = new Html5Qrcode('gate-qr-reader');
        scannerRef.current = scanner;
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 12, qrbox: { width: 240, height: 240 }, aspectRatio: 1 },
          (decodedText) => {
            if (scanner) {
              scanner.stop().then(() => scanner.clear()).catch(() => {});
              scanner = null;
            }
            onResult(decodedText);
            onClose();
          },
          () => {}
        );
      } catch (err) {
        if (mounted) setError(err?.message || 'Camera not available. Enter the pass code below instead.');
      } finally {
        if (mounted) setStarting(false);
      }
    }, 250);
    return () => {
      mounted = false;
      clearTimeout(timer);
      const active = scannerRef.current;
      scannerRef.current = null;
      if (active) {
        active.stop().then(() => active.clear()).catch(() => {});
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Scan visitor QR pass"
      description="Point the camera at the pass shown on the visitor's phone."
      icon={ScanLine}
      size="md"
      footer={<Button variant="secondary" onClick={onClose}>Close scanner</Button>}
    >
      <div className="space-y-4">
        <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-ink-950">
          <div id="gate-qr-reader" className="min-h-[260px] w-full" />
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="h-52 w-52 rounded-2xl border-2 border-brand-400/70 shadow-[0_0_0_9999px_rgba(2,6,23,0.28)]">
              <span className="absolute left-1/2 top-1/2 h-1 w-40 -translate-x-1/2 -translate-y-1/2 animate-pulse bg-brand-400/60" />
            </div>
          </div>
          {starting ? <p className="absolute bottom-3 left-0 right-0 text-center text-[10px] font-semibold text-white/70">Starting camera…</p> : null}
        </div>
        {error ? <InfoBanner tone="warning" title="Scanner unavailable">{error}</InfoBanner> : null}
        <div className="rounded-xl border border-slate-200 p-3">
          <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Or enter the pass code manually</p>
          <div className="flex gap-2">
            <input
              className="input h-10 flex-1 font-mono text-[12px] font-bold uppercase tracking-wider"
              placeholder="e.g. GV-123456"
              value={manual}
              onChange={(e) => setManual(e.target.value.toUpperCase())}
              onKeyDown={(e) => { if (e.key === 'Enter' && manual.trim()) { onResult(manual.trim()); onClose(); } }}
            />
            <Button size="sm" disabled={!manual.trim()} onClick={() => { onResult(manual.trim()); onClose(); }}>Verify</Button>
          </div>
        </div>
        <p className="text-center text-[9.5px] text-slate-400">Camera frames are processed on this device. Nothing is uploaded.</p>
      </div>
    </Modal>
  );
}

export default function Gate() {
  const { user, toast, visitorPulse, systemPulse } = useApp();
  const [visitors, setVisitors] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [directory, setDirectory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('verify');
  const [search, setSearch] = useState('');
  const [clock, setClock] = useState(new Date());
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState('');

  const [scanOpen, setScanOpen] = useState(false);
  const [code, setCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verification, setVerification] = useState(null);

  const [walkOpen, setWalkOpen] = useState(false);
  const [walkForm, setWalkForm] = useState(emptyWalk);
  const [risk, setRisk] = useState(null);
  const [riskLoading, setRiskLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);

  const [faceOpen, setFaceOpen] = useState(false);
  const [faceBusy, setFaceBusy] = useState(false);
  const [faceResult, setFaceResult] = useState(null);
  const [facePreview, setFacePreview] = useState('');

  const [residentTarget, setResidentTarget] = useState(null);

  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  const load = useCallback(async () => {
    try {
      const [visitorData, analyticsData, intercomData] = await Promise.all([
        api.get('/visitors?limit=250'),
        api.get('/visitors/analytics'),
        api.get('/emergency/intercom'),
      ]);
      setVisitors(visitorData.visitors || []);
      setAnalytics(analyticsData);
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
  }, [load, visitorPulse, systemPulse]);

  const counts = analytics?.counts || {};
  const expected = visitors.filter((v) => v.status === 'expected' && ['approved', 'auto_approved'].includes(v.approval_status));
  const pending = visitors.filter((v) => v.approval_status === 'pending' && v.status === 'expected');
  const inside = visitors.filter((v) => v.status === 'inside');
  const recent = visitors.slice(0, 12);

  const filteredInside = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return inside;
    return inside.filter((v) => `${v.name} ${v.phone || ''} ${v.flat || ''} ${v.pass_code}`.toLowerCase().includes(term));
  }, [inside, search]);

  const lookupPass = async (rawCode) => {
    const value = String(rawCode || '').trim();
    if (!value) return;
    setVerifying(true);
    setVerification(null);
    setCode(value.toUpperCase());
    try {
      const result = await api.post('/visitors/verify', { code: value });
      setVerification(result);
      setTab('verify');
      if (result.valid) toast(`Pass verified for ${result.visitor.name}`, 'success');
      else toast(result.message, 'warning');
    } catch (err) {
      setVerification({ valid: false, error: err.message });
      toast(err.message, 'error');
    } finally {
      setVerifying(false);
    }
  };

  const checkin = async (visitor) => {
    setBusy(`in-${visitor.id}`);
    try {
      const result = await api.post(`/visitors/${visitor.id}/checkin`);
      toast(result.message || 'Visitor checked in', 'success');
      setVerification((v) => (v?.visitor?.id === visitor.id ? { ...v, alreadyInside: true, visitor: result.visitor } : v));
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const checkout = async (visitor) => {
    setBusy(`out-${visitor.id}`);
    try {
      const result = await api.post(`/visitors/${visitor.id}/checkout`);
      toast(result.message || 'Visitor checked out', 'success');
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const previewRisk = async (payload) => {
    setRiskLoading(true);
    try {
      const result = await api.post('/ai/risk-preview', {
        name: payload.name || walkForm.name,
        phone: payload.phone || walkForm.phone,
        category: payload.category || walkForm.category,
        flat_id: (payload.flat_id || walkForm.flat_id) ? Number(payload.flat_id || walkForm.flat_id) : undefined,
        visit_time: new Date().toISOString(),
      });
      setRisk(result.risk);
    } catch {
      /* risk preview is advisory */
    } finally {
      setRiskLoading(false);
    }
  };

  const openWalk = (category = 'guest') => {
    setWalkForm({ ...emptyWalk, category });
    setRisk(null);
    setWalkOpen(true);
  };

  const addWalkPhoto = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setPhotoBusy(true);
    try {
      const image = await resizeImage(file, 640, 0.7);
      const hash = await perceptualHash(image);
      setWalkForm((f) => ({ ...f, photo: image, image_hash: hash }));
      const result = await api.post('/ai/face-match', { image_hash: hash });
      if (result.matched) {
        setRisk((r) => ({ ...(r || {}), returningMatch: result }));
        toast(`Looks like returning visitor ${result.visitor.name} (${result.confidence}% match)`, 'info');
      }
    } catch {
      toast('Could not process that photo', 'error');
    } finally {
      setPhotoBusy(false);
      event.target.value = '';
    }
  };

  const createWalkIn = async () => {
    if (!walkForm.flat_id || !walkForm.name.trim()) {
      toast('Select the flat and enter the visitor name', 'error');
      return;
    }
    setCreating(true);
    try {
      const payload = { ...walkForm, flat_id: Number(walkForm.flat_id), name: walkForm.name.trim() };
      const result = await api.post('/visitors', payload);
      toast(`${result.visitor.name} requested. The resident has been notified.`, 'success');
      setWalkOpen(false);
      setWalkForm(emptyWalk);
      setRisk(null);
      setTab('arrivals');
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
      if (err.data?.risk) setRisk(err.data.risk);
    } finally {
      setCreating(false);
    }
  };

  const matchFace = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setFaceBusy(true);
    setFaceResult(null);
    try {
      const image = await resizeImage(file, 640, 0.7);
      setFacePreview(image);
      const hash = await perceptualHash(image);
      const result = await api.post('/ai/face-match', { image_hash: hash });
      setFaceResult(result);
    } catch (err) {
      toast(err.message || 'Face match failed', 'error');
    } finally {
      setFaceBusy(false);
      event.target.value = '';
    }
  };

  const tabs = [
    { id: 'verify', label: 'Verify pass', icon: QrCode },
    { id: 'arrivals', label: 'Gate arrivals', count: pending.length + expected.length, icon: Users },
    { id: 'inside', label: 'Inside now', count: inside.length, icon: DoorOpen },
    { id: 'history', label: 'Gate log', count: visitors.length, icon: Clock3 },
  ];

  if (loading) return <PageLoader rows={3} />;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Main gate · Security console"
        title="Gate Console"
        description="Verify passes, admit walk-ins with AI risk checks and keep a live record of everyone inside the society."
        actions={
          <>
            <Badge variant="success" dot>Gate online</Badge>
            <Button variant="secondary" icon={RefreshCw} onClick={() => setTick((t) => t + 1)}>Refresh</Button>
            <Button icon={UserPlus} onClick={() => openWalk('guest')}>Log walk-in</Button>
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
        <div className="relative overflow-hidden rounded-2xl bg-ink-950 p-5 text-white shadow-lift sm:p-6">
          <div className="pointer-events-none absolute -right-10 -top-12 h-44 w-44 rounded-full bg-brand-500/20 blur-2xl" />
          <div className="pointer-events-none absolute bottom-0 right-6 opacity-[0.07]"><ScanLine className="h-40 w-40" /></div>
          <div className="relative">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-500/15 text-brand-300 ring-1 ring-brand-400/20"><ShieldCheck className="h-4.5 w-4.5 h-[18px] w-[18px]" /></span>
                <div>
                  <p className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-brand-300">Shift active</p>
                  <p className="text-[13px] font-bold">{user?.name || 'Security Guard'}</p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-2xl font-extrabold tracking-tight">{timeFmt(clock.toISOString())}</p>
                <p className="text-[9.5px] text-slate-400">{dateFmt(clock.toISOString(), 'long')}</p>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-3 gap-2">
              {[
                { label: 'Inside now', value: inside.length, tone: 'text-sky-300' },
                { label: 'Awaiting approval', value: pending.length, tone: 'text-amber-300' },
                { label: 'Expected / pre-approved', value: expected.length, tone: 'text-brand-300' },
              ].map((item) => (
                <div key={item.label} className="rounded-xl bg-white/[0.06] px-3 py-2.5 ring-1 ring-white/[0.08]">
                  <p className={cn('text-xl font-extrabold tracking-tight', item.tone)}>{item.value}</p>
                  <p className="mt-0.5 text-[8.5px] font-bold uppercase tracking-wider text-slate-400">{item.label}</p>
                </div>
              ))}
            </div>

            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <button onClick={() => setScanOpen(true)} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-brand-500 py-2.5 text-[11.5px] font-extrabold text-white transition hover:bg-brand-400">
                <ScanLine className="h-4 w-4" /> Scan QR pass
              </button>
              <button onClick={() => openWalk('delivery')} className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] py-2.5 text-[11.5px] font-bold text-slate-200 transition hover:bg-white/[0.12]">
                <UserPlus className="h-4 w-4" /> Quick delivery entry
              </button>
            </div>
            <p className="mt-3 flex items-center gap-1.5 text-[9px] text-slate-500">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Camera, pass codes and AI risk checks are ready. Data updates live.
            </p>
          </div>
        </div>

        <Card className="card-pad">
          <SectionHeader title="Today at the gate" subtitle="Live from visitor analytics" action={<Badge variant="brand"><Sparkles className="h-3 w-3" /> AI monitored</Badge>} />
          <div className="grid grid-cols-2 gap-2">
            {[
              { label: 'Visitors today', value: counts.today || 0, icon: Users, tone: 'bg-sky-50 text-sky-700' },
              { label: 'Inside now', value: inside.length, icon: DoorOpen, tone: 'bg-brand-50 text-brand-700' },
              { label: 'Deliveries today', value: counts.deliveriesToday || 0, icon: ArrowRight, tone: 'bg-violet-50 text-violet-700' },
              { label: 'High risk · 7d', value: counts.highRisk || 0, icon: ShieldAlert, tone: counts.highRisk ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-500' },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-slate-100 p-3">
                <span className={cn('flex h-7 w-7 items-center justify-center rounded-lg', item.tone)}><item.icon className="h-3.5 w-3.5" /></span>
                <p className="mt-1.5 text-lg font-extrabold leading-none text-slate-900">{item.value}</p>
                <p className="mt-0.5 text-[8.5px] font-bold uppercase tracking-wider text-slate-400">{item.label}</p>
              </div>
            ))}
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5">
            <p className="text-[9.5px] text-slate-400">Avg. stay {counts.avgDuration || 0} min</p>
            <button onClick={() => setFaceOpen(true)} className="flex items-center gap-1 text-[9.5px] font-bold text-brand-700 hover:text-brand-900">
              <Camera className="h-3 w-3" /> Face match demo
            </button>
          </div>
        </Card>
      </div>

      <Tabs tabs={tabs} active={tab} onChange={setTab} />

      {tab === 'verify' ? (
        <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
          <Card className="card-pad">
            <SectionHeader title="Verify a visitor pass" subtitle="Scan the QR or type the pass code" />
            <button
              onClick={() => setScanOpen(true)}
              className="group flex w-full flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-brand-200 bg-brand-50/40 py-9 transition hover:border-brand-400 hover:bg-brand-50"
            >
              <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white text-brand-700 shadow-sm transition group-hover:scale-105">
                <QrCode className="h-8 w-8" />
              </span>
              <div className="text-center">
                <p className="text-[13px] font-extrabold text-slate-800">Open QR scanner</p>
                <p className="mt-0.5 text-[10px] text-slate-500">Uses the device camera · works offline</p>
              </div>
            </button>
            <div className="mt-4">
              <p className="label">Or enter the 6-digit pass code</p>
              <div className="flex gap-2">
                <input
                  className="input h-11 flex-1 font-mono text-sm font-extrabold uppercase tracking-[0.15em]"
                  placeholder="GV-123456"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  onKeyDown={(e) => { if (e.key === 'Enter') lookupPass(code); }}
                />
                <Button loading={verifying} onClick={() => lookupPass(code)} icon={Nfc}>Verify</Button>
              </div>
            </div>
            <div className="mt-4 rounded-xl bg-slate-50 p-3">
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Verification checklist</p>
              <div className="mt-1.5 space-y-1 text-[10px] text-slate-500">
                {['Pass is approved and still valid', 'Visitor matches the name on the pass', 'Number of people matches the booking', 'Vehicle number recorded if applicable'].map((line) => (
                  <p key={line} className="flex items-center gap-1.5"><CheckCircle2 className="h-3 w-3 text-brand-600" /> {line}</p>
                ))}
              </div>
            </div>
          </Card>

          <Card className="card-pad">
            {!verification ? (
              <div className="flex h-full flex-col items-center justify-center py-10 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400"><ScanLine className="h-7 w-7" /></div>
                <p className="mt-3 text-sm font-bold text-slate-700">Awaiting a pass</p>
                <p className="mt-1 max-w-xs text-[10.5px] leading-relaxed text-slate-400">Scan a QR code or type the visitor&apos;s pass code to see their approval, flat and risk assessment.</p>
              </div>
            ) : verification.error ? (
              <div className="flex h-full flex-col items-center justify-center py-10 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600"><XCircle className="h-7 w-7" /></div>
                <p className="mt-3 text-sm font-bold text-rose-800">Pass not found</p>
                <p className="mt-1 max-w-xs text-[10.5px] text-rose-600">{verification.error}</p>
                <Button size="sm" variant="secondary" className="mt-3" onClick={() => { setVerification(null); setCode(''); }}>Try another code</Button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className={cn('rounded-2xl border-2 p-4', verification.valid ? 'border-emerald-200 bg-emerald-50/60' : 'border-rose-200 bg-rose-50/60')}>
                  <div className="flex items-start gap-3">
                    <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', verification.valid ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700')}>
                      {verification.valid ? <CheckCircle2 className="h-5 w-5" /> : <XCircle className="h-5 w-5" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className={cn('text-sm font-extrabold', verification.valid ? 'text-emerald-900' : 'text-rose-900')}>
                        {verification.valid ? 'Pass verified — entry allowed' : 'Entry not allowed'}
                      </p>
                      <p className="mt-0.5 text-[10.5px] leading-relaxed text-slate-600">{verification.message}</p>
                    </div>
                  </div>
                </div>

                {verification.visitor ? (
                  <>
                    <div className="flex items-center gap-3 rounded-xl border border-slate-100 p-3">
                      <Avatar name={verification.visitor.name} src={verification.visitor.photo} size="md" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-extrabold text-slate-900">{verification.visitor.name}</p>
                        <p className="text-[10px] text-slate-500">{titleCase(verification.visitor.category)} · {verification.visitor.phone || 'No phone'}</p>
                        <p className="font-mono text-[9px] font-bold text-slate-400">{verification.visitor.pass_code}</p>
                      </div>
                      <RiskPill level={verification.visitor.risk_level} score={verification.visitor.risk_score} />
                    </div>
                    <div className="rounded-xl border border-slate-100 px-3">
                      <DetailRow label="Flat" value={verification.visitor.flat || '—'} />
                      <DetailRow label="Purpose" value={verification.visitor.purpose || '—'} />
                      <DetailRow label="Valid window" value={`${verification.visitor.scheduled_from ? timeFmt(verification.visitor.scheduled_from) : 'Now'} – ${verification.visitor.scheduled_to ? timeFmt(verification.visitor.scheduled_to) : '—'}`} />
                      <DetailRow label="Approval" value={<Badge variant={verification.visitor.approval_status === 'pending' ? 'warning' : 'success'}>{titleCase(verification.visitor.approval_status)}</Badge>} />
                    </div>
                    {verification.visitor.risk_reasons?.length ? (
                      <div className="rounded-xl bg-amber-50/60 p-3">
                        <p className="text-[9px] font-bold uppercase tracking-wider text-amber-800">AI risk signals</p>
                        {verification.visitor.risk_reasons.slice(0, 3).map((r, i) => (
                          <p key={i} className="mt-0.5 text-[9.5px] text-amber-700">• {r.label}</p>
                        ))}
                      </div>
                    ) : null}
                    {verification.valid ? (
                      verification.alreadyInside ? (
                        <div className="rounded-xl bg-sky-50 p-3 text-center text-[10.5px] font-semibold text-sky-800">Visitor is already inside the society.</div>
                      ) : (
                        <Button className="w-full" icon={LogIn} loading={busy === `in-${verification.visitor.id}`} onClick={() => checkin(verification.visitor)}>Check in visitor</Button>
                      )
                    ) : verification.visitor.approval_status === 'pending' ? (
                      <Button className="w-full" variant="secondary" icon={Users} onClick={() => setResidentTarget(verification.visitor)}>Call / notify resident</Button>
                    ) : null}
                  </>
                ) : null}
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {tab === 'arrivals' ? (
        <div className="grid gap-4 xl:grid-cols-2">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="section-title">Approved & expected</h2>
                <p className="text-[10px] text-slate-500">Ready to check in when the visitor arrives</p>
              </div>
              <Badge variant="success">{expected.length}</Badge>
            </div>
            {expected.length === 0 ? (
              <EmptyState icon={UserCheck} title="No approved visitors waiting" message="When a resident approves a pass it will appear here." />
            ) : (
              <div className="divide-y divide-slate-100">
                {expected.map((visitor) => (
                  <div key={visitor.id} className="flex items-center gap-3 px-5 py-3.5">
                    <Avatar name={visitor.name} src={visitor.photo} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-[11.5px] font-bold text-slate-800">{visitor.name}</p>
                        <RiskPill level={visitor.risk_level} score={visitor.risk_score} />
                      </div>
                      <p className="text-[9.5px] text-slate-500">{titleCase(visitor.category)} · {visitor.flat} · {visitor.purpose}</p>
                      <p className="font-mono text-[9px] text-slate-400">{visitor.pass_code} · valid till {visitor.scheduled_to ? timeFmt(visitor.scheduled_to) : '—'}</p>
                    </div>
                    <Button size="sm" icon={LogIn} loading={busy === `in-${visitor.id}`} onClick={() => checkin(visitor)}>Check in</Button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="section-title">Awaiting resident approval</h2>
                <p className="text-[10px] text-slate-500">Walk-ins and pending requests — entry is blocked until approved</p>
              </div>
              <Badge variant={pending.length ? 'warning' : 'success'}>{pending.length}</Badge>
            </div>
            {pending.length === 0 ? (
              <EmptyState icon={Clock3} title="No pending approvals" message="Every arrival has been handled. Nice work." />
            ) : (
              <div className="divide-y divide-slate-100">
                {pending.map((visitor) => (
                  <div key={visitor.id} className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center">
                    <Avatar name={visitor.name} src={visitor.photo} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-[11.5px] font-bold text-slate-800">{visitor.name}</p>
                        <RiskPill level={visitor.risk_level} score={visitor.risk_score} />
                      </div>
                      <p className="text-[9.5px] text-slate-500">{titleCase(visitor.category)} · {visitor.flat} · {visitor.purpose}</p>
                      <p className="text-[9px] text-slate-400">Waiting {timeAgo(visitor.created_at)} · {visitor.phone || 'No phone'}</p>
                    </div>
                    <div className="flex gap-1.5">
                      <Button size="sm" variant="secondary" onClick={() => setResidentTarget(visitor)}>Notify resident</Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <InfoBanner tone="danger" className="xl:col-span-2" icon={ShieldAlert} title="Never admit a visitor without approval">
            If a resident cannot be reached, ask the visitor to call them. Only the resident, tenant, admin or committee can approve entry. For an emergency, contact the supervisor.
          </InfoBanner>
        </div>
      ) : null}

      {tab === 'inside' ? (
        <Card className="overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="section-title">Visitors inside the society</h2>
              <p className="text-[10px] text-slate-500">Check out every visitor when they leave</p>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, flat, pass..." className="input h-9 w-full pl-9 text-[11px] sm:w-60" />
              </div>
              <Badge variant="info">{inside.length} inside</Badge>
            </div>
          </div>
          {filteredInside.length === 0 ? (
            <EmptyState icon={DoorOpen} title="Nobody is inside right now" message="Checked-in visitors will appear here with their entry time." />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Visitor</th><th>Flat</th><th>Purpose</th><th>Entry time</th><th>Risk</th><th className="text-right">Action</th></tr></thead>
                <tbody>
                  {filteredInside.map((visitor) => (
                    <tr key={visitor.id}>
                      <td>
                        <div className="flex items-center gap-2.5">
                          <Avatar name={visitor.name} src={visitor.photo} size="xs" />
                          <div>
                            <p className="text-[11px] font-bold text-slate-800">{visitor.name}</p>
                            <p className="font-mono text-[8.5px] text-slate-400">{visitor.pass_code}</p>
                          </div>
                        </div>
                      </td>
                      <td className="font-semibold text-slate-700">{visitor.flat || '—'}</td>
                      <td className="text-[10px]">{titleCase(visitor.category)} · {visitor.purpose}</td>
                      <td className="whitespace-nowrap text-[10px]">{dateTimeFmt(visitor.entry_time)}</td>
                      <td><RiskPill level={visitor.risk_level} score={visitor.risk_score} /></td>
                      <td className="text-right">
                        <Button size="sm" variant="secondary" icon={LogOut} loading={busy === `out-${visitor.id}`} onClick={() => checkout(visitor)}>Check out</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      {tab === 'history' ? (
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="section-title">Gate activity log</h2>
              <p className="text-[10px] text-slate-500">Most recent 250 visitor movements</p>
            </div>
            <Badge variant="brand">{recent.length} recent</Badge>
          </div>
          <div className="divide-y divide-slate-100">
            {recent.map((visitor) => (
              <div key={visitor.id} className="flex items-center gap-3 px-5 py-3">
                <span className={cn(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                  visitor.status === 'inside' ? 'bg-sky-50 text-sky-600' : visitor.status === 'denied' || visitor.status === 'rejected' ? 'bg-rose-50 text-rose-600' : 'bg-slate-100 text-slate-500'
                )}>
                  {visitor.status === 'inside' ? <DoorOpen className="h-4 w-4" /> : visitor.status === 'denied' ? <XCircle className="h-4 w-4" /> : <LogOut className="h-4 w-4" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="truncate text-[11px] font-bold text-slate-800">{visitor.name}</p>
                    <Badge variant={visitor.status === 'inside' ? 'info' : visitor.status === 'expected' ? 'warning' : visitor.status === 'denied' ? 'danger' : 'neutral'} dot>{titleCase(visitor.status)}</Badge>
                  </div>
                  <p className="text-[9px] text-slate-400">{visitor.flat} · {titleCase(visitor.category)} · {visitor.entry_time ? `in ${timeFmt(visitor.entry_time)}` : 'not entered'}{visitor.exit_time ? ` · out ${timeFmt(visitor.exit_time)}` : ''}</p>
                </div>
                <RiskPill level={visitor.risk_level} score={visitor.risk_score} />
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <ScannerModal open={scanOpen} onClose={() => setScanOpen(false)} onResult={lookupPass} />

      {/* Walk-in modal */}
      <Modal
        open={walkOpen}
        onClose={() => setWalkOpen(false)}
        title="Log a walk-in visitor"
        description="The resident receives an instant approval request. Entry is blocked until they approve."
        icon={UserPlus}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setWalkOpen(false)}>Cancel</Button>
            <Button loading={creating} onClick={createWalkIn} icon={UserPlus}>Request resident approval</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Visiting flat" required>
              <select className="select" value={walkForm.flat_id} onChange={(e) => { setWalkForm((f) => ({ ...f, flat_id: e.target.value })); previewRisk({ flat_id: e.target.value }); }}>
                <option value="">Select flat</option>
                {directory.map((entry) => <option key={entry.flat_id} value={entry.flat_id}>{entry.flat} · {entry.name || 'Resident'}</option>)}
              </select>
            </Field>
            <Select label="Visitor type" value={walkForm.category} onChange={(e) => { setWalkForm((f) => ({ ...f, category: e.target.value })); previewRisk({ category: e.target.value }); }}>
              {visitorCategories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </Select>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Visitor name" required placeholder="Full name" value={walkForm.name} onChange={(e) => setWalkForm((f) => ({ ...f, name: e.target.value }))} onBlur={() => previewRisk({})} />
            <Input label="Phone" placeholder="10-digit mobile number" value={walkForm.phone} onChange={(e) => setWalkForm((f) => ({ ...f, phone: e.target.value.replace(/[^\d+]/g, '') }))} onBlur={() => previewRisk({})} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Purpose of visit" placeholder="e.g. Food delivery" value={walkForm.purpose} onChange={(e) => setWalkForm((f) => ({ ...f, purpose: e.target.value }))} />
            <Input label="Vehicle number (optional)" placeholder="e.g. KA-01-AB-1234" value={walkForm.vehicle_number} onChange={(e) => setWalkForm((f) => ({ ...f, vehicle_number: e.target.value.toUpperCase() }))} />
          </div>
          <Input label="Company / vendor (optional)" placeholder="e.g. Swiggy, Amazon, Urban Company" value={walkForm.company} onChange={(e) => setWalkForm((f) => ({ ...f, company: e.target.value }))} />
          <Textarea label="Gate notes (optional)" rows={2} placeholder="Anything the resident or next shift should know..." value={walkForm.notes} onChange={(e) => setWalkForm((f) => ({ ...f, notes: e.target.value }))} />

          <div>
            <p className="label">Visitor photo (optional)</p>
            {walkForm.photo ? (
              <div className="flex items-center gap-3">
                <div className="relative overflow-hidden rounded-xl border border-slate-200">
                  <img src={walkForm.photo} alt="Visitor" className="h-24 w-20 object-cover" />
                  <button type="button" onClick={() => setWalkForm((f) => ({ ...f, photo: '', image_hash: '' }))} className="absolute right-1 top-1 rounded-full bg-white/90 p-0.5 text-slate-600 shadow"><X className="h-3 w-3" /></button>
                </div>
                <div>
                  <p className="text-[10.5px] font-bold text-emerald-700">Photo fingerprint generated</p>
                  <p className="font-mono text-[8.5px] text-slate-400">{walkForm.image_hash}</p>
                </div>
              </div>
            ) : (
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/50 px-4 py-3 text-[10.5px] font-semibold text-slate-500 hover:border-brand-300 hover:bg-brand-50/30">
                {photoBusy ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
                {photoBusy ? 'Checking returning visitor...' : 'Capture visitor photo for AI face match'}
                <input type="file" accept="image/*" capture="environment" className="hidden" onChange={addWalkPhoto} disabled={photoBusy} />
              </label>
            )}
          </div>

          {riskLoading ? (
            <div className="flex items-center gap-2 rounded-xl bg-brand-50 p-3 text-[10.5px] font-semibold text-brand-800"><Sparkles className="h-4 w-4 animate-pulse" /> Niva is assessing this visitor…</div>
          ) : risk ? (
            <div className={cn('rounded-xl border p-3.5', risk.level === 'high' ? 'border-rose-200 bg-rose-50/60' : risk.level === 'medium' ? 'border-amber-200 bg-amber-50/60' : 'border-emerald-200 bg-emerald-50/60')}>
              <div className="flex items-center justify-between">
                <p className="flex items-center gap-1.5 text-[11px] font-extrabold text-slate-800"><Sparkles className="h-3.5 w-3.5" /> AI visitor risk assessment</p>
                <RiskPill level={risk.level} score={risk.score} />
              </div>
              <p className="mt-1.5 text-[10px] leading-relaxed text-slate-600">{risk.recommendation}</p>
              {risk.returningMatch?.matched ? (
                <div className="mt-2 flex items-center gap-2 rounded-lg bg-white/70 px-2.5 py-2">
                  <Avatar name={risk.returningMatch.visitor.name} src={risk.returningMatch.visitor.photo} size="xs" />
                  <p className="text-[9.5px] text-slate-600">Returning visitor <span className="font-bold">{risk.returningMatch.visitor.name}</span> · {risk.returningMatch.confidence}% match · {risk.returningMatch.visitor.visits} visits</p>
                </div>
              ) : null}
              {risk.reasons?.length ? (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {risk.reasons.map((r, i) => <span key={i} className="rounded-md bg-white/70 px-1.5 py-0.5 text-[8.5px] font-medium text-slate-600">{r.label}</span>)}
                </div>
              ) : null}
            </div>
          ) : (
            <InfoBanner tone="info" icon={Sparkles} title="AI risk preview">
              Enter the name and phone — Niva checks visit history, frequency, blacklist and unusual timing before the request is sent.
            </InfoBanner>
          )}
        </div>
      </Modal>

      {/* Face match demo */}
      <Modal
        open={faceOpen}
        onClose={() => { setFaceOpen(false); setFaceResult(null); setFacePreview(''); }}
        title="AI face match"
        description="Match a visitor photo against returning-visitor fingerprints already on file."
        icon={Camera}
        size="md"
        footer={<Button variant="secondary" onClick={() => { setFaceOpen(false); setFaceResult(null); setFacePreview(''); }}>Close</Button>}
      >
        <div className="space-y-4">
          {facePreview ? (
            <div className="flex items-center gap-3">
              <img src={facePreview} alt="Captured visitor" className="h-24 w-24 rounded-xl border border-slate-200 object-cover" />
              <div>
                <p className="text-[11px] font-bold text-slate-800">Fingerprint captured</p>
                <p className="text-[9.5px] text-slate-500">Compared against every visitor with a stored photo.</p>
                <label className="mt-1 inline-flex cursor-pointer items-center gap-1 text-[9.5px] font-bold text-brand-700 hover:underline">
                  Try another photo
                  <input type="file" accept="image/*" className="hidden" onChange={matchFace} disabled={faceBusy} />
                </label>
              </div>
            </div>
          ) : (
            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 py-8 transition hover:border-brand-300 hover:bg-brand-50/40">
              {faceBusy ? <RefreshCw className="h-6 w-6 animate-spin text-brand-600" /> : <Camera className="h-6 w-6 text-slate-400" />}
              <p className="text-[11.5px] font-bold text-slate-700">{faceBusy ? 'Matching…' : 'Capture or upload a visitor photo'}</p>
              <p className="text-[9.5px] text-slate-400">The image never leaves this device — only a 64-bit fingerprint is sent.</p>
              <input type="file" accept="image/*" capture="environment" className="hidden" onChange={matchFace} disabled={faceBusy} />
            </label>
          )}

          {faceResult ? (
            faceResult.matched ? (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
                <div className="flex items-center gap-3">
                  <Avatar name={faceResult.visitor.name} src={faceResult.visitor.photo} size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Match found · {faceResult.confidence}% confidence</p>
                    <p className="text-[14px] font-extrabold text-slate-900">{faceResult.visitor.name}</p>
                    <p className="text-[10px] text-slate-500">{faceResult.visitor.flat || '—'} · {faceResult.visitor.visits} previous visits · {faceResult.visitor.phone || 'No phone'}</p>
                  </div>
                </div>
                <div className="mt-2 flex items-center justify-between border-t border-emerald-200 pt-2 text-[9px] text-emerald-700">
                  <span>{faceResult.visitor.approvedCount} approved · {faceResult.visitor.rejectedCount} rejected</span>
                  <span>{faceResult.method}</span>
                </div>
              </div>
            ) : (
              <InfoBanner tone="info" title="No confident match">
                {faceResult.error || `Best similarity was ${faceResult.confidence || 0}%. This looks like a new visitor — continue with normal verification.`}
              </InfoBanner>
            )
          ) : null}

          <div className="rounded-xl bg-slate-50 p-3">
            <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Privacy note</p>
            <p className="mt-1 text-[9.5px] leading-relaxed text-slate-500">
              This demo uses a privacy-safe perceptual hash of the image, not a biometric template. The photo itself is stored only if the guard chooses to attach it to a visitor entry.
            </p>
          </div>
        </div>
      </Modal>

      {/* Notify resident */}
      <Modal
        open={Boolean(residentTarget)}
        onClose={() => setResidentTarget(null)}
        title="Visitor is awaiting approval"
        description={residentTarget ? `${residentTarget.name} · ${residentTarget.flat}` : undefined}
        icon={Users}
        size="sm"
        footer={<Button variant="secondary" onClick={() => setResidentTarget(null)}>Close</Button>}
      >
        {residentTarget ? (
          <div className="space-y-3">
            <p className="text-sm leading-relaxed text-slate-600">
              {residentTarget.name} arrived at the gate for flat <span className="font-bold">{residentTarget.flat}</span> and is waiting for the resident to approve entry.
            </p>
            <div className="rounded-xl bg-amber-50 p-3 text-[10.5px] leading-relaxed text-amber-800">
              The resident has already received an in-app notification and a push alert. Ask the visitor to call the resident if they are not responding. You can also use the intercom directory in the Emergency console.
            </div>
            <div className="rounded-xl border border-slate-100 px-3">
              <DetailRow label="Purpose" value={residentTarget.purpose || '—'} />
              <DetailRow label="Requested" value={timeAgo(residentTarget.created_at)} />
              <DetailRow label="Pass code" value={<span className="font-mono">{residentTarget.pass_code}</span>} />
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
