import type { Role } from '@turnos/contracts';

/**
 * Permisos por rol y propiedad (regla 12).
 * Lógica pura y testeable: la API la usa en guards/servicios y nunca confía
 * en que el frontend la haya aplicado.
 */

export interface Actor {
  id: string;
  role: Role;
  clientId: string | null;
  professionalId: string | null;
}

export interface AppointmentRef {
  clientId: string;
  professionalId: string;
}

export type StaffAction =
  | 'gestionar_usuarios'
  | 'gestionar_profesionales'
  | 'gestionar_servicios'
  | 'gestionar_clientes'
  | 'operar_turnos';

/**
 * Capacidades de staff por rol. El cliente nunca actúa por rol acá:
 * actúa por propiedad (es su turno) y con token válido, ver canAccessAppointment.
 *
 * - administrador: todo.
 * - recepcionista: clientes y operación de turnos (reservar/confirmar/etc.).
 * - profesional: no administra catálogo ni usuarios; opera solo sus turnos
 *   vía canOperateOwnAppointment.
 */
export function canPerformStaffAction(actor: Role, action: StaffAction): boolean {
  switch (actor) {
    case 'administrador':
      return true;
    case 'recepcionista':
      return action === 'gestionar_clientes' || action === 'operar_turnos';
    case 'profesional':
    case 'cliente':
      return false;
  }
}

/** ¿El actor puede ver este turno? Staff según rol/propiedad; cliente solo el suyo. */
export function canAccessAppointment(
  actor: Actor,
  appointment: AppointmentRef,
): boolean {
  switch (actor.role) {
    case 'administrador':
    case 'recepcionista':
      return true;
    case 'profesional':
      return actor.professionalId !== null &&
        actor.professionalId === appointment.professionalId;
    case 'cliente':
      return actor.clientId !== null && actor.clientId === appointment.clientId;
  }
}

/**
 * ¿El actor puede ejecutar operaciones de panel sobre el turno
 * (completar / marcar ausente / reprogramar como profesional)??
 * Se usa además de la tabla de transiciones de la Fase 4.
 */
export function canOperateOwnAppointment(
  actor: Actor,
  appointment: AppointmentRef,
): boolean {
  if (actor.role === 'profesional') {
    return actor.professionalId !== null &&
      actor.professionalId === appointment.professionalId;
  }
  return actor.role === 'administrador' || actor.role === 'recepcionista';
}

/** ¿El actor puede ver el perfil/datos de este cliente? */
export function canAccessClient(actor: Actor, clientId: string): boolean {
  switch (actor.role) {
    case 'administrador':
    case 'recepcionista':
      return true;
    case 'cliente':
      return actor.clientId !== null && actor.clientId === clientId;
    case 'profesional':
      // El profesional no navega el padrón de clientes; la Fase 4 decide
      // qué datos mínimos del cliente de SUS turnos se le muestran.
      return false;
  }
}
