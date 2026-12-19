import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Building2, CheckCircle2, ShieldCheck, Sparkles } from 'lucide-react';

const highlights = [
  'AI visitor risk scoring & QR gate passes',
  'Digital billing, complaints, notices & polls',
  'Live SOS, patrol logs and security insights',
  'Niva, your always-on society assistant',
];

export default function AuthShell({ children, wide = false }) {
  return (
    <div className="min-h-screen bg-[#f4f7f5] lg:grid lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-ink-950 p-10 text-white lg:flex lg:flex-col lg:justify-between xl:p-14">
        <div className="pointer-events-none absolute -right-40 -top-40 h-[520px] w-[520px] rounded-full bg-brand-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-52 -left-32 h-[520px] w-[520px] rounded-full bg-emerald-400/10 blur-3xl" />
        <div className="pointer-events-none absolute inset-0 opacity-[0.05]" style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, white 1px, transparent 0)', backgroundSize: '26px 26px' }} />

        <div className="relative">
          <Link to="/login" className="inline-flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-300 to-emerald-500 shadow-lg shadow-emerald-950/40">
              <svg viewBox="0 0 24 24" className="h-6 w-6 fill-ink-950">
                <path d="M4 21V8l8-5 8 5v13h-6v-6h-4v6H4z" />
              </svg>
            </div>
            <div>
              <p className="text-lg font-extrabold tracking-tight leading-none">SmartSociety</p>
              <p className="mt-1 text-[9px] font-bold uppercase tracking-[0.28em] text-brand-400">Digital community</p>
            </div>
          </Link>
        </div>

        <div className="relative max-w-lg">
          <div className="inline-flex items-center gap-2 rounded-full border border-brand-400/20 bg-brand-400/10 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-brand-300">
            <Sparkles className="h-3.5 w-3.5" /> AI-powered community OS
          </div>
          <h1 className="mt-5 text-[42px] font-extrabold leading-[1.07] tracking-[-0.035em] xl:text-[50px]">
            A smarter, safer
            <br />
            way to live <span className="text-brand-300">together.</span>
          </h1>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-slate-400">
            One platform for gated security, maintenance, community life and intelligent decisions — built for every role in your society.
          </p>

          <div className="mt-8 space-y-3">
            {highlights.map((item) => (
              <div key={item} className="flex items-center gap-3 text-[13px] text-slate-300">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-400/15 text-brand-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                </span>
                {item}
              </div>
            ))}
          </div>
        </div>

        <div className="relative grid grid-cols-3 gap-3">
          {[
            { icon: Building2, value: '2', label: 'Societies live' },
            { icon: ShieldCheck, value: '125+', label: 'Gate entries' },
            { icon: Sparkles, value: '24×7', label: 'Niva AI' },
          ].map((s) => (
            <div key={s.label} className="rounded-2xl border border-white/[0.07] bg-white/[0.035] p-4 backdrop-blur">
              <s.icon className="h-4 w-4 text-brand-300" />
              <p className="mt-3 text-xl font-extrabold tracking-tight text-white">{s.value}</p>
              <p className="mt-0.5 text-[10px] font-medium text-slate-500">{s.label}</p>
            </div>
          ))}
        </div>
      </aside>

      <main className="flex min-h-screen items-center justify-center px-4 py-8 sm:px-8">
        <div className={`w-full ${wide ? 'max-w-[540px]' : 'max-w-[430px]'}`}>
          <div className="mb-7 flex items-center justify-between lg:hidden">
            <Link to="/login" className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-ink-950">
                <svg viewBox="0 0 24 24" className="h-5 w-5 fill-brand-400">
                  <path d="M4 21V8l8-5 8 5v13h-6v-6h-4v6H4z" />
                </svg>
              </div>
              <div>
                <p className="text-[15px] font-extrabold tracking-tight text-slate-900">SmartSociety</p>
                <p className="text-[8px] font-bold uppercase tracking-[0.2em] text-brand-700">Niva AI inside</p>
              </div>
            </Link>
            <Link to="/register" className="text-xs font-bold text-brand-700">Create account</Link>
          </div>
          {children}
          <Link to="/login" className="mt-8 inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-400 transition hover:text-slate-700">
            <ArrowLeft className="h-3 w-3" /> Back to secure sign in
          </Link>
        </div>
      </main>
    </div>
  );
}
