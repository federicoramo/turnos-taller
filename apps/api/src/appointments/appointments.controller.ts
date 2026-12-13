import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
  Param,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  agendaQuerySchema,
  appointmentActionBodySchema,
  availabilityQuerySchema,
  publicBookingSchema,
  staffBookingSchema,
  tokenPreviewSchema,
  type AuthenticatedUser,
} from '@turnos/contracts';
import type { Request } from 'express';
import { AuthService } from '../auth/auth.service';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { SessionGuard, extractSessionToken } from '../auth/session.guard';
import { ENV_CONFIG, type EnvConfig } from '../config/env';
import { Inject } from '@nestjs/common';
import { AppointmentsService } from './appointments.service';
import { PublicRateLimiter } from './public-rate-limiter.service';

function parseWith<T>(
  schema: { safeParse: (v: unknown) => { success: boolean; data?: T } },
  value: unknown,
): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success || parsed.data === undefined) {
    throw new BadRequestException('Datos inválidos');
  }
  return parsed.data;
}

@ApiTags('appointments')
@Controller('appointments')
export class AppointmentsController {
  constructor(
    private readonly appointments: AppointmentsService,
    private readonly authService: AuthService,
    private readonly rateLimiter: PublicRateLimiter,
    @Inject(ENV_CONFIG) private readonly env: EnvConfig,
  ) {}

  /** Reserva pública guest checkout (sin cuenta, sin contraseña). */
  @Post('public')
  @HttpCode(201)
  @ApiOperation({ summary: 'Reserva online de cliente (guest checkout)' })
  async createPublic(@Body() body: unknown, @Req() req: Request) {
    const input = parseWith(publicBookingSchema, body);
    this.rateLimiter.check(`${req.ip ?? 'sin-ip'}|${input.client.email}`);
    return this.appointments.createPublicBooking(input);
  }

  /** Disponibilidad de un profesional para un servicio en una fecha local. */
  @Get('availability')
  @ApiOperation({ summary: 'Ventanas de inicio disponibles' })
  availability(@Query() query: unknown) {
    return this.appointments.getAvailability(parseWith(availabilityQuerySchema, query));
  }

  /** Vista previa por token de gestión. GET conceptual: POST sin mutación (regla 9). */
  @Post('token/preview')
  @HttpCode(200)
  @ApiOperation({ summary: 'Vista previa del turno desde un link (no muta)' })
  tokenPreview(@Body() body: unknown) {
    const input = parseWith(tokenPreviewSchema, body);
    return this.appointments.previewByToken(input.token);
  }

  /** Alta de turno desde el panel (recepción/administración). */
  @Post()
  @HttpCode(201)
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('administrador', 'recepcionista')
  createStaff(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    const input = parseWith(staffBookingSchema, body);
    return this.appointments.createStaffBooking(input, user.id);
  }

  /** Agenda (diaria/semanal por rango), acotada por rol/propiedad en servicio. */
  @Get()
  @UseGuards(SessionGuard)
  list(@Query() query: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.appointments.listAppointments(user, parseWith(agendaQuerySchema, query));
  }

  /**
   * Acciones sobre un turno: confirmar, cancelar, reprogramar, completar, ausente.
   * Con sesión (staff/cliente) o con token de gestión del link (cliente).
   * Abrir el link nunca llega acá: la acción es este POST explícito (regla 9).
   */
  @Post(':id/actions')
  @HttpCode(200)
  @ApiOperation({ summary: 'Confirmar/cancelar/reprogramar/completar/ausente' })
  async action(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    const input = parseWith(appointmentActionBodySchema, body);
    if (input.token) {
      return this.appointments.performAction({ appointmentId: id, body: input, sessionUser: null });
    }
    const raw = extractSessionToken(req, this.env.SESSION_COOKIE_NAME);
    if (!raw) throw new UnauthorizedException('Sesión o token requerido');
    const user = await this.authService.validateSession(raw);
    return this.appointments.performAction({ appointmentId: id, body: input, sessionUser: user });
  }
}
