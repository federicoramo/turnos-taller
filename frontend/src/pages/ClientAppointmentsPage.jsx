import { useState, useEffect } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { previewToken, getAppointment } from '../api';
import { useAuth } from '../AuthContext';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';

export function ClientAppointmentsPage() {
  const [searchParams] = useSearchParams();
  const [appointments, setAppointments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { clientUser, clientToken, logoutClient } = useAuth();

  useEffect(() => {
    const loadAppointments = async () => {
      const token = searchParams.get('token') || clientToken;
      if (!token) {
        setError('No hay token de acceso. Solicitá un enlace mágico por email.');
        setLoading(false);
        return;
      }

      try {
        // First verify the token works
        await previewToken(token);
        
        // If we have a client user, we could fetch their appointments
        // For now, we'll show the appointment associated with the token
        // The token preview should give us the appointment ID
      } catch (err) {
        setError('Token inválido o expirado');
      } finally {
        setLoading(false);
      }
    };

    loadAppointments();
  }, [searchParams, clientToken]);

  const formatDateTime = (dateStr, timeStr) => {
    return format(new Date(`${dateStr}T${timeStr}`), "EEEE d 'de' MMMM 'a las' HH:mm", { locale: es });
  };

  if (loading) {
    return (
      <div className="app auth-page">
        <div className="card loading">
          <div className="spinner"></div>
          <p>Cargando tus turnos...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <header className="header">
        <div className="container">
          <h1>Mis Turnos</h1>
          <nav>
            <button onClick={logoutClient} className="btn-link">Cerrar sesión</button>
          </nav>
        </div>
      </header>

      <main className="main">
        <div className="container">
          {error && <div className="alert error">{error}</div>}

          {appointments.length === 0 && !error && (
            <div className="card empty">
              <p>No tenés turnos próximos.</p>
              <Link to="/" className="btn-primary">Reservar un turno</Link>
            </div>
          )}

          <div className="appointments-list">
            {appointments.map((apt) => (
              <article key={apt.id} className={`card appointment ${apt.status}`}>
                <div className="appointment-header">
                  <h3>{apt.service?.name || 'Servicio'}</h3>
                  <span className={`status-badge ${apt.status}`}>{apt.status}</span>
                </div>
                <div className="appointment-details">
                  <p><strong>Profesional:</strong> {apt.professional?.fullName}</p>
                  <p><strong>Fecha y hora:</strong> {formatDateTime(apt.startsAt?.split('T')[0], apt.startsAt?.split('T')[1]?.slice(0,5))}</p>
                  <p><strong>Duración:</strong> {apt.durationMinutes} min</p>
                </div>
                <div className="appointment-actions">
                  {/* Actions would require token - implement with management token */}
                </div>
              </article>
            ))}
          </div>

          <div className="text-center">
            <Link to="/" className="btn-link">← Volver al inicio</Link>
          </div>
        </div>
      </main>
    </div>
  );
}