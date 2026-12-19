const BASE = import.meta.env.VITE_API_URL || '/api';

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

let refreshPromise = null;

async function attemptRefresh() {
  if (!refreshPromise) {
    refreshPromise = fetch(`${BASE}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

async function request(path, { method = 'GET', body, headers = {}, raw = false, signal, silent = false, _retried = false } = {}) {
  const isForm = body instanceof FormData;
  const config = {
    method,
    credentials: 'include',
    headers: {
      ...(isForm ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
    },
    signal,
  };
  if (body !== undefined) config.body = isForm ? body : JSON.stringify(body);

  let response;
  try {
    response = await fetch(`${BASE}${path}`, config);
  } catch {
    throw new ApiError('Cannot reach the server. Make sure the API is running.', 0, null);
  }

  const isAuthAttempt = /^\/auth\/(login|register|refresh|logout|otp\/|forgot-password|reset-password|config)/.test(path);
  if (response.status === 401 && !isAuthAttempt && !_retried) {
    const refreshed = await attemptRefresh();
    if (refreshed) {
      return request(path, { method, body, headers, raw, signal, silent, _retried: true });
    }
  }

  if (response.status === 401 && !isAuthAttempt && !silent) {
    localStorage.removeItem('ss_token');
    localStorage.removeItem('ss_user');
    window.dispatchEvent(new Event('ss:unauthorized'));
  }

  if (raw) {
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new ApiError(err.error || 'Request failed', response.status, err);
    }
    return response;
  }

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(data?.error || `Request failed (${response.status})`, response.status, data);
  }
  return data;
}

export const api = {
  get: (path, opts) => request(path, opts),
  post: (path, body, opts) => request(path, { ...opts, method: 'POST', body }),
  patch: (path, body, opts) => request(path, { ...opts, method: 'PATCH', body }),
  put: (path, body, opts) => request(path, { ...opts, method: 'PUT', body }),
  delete: (path, opts) => request(path, { method: 'DELETE', ...opts }),
  raw: (path, opts) => request(path, { ...opts, raw: true }),
  async download(path, filename) {
    const response = await request(path, { raw: true });
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename || 'export.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },
};

export default api;
