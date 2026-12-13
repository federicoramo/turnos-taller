import { Module, Global } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { ENV_CONFIG, parseEnv } from '../config/env';
import { AUTH_TOKEN_MAILER, LogTokenMailer } from './token-mailer';
import { PrismaModule } from '../prisma/prisma.module';

@Global()
@Module({
  imports: [PrismaModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    { provide: ENV_CONFIG, useFactory: () => parseEnv() },
    { provide: AUTH_TOKEN_MAILER, useClass: LogTokenMailer },
  ],
  exports: [AuthService, ENV_CONFIG, AUTH_TOKEN_MAILER],
})
export class AuthModule {}