import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './AuthContext';
import { PublicPage } from './pages/PublicPage';
import { MagicLinkPage } from './pages/MagicLinkPage';
import { ClientAppointmentsPage } from './pages/ClientAppointmentsPage';
import { StaffLoginPage } from './pages/StaffLoginPage';
import { StaffDashboardPage } from './pages/StaffDashboardPage';
import { AdminSettingsPage } from './pages/AdminSettingsPage';
import './App.css';
import '@fullcalendar/react/skeleton.css';
import '@fullcalendar/react/themes/classic/theme.css';

function ProtectedStaffRoute({ children }) {
  const { staffUser, staffLoading } = useAuth();
  if (staffLoading) return <div className="loading">Cargando...</div>;
  if (!staffUser) return <Navigate to="/staff/login" replace />;
  return children;
}

function AdminOnlyRoute({ children }) {
  const { staffUser } = useAuth();
  if (!staffUser || staffUser.role !== 'administrador') {
    return <Navigate to="/staff" replace />;
  }
  return children;
}

function AppRoutes() {
  return (
    <Routes>
      {/* Public routes */}
      <Route path="/" element={<PublicPage />} />
      <Route path="/magic-link" element={<MagicLinkPage />} />
      <Route path="/mi-turno" element={<ClientAppointmentsPage />} />

      {/* Staff routes */}
      <Route path="/staff/login" element={<StaffLoginPage />} />
      <Route
        path="/staff/*"
        element={
          <ProtectedStaffRoute>
            <Routes>
              <Route path="" element={<StaffDashboardPage />} />
              <Route path="settings" element={<AdminSettingsPage />} />
            </Routes>
          </ProtectedStaffRoute>
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}