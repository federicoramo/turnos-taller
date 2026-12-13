import { useState, useEffect } from 'react';
import { useAuth } from '../AuthContext';
import { getBusinessSettings, updateBusinessSettings, getHolidays, createHoliday, deleteHoliday, getTimeBlocks, createTimeBlock, deleteTimeBlock, getStaffUsers, createStaffUser, updateStaffUser, deleteStaffUser, getProfessionals } from '../api';
import { format } from 'date-fns';

export function AdminSettingsPage() {
  const { staffUser } = useAuth();
  const [tab, setTab] = useState('business');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');

  // Business settings
  const [businessSettings, setBusinessSettings] = useState({
    name: '',
    timezone: 'America/Argentina/Buenos_Aires',
    bufferMinutes: 0,
    cancellationLeadMinutes: 1440,
    reminderLeadMinutes: [2880, 120],
  });

  // Holidays
  const [holidays, setHolidays] = useState([]);
  const [newHoliday, setNewHoliday] = useState({ date: '', name: '' });

  // Time blocks
  const [timeBlocks, setTimeBlocks] = useState([]);
  const [newTimeBlock, setNewTimeBlock] = useState({
    professionalId: '',
    startsAt: '',
    endsAt: '',
    reason: '',
  });

  // Staff users
  const [staffUsers, setStaffUsers] = useState([]);
  const [newStaffUser, setNewStaffUser] = useState({
    email: '',
    password: '',
    role: 'recepcionista',
    professionalId: '',
  });

  // Professionals for dropdowns
  const [professionals, setProfessionals] = useState([]);

  useEffect(() => {
    loadBusinessSettings();
    loadHolidays();
    loadTimeBlocks();
    loadStaffUsers();
    loadProfessionals();
  }, []);

  const loadBusinessSettings = async () => {
    try {
      const { data } = await getBusinessSettings();
      setBusinessSettings(data);
    } catch (err) {
      console.error('Error loading business settings:', err);
    }
  };

  const loadHolidays = async () => {
    try {
      const { data } = await getHolidays();
      setHolidays(data);
    } catch (err) {
      console.error('Error loading holidays:', err);
    }
  };

  const loadTimeBlocks = async () => {
    try {
      const from = new Date().toISOString();
      const to = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const { data } = await getTimeBlocks(null, from, to);
      setTimeBlocks(data);
    } catch (err) {
      console.error('Error loading time blocks:', err);
    }
  };

  const loadStaffUsers = async () => {
    try {
      const { data } = await getStaffUsers();
      setStaffUsers(data);
    } catch (err) {
      console.error('Error loading staff users:', err);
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

  const handleBusinessSettingsSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setMessage('');
    try {
      await updateBusinessSettings(businessSettings);
      setMessage('Configuración guardada correctamente');
    } catch (err) {
      setMessage('Error al guardar: ' + (err.response?.data?.message || err.message));
    } finally {
      setLoading(false);
    }
  };

  const handleHolidaySubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      await createHoliday(newHoliday);
      setNewHoliday({ date: '', name: '' });
      await loadHolidays();
    } catch (err) {
      setMessage('Error al crear feriado: ' + (err.response?.data?.message || err.message));
    } finally {
      setLoading(false);
    }
  };

  const handleTimeBlockSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      await createTimeBlock(newTimeBlock);
      setNewTimeBlock({ professionalId: '', startsAt: '', endsAt: '', reason: '' });
      await loadTimeBlocks();
    } catch (err) {
      setMessage('Error al crear bloqueo: ' + (err.response?.data?.message || err.message));
    } finally {
      setLoading(false);
    }
  };

  const handleStaffUserSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      await createStaffUser(newStaffUser);
      setNewStaffUser({ email: '', password: '', role: 'recepcionista', professionalId: '' });
      await loadStaffUsers();
    } catch (err) {
      setMessage('Error al crear usuario: ' + (err.response?.data?.message || err.message));
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteHoliday = async (id) => {
    if (!confirm('¿Eliminar este feriado?')) return;
    try {
      await deleteHoliday(id);
      await loadHolidays();
    } catch (err) {
      setMessage('Error al eliminar: ' + (err.response?.data?.message || err.message));
    }
  };

  const handleDeleteTimeBlock = async (id) => {
    if (!confirm('¿Eliminar este bloqueo?')) return;
    try {
      await deleteTimeBlock(id);
      await loadTimeBlocks();
    } catch (err) {
      setMessage('Error al eliminar: ' + (err.response?.data?.message || err.message));
    }
  };

  const handleDeleteStaffUser = async (id) => {
    if (!confirm('¿Eliminar este usuario staff?')) return;
    try {
      await deleteStaffUser(id);
      await loadStaffUsers();
    } catch (err) {
      setMessage('Error al eliminar: ' + (err.response?.data?.message || err.message));
    }
  };

  if (staffUser.role !== 'administrador') {
    return (
      <div className="app staff-dashboard">
        <header className="header">
          <div className="container header-content">
            <h1>Panel Staff</h1>
            <div className="header-right">
              <span>{staffUser.email} ({staffUser.role})</span>
            </div>
          </div>
        </header>
        <main className="main">
          <div className="container">
            <div className="card">
              <h2>Acceso denegado</h2>
              <p>Solo los administradores pueden acceder a la configuración.</p>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="app staff-dashboard">
      <header className="header">
        <div className="container header-content">
          <h1>Configuración</h1>
          <div className="header-right">
            <span>{staffUser.email} (admin)</span>
          </div>
        </div>
      </header>

      <main className="main">
        <div className="container">
          <div className="settings-tabs">
            <button className={tab === 'business' ? 'active' : ''} onClick={() => setTab('business')}>
              Negocio
            </button>
            <button className={tab === 'holidays' ? 'active' : ''} onClick={() => setTab('holidays')}>
              Feriados
            </button>
            <button className={tab === 'timeblocks' ? 'active' : ''} onClick={() => setTab('timeblocks')}>
              Bloqueos
            </button>
            <button className={tab === 'staff' ? 'active' : ''} onClick={() => setTab('staff')}>
              Usuarios Staff
            </button>
          </div>

          {message && <div className="alert success">{message}</div>}

          {tab === 'business' && (
            <form onSubmit={handleBusinessSettingsSubmit} className="card form">
              <h2>Configuración del Negocio</h2>
              <div className="form-group">
                <label>Nombre</label>
                <input
                  type="text"
                  value={businessSettings.name}
                  onChange={(e) => setBusinessSettings({ ...businessSettings, name: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label>Zona horaria</label>
                <select
                  value={businessSettings.timezone}
                  onChange={(e) => setBusinessSettings({ ...businessSettings, timezone: e.target.value })}
                >
                  <option value="America/Argentina/Buenos_Aires">Buenos Aires (GMT-3)</option>
                  <option value="America/Argentina/Cordoba">Córdoba (GMT-3)</option>
                  <option value="America/Argentina/Mendoza">Mendoza (GMT-3)</option>
                  <option value="America/Argentina/Salta">Salta (GMT-3)</option>
                  <option value="America/Argentina/San_Juan">San Juan (GMT-3)</option>
                  <option value="America/Argentina/Ushuaia">Ushuaia (GMT-3)</option>
                </select>
              </div>
              <div className="form-group">
                <label>Margen entre turnos (minutos)</label>
                <input
                  type="number"
                  value={businessSettings.bufferMinutes}
                  onChange={(e) => setBusinessSettings({ ...businessSettings, bufferMinutes: Number(e.target.value) })}
                  min="0"
                  max="60"
                />
              </div>
              <div className="form-group">
                <label>Anticipación mínima para cancelar (minutos)</label>
                <input
                  type="number"
                  value={businessSettings.cancellationLeadMinutes}
                  onChange={(e) => setBusinessSettings({ ...businessSettings, cancellationLeadMinutes: Number(e.target.value) })}
                  min="0"
                  max="10080"
                />
              </div>
              <div className="form-group">
                <label>Recordatorios (minutos antes, separados por coma)</label>
                <input
                  type="text"
                  value={businessSettings.reminderLeadMinutes.join(', ')}
                  onChange={(e) => setBusinessSettings({
                    ...businessSettings,
                    reminderLeadMinutes: e.target.value.split(',').map(s => Number(s.trim())).filter(n => !isNaN(n))
                  })}
                />
                <small>Ejemplo: 2880, 120 (48h y 2h)</small>
              </div>
              <button type="submit" className="btn-primary" disabled={loading}>
                {loading ? 'Guardando...' : 'Guardar configuración'}
              </button>
            </form>
          )}

          {tab === 'holidays' && (
            <div className="card">
              <h2>Feriados</h2>
              <form onSubmit={handleHolidaySubmit} className="form-inline">
                <input
                  type="date"
                  value={newHoliday.date}
                  onChange={(e) => setNewHoliday({ ...newHoliday, date: e.target.value })}
                  required
                />
                <input
                  type="text"
                  placeholder="Nombre del feriado"
                  value={newHoliday.name}
                  onChange={(e) => setNewHoliday({ ...newHoliday, name: e.target.value })}
                  required
                />
                <button type="submit" className="btn-primary">Agregar</button>
              </form>
              <ul className="list">
                {holidays.map((h) => (
                  <li key={h.id}>
                    {format(new Date(h.date), 'dd/MM/yyyy')} - {h.name}
                    <button className="btn-danger btn-sm" onClick={() => handleDeleteHoliday(h.id)}>Eliminar</button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {tab === 'timeblocks' && (
            <div className="card">
              <h2>Bloqueos de agenda</h2>
              <form onSubmit={handleTimeBlockSubmit} className="form-inline">
                <select
                  value={newTimeBlock.professionalId}
                  onChange={(e) => setNewTimeBlock({ ...newTimeBlock, professionalId: e.target.value })}
                  required
                >
                  <option value="">Profesional</option>
                  {professionals.map((p) => (
                    <option key={p.id} value={p.id}>{p.fullName}</option>
                  ))}
                </select>
                <input
                  type="datetime-local"
                  value={newTimeBlock.startsAt}
                  onChange={(e) => setNewTimeBlock({ ...newTimeBlock, startsAt: e.target.value })}
                  required
                />
                <input
                  type="datetime-local"
                  value={newTimeBlock.endsAt}
                  onChange={(e) => setNewTimeBlock({ ...newTimeBlock, endsAt: e.target.value })}
                  required
                />
                <input
                  type="text"
                  placeholder="Motivo (opcional)"
                  value={newTimeBlock.reason}
                  onChange={(e) => setNewTimeBlock({ ...newTimeBlock, reason: e.target.value })}
                />
                <button type="submit" className="btn-primary">Agregar</button>
              </form>
              <ul className="list">
                {timeBlocks.map((b) => (
                  <li key={b.id}>
                    {format(new Date(b.startsAt), 'dd/MM/yyyy HH:mm')} - {format(new Date(b.endsAt), 'HH:mm')}
                    {b.professional && ` - ${b.professional.fullName}`}
                    {b.reason && ` (${b.reason})`}
                    <button className="btn-danger btn-sm" onClick={() => handleDeleteTimeBlock(b.id)}>Eliminar</button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {tab === 'staff' && (
            <div className="card">
              <h2>Usuarios Staff</h2>
              <form onSubmit={handleStaffUserSubmit} className="form-inline">
                <input
                  type="email"
                  placeholder="Email"
                  value={newStaffUser.email}
                  onChange={(e) => setNewStaffUser({ ...newStaffUser, email: e.target.value })}
                  required
                />
                <input
                  type="password"
                  placeholder="Contraseña"
                  value={newStaffUser.password}
                  onChange={(e) => setNewStaffUser({ ...newStaffUser, password: e.target.value })}
                  required
                />
                <select
                  value={newStaffUser.role}
                  onChange={(e) => setNewStaffUser({ ...newStaffUser, role: e.target.value })}
                >
                  <option value="recepcionista">Recepcionista</option>
                  <option value="profesional">Profesional</option>
                  <option value="administrador">Administrador</option>
                </select>
                <select
                  value={newStaffUser.professionalId}
                  onChange={(e) => setNewStaffUser({ ...newStaffUser, professionalId: e.target.value })}
                  disabled={newStaffUser.role !== 'profesional'}
                >
                  <option value="">Profesional (requerido para rol profesional)</option>
                  {professionals.map((p) => (
                    <option key={p.id} value={p.id}>{p.fullName}</option>
                  ))}
                </select>
                <button type="submit" className="btn-primary">Crear usuario</button>
              </form>
              <table className="table">
                <thead>
                  <tr>
                    <th>Email</th>
                    <th>Rol</th>
                    <th>Profesional</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {staffUsers.map((u) => (
                    <tr key={u.id}>
                      <td>{u.email}</td>
                      <td>{u.role}</td>
                      <td>{u.professional?.fullName || '-'}</td>
                      <td>
                        <button className="btn-danger btn-sm" onClick={() => handleDeleteStaffUser(u.id)}>Eliminar</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}