import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin from '@fullcalendar/interaction';
import { getAgenda, getAppointment, appointmentAction, getServices, getProfessionals, createStaffBooking } from '../api';
import { useAuth } from '../AuthContext';
import { format, addMinutes } from 'date-fns';
import { es } from 'date-fns/locale';
import { AppointmentModal } from '../components/AppointmentModal';
import { BookingModal } from '../components/BookingModal';

export function StaffDashboardPage() {
  const { staffUser, logoutStaff, refreshStaff } = useAuth();
  const [view, setView] = useState('calendar');
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedAppointment, setSelectedAppointment] = useState(null);
  const [showBookingModal, setShowBookingModal] = useState(false);
  const [services, setServices] = useState([]);
  const [professionals, setProfessionals] = useState([]);
  const [filters, setFilters] = useState({
    professionalId: '',
    status: '',
    from: format(new Date(), "yyyy-MM-dd"),
    to: format(addMinutes(new Date(), 7 * 24 * 60), "yyyy-MM-dd"),
  });

  const loadAppointments = useCallback(async () => {
    setLoading(true);
    try {
      const params = {
        from: new Date(filters.from).toISOString(),
        to: new Date(filters.to + 'T23:59:59').toISOString(),
      };
      if (filters.professionalId) params.professionalId = filters.professionalId;
      if (filters.status) params.status = filters.status;
      if (staffUser.role === 'profesional' && staffUser.professionalId) {
        params.professionalId = staffUser.professionalId;
      }

      const { data } = await getAgenda(params);
      setEvents(data.map((apt) => ({
        id: apt.id,
        title: `${apt.client?.fullName || 'Cliente'} - ${apt.service?.name || 'Servicio'}`,
        start: apt.startsAt,
        end: apt.endsAt,
        backgroundColor: getStatusColor(apt.status),
        borderColor: getStatusColor(apt.status),
        extendedProps: {
          status: apt.status,
          professionalId: apt.professionalId,
          professionalName: apt.professional?.fullName,
          clientName: apt.client?.fullName,
          clientPhone: apt.client?.phone,
          serviceName: apt.service?.name,
          durationMinutes: apt.durationMinutes,
          version: apt.version,
        },
      })));
    } catch (err) {
      console.error('Error loading appointments:', err);
    } finally {
      setLoading(false);
    }
  }, [filters, staffUser.role, staffUser.professionalId]);

  const loadServices = async () => {
    try {
      const { data } = await getServices();
      setServices(data.filter(s => s.active));
    } catch (err) {
      console.error('Error loading services:', err);
    }
  };

  const loadProfessionals = async () => {
    try {
      const { data } = await getProfessionals();
      setProfessionals(data.filter(p => p.active));
    } catch (err) {
      console.error('Error loading professionals:', err);
    }
  };

  useEffect(() => {
    loadAppointments();
    loadServices();
    loadProfessionals();
  }, [loadAppointments]);

  const getStatusColor = (status) => {
    const colors = {
      pendiente: '#f59e0b',
      confirmado: '#3b82f6',
      cancelado: '#ef4444',
      completado: '#22c55e',
      ausente: '#6b7280',
    };
    return colors[status] || '#3b82f6';
  };

  const handleEventClick = async (info) => {
    const aptId = info.event.id;
    try {
      const { data } = await getAppointment(aptId);
      setSelectedAppointment(data);
    } catch (err) {
      console.error('Error loading appointment:', err);
    }
  };

  const handleAppointmentAction = async (action, data = {}) => {
    if (!selectedAppointment) return;
    try {
      await appointmentAction(selectedAppointment.id, { action, ...data });
      await loadAppointments();
      setSelectedAppointment(null);
    } catch (err) {
      alert(err.response?.data?.message || 'Error al realizar la acción');
    }
  };

  const handleCreateBooking = async (bookingData) => {
    try {
      await createStaffBooking(bookingData);
      await loadAppointments();
      setShowBookingModal(false);
    } catch (err) {
      alert(err.response?.data?.message || 'Error al crear el turno');
    }
  };

  const canManageAll = staffUser.role === 'administrador' || staffUser.role === 'recepcionista';

  return (
    <div className="app staff-dashboard">
      <header className="header">
        <div className="container header-content">
          <h1>Panel Staff</h1>
          <div className="header-right">
            <span className="user-info">
              {staffUser.email} ({staffUser.role})
            </span>
            <button onClick={logoutStaff} className="btn-secondary">Salir</button>
            {canManageAll && (
              <Link to="/staff/settings" className="btn-link">Configuración</Link>
            )}
          </div>
        </div>
      </header>

      <main className="main">
        <div className="container">
          <div className="dashboard-tabs">
            <button
              className={view === 'calendar' ? 'active' : ''}
              onClick={() => setView('calendar')}
            >
              Calendario
            </button>
            <button
              className={view === 'list' ? 'active' : ''}
              onClick={() => setView('list')}
            >
              Lista
            </button>
            {canManageAll && (
              <button
                className={view === 'booking' ? 'active' : ''}
                onClick={() => setShowBookingModal(true)}
              >
                + Nuevo Turno
              </button>
            )}
          </div>

          {view === 'calendar' && (
            <div className="calendar-section">
              <div className="calendar-filters">
                <select
                  value={filters.professionalId}
                  onChange={(e) => setFilters({ ...filters, professionalId: e.target.value })}
                  disabled={staffUser.role === 'profesional'}
                >
                  <option value="">Todos los profesionales</option>
                  {professionals.map((p) => (
                    <option key={p.id} value={p.id}>{p.fullName}</option>
                  ))}
                </select>
                <select
                  value={filters.status}
                  onChange={(e) => setFilters({ ...filters, status: e.target.value })}
                >
                  <option value="">Todos los estados</option>
                  <option value="pendiente">Pendiente</option>
                  <option value="confirmado">Confirmado</option>
                  <option value="cancelado">Cancelado</option>
                  <option value="completado">Completado</option>
                  <option value="ausente">Ausente</option>
                </select>
                <input
                  type="date"
                  value={filters.from}
                  onChange={(e) => setFilters({ ...filters, from: e.target.value })}
                />
                <input
                  type="date"
                  value={filters.to}
                  onChange={(e) => setFilters({ ...filters, to: e.target.value })}
                />
                <button onClick={loadAppointments} className="btn-secondary" disabled={loading}>
                  Filtrar
                </button>
              </div>
              <FullCalendar
                plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
                initialView="timeGridWeek"
                headerToolbar={{
                  left: 'prev,next today',
                  center: 'title',
                  right: 'timeGridWeek,timeGridDay,dayGridMonth',
                }}
                events={events}
                height="auto"
                locale="es"
                allDayText="Todo el día"
                slotLabelFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
                eventClick={handleEventClick}
                eventTimeFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
                slotMinTime="07:00:00"
                slotMaxTime="22:00:00"
                businessHours={{
                  daysOfWeek: [1, 2, 3, 4, 5, 6],
                  startTime: '08:00',
                  endTime: '20:00',
                }}
              />
            </div>
          )}

          {view === 'list' && (
            <div className="list-section">
              <div className="calendar-filters">
                <select
                  value={filters.professionalId}
                  onChange={(e) => setFilters({ ...filters, professionalId: e.target.value })}
                  disabled={staffUser.role === 'profesional'}
                >
                  <option value="">Todos los profesionales</option>
                  {professionals.map((p) => (
                    <option key={p.id} value={p.id}>{p.fullName}</option>
                  ))}
                </select>
                <select
                  value={filters.status}
                  onChange={(e) => setFilters({ ...filters, status: e.target.value })}
                >
                  <option value="">Todos los estados</option>
                  <option value="pendiente">Pendiente</option>
                  <option value="confirmado">Confirmado</option>
                  <option value="cancelado">Cancelado</option>
                  <option value="completado">Completado</option>
                  <option value="ausente">Ausente</option>
                </select>
                <input
                  type="date"
                  value={filters.from}
                  onChange={(e) => setFilters({ ...filters, from: e.target.value })}
                />
                <input
                  type="date"
                  value={filters.to}
                  onChange={(e) => setFilters({ ...filters, to: e.target.value })}
                />
                <button onClick={loadAppointments} className="btn-secondary" disabled={loading}>
                  Filtrar
                </button>
              </div>
              <div className="appointments-table-container">
                <table className="appointments-table">
                  <thead>
                    <tr>
                      <th>Cliente</th>
                      <th>Profesional</th>
                      <th>Servicio</th>
                      <th>Fecha</th>
                      <th>Hora</th>
                      <th>Estado</th>
                      <th>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((event) => (
                      <tr key={event.id}>
                        <td>{event.extendedProps.clientName}</td>
                        <td>{event.extendedProps.professionalName}</td>
                        <td>{event.extendedProps.serviceName}</td>
                        <td>{format(new Date(event.start), "dd/MM/yyyy", { locale: es })}</td>
                        <td>{format(new Date(event.start), "HH:mm", { locale: es })}</td>
                        <td>
                          <span className={`status-badge ${event.extendedProps.status}`}>
                            {event.extendedProps.status}
                          </span>
                        </td>
                        <td>
                          <button
                            className="btn-icon"
                            onClick={() => handleEventClick({ event })}
                            title="Ver detalles"
                          >
                            👁
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </main>

      {selectedAppointment && (
        <AppointmentModal
          appointment={selectedAppointment}
          onClose={() => setSelectedAppointment(null)}
          onAction={handleAppointmentAction}
          currentUser={staffUser}
        />
      )}

      {showBookingModal && (
        <BookingModal
          onClose={() => setShowBookingModal(false)}
          onSubmit={handleCreateBooking}
          services={services}
          professionals={professionals}
          currentUser={staffUser}
        />
      )}
    </div>
  );
}