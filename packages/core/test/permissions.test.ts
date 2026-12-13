import { describe, expect, it } from 'vitest';
import {
  canAccessAppointment,
  canAccessClient,
  canOperateOwnAppointment,
  canPerformStaffAction,
  type Actor,
} from '../src/permissions';

const admin: Actor = { id: 'u-admin', role: 'administrador', clientId: null, professionalId: null };
const recepcionista: Actor = { id: 'u-rec', role: 'recepcionista', clientId: null, professionalId: null };
const profesional: Actor = { id: 'u-pro', role: 'profesional', clientId: null, professionalId: 'pro-1' };
const cliente: Actor = { id: 'u-cli', role: 'cliente', clientId: 'cli-1', professionalId: null };

const turnoAjenoPro = { clientId: 'cli-9', professionalId: 'pro-9' };
const turnoPropioPro = { clientId: 'cli-1', professionalId: 'pro-1' };
const turnoPropioCli = { clientId: 'cli-1', professionalId: 'pro-9' };

describe('canPerformStaffAction', () => {
  it('administrador puede todo', () => {
    for (const action of [
      'gestionar_usuarios',
      'gestionar_profesionales',
      'gestionar_servicios',
      'gestionar_clientes',
      'operar_turnos',
    ] as const) {
      expect(canPerformStaffAction('administrador', action)).toBe(true);
    }
  });

  it('recepcionista opera turnos y clientes, no usuarios ni profesionales', () => {
    expect(canPerformStaffAction('recepcionista', 'operar_turnos')).toBe(true);
    expect(canPerformStaffAction('recepcionista', 'gestionar_clientes')).toBe(true);
    expect(canPerformStaffAction('recepcionista', 'gestionar_usuarios')).toBe(false);
    expect(canPerformStaffAction('recepcionista', 'gestionar_profesionales')).toBe(false);
    expect(canPerformStaffAction('recepcionista', 'gestionar_servicios')).toBe(false);
  });

  it('profesional y cliente no tienen acciones de staff', () => {
    expect(canPerformStaffAction('profesional', 'operar_turnos')).toBe(false);
    expect(canPerformStaffAction('cliente', 'operar_turnos')).toBe(false);
  });
});

describe('canAccessAppointment', () => {
  it('admin y recepcionista ven cualquier turno', () => {
    expect(canAccessAppointment(admin, turnoAjenoPro)).toBe(true);
    expect(canAccessAppointment(recepcionista, turnoAjenoPro)).toBe(true);
  });

  it('profesional solo ve los suyos', () => {
    expect(canAccessAppointment(profesional, turnoPropioPro)).toBe(true);
    expect(canAccessAppointment(profesional, turnoAjenoPro)).toBe(false);
  });

  it('cliente solo ve los suyos (caso: turno ajeno)', () => {
    expect(canAccessAppointment(cliente, turnoPropioCli)).toBe(true);
    expect(canAccessAppointment(cliente, turnoAjenoPro)).toBe(false);
  });
});

describe('canOperateOwnAppointment', () => {
  it('profesional opera solo turnos propios', () => {
    expect(canOperateOwnAppointment(profesional, turnoPropioPro)).toBe(true);
    expect(canOperateOwnAppointment(profesional, turnoAjenoPro)).toBe(false);
  });

  it('cliente nunca opera por panel (solo por token de gestión, Fase 4)', () => {
    expect(canOperateOwnAppointment(cliente, turnoPropioCli)).toBe(false);
  });
});

describe('canAccessClient', () => {
  it('cliente solo accede a su propio perfil', () => {
    expect(canAccessClient(cliente, 'cli-1')).toBe(true);
    expect(canAccessClient(cliente, 'cli-9')).toBe(false);
  });

  it('profesional no accede al padrón de clientes', () => {
    expect(canAccessClient(profesional, 'cli-1')).toBe(false);
  });
});
