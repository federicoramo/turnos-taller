import { Inject, Injectable, Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import type { PrismaClient } from '@turnos/database';
import type { ReminderJobData } from '../queues/queues';
import { MAIL_PROVIDER, type MailProvider } from '@turnos/email';
import { renderTemplate } from '@turnos/email';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Backoff exponencial con jitter: 2^attempt * base + random(0..jitter).
 * attempt = 1 (primer reintento tras fallo inicial) -> 5 min, 2 -> 15 min, 3 -> 35 min, 4 -> 75 min, 5 -> 155 min.
 * Máximo 5 reintentos = 6 envíos totales (inicial + 5).
 */
export function calculateNextAttemptDelay(attempt: number): number {
  const baseMinutes = 5;
  const maxAttempts = 5;
  if (attempt > maxAttempts) return 0;
  const exponential = baseMinutes * 2 ** (attempt - 1);
  const jitter = Math.floor(Math.random() * baseMinutes);
  return (exponential + jitter) * 60_000; // ms
}

const MANAGE_URL_BASE = process.env.WEB_BASE_URL?.replace(/\/$/, '') ?? 'http://localhost:3000';

@Injectable()
export class ReminderProcessor {
  private readonly logger = new Logger(ReminderProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(MAIL_PROVIDER) private readonly mailProvider: MailProvider,
  ) {}

  async process(job: Job<ReminderJobData>): Promise<void> {
    const { reminderId, attempt } = job.data;
    const now = new Date();

    // 1. Leer el recordatorio con su turno (verificar vigencia + versión — regla 5)
    const reminder = await this.prisma.reminder.findUnique({
      where: { id: reminderId },
      include: {
        appointment: {
          select: {
            id: true,
            version: true,
            status: true,
            startsAt: true,
            client: { select: { fullName: true, email: true } },
            professional: { select: { fullName: true } },
            service: { select: { name: true, durationMinutes: true } },
          },
        },
      },
    });

    if (!reminder) {
      this.logger.warn(`Reminder ${reminderId} no existe; job descartado`);
      return;
    }

    // Regla 5: verificar que el turno siga vigente y la versión coincida
    const appt = reminder.appointment;
    if (
      !appt ||
      appt.version !== reminder.appointmentVersion ||
      ['cancelado', 'completado', 'ausente'].includes(appt.status)
    ) {
      await this.prisma.reminder.update({
        where: { id: reminderId },
        data: { status: 'cancelado' },
      });
      this.logger.log(`Reminder ${reminderId} cancelado: turno v${appt?.version ?? '?'} estado ${appt?.status}`);
      return;
    }

    // Si ya pasó la hora del turno, cancelar
    if (appt.startsAt.getTime() <= now.getTime()) {
      await this.prisma.reminder.update({
        where: { id: reminderId },
        data: { status: 'cancelado' },
      });
      return;
    }

    // Marcar enviando
    await this.prisma.reminder.update({
      where: { id: reminderId },
      data: { status: 'enviando', attempts: { increment: 1 } },
    });

    // 2. Renderizar plantilla
    const vars = {
      clientName: appt.client.fullName,
      professionalName: appt.professional.fullName,
      serviceName: appt.service.name,
      date: appt.startsAt.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }),
      time: appt.startsAt.toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit' }),
      durationMinutes: String(appt.service.durationMinutes),
      businessName: 'Negocio', // TODO: traer de business_settings
      manageUrl: `${MANAGE_URL_BASE}/mi-turno?token=`, // el token real se inyecta en el link del recordatorio
    };
    const { subject, html, text } = renderTemplate(reminder.channel as 'email', reminder.leadMinutes, vars);

    // 3. Intentar envío
    let providerMessageId: string | null = null;
    let accepted: boolean | null = null;
    let error: string | null = null;

    try {
      const result = await this.mailProvider.sendReminder({
        to: appt.client.email,
        subject,
        html,
        text,
        appointmentId: appt.id,
        appointmentVersion: appt.version,
        channel: reminder.channel,
        leadMinutes: reminder.leadMinutes,
      });
      providerMessageId = result.providerMessageId;
      accepted = result.accepted;
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
      accepted = false;
      this.logger.error(`Envío falló para reminder ${reminderId}: ${error}`);
    }

    // 4. Registrar intento
    await this.prisma.reminderAttempt.create({
      data: {
        reminderId,
        attemptNumber: attempt,
        outcome: accepted === true ? 'enviado' : accepted === false ? 'fallido' : 'incierto',
        providerMessageId,
        error,
        finishedAt: new Date(),
      },
    });

    // 5. Decidir estado final del recordatorio
    if (accepted === true) {
      await this.prisma.reminder.update({
        where: { id: reminderId },
        data: {
          status: 'enviado',
          providerMessageId,
          sentAt: new Date(),
          nextAttemptAt: null,
        },
      });
      this.logger.log(`Reminder ${reminderId} ENVIADO (msg ${providerMessageId})`);
      return;
    }

    if (accepted === false) {
      // Fallo definitivo -> no reintentar
      await this.prisma.reminder.update({
        where: { id: reminderId },
        data: { status: 'fallido', lastError: error, nextAttemptAt: null },
      });
      this.logger.warn(`Reminder ${reminderId} FALLIDO definitivo: ${error}`);
      return;
    }

    // accepted === null (incierto) -> NO reenviar a ciegas (regla 7)
    // Queda en 'incierto' para revisión manual / reconciliación
    await this.prisma.reminder.update({
      where: { id: reminderId },
      data: { status: 'incierto', lastError: 'Proveedor no confirmó envío (accepted=null)', nextAttemptAt: null },
    });
    this.logger.warn(`Reminder ${reminderId} INCERTO: proveedor no confirmó`);
  }
}
