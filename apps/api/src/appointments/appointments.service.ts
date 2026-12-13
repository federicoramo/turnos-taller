import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  addMinutes,
  canAccessAppointment,
  canActorPerform,
  canTransition,
  computeStartWindows,
  isStartAvailable,
  localDateTimeToUtc,
  nextStatus,
  planReminders,
  utcToLocalDate,
  type AvailabilityInput,
  type ActorContext,
} from '@turnos/core';
import type {
  AgendaQuery,
  AppointmentActionBody,
  PublicBookingInput,
  StaffBookingInput,
} from '@turnos/contracts';
import { AuthService } from '../auth/auth.service';
import { hashTokenValue } from '../auth/token-crypto';
import { PrismaService } from '../prisma/prisma.service';

const DEFAULT_SETTINGS = {
  timezone: 'America/Argentina/Buenos_Aires',
  bufferMinutes: 0,
  cancellationLeadMinutes: 1440,
  reminderLeadMinutes: [2880, 120] as number[],
};

const APPOINTMENT_INCLUDE = {
  client: { select: { id: true, fullName: true, email: true, phone: true } },
  professional: { select: { id: true, fullName: true } },
  service: { select: { id: true, name: true, durationMinutes: true, priceCents: true } },
  vehicleType: { select: { id: true, name: true, multiplier: true } },
} as const;

function isExclusionError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  const code = (error as { code?: string } | null)?.code;
  return (
    code === 'P2002' ||
    message.includes('appointments_no_overlap') ||
    message.includes('23P01') ||
    message.includes('exclusion constraint')
  );
}

@Injectable()
export class AppointmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authService: AuthService,
  ) {}

  private async getSettings(now = new Date()): Promise<typeof DEFAULT_SETTINGS> {
    void now;
    const row = await this.prisma.businessSettings.findUnique({ where: { id: 1 } });
    if (!row) return { ...DEFAULT_SETTINGS };
    return {
      timezone: row.timezone || DEFAULT_SETTINGS.timezone,
      bufferMinutes: row.bufferMinutes,
      cancellationLeadMinutes: row.cancellationLeadMinutes,
      reminderLeadMinutes: row.reminderLeadMinutes.length ? row.reminderLeadMinutes : [...DEFAULT_SETTINGS.reminderLeadMinutes],
    };
  }

  private async buildAvailabilityInput(args: {
    professionalId: string;
    date: string;
    durationMinutes: number;
    bufferMinutes: number;
    now: Date;
    excludeAppointmentId?: string;
  }): Promise<AvailabilityInput> {
    const settings = await this.getSettings();
    const dayStart = localDateTimeToUtc(args.date, 0, settings.timezone);
    const dayEnd = localDateTimeToUtc(args.date, 1440, settings.timezone);

    const [schedules, holidays, blocks, appointments] = await Promise.all([
      this.prisma.weeklyAvailability.findMany({ where: { professionalId: args.professionalId } }),
      this.prisma.holiday.findMany({ select: { date: true } }),
      this.prisma.timeBlock.findMany({
        where: { professionalId: args.professionalId, startsAt: { lt: dayEnd }, endsAt: { gt: dayStart } },
        select: { startsAt: true, endsAt: true },
      }),
      this.prisma.appointment.findMany({
        where: {
          professionalId: args.professionalId,
          status: { not: 'cancelado' },
          startsAt: { lt: dayEnd },
          endsAt: { gt: dayStart },
          ...(args.excludeAppointmentId ? { id: { not: args.excludeAppointmentId } } : {}),
        },
        select: { startsAt: true, endsAt: true, bufferAfterMinutes: true },
      }),
    ]);

    return {
      date: args.date,
      timeZone: settings.timezone,
      durationMinutes: args.durationMinutes,
      bufferMinutes: args.bufferMinutes,
      schedules,
      holidays: holidays.map((h) => h.date.toISOString().slice(0, 10)),
      blocks,
      appointments,
      now: args.now,
    };
  }

  async getAvailability(query: { professionalId: string; serviceId: string; date: string }, now = new Date()) {
    const [professional, service, link] = await Promise.all([
      this.prisma.professional.findUnique({ where: { id: query.professionalId }, select: { id: true, active: true } }),
      this.prisma.service.findUnique({ where: { id: query.serviceId }, select: { id: true, active: true, durationMinutes: true } }),
      this.prisma.professionalService.findUnique({
        where: { professionalId_serviceId: { professionalId: query.professionalId, serviceId: query.serviceId } },
        select: { professionalId: true },
      }),
    ]);
    if (!professional?.active) throw new NotFoundException('Profesional no encontrado o inactivo');
    if (!service?.active) throw new NotFoundException('Servicio no encontrado o inactivo');
    const settings = await this.getSettings();
    if (!link) {
      return { date: query.date, timeZone: settings.timezone, windows: [] as Array<{ earliestStart: string; latestStart: string }> };
    }
    const input = await this.buildAvailabilityInput({
      professionalId: query.professionalId,
      date: query.date,
      durationMinutes: service.durationMinutes,
      bufferMinutes: settings.bufferMinutes,
      now,
    });
    return {
      date: query.date,
      timeZone: settings.timezone,
      windows: computeStartWindows(input).map((w) => ({
        earliestStart: w.start.toISOString(),
        latestStart: w.latestStart.toISOString(),
      })),
    };
  }

  private async assertSlotAvailable(args: {
    professionalId: string;
    durationMinutes: number;
    bufferMinutes: number;
    startsAt: Date;
    now: Date;
    excludeAppointmentId?: string;
  }): Promise<void> {
    const settings = await this.getSettings();
    const date = utcToLocalDate(args.startsAt, settings.timezone);
    const input = await this.buildAvailabilityInput({
      professionalId: args.professionalId,
      date,
      durationMinutes: args.durationMinutes,
      bufferMinutes: args.bufferMinutes,
      now: args.now,
      excludeAppointmentId: args.excludeAppointmentId,
    });
    if (!isStartAvailable({ ...input, startsAt: args.startsAt })) {
      throw new ConflictException('El horario no está disponible para ese profesional');
    }
  }

  private reminderRows(appointmentId: string, version: number, startsAt: Date, now: Date, leads: number[]) {
    return planReminders({ startsAt, leadMinutesList: leads, now }).map((p) => ({
      appointmentId,
      appointmentVersion: version,
      channel: p.channel,
      leadMinutes: p.leadMinutes,
      scheduledFor: p.scheduledFor,
      status: p.status,
      omissionReason: p.omissionReason,
    }));
  }

  async createPublicBooking(input: PublicBookingInput, now = new Date()) {
    const client = await this.prisma.client.upsert({
      where: { email: input.client.email },
      create: { fullName: input.client.fullName, email: input.client.email, phone: input.client.phone },
      update: {},
      select: { id: true },
    });
    // Cuenta implícita del cliente (guest checkout), sin contraseña.
    const existingUser = await this.prisma.user.findUnique({ where: { clientId: client.id }, select: { id: true } });
    if (!existingUser) {
      try {
        await this.prisma.user.create({
          data: { email: input.client.email, passwordHash: null, role: 'cliente', clientId: client.id },
        });
      } catch {
        // Carrera: otro request creó la cuenta; el cliente ya existe igual.
      }
    }
    return this.createAppointment(
      {
        clientId: client.id,
        professionalId: input.professionalId,
        serviceId: input.serviceId,
        vehicleTypeId: input.vehicleTypeId ?? null,
        startsAt: new Date(input.startsAt),
        source: 'publica',
        createdByUserId: null,
        notes: null,
      },
      now,
    );
  }

  async createStaffBooking(input: StaffBookingInput, createdByUserId: string, now = new Date()) {
    const client = await this.prisma.client.findUnique({ where: { id: input.clientId }, select: { id: true } });
    if (!client) throw new NotFoundException('Cliente no encontrado');
    return this.createAppointment(
      {
        clientId: input.clientId,
        professionalId: input.professionalId,
        serviceId: input.serviceId,
        vehicleTypeId: input.vehicleTypeId ?? null,
        startsAt: new Date(input.startsAt),
        source: 'staff',
        createdByUserId,
        notes: input.notes ?? null,
      },
      now,
    );
  }

  private async createAppointment(
    args: {
      clientId: string;
      professionalId: string;
      serviceId: string;
      vehicleTypeId: string | null;
      startsAt: Date;
      source: 'publica' | 'staff';
      createdByUserId: string | null;
      notes: string | null;
    },
    now: Date,
  ) {
    if (args.startsAt.getTime() <= now.getTime()) {
      throw new BadRequestException('El turno debe ser en el futuro');
    }
    const [professional, service, link] = await Promise.all([
      this.prisma.professional.findUnique({ where: { id: args.professionalId }, select: { id: true, active: true } }),
      this.prisma.service.findUnique({ where: { id: args.serviceId }, select: { id: true, active: true, durationMinutes: true, priceCents: true, currency: true } }),
      this.prisma.professionalService.findUnique({
        where: { professionalId_serviceId: { professionalId: args.professionalId, serviceId: args.serviceId } },
        select: { professionalId: true },
      }),
    ]);
    if (!professional?.active) throw new NotFoundException('Profesional no encontrado o inactivo');
    if (!service?.active) throw new NotFoundException('Servicio no encontrado o inactivo');
    if (!link) throw new ConflictException('El profesional no ofrece ese servicio');

    const settings = await this.getSettings();
    await this.assertSlotAvailable({
      professionalId: args.professionalId,
      durationMinutes: service.durationMinutes,
      bufferMinutes: settings.bufferMinutes,
      startsAt: args.startsAt,
      now,
    });
    const endsAt = addMinutes(args.startsAt, service.durationMinutes);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const appointment = await tx.appointment.create({
          data: {
            clientId: args.clientId,
            professionalId: args.professionalId,
            serviceId: args.serviceId,
            vehicleTypeId: args.vehicleTypeId,
            source: args.source,
            status: 'pendiente',
            startsAt: args.startsAt,
            endsAt,
            durationMinutes: service.durationMinutes,
            bufferAfterMinutes: settings.bufferMinutes,
            priceCents: service.priceCents,
            currency: service.currency,
            version: 1,
            notes: args.notes,
            createdByUserId: args.createdByUserId,
          },
          include: APPOINTMENT_INCLUDE,
        });
        await tx.appointmentStatusHistory.create({
          data: {
            appointmentId: appointment.id,
            fromStatus: null,
            toStatus: 'pendiente',
            changedByUserId: args.createdByUserId,
            reason: args.source === 'publica' ? 'Reserva online' : 'Creado por recepción',
          },
        });
        await tx.reminder.createMany({
          data: this.reminderRows(appointment.id, 1, args.startsAt, now, settings.reminderLeadMinutes),
        });
        return appointment;
      });
    } catch (error) {
      if (isExclusionError(error)) {
        throw new ConflictException('El horario no está disponible para ese profesional');
      }
      throw error;
    }
  }

  private toActor(user: { role: string; clientId: string | null; professionalId: string | null }): ActorContext {
    return {
      role: user.role as ActorContext['role'],
      clientId: user.clientId,
      professionalId: user.professionalId,
    };
  }

  async listAppointments(
    actorUser: { role: string; clientId: string | null; professionalId: string | null },
    query: AgendaQuery,
  ) {
    const from = new Date(query.from);
    const to = new Date(query.to);
    if (!(to.getTime() > from.getTime())) {
      throw new BadRequestException('El rango de agenda es inválido');
    }
    const where: Record<string, unknown> = {
      startsAt: { gte: from, lt: to },
      ...(query.status ? { status: query.status } : {}),
    };
    if (actorUser.role === 'cliente') {
      if (!actorUser.clientId) throw new ForbiddenException('Sin cliente asociado');
      where.clientId = actorUser.clientId;
    } else if (actorUser.role === 'profesional') {
      if (!actorUser.professionalId) throw new ForbiddenException('Sin profesional asociado');
      where.professionalId = actorUser.professionalId;
    } else if (query.professionalId) {
      where.professionalId = query.professionalId;
    }
    const rows = await this.prisma.appointment.findMany({
      where: where as never,
      include: APPOINTMENT_INCLUDE,
      orderBy: { startsAt: 'asc' },
    });
    return rows;
  }

  async previewByToken(rawToken: string) {
    const { appointmentId } = await this.authService.validateAppointmentTokenByRaw(rawToken);
    const appointment = await this.prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: APPOINTMENT_INCLUDE,
    });
    if (!appointment) throw new UnauthorizedException('Token inválido o vencido');
    return appointment;
  }

  async performAction(args: {
    appointmentId: string;
    body: AppointmentActionBody;
    sessionUser?: { id: string; role: string; clientId: string | null; professionalId: string | null } | null;
    now?: Date;
  }) {
    const now = args.now ?? new Date();
    const { action } = args.body;
    const settings = await this.getSettings();
    const current = await this.prisma.appointment.findUnique({
      where: { id: args.appointmentId },
      select: {
        id: true, clientId: true, professionalId: true, status: true, startsAt: true,
        endsAt: true, durationMinutes: true, bufferAfterMinutes: true, version: true,
      },
    });
    if (!current) throw new NotFoundException('Turno no encontrado');

    const viaToken = !!args.body.token;
    const actor: ActorContext = viaToken
      ? { role: 'cliente', clientId: current.clientId, professionalId: null }
      : args.sessionUser
        ? this.toActor(args.sessionUser)
        : (() => { throw new UnauthorizedException('Sesión o token requerido'); })();

    if (!viaToken && args.sessionUser && args.sessionUser.role === 'cliente') {
      const accessActor = {
        id: args.sessionUser.id,
        role: args.sessionUser.role as ActorContext['role'],
        clientId: args.sessionUser.clientId,
        professionalId: args.sessionUser.professionalId,
      };
      if (!canAccessAppointment(accessActor, current)) {
        throw new ForbiddenException('El turno no pertenece al cliente');
      }
    }

    if (viaToken) {
      // Autenticación del link primero: token inválido/reusado es 401 aunque
      // el turno ya esté en estado terminal. El consumo atómico va en la tx.
      await this.authService.validateAppointmentToken(
        args.body.token as string,
        current.id,
        current.version,
      );
    }

    const appointmentCtx = {
      clientId: current.clientId,
      professionalId: current.professionalId,
      status: current.status,
      startsAt: current.startsAt,
    };
    if (!canTransition(current.status, action)) {
      throw new ConflictException(`No se puede ${action} un turno ${current.status}`);
    }
    if (!canActorPerform(actor, appointmentCtx, action, now, settings.cancellationLeadMinutes)) {
      if (actor.role === 'cliente' && (action === 'cancelar' || action === 'reprogramar')) {
        throw new ForbiddenException(
          `Dentro de las ${settings.cancellationLeadMinutes / 60} h del turno solo recepción puede cancelar o reprogramar`,
        );
      }
      throw new ForbiddenException('Sin permiso para esta acción sobre este turno');
    }

    if ((action === 'completar' || action === 'ausente') && now.getTime() < current.startsAt.getTime()) {
      throw new BadRequestException('El turno todavía no comenzó');
    }

    const isLateCancellation =
      action === 'cancelar' &&
      current.startsAt.getTime() - now.getTime() < settings.cancellationLeadMinutes * 60_000;
    if ((args.body.lateFeeCents ?? 0) > 0 && !isLateCancellation) {
      throw new BadRequestException('El cargo por cancelación tardía solo aplica dentro del plazo de cancelación');
    }

    let targetStart: Date | null = null;
    if (action === 'reprogramar') {
      if (!args.body.startsAt) throw new BadRequestException('reprogramar requiere startsAt');
      targetStart = new Date(args.body.startsAt);
      if (targetStart.getTime() <= now.getTime()) {
        throw new BadRequestException('El nuevo horario debe ser en el futuro');
      }
      await this.assertSlotAvailable({
        professionalId: current.professionalId,
        durationMinutes: current.durationMinutes,
        bufferMinutes: current.bufferAfterMinutes,
        startsAt: targetStart,
        now,
        excludeAppointmentId: current.id,
      });
    }

    const next = nextStatus(current.status, action) as NonNullable<ReturnType<typeof nextStatus>>;
    const nextVersion = current.version + 1;
    const nextStarts = targetStart ?? current.startsAt;
    const nextEnds = targetStart ? addMinutes(targetStart, current.durationMinutes) : current.endsAt;

    try {
      return await this.prisma.$transaction(async (tx) => {
        if (viaToken) {
          const consumed = await tx.authToken.updateMany({
            where: {
              tokenHash: hashTokenValue(args.body.token as string),
              purpose: 'gestion_turno',
              appointmentId: current.id,
              appointmentVersion: current.version,
              consumedAt: null,
              revokedAt: null,
              expiresAt: { gt: now },
            },
            data: { consumedAt: now },
          });
          if (consumed.count !== 1) throw new UnauthorizedException('Token inválido o vencido');
        }

        const updated = await tx.appointment.updateMany({
          where: { id: current.id, version: current.version },
          data: {
            status: next,
            startsAt: nextStarts,
            endsAt: nextEnds,
            version: nextVersion,
            ...(action === 'cancelar' && isLateCancellation
              ? { lateCancellationFeeCents: args.body.lateFeeCents ?? 0 }
              : {}),
          },
        });
        if (updated.count !== 1) {
          throw new ConflictException('El turno cambió mientras se procesaba la acción');
        }

        await tx.reminder.updateMany({
          where: { appointmentId: current.id, status: { in: ['pendiente', 'fallido'] } },
          data: { status: 'cancelado' },
        });
        if (action === 'confirmar' || action === 'reprogramar') {
          await tx.reminder.createMany({
            data: this.reminderRows(current.id, nextVersion, nextStarts, now, settings.reminderLeadMinutes),
          });
        }
        await tx.appointmentStatusHistory.create({
          data: {
            appointmentId: current.id,
            fromStatus: current.status,
            toStatus: next,
            changedByUserId: args.sessionUser?.id ?? null,
            reason: args.body.reason ?? null,
          },
        });
        return tx.appointment.findUnique({ where: { id: current.id }, include: APPOINTMENT_INCLUDE });
      });
    } catch (error) {
      if (isExclusionError(error)) {
        throw new ConflictException('El horario no está disponible para ese profesional');
      }
      throw error;
    }
  }
}
