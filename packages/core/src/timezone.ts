import type { Weekday } from '@turnos/contracts';

/**
 * Utilidades de fecha/hora acotadas a la zona horaria del negocio.
 * Toda la conversión negocio -> UTC vive acá (regla 3); el resto del sistema
 * trabaja con Date (instantes UTC) y strings de fecha local `YYYY-MM-DD`.
 * Argentina no observa DST hoy; el algoritmo de offset iterativo maneja
 * igualmente zonas con DST en fechas normales (los horarios exactos del
 * hueco de primavera quedan fuera del alcance del MVP).
 */

const WEEKDAY_BY_UTC_DAY: Weekday[] = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

function parseLocalDate(date: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new Error(`Fecha local inválida: ${date}`);
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

/** Día de semana de una fecha calendario local (independiente del huso). */
export function weekdayForLocalDate(date: string): Weekday {
  const { year, month, day } = parseLocalDate(date);
  const utcWeekday = new Date(Date.UTC(year, month - 1, day, 12)).getUTCDay();
  return WEEKDAY_BY_UTC_DAY[utcWeekday];
}

function zonedParts(instant: Date, timeZone: string): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour') % 24,
    minute: get('minute'),
    second: get('second'),
  };
}

/**
 * Convierte una fecha local + minutos desde medianoche a un instante UTC.
 * Ej.: ('2026-12-11', 540, 'America/Argentina/Buenos_Aires') -> 12:00Z (09:00-03:00).
 */
export function localDateTimeToUtc(date: string, minuteOfDay: number, timeZone: string): Date {
  if (!Number.isInteger(minuteOfDay) || minuteOfDay < 0 || minuteOfDay > 1440) {
    throw new Error(`minuteOfDay fuera de rango: ${minuteOfDay}`);
  }
  const { year, month, day } = parseLocalDate(date);
  // Arranca asumiendo UTC y corrige por el offset real de la zona (2 vueltas
  // alcanzan para absorber un cambio DST entre la estimación y el resultado).
  let utcMs = Date.UTC(year, month - 1, day, 0, minuteOfDay);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const local = zonedParts(new Date(utcMs), timeZone);
    const localAsUtcMs = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
    utcMs += Date.UTC(year, month - 1, day, 0, minuteOfDay) - localAsUtcMs;
  }
  return new Date(utcMs);
}

/** Fecha calendario local (`YYYY-MM-DD`) de un instante en la zona del negocio. */
export function utcToLocalDate(instant: Date, timeZone: string): string {
  const p = zonedParts(instant, timeZone);
  const mm = String(p.month).padStart(2, '0');
  const dd = String(p.day).padStart(2, '0');
  return `${p.year}-${mm}-${dd}`;
}

export function addMinutes(instant: Date, minutes: number): Date {
  return new Date(instant.getTime() + minutes * 60_000);
}
