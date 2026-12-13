import { describe, expect, it } from 'vitest';
import {
  computeStartWindows,
  isStartAvailable,
  localDateTimeToUtc,
  planReminders,
  utcToLocalDate,
  weekdayForLocalDate,
  canActorPerform,
  canTransition,
  type AvailabilityInput,
} from '../src/index';

const TZ = 'America/Argentina/Buenos_Aires';
// 2030-01-01 es martes. Horario 09:00–17:00 local.
const DATE = '2030-01-01';
const dayStart = localDateTimeToUtc(DATE, 0, TZ);

const base: AvailabilityInput = {
  date: DATE,
  timeZone: TZ,
  durationMinutes: 60,
  bufferMinutes: 10,
  schedules: [{ weekday: 'TUE', startMinute: 540, endMinute: 1020 }],
  holidays: [],
  blocks: [],
  appointments: [],
  now: dayStart,
};

const atLocal = (minute: number): Date => localDateTimeToUtc(DATE, minute, TZ);

describe('zona horaria del negocio', () => {
  it('09:00 en Buenos Aires = 12:00Z', () => {
    expect(localDateTimeToUtc('2026-12-11', 540, TZ).toISOString()).toBe('2026-12-11T12:00:00.000Z');
  });

  it('weekday de una fecha local', () => {
    expect(weekdayForLocalDate('2030-01-01')).toBe('TUE');
    expect(weekdayForLocalDate('2026-12-11')).toBe('FRI');
  });

  it('utc -> fecha local', () => {
    expect(utcToLocalDate(new Date('2030-01-01T01:30:00Z'), TZ)).toBe('2029-12-31');
    expect(utcToLocalDate(new Date('2030-01-01T12:00:00Z'), TZ)).toBe('2030-01-01');
  });
});

describe('computeStartWindows', () => {
  it('sin ocupación: primera ventana desde las 09:00 y última salida 15:50 local', () => {
    const windows = computeStartWindows(base);
    expect(windows).toHaveLength(1);
    expect(windows[0].start.toISOString()).toBe('2030-01-01T12:00:00.000Z');
    expect(windows[0].latestStart.toISOString()).toBe('2030-01-01T18:50:00.000Z');
  });

  it('feriado -> sin ventanas', () => {
    expect(computeStartWindows({ ...base, holidays: [DATE] })).toEqual([]);
  });

  it('turno existente 10:00–11:00 con margen 10 corta y desplaza', () => {
    const windows = computeStartWindows({
      ...base,
      appointments: [{ startsAt: atLocal(600), endsAt: atLocal(660), bufferAfterMinutes: 10 }],
    });
    // El hueco 09:00–10:00 no alcanza para 60 min + 10 de margen sin invadir
    // al turno de las 10:00: solo queda la ventana posterior al margen.
    expect(windows).toHaveLength(1);
    // Después del margen (11:10 local = 14:10Z) vuelve a haber lugar.
    expect(windows[0].start.toISOString()).toBe('2030-01-01T14:10:00.000Z');
  });

  it('bloqueo 13:00–15:00 local parte la disponibilidad', () => {
    const windows = computeStartWindows({
      ...base,
      blocks: [{ startsAt: atLocal(780), endsAt: atLocal(900) }],
    });
    expect(windows.map((w) => w.start.toISOString())).toEqual([
      '2030-01-01T12:00:00.000Z',
      '2030-01-01T18:00:00.000Z',
    ]);
  });

  it('el pasado no es reservable', () => {
    const windows = computeStartWindows({ ...base, now: atLocal(600) });
    expect(windows[0].start.toISOString()).toBe('2030-01-01T13:00:00.000Z');
  });

  it('isStartAvailable respeta duración+margen contra el turno siguiente', () => {
    const existing = { startsAt: atLocal(660), endsAt: atLocal(720), bufferAfterMinutes: 0 };
    const input = { ...base, appointments: [existing] };
    // 09:50 local + 60 + 10 margen ocupa hasta las 11:00 exactas: el intervalo
    // es semiabierto [), así que tocar el borde NO solapa.
    expect(isStartAvailable({ ...input, startsAt: atLocal(590) })).toBe(true);
    // 09:51 local ocuparía hasta 11:01: invade el turno de las 11:00.
    expect(isStartAvailable({ ...input, startsAt: atLocal(591) })).toBe(false);
    // 09:40 local termina 10:40 + margen 10 = 10:50 -> sí entra.
    expect(isStartAvailable({ ...input, startsAt: atLocal(580) })).toBe(true);
  });
});

describe('máquina de estados', () => {
  it('transiciones válidas e inválidas', () => {
    expect(canTransition('pendiente', 'confirmar')).toBe(true);
    expect(canTransition('pendiente', 'completar')).toBe(false);
    expect(canTransition('confirmado', 'completar')).toBe(true);
    expect(canTransition('confirmado', 'ausente')).toBe(true);
    expect(canTransition('cancelado', 'confirmar')).toBe(false);
    expect(canTransition('completado', 'cancelar')).toBe(false);
    expect(canTransition('ausente', 'reprogramar')).toBe(false);
  });

  const appt = { clientId: 'cli-1', professionalId: 'pro-1', status: 'confirmado' as const, startsAt: atLocal(600) };
  const LEAD = 1440;

  it('cliente: reprogramar a >24 h sí, dentro de 24 h no', () => {
    const cliente = { role: 'cliente' as const, clientId: 'cli-1' };
    const far = new Date(appt.startsAt.getTime() - 25 * 3600_000);
    const near = new Date(appt.startsAt.getTime() - 23 * 3600_000);
    expect(canActorPerform(cliente, appt, 'reprogramar', far, LEAD)).toBe(true);
    expect(canActorPerform(cliente, appt, 'reprogramar', near, LEAD)).toBe(false);
    expect(canActorPerform(cliente, appt, 'cancelar', near, LEAD)).toBe(false);
  });

  it('cliente: confirmar dentro de 24 h sí (link de recordatorio)', () => {
    const cliente = { role: 'cliente' as const, clientId: 'cli-1' };
    const pendiente = { ...appt, status: 'pendiente' as const };
    const near = new Date(appt.startsAt.getTime() - 2 * 3600_000);
    expect(canActorPerform(cliente, pendiente, 'confirmar', near, LEAD)).toBe(true);
    expect(canActorPerform(cliente, pendiente, 'completar', near, LEAD)).toBe(false);
  });

  it('cliente ajeno: nada', () => {
    const otro = { role: 'cliente' as const, clientId: 'cli-9' };
    expect(canActorPerform(otro, appt, 'cancelar', dayStart, LEAD)).toBe(false);
  });

  it('profesional: solo los suyos', () => {
    const pro = { role: 'profesional' as const, professionalId: 'pro-1' };
    const otroPro = { role: 'profesional' as const, professionalId: 'pro-2' };
    expect(canActorPerform(pro, appt, 'completar', dayStart, LEAD)).toBe(true);
    expect(canActorPerform(otroPro, appt, 'completar', dayStart, LEAD)).toBe(false);
  });
});

describe('planReminders', () => {
  it('agenda 48 h y 2 h como pendientes', () => {
    const plans = planReminders({
      startsAt: atLocal(600),
      leadMinutesList: [2880, 120],
      now: new Date(atLocal(600).getTime() - 72 * 3600_000),
    });
    expect(plans.map((p) => p.status)).toEqual(['pendiente', 'pendiente']);
    expect(plans[0].scheduledFor.toISOString()).toBe('2029-12-30T13:00:00.000Z');
  });

  it('reserva con <48 h de anticipación omite el de 48 h (regla 6)', () => {
    const plans = planReminders({
      startsAt: atLocal(600),
      leadMinutesList: [2880, 120],
      now: new Date(atLocal(600).getTime() - 24 * 3600_000),
    });
    expect(plans[0]).toMatchObject({ status: 'omitido', omissionReason: 'anticipacion_insuficiente' });
    expect(plans[1].status).toBe('pendiente');
  });
});
