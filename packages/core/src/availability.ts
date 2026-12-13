import type { Weekday } from '@turnos/contracts';
import { addMinutes, localDateTimeToUtc, weekdayForLocalDate } from './timezone';

/**
 * Cálculo de disponibilidad (regla 3 + alcance MVP).
 * Entradas en términos del negocio (fecha local, minutos, zona) y de DB
 * (horarios, feriados, bloqueos, turnos existentes). Salida: ventanas UTC
 * dentro de las cuales puede empezar un turno de la duración pedida,
 * respetando duración + margen posterior.
 */

export interface ScheduleRange {
  weekday: Weekday;
  startMinute: number;
  endMinute: number;
}

export interface OccupiedRange {
  startsAt: Date;
  endsAt: Date;
  bufferAfterMinutes: number;
}

export interface StartWindow {
  /** Primer instante UTC en que puede empezar el turno. */
  start: Date;
  /** Último instante UTC en que puede empezar (inclusive: termina justo al límite). */
  latestStart: Date;
  /** Fin del intervalo libre original (para UI/depuración). */
  freeIntervalEnd: Date;
}

interface Interval {
  start: Date;
  end: Date;
}

function clipToDay(interval: Interval, dayStart: Date, dayEnd: Date): Interval | null {
  const start = new Date(Math.max(interval.start.getTime(), dayStart.getTime()));
  const end = new Date(Math.min(interval.end.getTime(), dayEnd.getTime()));
  return end.getTime() > start.getTime() ? { start, end } : null;
}

function subtractIntervals(base: Interval[], cuts: Interval[]): Interval[] {
  let result = base;
  for (const cut of cuts) {
    const next: Interval[] = [];
    for (const interval of result) {
      if (cut.end.getTime() <= interval.start.getTime() || cut.start.getTime() >= interval.end.getTime()) {
        next.push(interval);
        continue;
      }
      if (cut.start.getTime() > interval.start.getTime()) {
        next.push({ start: interval.start, end: new Date(Math.min(cut.start.getTime(), interval.end.getTime())) });
      }
      if (cut.end.getTime() < interval.end.getTime()) {
        next.push({ start: new Date(Math.max(cut.end.getTime(), interval.start.getTime())), end: interval.end });
      }
    }
    result = next;
  }
  return result
    .filter((i) => i.end.getTime() > i.start.getTime())
    .sort((a, b) => a.start.getTime() - b.start.getTime());
}

export interface AvailabilityInput {
  /** Fecha local del negocio `YYYY-MM-DD`. */
  date: string;
  timeZone: string;
  durationMinutes: number;
  /** Margen posterior de un turno nuevo (configuración del negocio). */
  bufferMinutes: number;
  schedules: ScheduleRange[];
  /** Fechas locales `YYYY-MM-DD` feriadas (día completo sin atención). */
  holidays: Iterable<string>;
  blocks: Array<{ startsAt: Date; endsAt: Date }>;
  /** Turnos existentes no cancelados (con su margen ya aplicado al cortar). */
  appointments: OccupiedRange[];
  now: Date;
}

/** Ventanas de inicio posibles para un servicio en una fecha local. */
export function computeStartWindows(input: AvailabilityInput): StartWindow[] {
  if (input.holidays && [...input.holidays].includes(input.date)) return [];

  const dayStart = localDateTimeToUtc(input.date, 0, input.timeZone);
  const dayEnd = localDateTimeToUtc(input.date, 1440, input.timeZone);
  const weekday = weekdayForLocalDate(input.date);

  const scheduleIntervals: Interval[] = input.schedules
    .filter((s) => s.weekday === weekday)
    .map((s) => ({
      start: localDateTimeToUtc(input.date, s.startMinute, input.timeZone),
      end: localDateTimeToUtc(input.date, s.endMinute, input.timeZone),
    }))
    .map((i) => clipToDay(i, dayStart, dayEnd))
    .filter((i): i is Interval => i !== null);

  if (scheduleIntervals.length === 0) return [];

  const cuts: Interval[] = [
    // Pasado: nada empieza antes de ahora.
    { start: new Date(dayStart.getTime() - 86_400_000), end: input.now },
    ...input.blocks.map((b) => ({ start: b.startsAt, end: b.endsAt })),
    ...input.appointments.map((a) => ({
      start: a.startsAt,
      end: addMinutes(a.endsAt, a.bufferAfterMinutes),
    })),
  ];

  const free = subtractIntervals(scheduleIntervals, cuts);
  const neededMs = (input.durationMinutes + input.bufferMinutes) * 60_000;

  return free
    .map((interval) => {
      const latestStart = new Date(interval.end.getTime() - neededMs);
      return interval.start.getTime() <= latestStart.getTime()
        ? { start: interval.start, latestStart, freeIntervalEnd: interval.end }
        : null;
    })
    .filter((w): w is StartWindow => w !== null);
}

/** ¿Puede empezar un turno en `startsAt` respetando todo lo anterior? */
export function isStartAvailable(
  input: AvailabilityInput & { startsAt: Date },
): boolean {
  const windows = computeStartWindows(input);
  return windows.some(
    (w) =>
      input.startsAt.getTime() >= w.start.getTime() &&
      input.startsAt.getTime() <= w.latestStart.getTime(),
  );
}
