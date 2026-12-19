import React, { forwardRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Info, Loader2, Search, Star,
  X, XCircle, Inbox,
} from 'lucide-react';
import { cn, initials, avatarGradient, safeImageSrc } from '../lib/utils';
import { useApp } from '../context/AppContext';

/* ------------------------------------------------------------------ */
/* Buttons                                                             */
/* ------------------------------------------------------------------ */
const buttonVariants = {
  primary: 'btn-primary',
  accent: 'btn-accent',
  secondary: 'btn-secondary',
  soft: 'btn-soft',
  ghost: 'btn-ghost',
  danger: 'btn-danger',
  dark: 'btn-dark',
};
const buttonSizes = { sm: 'btn-sm', md: 'btn-md', lg: 'btn-lg' };

export const Button = forwardRef(function Button(
  { children, className, variant = 'primary', size = 'md', loading = false, icon: Icon, ...props },
  ref
) {
  return (
    <button
      ref={ref}
      className={cn(buttonVariants[variant] || 'btn-primary', buttonSizes[size] || 'btn-md', className)}
      disabled={loading || props.disabled}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : Icon ? <Icon className="h-4 w-4" /> : null}
      {children}
    </button>
  );
});

export function IconButton({ children, className, label, ...props }) {
  return (
    <button
      type="button"
      aria-label={label}
      className={cn(
        'flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-800',
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Surfaces                                                            */
/* ------------------------------------------------------------------ */
export function Card({ children, className, hover = false, ...props }) {
  return (
    <div className={cn('card', hover && 'card-hover', className)} {...props}>
      {children}
    </div>
  );
}

export function PageHeader({ eyebrow, title, description, actions, className }) {
  return (
    <div className={cn('flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between', className)}>
      <div>
        {eyebrow ? <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.16em] text-brand-700">{eyebrow}</p> : null}
        <h1 className="text-[26px] font-extrabold tracking-tight text-slate-900 sm:text-[30px]">{title}</h1>
        {description ? <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-500">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function SectionHeader({ title, subtitle, action, className }) {
  return (
    <div className={cn('mb-4 flex items-start justify-between gap-4', className)}>
      <div>
        <h2 className="section-title">{title}</h2>
        {subtitle ? <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}

const badgeStyles = {
  success: 'bg-emerald-50 text-emerald-700 border border-emerald-100',
  warning: 'bg-amber-50 text-amber-700 border border-amber-100',
  danger: 'bg-rose-50 text-rose-700 border border-rose-100',
  info: 'bg-sky-50 text-sky-700 border border-sky-100',
  neutral: 'bg-slate-100 text-slate-600 border border-slate-200',
  violet: 'bg-violet-50 text-violet-700 border border-violet-100',
  brand: 'bg-brand-50 text-brand-700 border border-brand-100',
};

export function Badge({ children, variant = 'neutral', dot = false, className }) {
  return (
    <span className={cn('chip', badgeStyles[variant] || badgeStyles.neutral, className)}>
      {dot ? <span className="h-1.5 w-1.5 rounded-full bg-current opacity-80" /> : null}
      {children}
    </span>
  );
}

export function RiskPill({ level, score, className }) {
  const map = {
    low: 'risk-low',
    medium: 'risk-medium',
    high: 'risk-high',
  };
  return (
    <span className={cn('chip gap-1.5', map[level] || map.low, className)}>
      <span className="relative flex h-1.5 w-1.5">
        <span className={cn('absolute inline-flex h-full w-full animate-ping rounded-full opacity-60', level === 'high' ? 'bg-rose-500' : level === 'medium' ? 'bg-amber-500' : 'bg-emerald-500')} />
        <span className={cn('relative inline-flex h-1.5 w-1.5 rounded-full', level === 'high' ? 'bg-rose-500' : level === 'medium' ? 'bg-amber-500' : 'bg-emerald-500')} />
      </span>
      {level} risk{score !== undefined ? ` · ${score}%` : ''}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Avatar                                                              */
/* ------------------------------------------------------------------ */
const avatarSizes = {
  xs: 'h-7 w-7 text-[10px]',
  sm: 'h-9 w-9 text-xs',
  md: 'h-11 w-11 text-sm',
  lg: 'h-14 w-14 text-base',
  xl: 'h-20 w-20 text-xl',
};

export function Avatar({ name, src, size = 'md', className, ring = false }) {
  const safeSrc = safeImageSrc(src);
  return (
    <div
      className={cn(
        'relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br font-bold text-white',
        avatarGradient(name),
        avatarSizes[size] || avatarSizes.md,
        ring && 'ring-2 ring-white ring-offset-2 ring-offset-slate-100',
        className
      )}
    >
      {safeSrc ? <img src={safeSrc} alt={name || 'Avatar'} className="h-full w-full object-cover" /> : initials(name)}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Form controls                                                       */
/* ------------------------------------------------------------------ */
export const Field = ({ label, children, hint, required, className }) => (
  <div className={className}>
    {label ? (
      <label className="label">
        {label} {required ? <span className="text-rose-500">*</span> : null}
      </label>
    ) : null}
    {children}
    {hint ? <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{hint}</p> : null}
  </div>
);

export const Input = forwardRef(function Input({ label, error, icon: Icon, className, wrapClassName, required, ...props }, ref) {
  return (
    <div className={wrapClassName}>
      {label ? (
        <label className="label">
          {label} {required ? <span className="text-rose-500">*</span> : null}
        </label>
      ) : null}
      <div className="relative">
        {Icon ? <Icon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /> : null}
        <input ref={ref} className={cn('input', Icon && 'pl-10', error && 'border-rose-300 focus:border-rose-400 focus:ring-rose-500/10', className)} {...props} />
      </div>
      {error ? <p className="mt-1 text-[11px] font-medium text-rose-600">{error}</p> : null}
    </div>
  );
});

export const Textarea = forwardRef(function Textarea({ label, error, className, rows = 4, required, ...props }, ref) {
  return (
    <div>
      {label ? (
        <label className="label">
          {label} {required ? <span className="text-rose-500">*</span> : null}
        </label>
      ) : null}
      <textarea ref={ref} rows={rows} className={cn('textarea', error && 'border-rose-300', className)} {...props} />
      {error ? <p className="mt-1 text-[11px] font-medium text-rose-600">{error}</p> : null}
    </div>
  );
});

export const Select = forwardRef(function Select({ label, children, className, wrapClassName, required, ...props }, ref) {
  return (
    <div className={wrapClassName}>
      {label ? (
        <label className="label">
          {label} {required ? <span className="text-rose-500">*</span> : null}
        </label>
      ) : null}
      <select ref={ref} className={cn('select', className)} {...props}>
        {children}
      </select>
    </div>
  );
});

export function SearchInput({ value, onChange, placeholder = 'Search...', className }) {
  return (
    <div className={cn('relative', className)}>
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="input pl-10 bg-white/90"
      />
    </div>
  );
}

export function Toggle({ checked, onChange, label, description, disabled }) {
  return (
    <label className={cn('flex cursor-pointer items-start justify-between gap-4', disabled && 'opacity-60')}>
      <span>
        {label ? <span className="block text-sm font-semibold text-slate-700">{label}</span> : null}
        {description ? <span className="mt-0.5 block text-xs leading-relaxed text-slate-500">{description}</span> : null}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange?.(!checked)}
        className={cn(
          'relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors',
          checked ? 'bg-brand-600' : 'bg-slate-200'
        )}
      >
        <span className={cn('inline-block h-4.5 w-4.5 h-[18px] w-[18px] transform rounded-full bg-white shadow transition-transform', checked ? 'translate-x-[24px]' : 'translate-x-[3px]')} />
      </button>
    </label>
  );
}

/* ------------------------------------------------------------------ */
/* Modal                                                               */
/* ------------------------------------------------------------------ */
const modalSizes = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' };

export function Modal({ open, onClose, title, description, children, footer, size = 'md', icon: Icon, hideClose = false }) {
  useEffect(() => {
    if (!open) return undefined;
    const original = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handler = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', handler);
    return () => {
      document.body.style.overflow = original;
      window.removeEventListener('keydown', handler);
    };
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-ink-950/50 backdrop-blur-[3px] animate-fade-in" onClick={onClose} />
      <div
        className={cn(
          'relative z-10 flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl animate-slide-up sm:rounded-3xl',
          modalSizes[size]
        )}
      >
        <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
          {Icon ? (
            <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
              <Icon className="h-5 w-5" />
            </div>
          ) : null}
          <div className="min-w-0 flex-1">
            <h3 className="text-lg font-bold tracking-tight text-slate-900">{title}</h3>
            {description ? <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{description}</p> : null}
          </div>
          {!hideClose ? (
            <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700">
              <X className="h-5 w-5" />
            </button>
          ) : null}
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
        {footer ? <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3.5 sm:px-6">{footer}</div> : null}
      </div>
    </div>,
    document.body
  );
}

export function ConfirmDialog({ open, onClose, onConfirm, title = 'Are you sure?', message, confirmLabel = 'Confirm', danger = false, loading = false }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      icon={AlertTriangle}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant={danger ? 'danger' : 'primary'} loading={loading} onClick={onConfirm}>{confirmLabel}</Button>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-slate-600">{message}</p>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Tabs / misc                                                         */
/* ------------------------------------------------------------------ */
export function Tabs({ tabs, active, onChange, className }) {
  return (
    <div className={cn('flex gap-1 overflow-x-auto rounded-xl bg-slate-100/80 p-1 scrollbar-none', className)}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          onClick={() => onChange(tab.id)}
          className={cn(
            'flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition',
            active === tab.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
          )}
        >
          {tab.icon ? <tab.icon className="h-3.5 w-3.5" /> : null}
          {tab.label}
          {tab.count !== undefined ? (
            <span className={cn('ml-0.5 rounded-full px-1.5 py-0.5 text-[10px]', active === tab.id ? 'bg-brand-50 text-brand-700' : 'bg-slate-200/80 text-slate-500')}>
              {tab.count}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

export function EmptyState({ icon: Icon = Inbox, title = 'Nothing here yet', message, action }) {
  return (
    <div className="empty">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
        <Icon className="h-6 w-6" />
      </div>
      <div>
        <p className="text-sm font-semibold text-slate-700">{title}</p>
        {message ? <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">{message}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function Spinner({ className }) {
  return <Loader2 className={cn('h-5 w-5 animate-spin text-brand-600', className)} />;
}

export function LoadingScreen({ message = 'Preparing your community...' }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f4f7f5]">
      <div className="flex flex-col items-center gap-4">
        <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-ink-900 shadow-lift">
          <div className="absolute inset-0 rounded-2xl bg-brand-400/20 animate-ping" />
          <svg viewBox="0 0 24 24" className="relative h-7 w-7 fill-brand-400">
            <path d="M4 21V8l8-5 8 5v13h-6v-6h-4v6H4z" />
          </svg>
        </div>
        <div className="text-center">
          <p className="text-sm font-bold text-slate-800">Smart Society</p>
          <p className="mt-1 text-xs text-slate-500">{message}</p>
        </div>
      </div>
    </div>
  );
}

export function PageLoader({ rows = 3 }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <div className="skeleton h-7 w-52" />
          <div className="skeleton h-3 w-72" />
        </div>
        <div className="skeleton h-10 w-32" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-28 rounded-2xl" />)}
      </div>
      {Array.from({ length: rows }).map((_, i) => <div key={i} className="skeleton h-36 rounded-2xl" />)}
    </div>
  );
}

const accentMap = {
  brand: { bg: 'bg-brand-50', text: 'text-brand-700', ring: 'ring-brand-100' },
  sky: { bg: 'bg-sky-50', text: 'text-sky-700', ring: 'ring-sky-100' },
  amber: { bg: 'bg-amber-50', text: 'text-amber-700', ring: 'ring-amber-100' },
  rose: { bg: 'bg-rose-50', text: 'text-rose-700', ring: 'ring-rose-100' },
  violet: { bg: 'bg-violet-50', text: 'text-violet-700', ring: 'ring-violet-100' },
  slate: { bg: 'bg-slate-100', text: 'text-slate-700', ring: 'ring-slate-200' },
};

export function StatCard({ label, value, icon: Icon, accent = 'brand', sub, trend, onClick, className }) {
  const styles = accentMap[accent] || accentMap.brand;
  return (
    <div
      onClick={onClick}
      className={cn('card card-pad group', onClick && 'cursor-pointer card-hover', className)}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">{label}</p>
          <p className="mt-2 text-[27px] font-extrabold leading-none tracking-tight text-slate-900">{value}</p>
          {sub ? <p className="mt-2 text-[11.5px] leading-relaxed text-slate-500">{sub}</p> : null}
        </div>
        {Icon ? (
          <div className={cn('stat-icon', styles.bg, styles.text)}>
            <Icon className="h-5 w-5" />
          </div>
        ) : null}
      </div>
      {trend ? <div className="mt-3 border-t border-slate-100 pt-2.5">{trend}</div> : null}
    </div>
  );
}

export function ProgressBar({ value = 0, color = 'bg-brand-500', className, track = 'bg-slate-100' }) {
  return (
    <div className={cn('h-2 w-full overflow-hidden rounded-full', track, className)}>
      <div className={cn('h-full rounded-full transition-all duration-700', color)} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  );
}

export function InfoBanner({ tone = 'info', title, children, icon: Icon, action, className }) {
  const tones = {
    info: { wrap: 'border-sky-100 bg-sky-50/70', icon: 'bg-sky-100 text-sky-700', text: 'text-sky-900' },
    success: { wrap: 'border-emerald-100 bg-emerald-50/70', icon: 'bg-emerald-100 text-emerald-700', text: 'text-emerald-900' },
    warning: { wrap: 'border-amber-100 bg-amber-50/70', icon: 'bg-amber-100 text-amber-800', text: 'text-amber-900' },
    danger: { wrap: 'border-rose-100 bg-rose-50/70', icon: 'bg-rose-100 text-rose-700', text: 'text-rose-900' },
  };
  const s = tones[tone] || tones.info;
  const DefaultIcon = tone === 'success' ? CheckCircle2 : tone === 'warning' ? AlertTriangle : tone === 'danger' ? XCircle : Info;
  const RenderIcon = Icon || DefaultIcon;
  return (
    <div className={cn('flex items-start gap-3 rounded-2xl border p-4', s.wrap, className)}>
      <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', s.icon)}>
        <RenderIcon className="h-4.5 w-4.5 h-[18px] w-[18px]" />
      </div>
      <div className="min-w-0 flex-1">
        {title ? <p className={cn('text-sm font-bold', s.text)}>{title}</p> : null}
        {children ? <div className={cn('mt-0.5 text-xs leading-relaxed text-slate-600')}>{children}</div> : null}
      </div>
      {action}
    </div>
  );
}

export function RatingStars({ value = 0, onChange, readOnly = false, size = 16 }) {
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          disabled={readOnly}
          onClick={() => onChange?.(star)}
          className={cn('transition', !readOnly && 'hover:scale-110', readOnly && 'cursor-default')}
        >
          <Star
            style={{ width: size, height: size }}
            className={cn(star <= value ? 'fill-amber-400 text-amber-400' : 'fill-slate-100 text-slate-200')}
          />
        </button>
      ))}
    </div>
  );
}

export function DetailRow({ label, value, className }) {
  return (
    <div className={cn('flex items-center justify-between gap-4 py-2', className)}>
      <span className="text-xs text-slate-500">{label}</span>
      <span className="text-right text-xs font-semibold text-slate-800">{value}</span>
    </div>
  );
}

export function IconLink({ children, className, ...props }) {
  return (
    <button className={cn('inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-900', className)} {...props}>
      {children}
    </button>
  );
}

export function MiniPager({ page, pages, onChange }) {
  if (pages <= 1) return null;
  return (
    <div className="flex items-center gap-2">
      <button disabled={page <= 1} onClick={() => onChange(page - 1)} className="rounded-lg border border-slate-200 p-1.5 text-slate-500 disabled:opacity-40 hover:bg-slate-50">
        <ChevronLeft className="h-4 w-4" />
      </button>
      <span className="text-xs font-medium text-slate-500">Page {page} of {pages}</span>
      <button disabled={page >= pages} onClick={() => onChange(page + 1)} className="rounded-lg border border-slate-200 p-1.5 text-slate-500 disabled:opacity-40 hover:bg-slate-50">
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Toaster                                                             */
/* ------------------------------------------------------------------ */
const toastStyles = {
  success: { icon: CheckCircle2, wrap: 'border-emerald-100 bg-white', iconWrap: 'bg-emerald-50 text-emerald-600' },
  error: { icon: XCircle, wrap: 'border-rose-100 bg-white', iconWrap: 'bg-rose-50 text-rose-600' },
  warning: { icon: AlertTriangle, wrap: 'border-amber-100 bg-white', iconWrap: 'bg-amber-50 text-amber-600' },
  info: { icon: Info, wrap: 'border-sky-100 bg-white', iconWrap: 'bg-sky-50 text-sky-600' },
};

export function Toaster() {
  const { toasts, dismissToast } = useApp();
  if (!toasts.length) return null;
  return createPortal(
    <div className="pointer-events-none fixed right-4 top-4 z-[300] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2">
      {toasts.map((t) => {
        const s = toastStyles[t.type] || toastStyles.info;
        const Icon = s.icon;
        return (
          <div key={t.id} className={cn('pointer-events-auto flex items-start gap-3 rounded-2xl border p-3.5 shadow-lift animate-slide-up', s.wrap)}>
            <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', s.iconWrap)}>
              <Icon className="h-4.5 w-4.5 h-[18px] w-[18px]" />
            </div>
            <div className="min-w-0 flex-1 pt-0.5">
              {t.title ? <p className="text-xs font-bold text-slate-900">{t.title}</p> : null}
              <p className="text-xs leading-relaxed text-slate-600">{t.message}</p>
            </div>
            <button onClick={() => dismissToast(t.id)} className="mt-0.5 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>,
    document.body
  );
}
