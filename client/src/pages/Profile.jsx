import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BadgeCheck, Bell, Building2, CalendarDays, Camera, CheckCircle2, Eye, EyeOff,
  Home, KeyRound, Lock, LogOut, Mail, MapPin, Phone, RefreshCw, Save, ShieldCheck,
  UserRound,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { cn, dateFmt, dateTimeFmt, titleCase, isStrongPassword, passwordPolicy } from '../lib/utils';
import {
  Avatar, Badge, Button, Card, DetailRow, Field, InfoBanner, Input, PageHeader,
  PageLoader, SectionHeader, Select, StatCard, Tabs,
} from '../components/ui';

const roleMeta = {
  superadmin: { label: 'Super Admin', variant: 'danger', note: 'Platform owner — manages every society workspace.' },
  admin: { label: 'Society Admin', variant: 'brand', note: 'Manages residents, billing, security and society operations.' },
  committee: { label: 'Committee Member', variant: 'violet', note: 'Elected representative with governance and oversight access.' },
  resident: { label: 'Resident Owner', variant: 'success', note: 'Verified flat owner with full resident services.' },
  tenant: { label: 'Tenant', variant: 'info', note: 'Verified tenant with resident services for your rented flat.' },
  guard: { label: 'Security Guard', variant: 'warning', note: 'Gate and patrol operations for the society.' },
};

const genders = [
  { id: '', label: 'Prefer not to say' },
  { id: 'male', label: 'Male' },
  { id: 'female', label: 'Female' },
  { id: 'other', label: 'Other' },
];

export default function Profile() {
  const { user, toast, updateUser, refreshUser, logout } = useApp();
  const navigate = useNavigate();
  const [profile, setProfile] = useState(user);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('profile');
  const [tick, setTick] = useState(0);

  const [form, setForm] = useState({ name: '', phone: '', occupation: '', emergency_contact: '', gender: '', avatar: '' });
  const [saving, setSaving] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const fileRef = useRef(null);

  const [passwords, setPasswords] = useState({ current_password: '', new_password: '', confirm: '' });
  const [showPasswords, setShowPasswords] = useState(false);
  const [changing, setChanging] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api.get('/auth/me');
      setProfile(data.user);
      setForm({
        name: data.user.name || '',
        phone: data.user.phone || '',
        occupation: data.user.occupation || '',
        emergency_contact: data.user.emergency_contact || '',
        gender: data.user.gender || '',
        avatar: data.user.avatar || '',
      });
    } catch (err) {
      toast(err.message, 'error');
      setProfile(user);
      setForm({
        name: user?.name || '', phone: user?.phone || '', occupation: user?.occupation || '',
        emergency_contact: user?.emergency_contact || '', gender: user?.gender || '', avatar: user?.avatar || '',
      });
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);

  useEffect(() => {
    load();
  }, [load]);

  const saveProfile = async () => {
    if (!form.name.trim()) {
      toast('Your name cannot be empty', 'error');
      return;
    }
    setSaving(true);
    try {
      const result = await api.patch('/auth/profile', {
        name: form.name.trim(),
        phone: form.phone.trim(),
        occupation: form.occupation.trim(),
        emergency_contact: form.emergency_contact.trim(),
        gender: form.gender,
        avatar: form.avatar,
      });
      setProfile((prev) => ({ ...prev, ...result.user }));
      updateUser(result.user);
      toast(result.message || 'Profile updated', 'success');
      await refreshUser();
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const addPhoto = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setImageBusy(true);
    try {
      const { resizeImage } = await import('../lib/utils');
      const image = await resizeImage(file, 260, 0.72);
      setForm((f) => ({ ...f, avatar: image }));
    } catch {
      toast('Could not process that image', 'error');
    } finally {
      setImageBusy(false);
      event.target.value = '';
    }
  };

  const changePassword = async () => {
    if (!passwords.current_password || !passwords.new_password) {
      toast('Enter your current and new password', 'error');
      return;
    }
    if (!isStrongPassword(passwords.new_password)) {
      toast(passwordPolicy, 'error');
      return;
    }
    if (passwords.new_password !== passwords.confirm) {
      toast('The new passwords do not match', 'error');
      return;
    }
    if (passwords.new_password === passwords.current_password) {
      toast('Choose a different password from your current one', 'error');
      return;
    }
    setChanging(true);
    try {
      const result = await api.post('/auth/change-password', {
        current_password: passwords.current_password,
        new_password: passwords.new_password,
      });
      toast(result.message || 'Password changed successfully', 'success');
      setPasswords({ current_password: '', new_password: '', confirm: '' });
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setChanging(false);
    }
  };

  const signOut = () => {
    logout();
    navigate('/login', { replace: true });
  };

  if (loading) return <PageLoader rows={2} />;

  const meta = roleMeta[profile?.role] || roleMeta.resident;
  const flatLabel = profile?.flat
    ? `${profile.flat.block}-${profile.flat.flat_number}`
    : profile?.block
      ? `${profile.block}-${profile.flat_number}`
      : 'No flat assigned';
  const societyLabel = profile?.society_name || (profile?.role === 'superadmin' ? 'Smart Society Platform' : profile?.society_city || 'Society workspace');

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Your account"
        title="My Profile"
        description="Keep your contact details current so visitors, bills and emergency alerts always reach the right person."
        actions={
          <>
            <Button variant="secondary" icon={RefreshCw} onClick={() => setTick((t) => t + 1)}>Refresh</Button>
            <Button variant="secondary" icon={LogOut} onClick={signOut}>Sign out</Button>
          </>
        }
      />

      <Card className="overflow-hidden">
        <div className="relative overflow-hidden bg-gradient-to-br from-ink-900 via-ink-900 to-brand-900 px-5 py-6 text-white sm:px-6">
          <div className="pointer-events-none absolute -right-10 -top-16 h-52 w-52 rounded-full bg-brand-500/20 blur-3xl" />
          <div className="pointer-events-none absolute bottom-0 right-8 opacity-[0.06]"><Home className="h-44 w-44" /></div>
          <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <div className="relative">
                <Avatar name={form.name || profile?.name} src={form.avatar || profile?.avatar} size="xl" className="ring-4 ring-white/10" />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full bg-brand-500 text-white shadow-lg transition hover:bg-brand-400"
                  title="Change profile photo"
                >
                  <Camera className="h-3.5 w-3.5" />
                </button>
                <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={addPhoto} disabled={imageBusy} />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-extrabold tracking-tight sm:text-2xl">{profile?.name}</h2>
                  <Badge className="border-white/20 bg-white/10 text-white"><BadgeCheck className="h-3 w-3" /> {meta.label}</Badge>
                </div>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-slate-400">
                  <span className="flex items-center gap-1"><Building2 className="h-3 w-3" /> {societyLabel}</span>
                  <span className="flex items-center gap-1"><Home className="h-3 w-3" /> {flatLabel}</span>
                  <span className="flex items-center gap-1"><CalendarDays className="h-3 w-3" /> Joined {dateFmt(profile?.created_at, 'short')}</span>
                </p>
                <p className="mt-1 text-[9.5px] text-slate-500">{meta.note}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <div className="rounded-xl bg-white/[0.06] px-3.5 py-2.5 ring-1 ring-white/[0.08]">
                <p className="text-[8px] font-bold uppercase tracking-wider text-slate-400">Account ID</p>
                <p className="font-mono text-[13px] font-extrabold">SS-{String(profile?.id || 0).padStart(4, '0')}</p>
              </div>
              <div className="rounded-xl bg-white/[0.06] px-3.5 py-2.5 ring-1 ring-white/[0.08]">
                <p className="text-[8px] font-bold uppercase tracking-wider text-slate-400">Status</p>
                <p className="flex items-center gap-1 text-[13px] font-extrabold text-emerald-300"><CheckCircle2 className="h-3.5 w-3.5" /> Active</p>
              </div>
            </div>
          </div>
        </div>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Role" value={meta.label} icon={ShieldCheck} accent="brand" sub={profile?.society_code ? `Society code ${profile.society_code}` : 'Platform access'} />
        <StatCard label="Flat" value={flatLabel === 'No flat assigned' ? '—' : flatLabel} icon={Home} accent="sky" sub={profile?.flat?.type || profile?.occupation || 'Contact details verified'} />
        <StatCard label="Emergency contact" value={profile?.emergency_contact || '—'} icon={Phone} accent={profile?.emergency_contact ? 'violet' : 'slate'} sub="Used by the security desk during SOS" />
        <StatCard label="Last sign-in" value={profile?.last_login ? dateFmt(profile.last_login, 'short') : 'This session'} icon={CalendarDays} accent="amber" sub="Shown for account safety" />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_330px]">
        <div className="space-y-4">
          <Tabs
            tabs={[
              { id: 'profile', label: 'Profile details', icon: UserRound },
              { id: 'security', label: 'Password & security', icon: Lock },
            ]}
            active={tab}
            onChange={setTab}
            className="w-fit"
          />

          {tab === 'profile' ? (
            <Card className="card-pad">
              <SectionHeader
                title="Personal information"
                subtitle="Visible to the society office and people you interact with"
                action={<Badge variant={meta.variant}>{meta.label}</Badge>}
              />
              <div className="space-y-4">
                <div className="flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/60 p-3">
                  <Avatar name={form.name || profile?.name} src={form.avatar || profile?.avatar} size="lg" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11.5px] font-bold text-slate-800">Profile photo</p>
                    <p className="text-[9.5px] leading-relaxed text-slate-500">A clear photo helps guards verify you and makes the community feel human.</p>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <Button size="sm" variant="secondary" icon={Camera} loading={imageBusy} onClick={() => fileRef.current?.click()}>Change</Button>
                    {form.avatar ? (
                      <Button size="sm" variant="ghost" onClick={() => setForm((f) => ({ ...f, avatar: '' }))}>Remove</Button>
                    ) : null}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Input label="Full name" required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
                  <Field label="Email address" hint="Email changes are managed by the society office.">
                    <div className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-[12px] font-semibold text-slate-500">
                      <Mail className="h-3.5 w-3.5 text-slate-400" /> {profile?.email}
                    </div>
                  </Field>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Input label="Phone number" placeholder="10-digit mobile number" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value.replace(/[^\d+]/g, '') }))} />
                  <Select label="Gender" value={form.gender} onChange={(e) => setForm((f) => ({ ...f, gender: e.target.value }))}>
                    {genders.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
                  </Select>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Input label="Occupation" placeholder="e.g. Software engineer" value={form.occupation} onChange={(e) => setForm((f) => ({ ...f, occupation: e.target.value }))} />
                  <Input label="Emergency contact" placeholder="Name or phone of a family member" value={form.emergency_contact} onChange={(e) => setForm((f) => ({ ...f, emergency_contact: e.target.value }))} />
                </div>

                <div className="flex flex-col gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-[9px] leading-relaxed text-slate-400">Your name and flat are shown to guards and neighbours during visitor approvals.</p>
                  <Button icon={Save} loading={saving} onClick={saveProfile}>Save changes</Button>
                </div>
              </div>
            </Card>
          ) : (
            <>
              <Card className="card-pad">
                <SectionHeader title="Change password" subtitle="Use at least 8 characters with mixed case, a number and a symbol" action={<Badge variant="brand"><KeyRound className="h-3 w-3" /> Secure</Badge>} />
                <div className="space-y-4">
                  <Input
                    label="Current password"
                    type={showPasswords ? 'text' : 'password'}
                    placeholder="Enter your current password"
                    value={passwords.current_password}
                    onChange={(e) => setPasswords((p) => ({ ...p, current_password: e.target.value }))}
                  />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input
                      label="New password"
                      type={showPasswords ? 'text' : 'password'}
                      placeholder="Min. 8 chars, mixed case, number, symbol"
                      value={passwords.new_password}
                      onChange={(e) => setPasswords((p) => ({ ...p, new_password: e.target.value }))}
                    />
                    <Input
                      label="Confirm new password"
                      type={showPasswords ? 'text' : 'password'}
                      placeholder="Repeat the new password"
                      value={passwords.confirm}
                      onChange={(e) => setPasswords((p) => ({ ...p, confirm: e.target.value }))}
                    />
                  </div>
                  <label className="flex w-fit cursor-pointer items-center gap-2 text-[10.5px] font-semibold text-slate-600">
                    <input type="checkbox" checked={showPasswords} onChange={(e) => setShowPasswords(e.target.checked)} className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
                    {showPasswords ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    Show passwords
                  </label>
                  <div className="flex flex-col gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-[9px] text-slate-400">Changing your password signs out other sessions on next refresh.</p>
                    <Button icon={KeyRound} loading={changing} onClick={changePassword}>Update password</Button>
                  </div>
                </div>
              </Card>

              <Card className="card-pad">
                <SectionHeader title="Session & security" subtitle="Device and account protection" />
                <div className="rounded-xl border border-slate-100 px-3">
                  <DetailRow label="Signed in as" value={profile?.email} />
                  <DetailRow label="Role" value={meta.label} />
                  <DetailRow label="Account status" value={<Badge variant="success" dot>Active</Badge>} />
                  <DetailRow label="Last sign-in" value={profile?.last_login ? dateTimeFmt(profile.last_login) : 'This session'} />
                  <DetailRow label="Society" value={societyLabel} />
                </div>
                <InfoBanner tone="info" title="Login protection">
                  Accounts are protected with bcrypt password hashing and short-lived JWT sessions. The society office can deactivate your account if you move out.
                </InfoBanner>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-[11px] font-bold text-slate-700">Sign out of this device</p>
                    <p className="text-[9px] text-slate-400">You can always sign back in with your email and password.</p>
                  </div>
                  <Button variant="secondary" icon={LogOut} onClick={signOut}>Sign out</Button>
                </div>
              </Card>
            </>
          )}
        </div>

        <div className="space-y-4">
          <Card className="card-pad">
            <SectionHeader title="Account details" subtitle="Managed by the society office" />
            <div className="rounded-xl border border-slate-100 px-3">
              <DetailRow label="Email" value={<span className="flex items-center justify-end gap-1"><Mail className="h-3 w-3 text-slate-400" /> {profile?.email}</span>} />
              <DetailRow label="Phone" value={profile?.phone || '—'} />
              <DetailRow label="Flat" value={flatLabel} />
              <DetailRow label="Society" value={profile?.society_name || 'Platform'} />
              <DetailRow label="Joined" value={dateFmt(profile?.created_at)} />
            </div>
            <div className="mt-3 flex items-start gap-2 rounded-xl bg-brand-50/60 p-3">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-700" />
              <p className="text-[9.5px] leading-relaxed text-brand-900">
                {profile?.society_city ? `${profile.society_name}, ${profile.society_city}` : 'Your society details are managed by the administrator.'}
              </p>
            </div>
          </Card>

          <Card className="card-pad">
            <SectionHeader title="Verification" subtitle="Trusted community access" />
            <div className="space-y-2.5">
              {[
                { label: 'Account active', done: Boolean(profile?.is_active !== 0), icon: CheckCircle2 },
                { label: 'Society member', done: Boolean(profile?.society_id), icon: Building2 },
                { label: 'Flat verified', done: flatLabel !== 'No flat assigned' || profile?.role === 'superadmin' || profile?.role === 'guard', icon: Home },
                { label: 'Role assigned', done: Boolean(profile?.role), icon: ShieldCheck },
              ].map((item) => (
                <div key={item.label} className="flex items-center gap-2">
                  <span className={cn('flex h-6 w-6 items-center justify-center rounded-lg', item.done ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-400')}>
                    <item.icon className="h-3 w-3" />
                  </span>
                  <p className={cn('text-[10px] font-semibold', item.done ? 'text-slate-700' : 'text-slate-400')}>{item.label}</p>
                  {item.done ? <CheckCircle2 className="ml-auto h-3 w-3 text-emerald-500" /> : null}
                </div>
              ))}
            </div>
          </Card>

          <Card className="card-pad">
            <SectionHeader title="Notifications" subtitle="Choose what reaches you" />
            <p className="text-[10px] leading-relaxed text-slate-500">Manage visitor alerts, bill reminders and security notifications from a single place.</p>
            <Button className="mt-3 w-full" size="sm" variant="secondary" icon={Bell} onClick={() => navigate('/app/notifications')}>Open notification settings</Button>
          </Card>

          <div className="rounded-2xl border border-brand-100 bg-gradient-to-br from-brand-50/80 to-white p-3.5">
            <p className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-wider text-brand-700"><ShieldCheck className="h-3 w-3" /> Privacy first</p>
            <p className="mt-1 text-[9.5px] leading-relaxed text-slate-500">
              Your contact details are only visible to the society office, guards during a visit and the committee where required. You can update them here at any time.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
