import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { ENV_CONFIG, parseEnv } from '../src/config/env';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/auth/auth.service';
import { hashPassword, hashTokenValue, generateOpaqueToken } from '../src/auth/token-crypto';
import { AUTH_TOKEN_MAILER, type AuthTokenMailer } from '../src/auth/token-mailer';

function setCookieHeader(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers['set-cookie'];
  if (Array.isArray(raw)) return raw.join('; ');
  return typeof raw === 'string' ? raw : '';
}

class CaptureMailer implements AuthTokenMailer {
  sent: Array<{ email: string; url: string }> = [];
  async sendMagicLink(email: string, url: string): Promise<void> {
    this.sent.push({ email, url });
  }
}

describe('Auth API (integración)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let authService: AuthService;
  let mailer: CaptureMailer;
  let adminUserId: string;
  let clienteId: string;
  let clienteUserId: string;
  let appointmentId: string;

  const adminPassword = 'admin-secreto-123';

  beforeAll(async () => {
    if (!process.env.DATABASE_URL) {
      throw new Error('DATABASE_URL de prueba no definida');
    }
    mailer = new CaptureMailer();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ENV_CONFIG)
      .useValue(parseEnv({ ...process.env, NODE_ENV: 'test' }))
      .overrideProvider(AUTH_TOKEN_MAILER)
      .useValue(mailer)
      .compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    await app.init();

    prisma = app.get(PrismaService);
    authService = app.get(AuthService);

    // Limpieza defensiva para bases de prueba reutilizadas.
    await prisma.authToken.deleteMany();
    await prisma.appointment.deleteMany();
    await prisma.user.deleteMany();
    await prisma.client.deleteMany();
    await prisma.professional.deleteMany();
    await prisma.service.deleteMany();

    const [admin, professional, client, service] = await Promise.all([
      prisma.user.create({
        data: {
          email: 'admin@test.local',
          passwordHash: await hashPassword(adminPassword),
          role: 'administrador',
        },
      }),
      prisma.professional.create({
        data: { fullName: 'Profesional Test', email: 'pro@test.local' },
      }),
      prisma.client.create({
        data: {
          fullName: 'Cliente Test',
          email: 'cliente@test.local',
          phone: '1100000000',
        },
      }),
      prisma.service.create({
        data: { name: 'Servicio Test', durationMinutes: 60, priceCents: 10000 },
      }),
    ]);
    adminUserId = admin.id;
    clienteId = client.id;

    const clienteUser = await prisma.user.create({
      data: {
        email: 'cliente@test.local',
        passwordHash: null,
        role: 'cliente',
        clientId: client.id,
      },
    });
    clienteUserId = clienteUser.id;
    expect(clienteUserId).toBeTruthy();

    const appointment = await prisma.appointment.create({
      data: {
        clientId: client.id,
        professionalId: professional.id,
        serviceId: service.id,
        source: 'staff',
        status: 'confirmado',
        startsAt: new Date('2030-01-01T13:00:00Z'),
        endsAt: new Date('2030-01-01T14:00:00Z'),
        durationMinutes: 60,
        priceCents: 10000,
        version: 1,
      },
    });
    appointmentId = appointment.id;
  }, 60000);

  afterAll(async () => {
    await app.close();
  });

  it('GET /health responde ok', async () => {
    await request(app.getHttpServer()).get('/health').expect(200).expect({ status: 'ok' });
  });

  it('login staff con contraseña incorrecta -> 401', async () => {
    await request(app.getHttpServer())
      .post('/auth/staff/login')
      .send({ email: 'admin@test.local', password: 'incorrecta' })
      .expect(401);
  });

  it('login staff correcto -> cookie de sesión y /me sin datos sensibles', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/staff/login')
      .send({ email: 'Admin@Test.Local ', password: adminPassword })
      .expect(200);
    expect(res.body.user).toMatchObject({ id: adminUserId, role: 'administrador' });
    expect(res.body.user).not.toHaveProperty('passwordHash');
    const cookie = setCookieHeader(res);
    expect(cookie).toContain('turnos_session=');
    expect(cookie.toLowerCase()).toContain('httponly');

    const me = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', cookie)
      .expect(200);
    expect(me.body.role).toBe('administrador');
  });

  it('GET /me sin sesión -> 401', async () => {
    await request(app.getHttpServer()).get('/auth/me').expect(401);
  });

  it('el cliente no puede entrar por login staff (sin contraseña)', async () => {
    await request(app.getHttpServer())
      .post('/auth/staff/login')
      .send({ email: 'cliente@test.local', password: 'lo-que-sea' })
      .expect(401);
  });

  it('magic link: request no filtra existencia; consume crea sesión y es de un solo uso', async () => {
    mailer.sent.length = 0;
    await request(app.getHttpServer())
      .post('/auth/magic-link/request')
      .send({ email: 'nadie@test.local' })
      .expect(202);
    expect(mailer.sent).toHaveLength(0);

    await request(app.getHttpServer())
      .post('/auth/magic-link/request')
      .send({ email: 'cliente@test.local' })
      .expect(202);
    expect(mailer.sent).toHaveLength(1);

    const token = new URL(mailer.sent[0].url).searchParams.get('token') ?? '';
    expect(token.length).toBeGreaterThanOrEqual(32);

    const sessionAgent = request.agent(app.getHttpServer());
    const consumed = await sessionAgent
      .post('/auth/magic-link/consume')
      .send({ token })
      .expect(200);
    expect(consumed.body.user).toMatchObject({ role: 'cliente', clientId: clienteId });

    await sessionAgent.get('/auth/me').expect(200);

    // Reuso del mismo magic link: rechazado.
    await request(app.getHttpServer())
      .post('/auth/magic-link/consume')
      .send({ token })
      .expect(401);
  });

  it('magic link vencido -> 401', async () => {
    const raw = generateOpaqueToken();
    await prisma.authToken.create({
      data: {
        userId: clienteUserId,
        purpose: 'magic_login',
        tokenHash: hashTokenValue(raw),
        expiresAt: new Date(Date.now() - 1000),
      },
    });
    await request(app.getHttpServer())
      .post('/auth/magic-link/consume')
      .send({ token: raw })
      .expect(401);
  });

  it('logout revoca la sesión', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/staff/login')
      .send({ email: 'admin@test.local', password: adminPassword })
      .expect(200);
    const cookie = setCookieHeader(res);
    await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Cookie', cookie)
      .expect(200);
    await request(app.getHttpServer()).get('/auth/me').set('Cookie', cookie).expect(401);
  });

  it('token de gestión: ligado a turno+versión, consume una sola vez', async () => {
    const { rawToken } = await authService.issueAppointmentToken({
      appointmentId,
      appointmentVersion: 1,
      expiresAt: new Date(Date.now() + 60_000),
    });
    await expect(authService.validateAppointmentToken(rawToken, appointmentId, 1)).resolves.toMatchObject({ appointmentId });
    await expect(authService.validateAppointmentToken(rawToken, appointmentId, 2)).rejects.toThrow();
    await expect(authService.consumeAppointmentToken(rawToken, appointmentId, 1)).resolves.toMatchObject({ appointmentId });
    await expect(authService.consumeAppointmentToken(rawToken, appointmentId, 1)).rejects.toThrow();
  });
});
