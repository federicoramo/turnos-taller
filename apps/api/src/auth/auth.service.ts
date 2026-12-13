import {
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import type { AuthenticatedUser } from '@turnos/contracts';
import { ENV_CONFIG, type EnvConfig } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import {
  DUMMY_PASSWORD_HASH,
  generateOpaqueToken,
  hashTokenValue,
  verifyPassword,
} from './token-crypto';
import { AUTH_TOKEN_MAILER, type AuthTokenMailer } from './token-mailer';

interface PublicUserRow {
  id: string;
  email: string;
  role: AuthenticatedUser['role'];
  clientId: string | null;
  professionalId: string | null;
  isActive: boolean;
}

const PUBLIC_USER_SELECT = {
  id: true,
  email: true,
  role: true,
  clientId: true,
  professionalId: true,
  isActive: true,
} as const;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV_CONFIG) private readonly env: EnvConfig,
    @Inject(AUTH_TOKEN_MAILER) private readonly tokenMailer: AuthTokenMailer,
  ) {}

  private toPublicUser(row: PublicUserRow): AuthenticatedUser {
    return {
      id: row.id,
      email: row.email,
      role: row.role,
      clientId: row.clientId,
      professionalId: row.professionalId,
    };
  }

  private sessionExpiresAt(from = new Date()): Date {
    return new Date(from.getTime() + this.env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  }

  private assertTokenUsable(
    token: { expiresAt: Date; consumedAt: Date | null; revokedAt: Date | null } | null,
    now = new Date(),
  ): asserts token is NonNullable<typeof token> {
    if (!token || token.consumedAt || token.revokedAt || token.expiresAt <= now) {
      throw new UnauthorizedException('Token inválido o vencido');
    }
  }

  /** Login de staff (administrador/recepcionista/profesional) con contraseña. */
  async loginStaff(
    email: string,
    password: string,
  ): Promise<{ rawSessionToken: string; user: AuthenticatedUser }> {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { ...PUBLIC_USER_SELECT, passwordHash: true },
    });

    // Igualar tiempos si no hay credencial utilizable (anti-enumeración).
    const storedHash = user?.passwordHash ?? DUMMY_PASSWORD_HASH;
    const passwordOk = await verifyPassword(password, storedHash);
    if (
      !user ||
      !user.isActive ||
      user.role === 'cliente' ||
      !user.passwordHash ||
      !passwordOk
    ) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    const rawSessionToken = generateOpaqueToken();
    await this.prisma.$transaction(async (tx) => {
      await tx.authToken.create({
        data: {
          userId: user.id,
          purpose: 'sesion',
          tokenHash: hashTokenValue(rawSessionToken),
          expiresAt: this.sessionExpiresAt(),
        },
      });
      await tx.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      });
    });
    return { rawSessionToken, user: this.toPublicUser(user) };
  }

  /**
   * Solicita un magic link tamaño cliente. Siempre "aceptado" hacia afuera,
   * exista o no la cuenta, para no filtrar qué emails tienen cuenta.
   */
  async requestMagicLink(email: string): Promise<void> {
    const user = await this.prisma.user.findFirst({
      where: { email, role: 'cliente', isActive: true, clientId: { not: null } },
      select: { id: true },
    });
    if (!user) return;

    const rawToken = generateOpaqueToken();
    const expiresAt = new Date(
      Date.now() + this.env.MAGIC_LINK_TTL_MINUTES * 60 * 1000,
    );
    await this.prisma.authToken.create({
      data: {
        userId: user.id,
        purpose: 'magic_login',
        tokenHash: hashTokenValue(rawToken),
        expiresAt,
      },
    });

    const magicUrl = `${this.env.WEB_BASE_URL.replace(/\/$/, '')}/mi-cuenta?token=${encodeURIComponent(rawToken)}`;
    try {
      await this.tokenMailer.sendMagicLink(email, magicUrl);
    } catch (error) {
      // Sin email ni token en el log: la entrega productiva es Fase 5.
      this.logger.error(
        `No se pudo entregar magic link: ${error instanceof Error ? error.message : 'error desconocido'}`,
      );
    }
  }

  /** Consume el magic link (un solo uso, atómico) y crea la sesión. */
  async consumeMagicLink(
    rawToken: string,
  ): Promise<{ rawSessionToken: string; user: AuthenticatedUser }> {
    const tokenHash = hashTokenValue(rawToken);
    const rawSessionToken = generateOpaqueToken();

    return this.prisma.$transaction(async (tx) => {
      const token = await tx.authToken.findUnique({
        where: { tokenHash },
        include: {
          user: { select: { ...PUBLIC_USER_SELECT } },
        },
      });
      if (!token || token.purpose !== 'magic_login' || !token.user) {
        throw new UnauthorizedException('Token inválido o vencido');
      }
      this.assertTokenUsable(token);
      if (token.user.role !== 'cliente' || !token.user.isActive) {
        throw new UnauthorizedException('Token inválido o vencido');
      }

      const consumed = await tx.authToken.updateMany({
        where: { id: token.id, consumedAt: null, revokedAt: null },
        data: { consumedAt: new Date() },
      });
      if (consumed.count !== 1) {
        throw new UnauthorizedException('Token inválido o vencido');
      }

      await tx.authToken.create({
        data: {
          userId: token.user.id,
          purpose: 'sesion',
          tokenHash: hashTokenValue(rawSessionToken),
          expiresAt: this.sessionExpiresAt(),
        },
      });
      await tx.user.update({
        where: { id: token.user.id },
        data: { lastLoginAt: new Date() },
      });
      return { rawSessionToken, user: this.toPublicUser(token.user) };
    });
  }

  async validateSession(rawToken: string): Promise<AuthenticatedUser> {
    const token = await this.prisma.authToken.findUnique({
      where: { tokenHash: hashTokenValue(rawToken) },
      include: { user: { select: { ...PUBLIC_USER_SELECT } } },
    });
    if (!token || token.purpose !== 'sesion' || !token.user) {
      throw new UnauthorizedException('Sesión inválida');
    }
    this.assertTokenUsable(token);
    if (!token.user.isActive) {
      throw new UnauthorizedException('Sesión inválida');
    }
    return this.toPublicUser(token.user);
  }

  async revokeSession(rawToken: string | undefined): Promise<void> {
    if (!rawToken) return;
    await this.prisma.authToken.updateMany({
      where: {
        tokenHash: hashTokenValue(rawToken),
        purpose: 'sesion',
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
  }

  /**
   * Emite el token de gestión de UN turno, ligado a su versión vigente.
   * Lo usan los links de los recordatorios (Fase 5); la acción siempre
   * requiere un POST explícito del usuario (regla 9, Fase 4).
   */
  async issueAppointmentToken(args: {
    appointmentId: string;
    appointmentVersion: number;
    expiresAt: Date;
  }): Promise<{ rawToken: string; expiresAt: Date }> {
    const rawToken = generateOpaqueToken();
    await this.prisma.authToken.create({
      data: {
        appointmentId: args.appointmentId,
        appointmentVersion: args.appointmentVersion,
        purpose: 'gestion_turno',
        tokenHash: hashTokenValue(rawToken),
        expiresAt: args.expiresAt,
      },
    });
    return { rawToken, expiresAt: args.expiresAt };
  }

  /** Valida sin saber turno/versión: para la pantalla pública de vista previa del link. */
  async validateAppointmentTokenByRaw(
    rawToken: string,
  ): Promise<{ appointmentId: string; appointmentVersion: number }> {
    const token = await this.prisma.authToken.findUnique({
      where: { tokenHash: hashTokenValue(rawToken) },
    });
    if (
      !token ||
      token.purpose !== 'gestion_turno' ||
      !token.appointmentId ||
      token.appointmentVersion == null
    ) {
      throw new UnauthorizedException('Token inválido o vencido');
    }
    this.assertTokenUsable(token);
    const appointment = await this.prisma.appointment.findUnique({
      where: { id: token.appointmentId },
      select: { version: true },
    });
    if (!appointment || appointment.version !== token.appointmentVersion) {
      throw new UnauthorizedException('Token inválido o vencido');
    }
    return {
      appointmentId: token.appointmentId,
      appointmentVersion: token.appointmentVersion,
    };
  }

  async validateAppointmentToken(
    rawToken: string,
    appointmentId: string,
    currentVersion: number,
  ): Promise<{ appointmentId: string; appointmentVersion: number }> {
    const token = await this.prisma.authToken.findUnique({
      where: { tokenHash: hashTokenValue(rawToken) },
    });
    if (!token || token.purpose !== 'gestion_turno') {
      throw new UnauthorizedException('Token inválido o vencido');
    }
    this.assertTokenUsable(token);
    if (
      token.appointmentId !== appointmentId ||
      token.appointmentVersion !== currentVersion
    ) {
      throw new UnauthorizedException('Token inválido o vencido');
    }
    return {
      appointmentId: token.appointmentId as string,
      appointmentVersion: token.appointmentVersion as number,
    };
  }

  /** Valida y consume en el acto (para confirmar/cancelar): un solo uso. */
  async consumeAppointmentToken(
    rawToken: string,
    appointmentId: string,
    currentVersion: number,
  ): Promise<{ appointmentId: string; appointmentVersion: number }> {
    const validated = await this.validateAppointmentToken(
      rawToken,
      appointmentId,
      currentVersion,
    );
    const consumed = await this.prisma.authToken.updateMany({
      where: {
        tokenHash: hashTokenValue(rawToken),
        purpose: 'gestion_turno',
        consumedAt: null,
        revokedAt: null,
      },
      data: { consumedAt: new Date() },
    });
    if (consumed.count !== 1) {
      throw new UnauthorizedException('Token inválido o vencido');
    }
    return validated;
  }
}
