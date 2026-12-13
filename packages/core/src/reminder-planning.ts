/**
 * Planificación de recordatorios al crear/reprogramar un turno (reglas 4 y 6).
 * El envío efectivo (worker, reintentos, verificación de versión) es Fase 5;
 * acá solo se calcula qué filas nacen: `pendiente` si la fecha de envío es
 * futura, `omitido` si el turno se reservó con menos anticipación que el
 * recordatorio (regla 6).
 */

export interface PlannedReminder {
  channel: 'email' | 'whatsapp';
  leadMinutes: number;
  scheduledFor: Date;
  status: 'pendiente' | 'omitido';
  omissionReason: string | null;
}

export function planReminders(args: {
  startsAt: Date;
  leadMinutesList: number[];
  now: Date;
  channel?: 'email' | 'whatsapp';
}): PlannedReminder[] {
  const channel = args.channel ?? 'email';
  return args.leadMinutesList.map((leadMinutes) => {
    const scheduledFor = new Date(args.startsAt.getTime() - leadMinutes * 60_000);
    const omitted = scheduledFor.getTime() < args.now.getTime();
    return {
      channel,
      leadMinutes,
      scheduledFor,
      status: omitted ? 'omitido' : 'pendiente',
      omissionReason: omitted ? 'anticipacion_insuficiente' : null,
    };
  });
}
