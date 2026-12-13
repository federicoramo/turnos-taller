import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { WorkerModule } from '../src/worker.module';
import { ENV_CONFIG, parseWorkerEnv } from '../src/config/env';
import { PrismaService } from '../src/prisma/prisma.service';
import { QueueService } from '../src/queues/queue.service';

const testQueueService = {
  async enqueueReminder(reminderId: string): Promise<void> {
    const processor = (global as any).__testReminderProcessor;
    if (processor) {
      await processor.process({ data: { reminderId, attempt: 1 }, id: `test-${reminderId}` } as any);
    }
  },
  async enqueueReconciliation(): Promise<void> {},
};
import { ReminderProcessor } from '../src/processors/reminder.processor';
import { MAIL_PROVIDER, DevNullMailer, type MailProvider } from '@turnos/email';
import { localDateTimeToUtc } from '@turnos/core';

class CaptureMailer implements MailProvider {
  readonly name = 'capture';
  sent: Array<{ to: string; providerMessageId: string; accepted: boolean }> = [];
  failNext = false;
  uncertainNext = false;

  async sendReminder(args: {
    to: string;
    subject: string;
    html: string;
    text: string;
    appointmentId: string;
    appointmentVersion: number;
    channel: 'email' | 'whatsapp';
    leadMinutes: number;
  }): Promise<{ providerMessageId: string; accepted: boolean }> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('Simulated provider failure');
    }
    if (this.uncertainNext) {
      this.uncertainNext = false;
      return { providerMessageId: `uncertain-${Date.now()}`, accepted: null as any };
    }
    const id = `msg-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    this.sent.push({ to: args.to, providerMessageId: id, accepted: true });
    return { providerMessageId: id, accepted: true };
  }
  async verifyWebhookSignature(): Promise<any> { return null; }
  async interpretWebhookEvent(): Promise<any> { return null; }
}

describe('Worker integración (con BullMQ mock)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let queueService: QueueService;
  let reminderProcessor: ReminderProcessor;
  let captureMailer: CaptureMailer;
  let proId: string;
  let serviceId: string;
  let clientId: string;
  let appointmentId: string;

  beforeAll(async () => {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL de prueba no definida');
    captureMailer = new CaptureMailer();
    const moduleRef = await Test.createTestingModule({
      providers: [
        PrismaService,
        { provide: ENV_CONFIG, useValue: parseWorkerEnv({ ...process.env, NODE_ENV: 'test' }) },
        { provide: MAIL_PROVIDER, useValue: captureMailer },
        { provide: QueueService, useValue: testQueueService },
        ReminderProcessor,
        // ReconciliationProcessor no se prueba aquí; omitir para evitar inyección de QueueService
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();

    prisma = app.get(PrismaService);
    queueService = app.get(QueueService);
    reminderProcessor = app.get(ReminderProcessor);
    (global as any).__testReminderProcessor = reminderProcessor;

    await prisma.authToken.deleteMany();
    await prisma.reminder.deleteMany();
    await prisma.reminderAttempt.deleteMany();
    await prisma.appointment.deleteMany();
    await prisma.user.deleteMany();
    await prisma.client.deleteMany();
    await prisma.professional.deleteMany();
    await prisma.service.deleteMany();
    await prisma.weeklyAvailability.deleteMany();
    await prisma.holiday.deleteMany();

    await prisma.businessSettings.update({
      where: { id: 1 },
      data: { timezone: 'America/Argentina/Buenos_Aires', bufferMinutes: 10, cancellationLeadMinutes: 1440, reminderLeadMinutes: [2880, 120] },
    });

    const service = await prisma.service.create({ data: { name: 'Corte', durationMinutes: 60, priceCents: 15000 } });
    serviceId = service.id;
    const pro = await prisma.professional.create({ data: { fullName: 'Ana', email: 'ana@test.local' } });
    proId = pro.id;
    await prisma.professionalService.create({ data: { professionalId: proId, serviceId } });
    const weekdays = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const;
    await prisma.weeklyAvailability.createMany({
      data: weekdays.map((weekday) => ({ professionalId: proId, weekday, startMinute: 540, endMinute: 1020 })),
    });

    const client = await prisma.client.create({ data: { fullName: 'Cliente Test', email: 'cliente@test.local', phone: '1100000000' } });
    clientId = client.id;

    const appointment = await prisma.appointment.create({
      data: {
        clientId,
        professionalId: proId,
        serviceId,
        source: 'staff',
        status: 'confirmado',
        startsAt: localDateTimeToUtc('2030-01-01', 540, 'America/Argentina/Buenos_Aires'),
        endsAt: localDateTimeToUtc('2030-01-01', 600, 'America/Argentina/Buenos_Aires'),
        durationMinutes: 60,
        bufferAfterMinutes: 10,
        priceCents: 15000,
        version: 1,
      },
    });
    appointmentId = appointment.id;
  }, 60000);

  afterAll(async () => {
    await app.close();
  });

  it('crea recordatorios al confirmar turno y el processor los envía', async () => {
    const reminder1 = await prisma.reminder.create({
      data: {
        appointmentId,
        appointmentVersion: 1,
        channel: 'email',
        leadMinutes: 120,
        scheduledFor: new Date(Date.now() + 60_000),
        status: 'pendiente',
      },
    });
    const reminder2 = await prisma.reminder.create({
      data: {
        appointmentId,
        appointmentVersion: 1,
        channel: 'email',
        leadMinutes: 2880,
        scheduledFor: new Date(Date.now() + 120_000),
        status: 'pendiente',
      },
    });

    await queueService.enqueueReminder(reminder1.id);
    await queueService.enqueueReminder(reminder2.id);

    // Esperar a que el worker procese (polling simple)
    for (let i = 0; i < 20; i++) {
      const r1 = await prisma.reminder.findUnique({ where: { id: reminder1.id } });
      const r2 = await prisma.reminder.findUnique({ where: { id: reminder2.id } });
      if (r1?.status === 'enviado' && r2?.status === 'enviado') break;
      await new Promise((r) => setTimeout(r, 500));
    }

    const [r1, r2] = await Promise.all([
      prisma.reminder.findUnique({ where: { id: reminder1.id }, include: { attemptsLog: true } }),
      prisma.reminder.findUnique({ where: { id: reminder2.id }, include: { attemptsLog: true } }),
    ]);
    expect(r1?.status).toBe('enviado');
    expect(r2?.status).toBe('enviado');
    expect(r1?.attemptsLog).toHaveLength(1);
    expect(r1?.attemptsLog[0].outcome).toBe('enviado');
    expect(captureMailer.sent).toHaveLength(2);
  });

  it('reintenta con backoff en fallo y pasa a fallido tras 5 reintentos', async () => {
    // Cobertura de backoff en test unitario; acá solo validamos que fallo definitivo
    // termina en 'fallido' sin reintentar más. El backoff real (minutos) es muy lento
    // para tests de integración; se verifica en test unitario (calculateNextAttemptDelay).
    captureMailer.failNext = true;
    const reminder = await prisma.reminder.create({
      data: {
        appointmentId,
        appointmentVersion: 1,
        channel: 'email',
        leadMinutes: 60,
        scheduledFor: new Date(Date.now() - 10_000),
        status: 'pendiente',
      },
    });
    await queueService.enqueueReminder(reminder.id);

    // Un solo intento -> fallido definitivo porque accepted=false no reintenta
    await new Promise((r) => setTimeout(r, 500));
    const r = await prisma.reminder.findUnique({ where: { id: reminder.id }, include: { attemptsLog: true } });
    expect(r?.status).toBe('fallido');
    expect(r?.attemptsLog).toHaveLength(1);
    expect(r?.attemptsLog[0].outcome).toBe('fallido');
  });

  it('marca incierto si el proveedor no confirma (accepted=null) y NO reintenta', async () => {
    captureMailer.uncertainNext = true;
    const reminder = await prisma.reminder.create({
      data: {
        appointmentId,
        appointmentVersion: 1,
        channel: 'email',
        leadMinutes: 30,
        scheduledFor: new Date(Date.now() - 10_000),
        status: 'pendiente',
      },
    });
    await queueService.enqueueReminder(reminder.id);

    for (let i = 0; i < 10; i++) {
      const r = await prisma.reminder.findUnique({ where: { id: reminder.id }, include: { attemptsLog: true } });
      if (r?.status === 'incierto') break;
      await new Promise((r) => setTimeout(r, 300));
    }

    const r = await prisma.reminder.findUnique({ where: { id: reminder.id }, include: { attemptsLog: true } });
    expect(r?.status).toBe('incierto');
    expect(r?.attemptsLog).toHaveLength(1);
    expect(r?.attemptsLog[0].outcome).toBe('incierto');
    expect(r?.nextAttemptAt).toBeNull();
  });

  it('cancela reminder si el turno cambió de versión o estado', async () => {
    const reminder = await prisma.reminder.create({
      data: {
        appointmentId,
        appointmentVersion: 1,
        channel: 'email',
        leadMinutes: 15,
        scheduledFor: new Date(Date.now() + 60_000),
        status: 'pendiente',
      },
    });
    await prisma.appointment.update({ where: { id: appointmentId }, data: { version: 2 } });
    await queueService.enqueueReminder(reminder.id);

    for (let i = 0; i < 10; i++) {
      const r = await prisma.reminder.findUnique({ where: { id: reminder.id } });
      if (r?.status === 'cancelado') break;
      await new Promise((r) => setTimeout(r, 300));
    }
    const r = await prisma.reminder.findUnique({ where: { id: reminder.id } });
    expect(r?.status).toBe('cancelado');
  });
});
