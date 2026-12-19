import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import api from '../lib/api';

const AppContext = createContext(null);

function readStored(key, fallback = null) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

export function AppProvider({ children }) {
  const [user, setUser] = useState(() => readStored('ss_user'));
  const [booting, setBooting] = useState(true);
  const [appConfig, setAppConfig] = useState({
    demoMode: false,
    payment: { provider: 'demo', razorpayEnabled: false, razorpayKeyId: null },
    mediaStorage: 'disk',
  });
  const [toasts, setToasts] = useState([]);
  const [unread, setUnread] = useState(0);
  const [socket, setSocket] = useState(null);
  const [visitorPulse, setVisitorPulse] = useState(0);
  const [systemPulse, setSystemPulse] = useState(0);
  const toastTimers = useRef({});

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    if (toastTimers.current[id]) {
      clearTimeout(toastTimers.current[id]);
      delete toastTimers.current[id];
    }
  }, []);

  const toast = useCallback(
    (message, type = 'success', options = {}) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-4), { id, message, type, title: options.title }]);
      toastTimers.current[id] = setTimeout(() => dismissToast(id), options.duration || (type === 'error' ? 6500 : 4200));
    },
    [dismissToast]
  );

  const clearSession = useCallback(() => {
    localStorage.removeItem('ss_token');
    localStorage.removeItem('ss_user');
    setUser(null);
    setUnread(0);
  }, []);

  const applySession = useCallback((data) => {
    localStorage.removeItem('ss_token');
    localStorage.setItem('ss_user', JSON.stringify(data.user));
    setUser(data.user);
    setUnread(data.user?.unread_notifications || 0);
  }, []);

  const login = useCallback(
    async (email, password) => {
      const data = await api.post('/auth/login', { email, password });
      applySession(data);
      toast(`Welcome back, ${data.user.name.split(' ')[0]}!`, 'success');
      return data.user;
    },
    [applySession, toast]
  );

  const loginWithOtp = useCallback(
    async (target, code) => {
      const data = await api.post('/auth/otp/verify', { target, code });
      applySession(data);
      toast(`Welcome back, ${data.user.name.split(' ')[0]}!`, 'success');
      return data.user;
    },
    [applySession, toast]
  );

  const register = useCallback(
    async (payload) => {
      const data = await api.post('/auth/register', payload);
      applySession(data);
      toast('Account created. Welcome to your society!', 'success');
      return data.user;
    },
    [applySession, toast]
  );

  const logout = useCallback(
    async (silent = false) => {
      try {
        await api.post('/auth/logout');
      } catch {
        /* ignore network issues during logout */
      }
      clearSession();
      if (!silent) toast('You have been signed out', 'info');
    },
    [clearSession, toast]
  );

  const switchSociety = useCallback(
    async (societyId) => {
      const data = await api.post('/auth/switch-society', { society_id: Number(societyId) });
      applySession(data);
      setSystemPulse((p) => p + 1);
      toast(`Switched to ${data.user.society_name}`, 'success');
      return data.user;
    },
    [applySession, toast]
  );

  const refreshUser = useCallback(async () => {
    try {
      const data = await api.get('/auth/me');
      setUser(data.user);
      setUnread(data.user.unread_notifications || 0);
      localStorage.setItem('ss_user', JSON.stringify(data.user));
      return data.user;
    } catch {
      return null;
    }
  }, []);

  const updateUser = useCallback((patch) => {
    setUser((prev) => {
      const next = { ...(prev || {}), ...patch };
      localStorage.setItem('ss_user', JSON.stringify(next));
      return next;
    });
  }, []);

  const refreshUnread = useCallback(async () => {
    if (!user) return;
    try {
      const data = await api.get('/notifications?limit=1');
      setUnread(data.unread || 0);
    } catch {
      /* ignore */
    }
  }, [user]);

  const markAllRead = useCallback(async () => {
    await api.post('/notifications/read-all');
    setUnread(0);
  }, []);

  const markRead = useCallback(async (id) => {
    await api.post(`/notifications/${id}/read`);
    setUnread((n) => Math.max(0, n - 1));
  }, []);

  // Load public server configuration and restore cookie session on mount.
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const cfg = await api.get('/auth/config', { silent: true });
        if (mounted && cfg) setAppConfig(cfg);
      } catch {
        /* ignore */
      }
      try {
        const data = await api.get('/auth/me', { silent: true });
        if (!mounted) return;
        setUser(data.user);
        setUnread(data.user.unread_notifications || 0);
        localStorage.setItem('ss_user', JSON.stringify(data.user));
      } catch {
        if (mounted) clearSession();
      } finally {
        if (mounted) setBooting(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [clearSession]);

  useEffect(() => {
    const onUnauthorized = () => {
      clearSession();
      toast('Your session expired. Please sign in again.', 'error');
    };
    window.addEventListener('ss:unauthorized', onUnauthorized);
    return () => window.removeEventListener('ss:unauthorized', onUnauthorized);
  }, [clearSession, toast]);

  // Socket lifecycle driven by active HttpOnly cookie session
  useEffect(() => {
    if (!user?.id) {
      setSocket(null);
      return;
    }
    const url = import.meta.env.VITE_SOCKET_URL || window.location.origin;
    const s = io(url, {
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 8,
    });
    setSocket(s);

    s.on('notification:new', (notification) => {
      setUnread((n) => n + 1);
      setSystemPulse((p) => p + 1);
      const type = notification.priority === 'critical' || notification.priority === 'high' ? 'warning' : 'info';
      toast(notification.message || notification.title, type, { title: notification.title, duration: 6000 });
    });
    s.on('visitor:new', () => setVisitorPulse((p) => p + 1));
    s.on('visitor:approved', () => setVisitorPulse((p) => p + 1));
    s.on('visitor:rejected', () => setVisitorPulse((p) => p + 1));
    s.on('visitor:checkin', () => setVisitorPulse((p) => p + 1));
    s.on('visitor:checkout', () => setVisitorPulse((p) => p + 1));
    s.on('visitor:update', () => setVisitorPulse((p) => p + 1));
    s.on('sos:new', (alert) => {
      setSystemPulse((p) => p + 1);
      toast(`Emergency at ${alert.flat || alert.location}: ${alert.message}`, 'error', {
        title: '🚨 SOS ALERT',
        duration: 10000,
      });
    });
    s.on('sos:update', () => setSystemPulse((p) => p + 1));

    return () => {
      s.disconnect();
    };
  }, [user?.id, user?.society_id, toast]);

  const hasRole = useCallback((...roles) => roles.includes(user?.role), [user]);

  return (
    <AppContext.Provider
      value={{
        user,
        booting,
        appConfig,
        toasts,
        toast,
        dismissToast,
        login,
        loginWithOtp,
        register,
        logout,
        switchSociety,
        refreshUser,
        updateUser,
        unread,
        refreshUnread,
        markAllRead,
        markRead,
        socket,
        visitorPulse,
        systemPulse,
        hasRole,
        isAuthenticated: Boolean(user),
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
