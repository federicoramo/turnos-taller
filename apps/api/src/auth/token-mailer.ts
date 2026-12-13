import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENV_CONFIG, type EnvConfig } from '../config/env';

/**
 * Puerto de entrega de links mágicos. La implementación productiva por email
 * llega en la Fase 5 (proveedor transaccional + webhooks, reglas 7 y 10).
 * En desarrollo se registra el link SOLO fuera de producción.
 */
export interface AuthTokenMailer {
  sendMagicLink(email: string, magicUrl: string): Promise<void>;
}

export const AUTH_TOKEN_MAILER = Symbol('AUTH_TOKEN_MAILER');

@Injectable()
export class LogTokenMailer implements AuthTokenMailer {
  private readonly logger = new Logger('AuthTokenMailer');

  constructor(@Inject(ENV_CONFIG) private readonly env: EnvConfig) {}

  async sendMagicLink(email: string, magicUrl: string): Promise<void> {
    if (this.env.NODE_ENV === 'production') {
      throw new Error('Entrega de magic links no configurada para producción (Fase 5)');
    }
    this.logger.log(`[dev-only] magic link para ${email}: ${magicUrl}`);
  }
}
