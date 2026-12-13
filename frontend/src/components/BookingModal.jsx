import { useState } from 'react';
import { format } from 'date-fns';

export function BookingModal({ onClose, onSubmit, services, professionals, currentUser }) {
  const [form, setForm] = useState({
    clientId: '',
    professionalId: '',
    serviceId: '',
    startsAt: '',
    notes: '',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const filteredProfessionals = professionals.filter(p =>
    services.some(s => s.id === form.serviceId) &&
    p.services?.some(s => s.id === form.serviceId)
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.clientId || !form.professionalId || !form.serviceId || !form.startsAt) {
      setError('Completá todos los campos obligatorios');
      return;
    }
    setLoading(true);
    setError('');
    try {
      await onSubmit(form);
    } catch (err) {
      setError(err.response?.data?.message || 'Error al crear el turno');
    } finally {
      setLoading(false);
    }
  };

  const today = format(new Date(), "yyyy-MM-dd'T'HH:mm");

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Nuevo Turno</h2>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit} className="modal-body form">
          {error && <p className="error">{error}</p>}
          
          <div className="form-group">
            <label>Cliente *</label>
            <select
              value={form.clientId}
              onChange={(e) => setForm({ ...form, clientId: e.target.value })}
              required
            >
              <option value="">Seleccionar cliente...</option>
              {/* In a real app, you'd fetch clients from API */}
              <option value="new">+ Nuevo cliente</option>
            </select>
            <small>Nota: La gestión de clientes se hace desde Configuración</small>
          </div>

          <div className="form-group">
            <label>Servicio *</label>
            <select
              value={form.serviceId}
              onChange={(e) => setForm({ ...form, serviceId: e.target.value, professionalId: '' })}
              required
            >
              <option value="">Seleccionar servicio...</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.durationMinutes} min) - ${s.priceCents / 100}
                </option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label>Profesional *</label>
            <select
              value={form.professionalId}
              onChange={(e) => setForm({ ...form, professionalId: e.target.value })}
              required
              disabled={!form.serviceId}
            >
              <option value="">Seleccionar profesional...</option>
              {filteredProfessionals.map((p) => (
                <option key={p.id} value={p.id}>{p.fullName}</option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label>Fecha y hora *</label>
            <input
              type="datetime-local"
              value={form.startsAt}
              onChange={(e) => setForm({ ...form, startsAt: e.target.value })}
              min={today}
              required
            />
          </div>

          <div className="form-group">
            <label>Notas</label>
            <textarea
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              rows={3}
            />
          </div>

          <div className="modal-actions">
            <button type="submit" className="btn-primary" disabled={loading}>
              {loading ? 'Guardando...' : 'Crear turno'}
            </button>
            <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
          </div>
        </form>
      </div>
    </div>
  );
}