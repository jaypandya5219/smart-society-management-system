import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle, ArrowRight, Building2, CheckCircle2, Eye, EyeOff, KeyRound, LockKeyhole,
  Mail, ShieldCheck, Smartphone, Sparkles, UserRound,
} from 'lucide-react';
import AuthShell from '../../components/AuthShell';
import { Button, Field, Input, Modal } from '../../components/ui';
import { useApp } from '../../context/AppContext';
import api from '../../lib/api';
import { cn, isStrongPassword, passwordPolicy } from '../../lib/utils';

const demoAccounts = [
  { role: 'Resident', email: 'resident@greenvalley.com', password: 'Resident@123', icon: '🏠', accent: 'bg-emerald-50 text-emerald-700' },
  { role: 'Society Admin', email: 'admin@greenvalley.com', password: 'Admin@123', icon: '🏢', accent: 'bg-sky-50 text-sky-700' },
  { role: 'Security Guard', email: 'guard@greenvalley.com', password: 'Guard@123', icon: '🛡️', accent: 'bg-amber-50 text-amber-700' },
  { role: 'Committee', email: 'committee@greenvalley.com', password: 'Committee@123', icon: '🤝', accent: 'bg-violet-50 text-violet-700' },
  { role: 'Tenant', email: 'tenant@greenvalley.com', password: 'Tenant@123', icon: '🔑', accent: 'bg-teal-50 text-teal-700' },
  { role: 'Super Admin', email: 'superadmin@smartsociety.in', password: 'Super@123', icon: '🌐', accent: 'bg-rose-50 text-rose-700' },
];

export default function Login() {
  const { login, loginWithOtp, appConfig } = useApp();
  const isDemoMode = Boolean(appConfig?.demoMode);
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [otpTarget, setOtpTarget] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [devOtp, setDevOtp] = useState('');
  const [otpLoading, setOtpLoading] = useState(false);

  useEffect(() => {
    if (isDemoMode) {
      setEmail((e) => e || 'resident@greenvalley.com');
      setPassword((p) => p || 'Resident@123');
      setOtpTarget((t) => t || 'resident@greenvalley.com');
    }
  }, [isDemoMode]);

  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotStep, setForgotStep] = useState(1);
  const [forgotTarget, setForgotTarget] = useState('');
  const [forgotCode, setForgotCode] = useState('');
  const [forgotPassword, setForgotPassword] = useState('');
  const [forgotDevOtp, setForgotDevOtp] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotMessage, setForgotMessage] = useState('');

  const targetAfterLogin = location.state?.from?.startsWith('/app') ? location.state.from : '/app/dashboard';

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(email.trim(), password);
      navigate(targetAfterLogin, { replace: true });
    } catch (err) {
      setError(err.message || 'Unable to sign in');
    } finally {
      setLoading(false);
    }
  };

  const requestOtp = async () => {
    setError('');
    setOtpLoading(true);
    try {
      const data = await api.post('/auth/otp/request', { target: otpTarget.trim() });
      setOtpSent(true);
      setDevOtp(data.devOtp || '');
    } catch (err) {
      setError(err.message);
    } finally {
      setOtpLoading(false);
    }
  };

  const verifyOtp = async () => {
    setError('');
    setOtpLoading(true);
    try {
      await loginWithOtp(otpTarget.trim(), otpCode.trim());
      navigate(targetAfterLogin, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setOtpLoading(false);
    }
  };

  const fillDemo = (account) => {
    setMode('password');
    setEmail(account.email);
    setPassword(account.password);
    setError('');
  };

  const requestReset = async () => {
    setForgotLoading(true);
    try {
      const data = await api.post('/auth/forgot-password', { target: forgotTarget.trim() });
      setForgotDevOtp(data.devOtp || '');
      setForgotStep(2);
      setForgotMessage('');
    } catch (err) {
      setForgotMessage(err.message);
    } finally {
      setForgotLoading(false);
    }
  };

  const resetPassword = async () => {
    if (!isStrongPassword(forgotPassword)) {
      setForgotMessage(passwordPolicy);
      return;
    }
    setForgotLoading(true);
    try {
      const data = await api.post('/auth/reset-password', {
        target: forgotTarget.trim(),
        code: forgotCode.trim(),
        password: forgotPassword,
      });
      setForgotStep(3);
      setForgotMessage(data.message);
    } catch (err) {
      setForgotMessage(err.message);
    } finally {
      setForgotLoading(false);
    }
  };

  return (
    <AuthShell>
      <div className="mb-6">
        <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-brand-200/70 bg-brand-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-brand-800">
          <ShieldCheck className="h-3 w-3" /> Secure multi-role access
        </div>
        <h2 className="text-[28px] font-extrabold tracking-tight text-slate-900">Welcome back</h2>
        <p className="mt-1.5 text-[13px] leading-relaxed text-slate-500">
          Sign in to your society workspace. Residents, tenants, guards and managers each get a role-tailored experience.
        </p>
      </div>

      <div className="mb-5 flex rounded-xl bg-slate-100/80 p-1">
        {[
          { id: 'password', label: 'Password', icon: LockKeyhole },
          { id: 'otp', label: 'OTP login', icon: Smartphone },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => { setMode(tab.id); setError(''); }}
            className={cn(
              'flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2.5 text-[12px] font-bold transition',
              mode === tab.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
            )}
          >
            <tab.icon className="h-3.5 w-3.5" /> {tab.label}
          </button>
        ))}
      </div>

      {error ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-100 bg-rose-50 px-3.5 py-3 text-[12px] text-rose-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {mode === 'password' ? (
        <form onSubmit={submit} className="space-y-4">
          <Input
            label="Email address"
            icon={Mail}
            type="email"
            required
            autoComplete="email"
            placeholder="you@society.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="input-lg"
          />
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="label mb-0">Password</label>
              <button type="button" onClick={() => setForgotOpen(true)} className="text-[11px] font-bold text-brand-700 hover:text-brand-900">
                Forgot password?
              </button>
            </div>
            <div className="relative">
              <LockKeyhole className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input input-lg pl-10 pr-11"
                placeholder="Your password"
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-50 hover:text-slate-600"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <Button type="submit" size="lg" loading={loading} className="w-full justify-center">
            Sign in to SmartSociety <ArrowRight className="h-4 w-4" />
          </Button>
        </form>
      ) : (
        <div className="space-y-4">
          <Input
            label="Registered email or phone"
            icon={Smartphone}
            required
            placeholder="you@society.com or +91..."
            value={otpTarget}
            onChange={(e) => setOtpTarget(e.target.value)}
            className="input-lg"
          />
          {otpSent ? (
            <>
              {isDemoMode && devOtp ? (
                <div className="rounded-xl border border-emerald-100 bg-emerald-50/80 px-3.5 py-3">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Demo OTP generated
                  </p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <span className="font-mono text-xl font-extrabold tracking-[0.35em] text-emerald-900">{devOtp}</span>
                    <button type="button" onClick={() => setOtpCode(devOtp)} className="text-[10px] font-bold text-emerald-700 underline underline-offset-2">
                      autofill
                    </button>
                  </div>
                  <p className="mt-1 text-[10px] text-emerald-700/80">In production this arrives by SMS or email. Valid for 10 minutes.</p>
                </div>
              ) : (
                <div className="rounded-xl border border-emerald-100 bg-emerald-50/80 px-3.5 py-3">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Verification code sent
                  </p>
                  <p className="mt-1 text-[10.5px] text-emerald-700/80">Check your registered email inbox for the 6-digit code. Valid for 10 minutes.</p>
                </div>
              )}
              <Input
                label="6-digit OTP"
                icon={KeyRound}
                required
                inputMode="numeric"
                maxLength={6}
                placeholder="••••••"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                className="input-lg tracking-[0.3em]"
              />
            </>
          ) : null}
          <Button
            type="button"
            size="lg"
            loading={otpLoading}
            className="w-full justify-center"
            onClick={otpSent ? verifyOtp : requestOtp}
          >
            {otpSent ? 'Verify & sign in' : 'Send one-time password'} <ArrowRight className="h-4 w-4" />
          </Button>
          {otpSent ? (
            <button type="button" onClick={() => { setOtpSent(false); setOtpCode(''); }} className="w-full text-center text-[11px] font-semibold text-slate-400 hover:text-slate-700">
              Use a different account
            </button>
          ) : null}
        </div>
      )}

      {isDemoMode ? (
        <>
          <div className="my-6 flex items-center gap-3">
            <span className="h-px flex-1 bg-slate-200" />
            <span className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-slate-400">Demo access · one tap</span>
            <span className="h-px flex-1 bg-slate-200" />
          </div>

          <div className="grid grid-cols-2 gap-2">
            {demoAccounts.map((account) => (
              <button
                key={account.email}
                type="button"
                onClick={() => fillDemo(account)}
                className="group flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2.5 text-left transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-soft"
              >
                <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm', account.accent)}>{account.icon}</span>
                <span className="min-w-0">
                  <span className="block truncate text-[11px] font-bold text-slate-800">{account.role}</span>
                  <span className="block truncate text-[9px] text-slate-400">{account.email.split('@')[0]}</span>
                </span>
              </button>
            ))}
          </div>
        </>
      ) : null}

      <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-3">
        <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
          <Sparkles className="h-3 w-3 text-brand-600" /> New to the society?
        </p>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
          Create a resident account with your society code and vacant flat.{' '}
          <Link to="/register" className="font-bold text-brand-700 hover:underline">Register here →</Link>
        </p>
      </div>

      <p className="mt-5 text-center text-[10px] leading-relaxed text-slate-400">
        {isDemoMode
          ? 'Demo sandbox · 2 societies · Seeded roles · Simulated payments'
          : 'SmartSociety Enterprise · Encrypted sessions · Role-isolated workspace'}
      </p>

      <Modal
        open={forgotOpen}
        onClose={() => { setForgotOpen(false); setForgotStep(1); setForgotMessage(''); }}
        title={forgotStep === 3 ? 'Password updated' : 'Reset your password'}
        description={forgotStep === 1 ? 'Enter your registered email to receive a 6-digit password reset code.' : forgotStep === 2 ? 'Enter the 6-digit code and choose a new password.' : undefined}
        size="sm"
        icon={forgotStep === 3 ? CheckCircle2 : KeyRound}
        footer={
          forgotStep === 1 ? (
            <>
              <Button variant="secondary" onClick={() => setForgotOpen(false)}>Cancel</Button>
              <Button loading={forgotLoading} onClick={requestReset}>Send reset code</Button>
            </>
          ) : forgotStep === 2 ? (
            <>
              <Button variant="secondary" onClick={() => setForgotStep(1)}>Back</Button>
              <Button loading={forgotLoading} onClick={resetPassword}>Update password</Button>
            </>
          ) : (
            <Button onClick={() => { setForgotOpen(false); setForgotStep(1); }}>Back to sign in</Button>
          )
        }
      >
        {forgotStep === 1 ? (
          <div className="space-y-4">
            <Input
              label="Registered email or phone"
              icon={UserRound}
              value={forgotTarget}
              onChange={(e) => setForgotTarget(e.target.value)}
              placeholder="you@society.com"
            />
            {forgotMessage ? <p className="text-xs font-medium text-rose-600">{forgotMessage}</p> : null}
            {isDemoMode ? (
              <p className="rounded-lg bg-slate-50 px-3 py-2 text-[10.5px] leading-relaxed text-slate-500">
                Try the demo resident: <strong>resident@greenvalley.com</strong>
              </p>
            ) : null}
          </div>
        ) : forgotStep === 2 ? (
          <div className="space-y-4">
            {isDemoMode && forgotDevOtp ? (
              <div className="rounded-xl border border-emerald-100 bg-emerald-50 px-3.5 py-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Demo reset code</p>
                <p className="mt-1 font-mono text-2xl font-extrabold tracking-[0.3em] text-emerald-900">{forgotDevOtp}</p>
              </div>
            ) : null}
            <Input
              label="Reset code"
              icon={KeyRound}
              value={forgotCode}
              onChange={(e) => setForgotCode(e.target.value.replace(/\D/g, ''))}
              maxLength={6}
              placeholder="••••••"
            />
            <Input
              label="New password"
              icon={LockKeyhole}
              type="password"
              value={forgotPassword}
              onChange={(e) => setForgotPassword(e.target.value)}
              placeholder="Min. 8 chars, mixed case, number, symbol"
            />
            {forgotMessage ? <p className="text-xs font-medium text-rose-600">{forgotMessage}</p> : null}
          </div>
        ) : (
          <div className="text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-7 w-7" />
            </div>
            <p className="mt-3 text-sm font-semibold text-slate-800">Your password has been changed.</p>
            <p className="mt-1 text-xs text-slate-500">{forgotMessage}</p>
          </div>
        )}
      </Modal>
    </AuthShell>
  );
}
