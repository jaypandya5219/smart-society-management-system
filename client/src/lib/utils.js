export const cn = (...classes) => classes.filter(Boolean).join(' ');

export const inr = (value, compact = false) => {
  const n = Number(value) || 0;
  if (compact && n >= 100000) return `₹${(n / 100000).toFixed(n >= 1000000 ? 0 : 1)}L`;
  if (compact && n >= 1000) return `₹${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(n);
};

export const dateFmt = (value, style = 'medium') => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  if (style === 'short') return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  if (style === 'long') return d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const timeFmt = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
};

export const dateTimeFmt = (value) => {
  if (!value) return '—';
  return `${dateFmt(value, 'short')}, ${timeFmt(value)}`;
};

export const timeAgo = (value) => {
  if (!value) return '';
  const diff = Date.now() - new Date(value).getTime();
  if (Number.isNaN(diff)) return '';
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return dateFmt(value, 'short');
};

export const timeLeft = (value) => {
  if (!value) return '—';
  const diff = new Date(value).getTime() - Date.now();
  if (Number.isNaN(diff)) return '—';
  if (diff <= 0) return 'closed';
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'}`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'}`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? '' : 's'}`;
};

export const titleCase = (value) =>
  String(value || '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());

/* ------------------------------------------------------------------ */
/* Security-conscious rendering helpers                                */
/* ------------------------------------------------------------------ */
export const passwordPolicy =
  'Use at least 8 characters with an uppercase letter, a lowercase letter, a number and a symbol.';

export const isStrongPassword = (value) =>
  typeof value === 'string'
  && value.length >= 8
  && value.length <= 128
  && /[a-z]/.test(value)
  && /[A-Z]/.test(value)
  && /\d/.test(value)
  && /[^A-Za-z0-9]/.test(value);

/**
 * Only render image data URLs of the raster formats the API accepts. This
 * blocks javascript:, SVG-with-script and arbitrary remote tracking pixels in
 * user-controlled fields.
 */
export const safeImageSrc = (value) => {
  if (typeof value !== 'string' || value.length > 6_000_000) return null;
  return /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(value) ? value : null;
};

export const safeHttpsUrl = (value) => {
  if (typeof value !== 'string' || !value.trim() || value.length > 2048) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
};

export const initials = (name) =>
  String(name || '?')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((n) => n[0])
    .join('')
    .toUpperCase();

const gradients = [
  'from-emerald-400 to-teal-600',
  'from-sky-400 to-blue-600',
  'from-amber-400 to-orange-600',
  'from-fuchsia-400 to-purple-600',
  'from-rose-400 to-pink-600',
  'from-indigo-400 to-violet-600',
];

export const avatarGradient = (name) => {
  const sum = String(name || '').split('').reduce((s, c) => s + c.charCodeAt(0), 0);
  return gradients[sum % gradients.length];
};

export const statusVariant = (status) => {
  const map = {
    paid: 'success',
    resolved: 'success',
    approved: 'success',
    auto_approved: 'success',
    confirmed: 'success',
    active: 'success',
    inside: 'info',
    expected: 'warning',
    pending: 'warning',
    unpaid: 'warning',
    assigned: 'info',
    in_progress: 'info',
    acknowledged: 'info',
    reserved: 'info',
    open: 'warning',
    overdue: 'danger',
    rejected: 'danger',
    denied: 'danger',
    escalated: 'danger',
    cancelled: 'neutral',
    closed: 'neutral',
    exited: 'neutral',
    vacant: 'neutral',
    completed: 'neutral',
    occupied: 'success',
    rented: 'info',
    urgent: 'danger',
    high: 'danger',
    medium: 'warning',
    low: 'success',
    critical: 'danger',
    normal: 'info',
  };
  return map[String(status)] || 'neutral';
};

export const categoryIcon = {
  guest: '👤',
  delivery: '📦',
  domestic: '🧹',
  cab: '🚕',
  service: '🔧',
  other: '📋',
};

export const greeting = () => {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
};

export const todayInput = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

export const timeAgoShort = timeAgo;

export const toLocalInput = (value) => {
  if (!value) return '';
  const d = new Date(value);
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
};

export function fileToDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function resizeImage(file, max = 560, quality = 0.72) {
  return new Promise((resolve, reject) => {
    fileToDataURL(file)
      .then((dataUrl) => {
        const img = new Image();
        img.onload = () => {
          const scale = Math.min(1, max / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = reject;
        img.src = dataUrl;
      })
      .catch(reject);
  });
}

export function perceptualHash(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const size = 8;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, size, size);
      const pixels = ctx.getImageData(0, 0, size, size).data;
      const gray = [];
      for (let i = 0; i < pixels.length; i += 4) {
        gray.push(0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]);
      }
      const avg = gray.reduce((s, v) => s + v, 0) / gray.length;
      let hex = '';
      for (let i = 0; i < 64; i += 4) {
        let nibble = 0;
        for (let j = 0; j < 4; j++) {
          nibble = (nibble << 1) | (gray[i + j] >= avg ? 1 : 0);
        }
        hex += nibble.toString(16);
      }
      resolve(hex);
    };
    img.onerror = reject;
    img.src = dataUrl;
  });
}

export function prettyAction(action) {
  return titleCase(String(action || '').toLowerCase());
}

export const amenityIconNames = [
  'Building2', 'Waves', 'Dumbbell', 'PartyPopper', 'Trophy', 'BedDouble', 'Car', 'TreePine',
];

export function percentage(part, total) {
  if (!total) return 0;
  return Math.round((part / total) * 100);
}

export function filenameDate(label = 'export') {
  return `${label}-${new Date().toISOString().slice(0, 10)}.csv`;
}
