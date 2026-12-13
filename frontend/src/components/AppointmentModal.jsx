import { useState } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';

export function AppointmentModal({ appointment, onClose, onAction, currentUser }) {
  const [actionLoading, setActionLoading] = useState(null);

  const canConfirm = appointment.status === 'pendiente';
  const canCancel = ['pendiente', 'confirmado'].includes(appointment.status);
  const canReschedule = ['pendiente', 'confirmado'].includes(appointment.status);
  const canComplete = appointment.status === 'confirmado' && new Date(appointment.startsAt) <= new Date();
  const canMarkAbsent = appointment.status === 'confirmado' && new Date(appointment.startsAt) < new Date();

  const isOwnAppointment = currentUser.professionalId === appointment.professionalId;
  const isAdminOrReception = ['administrador', 'recepcionista'].includes(currentUser.role);

  const handleAction = async (action, extraData = {}) => {
    if (!canPerform(action)) return;
    setActionLoading(action);
    try {
      await onAction(action, extraData);
    } finally {
      setActionLoading(null);
    }
  };

  const canPerform = (action) => {
    if (!isAdminOrReception && !isOwnAppointment) return false;
    switch (action) {
      case 'confirmar': return canConfirm;
      case 'cancelar': return canCancel;
      case 'reprogramar': return canReschedule;
      case 'completar': return canComplete;
      case 'ausente': return canMarkAbsent;
      default: return false;
    }
  };

  if (!appointment) return null;

  const formatDateTime = (dateStr) => {
    return format(new Date(dateStr), "EEEE d 'de' MMMM 'a las' HH:mm", { locale: es });
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Turno #{appointment.id.slice(0, 8)}</h2>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>
        <div className="modal-body">
          <div className="detail-row">
            <strong>Cliente:</strong> {appointment.client?.fullName}
          </div>
          <div className="detail-row">
            <strong>Email:</strong> {appointment.client?.email}
          </div>
          <div className="detail-row">
            <strong>Teléfono:</strong> {appointment.client?.phone}
          </div>
          <div className="detail-row">
            <strong>Profesional:</strong> {appointment.professional?.fullName}
          </div>
          <div className="detail-row">
            <strong>Servicio:</strong> {appointment.service?.name}
          </div>
          <div className="detail-row">
            <strong>Fecha y hora:</strong> {formatDateTime(appointment.startsAt)}
          </div>
          <div className="detail-row">
            <strong>Duración:</strong> {appointment.durationMinutes} min
          </div>
          <div className="detail-row">
            <strong>Estado:</strong>
            <span className={`status-badge ${appointment.status}`}>{appointment.status}</span>
          </div>
          <div className="detail-row">
            <strong>Versión:</strong> {appointment.version}
          </div>
          {appointment.notes && (
            <div className="detail-row">
              <strong>Notas:</strong> {appointment.notes}
            </div>
          )}

          <div className="modal-actions">
            {canPerform('confirmar') && (
              <button
                className="btn-primary"
                onClick={() => handleAction('confirmar')}
                disabled={actionLoading === 'confirmar'}
              >
                {actionLoading === 'confirmar' ? 'Confirmando...' : 'Confirmar'}
              </button>
            )}
            {canPerform('reprogramar') && (
              <button
                className="btn-secondary"
                onClick={() => handleAction('reprogramar', { startsAt: prompt('Nueva fecha y hora (ISO):') })}
                disabled={actionLoading === 'reprogramar'}
              >
                {actionLoading === 'reprogramar' ? 'Reprogramando...' : 'Reprogramar'}
              </button>
            )}
            {canPerform('cancelar') && (
              <button
                className="btn-danger"
                onClick={() => {
                  const reason = prompt('Motivo de cancelación (opcional):');
                  handleAction('cancelar', { reason });
                }}
                disabled={actionLoading === 'cancelar'}
              >
                {actionLoading === 'cancelar' ? 'Cancelando...' : 'Cancelar'}
              </button>
            )}
            {canPerform('completar') && (
              <button
                className="btn-success"
                onClick={() => handleAction('completar')}
                disabled={actionLoading === 'completar'}
              >
                {actionLoading === 'completar' ? 'Completando...' : 'Marcar completado'}
              </button>
            )}
            {canPerform('ausente') && (
              <button
                className="btn-warning"
                onClick={() => handleAction('ausente')}
                disabled={actionLoading === 'ausente'}
              >
                {actionLoading === 'ausente' ? 'Marcando...' : 'Marcar ausente'}
              </button>
            )}
            <button className="btn-link" onClick={onClose}>Cerrar</button>
          </div>
        </div>
      </div>
    </div>
  );
}