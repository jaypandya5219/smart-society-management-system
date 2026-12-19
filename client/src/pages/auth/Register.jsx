import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle, ArrowRight, Building2, CheckCircle2, Home, LockKeyhole, Mail, Phone,
  Sparkles, UserRound,
} from 'lucide-react';
import AuthShell from '../../components/AuthShell';
import { Button, Input, Select } from '../../components/ui';
import { useApp } from '../../context/AppContext';
import api from '../../lib/api';
import { cn, isStrongPassword, passwordPolicy } from '../../lib/utils';

export default function Register() {
  const { register } = useApp();
  const navigate = useNavigate();
  const [societies, setSocieties] = useState([]);
  const [flats, setFlats] = useState([]);
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    confirm: '',
    society_id: '',
    flat_id: '',
    occupation: '',
    terms: false,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const selectedSociety = useMemo(
    () => societies.find((s) => String(s.id) === String(form.society_id)),
    [societies, form.society_id]
  );

  const update = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  useEffect(() => {
    (async () => {
      try {
        const data = await api.get('/auth/register-options');
        setSocieties(data.societies || []);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoadingOptions(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (!form.society_id) {
      setFlats([]);
      return;
    }
    (async () => {
      try {
        const data = await api.get(`/auth/register-options?society_id=${form.society_id}`);
        setFlats(data.flats || []);
        setForm((prev) => ({ ...prev, flat_id: '' }));
      } catch (err) {
        setError(err.message);
      }
    })();
  }, [form.society_id]);

  const strength = useMemo(() => {
    const p = form.password;
    let score = 0;
    if (p.length >= 8) score++;
    if (p.length >= 12) score++;
    if (/[A-Z]/.test(p)) score++;
    if (/[0-9]/.test(p)) score++;
    if (/[^A-Za-z0-9]/.test(p)) score++;
    return score;
  }, [form.password]);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!isStrongPassword(form.password)) {
      setError(passwordPolicy);
      return;
    }
    if (form.password !== form.confirm) {
      setError('Passwords do not match.');
      return;
    }
    if (!form.terms) {
      setError('Please accept the community terms to continue.');
      return;
    }
    setLoading(true);
    try {
      await register({
        name: form.name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        password: form.password,
        society_code: selectedSociety?.code,
        flat_id: Number(form.flat_id),
        occupation: form.occupation.trim(),
      });
      navigate('/app/dashboard', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell wide>
      <div className="mb-6">
        <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-brand-200/70 bg-brand-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-brand-800">
          <Sparkles className="h-3 w-3" /> Resident onboarding
        </div>
        <h2 className="text-[28px] font-extrabold tracking-tight text-slate-900">Create your community account</h2>
        <p className="mt-1.5 text-[13px] leading-relaxed text-slate-500">
          Already have an account?{' '}
          <Link to="/login" className="font-bold text-brand-700 hover:underline">Sign in instead</Link>
        </p>
      </div>

      {error ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-100 bg-rose-50 px-3.5 py-3 text-[12px] text-rose-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="mb-5 grid grid-cols-3 gap-2">
        {[
          { label: 'Your details', done: Boolean(form.name && form.email) },
          { label: 'Choose flat', done: Boolean(form.flat_id) },
          { label: 'Secure account', done: Boolean(form.password) },
        ].map((step, i) => (
          <div
            key={step.label}
            className={cn(
              'rounded-xl border px-2.5 py-2',
              step.done ? 'border-emerald-200 bg-emerald-50/70' : 'border-slate-200 bg-white'
            )}
          >
            <div className="flex items-center gap-1.5">
              <span className={cn(
                'flex h-4 w-4 items-center justify-center rounded-full text-[8px] font-extrabold',
                step.done ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-500'
              )}>
                {step.done ? <CheckCircle2 className="h-2.5 w-2.5" /> : i + 1}
              </span>
              <p className="truncate text-[9.5px] font-bold text-slate-600">{step.label}</p>
            </div>
          </div>
        ))}
      </div>

      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Full name"
            icon={UserRound}
            required
            placeholder="Aarav Sharma"
            value={form.name}
            onChange={(e) => update('name', e.target.value)}
          />
          <Input
            label="Phone number"
            icon={Phone}
            type="tel"
            placeholder="+91 98xxxxxxx"
            value={form.phone}
            onChange={(e) => update('phone', e.target.value)}
          />
        </div>

        <Input
          label="Email address"
          icon={Mail}
          type="email"
          required
          placeholder="you@example.com"
          value={form.email}
          onChange={(e) => update('email', e.target.value)}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Society"
            required
            value={form.society_id}
            onChange={(e) => update('society_id', e.target.value)}
            disabled={loadingOptions}
          >
            <option value="">{loadingOptions ? 'Loading societies...' : 'Select your society'}</option>
            {societies.map((s) => (
              <option key={s.id} value={s.id}>{s.name} · {s.city}</option>
            ))}
          </Select>
          <Select
            label="Vacant flat"
            required
            value={form.flat_id}
            onChange={(e) => update('flat_id', e.target.value)}
            disabled={!form.society_id}
          >
            <option value="">{form.society_id ? (flats.length ? 'Select your flat' : 'No vacant flats available') : 'Choose a society first'}</option>
            {flats.map((f) => (
              <option key={f.id} value={f.id}>{f.block}-{f.flat_number} · {f.type} · Floor {f.floor}</option>
            ))}
          </Select>
        </div>

        {selectedSociety ? (
          <div className="flex items-start gap-2.5 rounded-xl border border-sky-100 bg-sky-50/60 px-3.5 py-2.5">
            <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
            <p className="text-[10.5px] leading-relaxed text-sky-800">
              Joining <strong>{selectedSociety.name}</strong> with code <strong>{selectedSociety.code}</strong>.
              Your account will be created as the owner of the selected vacant flat.
            </p>
          </div>
        ) : null}

        <Input
          label="Occupation (optional)"
          icon={Home}
          placeholder="Software Engineer, Doctor, Business Owner..."
          value={form.occupation}
          onChange={(e) => update('occupation', e.target.value)}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Password"
            icon={LockKeyhole}
            type="password"
            required
            placeholder="Min. 8 chars, mixed case, number, symbol"
            value={form.password}
            onChange={(e) => update('password', e.target.value)}
          />
          <Input
            label="Confirm password"
            icon={LockKeyhole}
            type="password"
            required
            placeholder="Re-enter password"
            value={form.confirm}
            onChange={(e) => update('confirm', e.target.value)}
          />
        </div>

        {form.password ? (
          <div className="flex items-center gap-2">
            <div className="flex flex-1 gap-1">
              {[1, 2, 3, 4, 5].map((i) => (
                <span
                  key={i}
                  className={cn(
                    'h-1 flex-1 rounded-full transition-colors',
                    strength >= i ? (strength <= 2 ? 'bg-amber-400' : strength === 3 ? 'bg-sky-400' : 'bg-emerald-500') : 'bg-slate-200'
                  )}
                />
              ))}
            </div>
            <span className="text-[10px] font-bold text-slate-400">
              {strength <= 2 ? 'Weak' : strength === 3 ? 'Fair' : strength === 4 ? 'Good' : 'Strong'}
            </span>
          </div>
        ) : null}

        <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-slate-50/70 px-3 py-2.5">
          <input
            type="checkbox"
            checked={form.terms}
            onChange={(e) => update('terms', e.target.checked)}
            className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
          />
          <span className="text-[10.5px] leading-relaxed text-slate-500">
            I agree to the society community guidelines and consent to digital visitor verification,
            notices and billing communication through SmartSociety.
          </span>
        </label>

        <Button type="submit" size="lg" loading={loading} className="w-full justify-center">
          Create my account <ArrowRight className="h-4 w-4" />
        </Button>
      </form>

      <p className="mt-4 text-center text-[10px] leading-relaxed text-slate-400">
        Your data stays inside your society workspace. Demo accounts already exist for every role.
      </p>
    </AuthShell>
  );
}
