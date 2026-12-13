import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { ENV_CONFIG, type EnvConfig } from '../config/env';
import type { AuthenticatedRequest } from './auth.types';
import { AuthService } from './auth.service';

export function extractSessionToken(
  request: Request,
  cookieName: string,
): string | undefined {
  const cookies = (request as Request & { cookies?: Record<string, string> }).cookies;
  const fromCookie = cookies?.[cookieName];
  if (fromCookie) return fromCookie;
  const header = request.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice('Bearer '.length).trim() || undefined;
  return undefined;
}

/** Valida la sesión server-side (cookie httpOnly o Bearer) en cada request. */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly authService: AuthService,
    @Inject(ENV_CONFIG) private readonly env: EnvConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const raw = extractSessionToken(request, this.env.SESSION_COOKIE_NAME);
    if (!raw) throw new UnauthorizedException('Sesión inválida');
    request.user = await this.authService.validateSession(raw);
    return true;
  }
}
