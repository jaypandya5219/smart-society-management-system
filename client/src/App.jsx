import React from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useApp } from './context/AppContext';
import { LoadingScreen, Toaster, EmptyState, Button } from './components/ui';
import Layout from './components/Layout';
import Login from './pages/auth/Login';
import Register from './pages/auth/Register';

import Dashboard from './pages/Dashboard';
import Visitors from './pages/Visitors';
import Gate from './pages/Gate';
import Billing from './pages/Billing';
import Complaints from './pages/Complaints';
import Notices from './pages/Notices';
import Amenities from './pages/Amenities';
import Community from './pages/Community';
import Polls from './pages/Polls';
import Parking from './pages/Parking';
import Emergency from './pages/Emergency';
import Patrol from './pages/Patrol';
import Residents from './pages/Residents';
import Flats from './pages/Flats';
import Analytics from './pages/Analytics';
import Security from './pages/Security';
import Societies from './pages/Societies';
import Audit from './pages/Audit';
import Assistant from './pages/Assistant';
import Notifications from './pages/Notifications';
import Profile from './pages/Profile';

function Protected({ children }) {
  const { isAuthenticated, booting } = useApp();
  const location = useLocation();
  if (booting) return <LoadingScreen />;
  if (!isAuthenticated) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return children;
}

function RoleGate({ roles, children }) {
  const { user } = useApp();
  if (!roles.includes(user?.role)) return <Navigate to="/app/dashboard" replace />;
  return children;
}

function PublicOnly({ children }) {
  const { isAuthenticated, booting } = useApp();
  if (booting) return <LoadingScreen />;
  if (isAuthenticated) return <Navigate to="/app/dashboard" replace />;
  return children;
}

function NotFound() {
  const { isAuthenticated } = useApp();
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f4f7f5] p-6">
      <div className="card max-w-md w-full p-8 text-center">
        <p className="text-6xl font-extrabold tracking-tight text-brand-700">404</p>
        <h1 className="mt-3 text-xl font-extrabold text-slate-900">This page wandered off</h1>
        <p className="mt-2 text-sm text-slate-500">The page you are looking for does not exist or was moved.</p>
        <Button className="mt-5" onClick={() => { window.location.href = isAuthenticated ? '/app/dashboard' : '/login'; }}>
          Take me home
        </Button>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <>
      <Routes>
        <Route path="/" element={<Navigate to="/login" replace />} />
        <Route path="/login" element={<PublicOnly><Login /></PublicOnly>} />
        <Route path="/register" element={<PublicOnly><Register /></PublicOnly>} />

        <Route
          path="/app"
          element={
            <Protected>
              <Layout />
            </Protected>
          }
        >
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="visitors" element={<Visitors />} />
          <Route path="gate" element={<RoleGate roles={['guard', 'admin']}><Gate /></RoleGate>} />
          <Route path="billing" element={<RoleGate roles={['resident', 'tenant', 'admin', 'committee']}><Billing /></RoleGate>} />
          <Route path="complaints" element={<RoleGate roles={['resident', 'tenant', 'admin', 'committee']}><Complaints /></RoleGate>} />
          <Route path="notices" element={<Notices />} />
          <Route path="amenities" element={<RoleGate roles={['resident', 'tenant', 'admin', 'committee']}><Amenities /></RoleGate>} />
          <Route path="community" element={<RoleGate roles={['resident', 'tenant', 'admin', 'committee']}><Community /></RoleGate>} />
          <Route path="polls" element={<RoleGate roles={['resident', 'tenant', 'admin', 'committee']}><Polls /></RoleGate>} />
          <Route path="parking" element={<RoleGate roles={['resident', 'tenant', 'admin', 'committee', 'guard']}><Parking /></RoleGate>} />
          <Route path="emergency" element={<Emergency />} />
          <Route path="patrol" element={<RoleGate roles={['guard']}><Patrol /></RoleGate>} />
          <Route path="residents" element={<RoleGate roles={['admin', 'committee']}><Residents /></RoleGate>} />
          <Route path="flats" element={<RoleGate roles={['admin', 'committee']}><Flats /></RoleGate>} />
          <Route path="analytics" element={<RoleGate roles={['admin', 'committee']}><Analytics /></RoleGate>} />
          <Route path="security" element={<RoleGate roles={['admin', 'committee']}><Security /></RoleGate>} />
          <Route path="societies" element={<RoleGate roles={['superadmin']}><Societies /></RoleGate>} />
          <Route path="audit" element={<RoleGate roles={['admin', 'committee', 'superadmin']}><Audit /></RoleGate>} />
          <Route path="assistant" element={<Assistant />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="profile" element={<Profile />} />
        </Route>

        <Route path="*" element={<NotFound />} />
      </Routes>
      <Toaster />
    </>
  );
}
