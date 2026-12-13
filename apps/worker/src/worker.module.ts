import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaService } from './prisma/prisma.service';
import { QueueService } from './queues/queue.service';
import { ReminderProcessor } from './processors/reminder.processor';
import { ReconciliationProcessor } from './processors/reconciliation.processor';
import { MailWebhookController } from './webhooks/mail-webhook.controller';
import { ENV_CONFIG, parseWorkerEnv } from './config/env';
import { MAIL_PROVIDER, DevNullMailer } from '@turnos/email';
import { ResendMailProvider } from './email/resend-mail.provider';

@Module({
  imports: [ScheduleModule.forRoot()],
  controllers: [MailWebhookController],
  providers: [
    PrismaService,
    QueueService,
    ReminderProcessor,
    ReconciliationProcessor,
    { provide: ENV_CONFIG, useFactory: () => parseWorkerEnv() },
    {
      provide: MAIL_PROVIDER,
      useFactory: (env: ReturnType<typeof parseWorkerEnv>) => {
        if (process.env.RESEND_API_KEY) {
          return new ResendMailProvider();
        }
        return new DevNullMailer();
      },
      inject: [ENV_CONFIG],
    },
  ],
})
export class WorkerModule {}
