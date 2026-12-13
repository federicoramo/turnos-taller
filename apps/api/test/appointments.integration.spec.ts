import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { localDateTimeToUtc, utcToLocalDate } from '@turnos/core';
import { AppModule } from '../src/app.module';
import { ENV_CONFIG, parseEnv } from '../src/config/env';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/auth/auth.service';
import { hashPassword, hashTokenValue, generateOpaqueToken } from '../src/auth/token-crypto';

const TZ = 'America/Argentina/Buenos_Aires';
const atLocal = (date: string, minute: number): Date => localDateTimeToUtc(date, minute, TZ);
const DAY1 = '2030-01-01';
const DAY2 = '2030-01-02';
const DAY3 = '2030-01-03';
const DAY4 = '2030-01-04';
const DAY5 = '2030-01-05';

function setCookieHeader(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers['set-cookie'];
  if (Array.isArray(raw)) return raw.join('; ');
  return typeof raw === 'string' ? raw : '';
}

describe('Appointments API (integración Fase 4)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let authService: AuthService;
  let proAId: string;
  let proBId: string;
  let serviceId: string;
  let cliente1Id: string;
  let cliente2Id: string;
  let recepcionCookie: string;
  let profesionalBToken: string;
  let cliente1Token: string;
  let cliente2Token: string;

  async function loginCookie(email: string, password: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/auth/staff/login')
      .send({ email, password })
      .expect(200);
    return setCookieHeader(res);
  }

  async function bearerSession(userId: string): Promise<string> {
    const raw = generateOpaqueToken();
    await prisma.authToken.create({
      data: {
        userId,
        purpose: 'sesion',
        tokenHash: hashTokenValue(raw),
        expiresAt: new Date(Date.now() + 24 * 3600_000),
      },
    });
    return raw;
  }

  async function seedAppointment(args: {
    clientId: string;
    professionalId: string;
    startsAt: Date;
    status?: 'pendiente' | 'confirmado';
  }) {
    return prisma.appointment.create({
      data: {
        clientId: args.clientId,
        professionalId: args.professionalId,
        serviceId,
        source: 'staff',
        status: args.status ?? 'confirmado',
        startsAt: args.startsAt,
        endsAt: new Date(args.startsAt.getTime() + 60 * 60_000),
        durationMinutes: 60,
        bufferAfterMinutes: 10,
        priceCents: 15000,
        version: 1,
      },
    });
  }

  beforeAll(async () => {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL de prueba no definida');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ENV_CONFIG)
      .useValue(parseEnv({ ...process.env, NODE_ENV: 'test' }))
      .compile();
    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    await app.init();
    prisma = app.get(PrismaService);
    authService = app.get(AuthService);

    await prisma.authToken.deleteMany();
    await prisma.appointment.deleteMany();
    await prisma.reminder.deleteMany();
    await prisma.user.deleteMany();
    await prisma.holiday.deleteMany();
    await prisma.weeklyAvailability.deleteMany();
    await prisma.timeBlock.deleteMany();
    await prisma.professionalService.deleteMany();
    await prisma.client.deleteMany();
    await prisma.professional.deleteMany();
    await prisma.service.deleteMany();

    await prisma.businessSettings.update({
      where: { id: 1 },
      data: { timezone: TZ, bufferMinutes: 10, cancellationLeadMinutes: 1440, reminderLeadMinutes: [2880, 120] },
    });

    const service = await prisma.service.create({
      data: { name: 'Corte', durationMinutes: 60, priceCents: 15000 },
    });
    serviceId = service.id;
    const proA = await prisma.professional.create({ data: { fullName: 'Ana', email: 'ana@test.local' } });
    const proB = await prisma.professional.create({ data: { fullName: 'Beto', email: 'beto@test.local' } });
    proAId = proA.id;
    proBId = proB.id;

    const weekdays = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const;
    for (const professionalId of [proAId, proBId]) {
      await prisma.professionalService.create({ data: { professionalId, serviceId } });
      await prisma.weeklyAvailability.createMany({
        data: weekdays.map((weekday) => ({ professionalId, weekday, startMinute: 540, endMinute: 1020 })),
      });
    }
    await prisma.holiday.create({ data: { date: new Date('2030-01-05T00:00:00Z'), name: 'Feriado test' } });

    const proHash = await hashPassword('profesional-123');
    const proUser = await prisma.user.create({
      data: { email: 'beto@test.local', passwordHash: proHash, role: 'profesional', professionalId: proBId },
    });
    await prisma.user.create({
      data: { email: 'recepcion@test.local', passwordHash: await hashPassword('recepcion-123'), role: 'recepcionista' },
    });

    const c1 = await prisma.client.create({ data: { fullName: 'Cliente Uno', email: 'uno@test.local', phone: '111' } });
    const c2 = await prisma.client.create({ data: { fullName: 'Cliente Dos', email: 'dos@test.local', phone: '222' } });
    cliente1Id = c1.id;
    cliente2Id = c2.id;
    const c1User = await prisma.user.create({ data: { email: 'uno@test.local', role: 'cliente', clientId: c1.id } });
    const c2User = await prisma.user.create({ data: { email: 'dos@test.local', role: 'cliente', clientId: c2.id } });

    recepcionCookie = await loginCookie('recepcion@test.local', 'recepcion-123');
    profesionalBToken = await bearerSession(proUser.id);
    cliente1Token = await bearerSession(c1User.id);
    cliente2Token = await bearerSession(c2User.id);
  }, 60000);

  afterAll(async () => {
    await app.close();
  });

  it('disponibilidad pública devuelve ventana con margen y feriado vacío', async () => {
    const res = await request(app.getHttpServer())
      .get(`/appointments/availability?professionalId=${proAId}&serviceId=${serviceId}&date=${DAY1}`)
      .expect(200);
    expect(res.body.windows[0]).toMatchObject({
      earliestStart: '2030-01-01T12:00:00.000Z',
      latestStart: '2030-01-01T18:50:00.000Z',
    });

    const holiday = await request(app.getHttpServer())
      .get(`/appointments/availability?professionalId=${proAId}&serviceId=${serviceId}&date=${DAY5}`)
      .expect(200);
    expect(holiday.body.windows).toEqual([]);
  });

  it('reserva pública guest checkout crea turno, cuenta implícita y recordatorios', async () => {
    const res = await request(app.getHttpServer())
      .post('/appointments/public')
      .send({
        client: { fullName: 'Invitado', email: 'invitado@test.local', phone: '1100003333' },
        professionalId: proAId,
        serviceId,
        startsAt: atLocal(DAY1, 540).toISOString(),
      })
      .expect(201);
    expect(res.body).toMatchObject({ status: 'pendiente', source: 'publica', priceCents: 15000, version: 1 });

    const implicitUser = await prisma.user.findFirst({ where: { email: 'invitado@test.local' } });
    expect(implicitUser).toMatchObject({ role: 'cliente', passwordHash: null });

    const reminders = await prisma.reminder.findMany({
      where: { appointmentId: res.body.id },
      orderBy: { leadMinutes: 'desc' },
    });
    expect(reminders.map((r) => [r.leadMinutes, r.status])).toEqual([
      [2880, 'pendiente'],
      [120, 'pendiente'],
    ]);
  });

  it('CARRERA: dos reservas simultáneas al mismo horario -> una 201 y una 409', async () => {
    const make = (email: string, fullName: string) =>
      request(app.getHttpServer())
        .post('/appointments/public')
        .send({
          client: { fullName, email, phone: '1100004444' },
          professionalId: proAId,
          serviceId,
          startsAt: atLocal(DAY2, 540).toISOString(),
        });
    const results = await Promise.allSettled([make('carrera1@test.local', 'Carrera 1'), make('carrera2@test.local', 'Carrera 2')]);
    const statuses = results
      .map((r) => (r.status === 'fulfilled' ? r.value.status : 0))
      .sort();
    expect(statuses).toEqual([201, 409]);
  });

  it('recepción: solape con turno existente -> 409; con margen sí -> 201', async () => {
    await request(app.getHttpServer())
      .post('/appointments')
      .set('Cookie', recepcionCookie)
      .send({ clientId: cliente1Id, professionalId: proBId, serviceId, startsAt: atLocal(DAY3, 540).toISOString() })
      .expect(201);
    // 10:05 está dentro del margen posterior (10:00 + 10 min) del turno de las 09:00.
    await request(app.getHttpServer())
      .post('/appointments')
      .set('Cookie', recepcionCookie)
      .send({ clientId: cliente2Id, professionalId: proBId, serviceId, startsAt: atLocal(DAY3, 605).toISOString() })
      .expect(409);
    await request(app.getHttpServer())
      .post('/appointments')
      .set('Cookie', recepcionCookie)
      .send({ clientId: cliente2Id, professionalId: proBId, serviceId, startsAt: atLocal(DAY3, 610).toISOString() })
      .expect(201);
  });

  it('confirmar por recepción sube versión y reemplaza recordatorios pendientes', async () => {
    const created = await request(app.getHttpServer())
      .post('/appointments/public')
      .send({
        client: { fullName: 'Por Confirmar', email: 'confirmar@test.local', phone: '1100005555' },
        professionalId: proAId,
        serviceId,
        startsAt: atLocal(DAY1, 660).toISOString(),
      })
      .expect(201);
    const res = await request(app.getHttpServer())
      .post(`/appointments/${created.body.id}/actions`)
      .set('Cookie', recepcionCookie)
      .send({ action: 'confirmar' })
      .expect(200);
    expect(res.body).toMatchObject({ status: 'confirmado', version: 2 });

    const oldReminders = await prisma.reminder.findMany({ where: { appointmentId: created.body.id, appointmentVersion: 1 } });
    const newReminders = await prisma.reminder.findMany({ where: { appointmentId: created.body.id, appointmentVersion: 2 } });
    expect(oldReminders.every((r) => r.status === 'cancelado')).toBe(true);
    expect(newReminders).toHaveLength(2);
    expect(newReminders.every((r) => r.status === 'pendiente')).toBe(true);
  });

  it('cliente dentro de 24 h no puede cancelar; recepción sí con cargo registrado', async () => {
    const near = await seedAppointment({
      clientId: cliente1Id,
      professionalId: proBId,
      startsAt: new Date(Date.now() + 12 * 3600_000),
    });
    await request(app.getHttpServer())
      .post(`/appointments/${near.id}/actions`)
      .set('Authorization', `Bearer ${cliente1Token}`)
      .send({ action: 'cancelar' })
      .expect(403);

    const cancelled = await request(app.getHttpServer())
      .post(`/appointments/${near.id}/actions`)
      .set('Cookie', recepcionCookie)
      .send({ action: 'cancelar', lateFeeCents: 5000, reason: 'Cancelación tardía por teléfono' })
      .expect(200);
    expect(cancelled.body).toMatchObject({ status: 'cancelado', lateCancellationFeeCents: 5000 });
  });

  it('cliente reprograma con >24 h; el turno ajeno no se puede tocar', async () => {
    const far = await seedAppointment({
      clientId: cliente1Id,
      professionalId: proBId,
      startsAt: atLocal(DAY1, 540),
    });
    await request(app.getHttpServer())
      .post(`/appointments/${far.id}/actions`)
      .set('Authorization', `Bearer ${cliente2Token}`)
      .send({ action: 'cancelar' })
      .expect(403);

    const target = atLocal(DAY2, 540);
    const res = await request(app.getHttpServer())
      .post(`/appointments/${far.id}/actions`)
      .set('Authorization', `Bearer ${cliente1Token}`)
      .send({ action: 'reprogramar', startsAt: target.toISOString() })
      .expect(200);
    expect(res.body).toMatchObject({ status: 'confirmado', version: 2 });
    expect(res.body.startsAt).toBe(target.toISOString());
  });

  it('profesional completa solo los suyos y solo después del inicio', async () => {
    const past = await seedAppointment({
      clientId: cliente1Id,
      professionalId: proBId,
      startsAt: new Date(Date.now() - 3 * 3600_000),
    });
    const future = await seedAppointment({
      clientId: cliente1Id,
      professionalId: proBId,
      startsAt: new Date(Date.now() + 5 * 24 * 3600_000),
    });
    await request(app.getHttpServer())
      .post(`/appointments/${future.id}/actions`)
      .set('Authorization', `Bearer ${profesionalBToken}`)
      .send({ action: 'completar' })
      .expect(400);
    const res = await request(app.getHttpServer())
      .post(`/appointments/${past.id}/actions`)
      .set('Authorization', `Bearer ${profesionalBToken}`)
      .send({ action: 'completar' })
      .expect(200);
    expect(res.body.status).toBe('completado');
  });

  it('ausente por recepción sobre turno pasado confirmado', async () => {
    const past = await seedAppointment({
      clientId: cliente2Id,
      professionalId: proBId,
      startsAt: new Date(Date.now() - 26 * 3600_000),
    });
    const res = await request(app.getHttpServer())
      .post(`/appointments/${past.id}/actions`)
      .set('Cookie', recepcionCookie)
      .send({ action: 'ausente' })
      .expect(200);
    expect(res.body.status).toBe('ausente');
  });

  it('token de gestión: preview no muta, acción consume una sola vez', async () => {
    const appt = await seedAppointment({
      clientId: cliente1Id,
      professionalId: proBId,
      startsAt: new Date(Date.now() + 12 * 24 * 3600_000),
    });
    const { rawToken } = await authService.issueAppointmentToken({
      appointmentId: appt.id,
      appointmentVersion: 1,
      expiresAt: new Date(Date.now() + 24 * 3600_000),
    });
    const preview = await request(app.getHttpServer())
      .post('/appointments/token/preview')
      .send({ token: rawToken })
      .expect(200);
    expect(preview.body).toMatchObject({ id: appt.id, status: 'confirmado', version: 1 });
    const still = await prisma.appointment.findUnique({ where: { id: appt.id } });
    expect(still?.version).toBe(1);

    await request(app.getHttpServer())
      .post(`/appointments/${appt.id}/actions`)
      .send({ action: 'cancelar', token: rawToken })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/appointments/${appt.id}/actions`)
      .send({ action: 'cancelar', token: rawToken })
      .expect(401);
  });

  it('agenda del cliente solo muestra sus turnos', async () => {
    const res = await request(app.getHttpServer())
      .get(`/appointments?from=${atLocal(DAY1, 0).toISOString()}&to=${atLocal(DAY2, 0).toISOString()}`)
      .set('Authorization', `Bearer ${cliente2Token}`)
      .expect(200);
    expect(res.body.every((a: { clientId: string }) => a.clientId === cliente2Id)).toBe(true);
  });

  it('reserva a <48 h omite el recordatorio de 48 h (regla 6)', async () => {
    const tomorrow = utcToLocalDate(new Date(Date.now() + 24 * 3600_000), TZ);
    const res = await request(app.getHttpServer())
      .post('/appointments/public')
      .send({
        client: { fullName: 'Urgente', email: 'urgente@test.local', phone: '1100006666' },
        professionalId: proAId,
        serviceId,
        startsAt: atLocal(tomorrow, 540).toISOString(),
      })
      .expect(201);
    const reminders = await prisma.reminder.findMany({ where: { appointmentId: res.body.id }, orderBy: { leadMinutes: 'desc' } });
    expect(reminders.map((r) => [r.leadMinutes, r.status])).toEqual([
      [2880, 'omitido'],
      [120, 'pendiente'],
    ]);
  });

  // Referencia para que TS no marque DAY4 como no usado si se reordenan tests.
  void DAY4;
});
