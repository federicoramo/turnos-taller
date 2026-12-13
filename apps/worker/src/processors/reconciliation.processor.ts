import { Injectable, Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import type { PrismaClient } from '@turnos/database';
import type { ReconciliationJobData } from '../queues/queues';
import { PrismaService } from '../prisma/prisma.service';
import { QueueService } from '../queues/queue.service';

@Injectable()
export class ReconciliationProcessor {
  private readonly logger = new Logger(ReconciliationProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queueService: QueueService,
  ) {}

  async process(job: Job<ReconciliationJobData>): Promise<void> {
    const now = new Date();
    const { RECONCILIATION_LOOKBACK_HOURS, RECONCILIATION_BATCH_SIZE } = job.data as unknown as {
      RECONCILIATION_LOOKBACK_HOURS: number;
      RECONCILIATION_BATCH_SIZE: number;
    };
    // Usar configuración del env via queueService.env si se quiere; aquí hardcode para simplicidad
    const lookbackHours = RECONCILIATION_LOOKBACK_HOURS ?? 24;
    const batchSize = RECONCILIATION_BATCH_SIZE ?? 200;

    const since = new Date(now.getTime() - lookbackHours * 3600_000);

    // 1. Recordatorios que deberían haber salido y están en 'pendiente' (worker caído, Redis perdido, etc.)
    const pending = await this.prisma.reminder.findMany({
      where: {
        status: 'pendiente',
        scheduledFor: { lte: now, gte: since },
      },
      orderBy: { scheduledFor: 'asc' },
      take: batchSize,
    });

    let requeued = 0;
    for (const r of pending) {
      // Verificar vigencia del turno antes de reencolar (regla 5)
      const appt = await this.prisma.appointment.findUnique({
        where: { id: r.appointmentId },
        select: { version: true, status: true, startsAt: true },
      });
      if (!appt || appt.version !== r.appointmentVersion || ['cancelado', 'completado', 'ausente'].includes(appt.status) || appt.startsAt <= now) {
        await this.prisma.reminder.update({ where: { id: r.id }, data: { status: 'cancelado' } });
        continue;
      }
      await this.queueService.enqueueReminder(r.id);
      requeued++;
    }

    // 2. Recordatorios en 'enviando' huérfanos (worker murió a mitad de envío; no hay attempt finalizado)
    const stuck = await this.prisma.reminder.findMany({
      where: { status: 'enviando' },
      take: batchSize,
    });
    let fixed = 0;
    for (const r of stuck) {
      const lastAttempt = await this.prisma.reminderAttempt.findFirst({
        where: { reminderId: r.id },
        orderBy: { attemptNumber: 'desc' },
        select: { outcome: true, finishedAt: true },
      });
      // Si no hay intento finalizado, o el último no tiene outcome -> reintentar
      if (!lastAttempt || lastAttempt.outcome == null) {
        await this.prisma.reminder.update({ where: { id: r.id }, data: { status: 'pendiente', nextAttemptAt: now } });
        await this.queueService.enqueueReminder(r.id);
        fixed++;
      }
    }

    // 3. Recordatorios 'incierto' que el proveedor podría haber confirmado vía webhook
    // (la reconciliación no decide; solo loguea para alerta humana / dashboard)
    const uncertain = await this.prisma.reminder.count({
      where: { status: 'incierto', scheduledFor: { gte: since } },
    });

    this.logger.log(
      `Reconciliación ${job.data.trigger}: requeued=${requeued} fixed=${fixed} uncertain=${uncertain}`,
    );
  }
}
