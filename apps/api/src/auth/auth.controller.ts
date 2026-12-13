import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  magicLinkConsumeSchema,
  magicLinkRequestSchema,
  staffLoginSchema,
  type AuthenticatedUser,
} from '@turnos/contracts';
import type { Response } from 'express';
import { ENV_CONFIG, type EnvConfig } from '../config/env';
import { AuthService } from './auth.service';
import type { AuthenticatedRequest } from './auth.types';
import { CurrentUser } from './current-user.decorator';
import { SessionGuard, extractSessionToken } from './session.guard';

function parseBody<T>(schema: { safeParse: (v: unknown) => { success: boolean; data?: T } }, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success || parsed.data === undefined) {
    throw new BadRequestException('Datos inválidos');
  }
  return parsed.data;
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    @Inject(ENV_CONFIG) private readonly env: EnvConfig,
  ) {}

  private setSessionCookie(res: Response, rawSessionToken: string): void {
    res.cookie(this.env.SESSION_COOKIE_NAME, rawSessionToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.env.NODE_ENV === 'production',
      path: '/',
      maxAge: this.env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000,
    });
  }

  /** Login staff por email+contraseña. El cliente nunca entra por acá. */
  @Post('staff/login')
  @HttpCode(200)
  async staffLogin(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: AuthenticatedUser }> {
    const input = parseBody(staffLoginSchema, body);
    const { rawSessionToken, user } = await this.authService.loginStaff(
      input.email,
      input.password,
    );
    this.setSessionCookie(res, rawSessionToken);
    return { user };
  }

  /** Siempre 202: no filtra si el email tiene cuenta cliente. */
  @Post('magic-link/request')
  @HttpCode(202)
  async magicLinkRequest(@Body() body: unknown): Promise<{ accepted: true }> {
    const input = parseBody(magicLinkRequestSchema, body);
    await this.authService.requestMagicLink(input.email);
    return { accepted: true };
  }

  /** Consume el token del magic link y abre sesión. Un solo uso. */
  @Post('magic-link/consume')
  @HttpCode(200)
  async magicLinkConsume(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: AuthenticatedUser }> {
    const input = parseBody(magicLinkConsumeSchema, body);
    const { rawSessionToken, user } = await this.authService.consumeMagicLink(input.token);
    this.setSessionCookie(res, rawSessionToken);
    return { user };
  }

  @Post('logout')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async logout(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ ok: true }> {
    const raw = extractSessionToken(req, this.env.SESSION_COOKIE_NAME);
    await this.authService.revokeSession(raw);
    res.clearCookie(this.env.SESSION_COOKIE_NAME, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: this.env.NODE_ENV === 'production',
    });
    return { ok: true };
  }

  @Get('me')
  @UseGuards(SessionGuard)
  me(@CurrentUser() user: AuthenticatedUser | undefined): AuthenticatedUser {
    if (!user) throw new UnauthorizedException('Sesión inválida');
    return user;
  }
}
