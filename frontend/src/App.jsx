import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { ThemeProvider } from './context/ThemeContext.jsx';

// Each role screen is its own chunk: a student on a phone never downloads the admin console.
const AuthPage = lazy(() => import('./pages/auth/AuthPage.jsx'));
const StudentDashboard = lazy(() => import('./pages/student/StudentDashboard.jsx'));
const DriverDashboard = lazy(() => import('./pages/driver/DriverDashboard.jsx'));
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard.jsx'));

function FullScreenLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F4F7FB] dark:bg-slate-950">
      <div className="text-center">
        <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-brand-600 border-t-transparent" />
        <p className="mt-3 text-sm font-semibold text-slate-600 dark:text-slate-300">Loading CampusRide...</p>
      </div>
    </div>
  );
}

function RoleGate({ allowedRoles, children }) {
  const { user, loading } = useAuth();
  if (loading) return <FullScreenLoader />;
  if (!user) return <Navigate to="/login" replace />;
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to={`/${user.role}`} replace />;
  }
  return children;
}

function RootRedirect() {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={`/${user.role}`} replace />;
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <Suspense fallback={<FullScreenLoader />}>
          <Routes>
            <Route path="/" element={<RootRedirect />} />
            <Route
              path="/login"
              element={
                <PublicOnly>
                  <AuthPage />
                </PublicOnly>
              }
            />
            <Route
              path="/student"
              element={
                <RoleGate allowedRoles={['student']}>
                  <StudentDashboard />
                </RoleGate>
              }
            />
            <Route
              path="/driver"
              element={
                <RoleGate allowedRoles={['driver']}>
                  <DriverDashboard />
                </RoleGate>
              }
            />
            <Route
              path="/admin"
              element={
                <RoleGate allowedRoles={['admin']}>
                  <AdminDashboard />
                </RoleGate>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}

function PublicOnly({ children }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (user) return <Navigate to={`/${user.role}`} replace />;
  return children;
}
