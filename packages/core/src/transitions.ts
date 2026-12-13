/**
 * Máquina de estados de turnos y autorización por actor (reglas 1 y 12).
 * Estados: pendiente, confirmado, cancelado, completado, ausente.
 *
 * Transiciones permitidas:
 *   pendiente  --confirmar-->    confirmado
 *   pendiente  --cancelar-->     cancelado
 *   pendiente  --reprogramar-->  pendiente (cambia fecha, sube versión)
 *   confirmado --reprogramar-->  confirmado (cambia fecha, sube versión)
 *   confirmado --cancelar-->     cancelado
 *   confirmado --completar-->    completado
 *   confirmado --ausente-->      ausente
 *   cancelado / completado / ausente: terminales.
 *
 * Actores:
 *   - administrador/recepcionista (panel): todo, cualquier turno.
 *   - profesional (panel): todo sobre SUS turnos.
 *   - cliente (panel con magic link, o por token de gestión): confirmar /
 *     cancelar / reprogramar solo los suyos y solo hasta la anticipación
 *     de cancelación configurada (default 24 h, decisión del negocio).
 *     Nunca puede completar ni marcar ausente.
 */

export type AppointmentStatusName =
  | 'pendiente'
  | 'confirmado'
  | 'cancelado'
  | 'completado'
  | 'ausente';

export type AppointmentAction =
  | 'confirmar'
  | 'cancelar'
  | 'reprogramar'
  | 'completar'
  | 'ausente';

export type ActorRoleName = 'administrador' | 'recepcionista' | 'profesional' | 'cliente';

export interface ActorContext {
  role: ActorRoleName;
  clientId?: string | null;
  professionalId?: string | null;
}

export interface AppointmentContext {
  clientId: string;
  professionalId: string;
  status: AppointmentStatusName;
  startsAt: Date;
}

const TERMINAL: AppointmentStatusName[] = ['cancelado', 'completado', 'ausente'];

export function isTerminalStatus(status: AppointmentStatusName): boolean {
  return TERMINAL.includes(status);
}

/** Estado destino de una acción, o null si la transición no existe. */
export function nextStatus(
  from: AppointmentStatusName,
  action: AppointmentAction,
): AppointmentStatusName | null {
  switch (from) {
    case 'pendiente':
      if (action === 'confirmar') return 'confirmado';
      if (action === 'cancelar') return 'cancelado';
      if (action === 'reprogramar') return 'pendiente';
      return null;
    case 'confirmado':
      if (action === 'reprogramar') return 'confirmado';
      if (action === 'cancelar') return 'cancelado';
      if (action === 'completar') return 'completado';
      if (action === 'ausente') return 'ausente';
      return null;
    default:
      return null;
  }
}

export function canTransition(
  from: AppointmentStatusName,
  action: AppointmentAction,
): boolean {
  return nextStatus(from, action) !== null;
}

/**
 * ¿El actor puede hacer la acción sobre este turno, en este instante?
 * `cancellationLeadMinutes`: anticipación mínima para auto-gestión del cliente.
 */
export function canActorPerform(
  actor: ActorContext,
  appointment: AppointmentContext,
  action: AppointmentAction,
  now: Date,
  cancellationLeadMinutes: number,
): boolean {
  if (!canTransition(appointment.status, action)) return false;

  const isStaffPanel = actor.role === 'administrador' || actor.role === 'recepcionista';
  if (isStaffPanel) return true;

  if (actor.role === 'profesional') {
    return (
      actor.professionalId != null &&
      actor.professionalId === appointment.professionalId
    );
  }

  // cliente
  if (actor.clientId == null || actor.clientId !== appointment.clientId) return false;
  if (action === 'completar' || action === 'ausente') return false;
  if (action === 'confirmar') return true;
  const msUntilStart = appointment.startsAt.getTime() - now.getTime();
  return msUntilStart >= cancellationLeadMinutes * 60_000;
}
