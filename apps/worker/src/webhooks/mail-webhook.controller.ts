import {
  Controller,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Post,
  RawBodyRequest,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { MAIL_PROVIDER, type MailProvider, type WebhookEvent } from '@turnos/email';
import { PrismaService } from '../prisma/prisma.service';
import { QueueService } from '../queues/queue.service';

function getHeader(req: Request, name: string): string | undefined {
  const v = req.headers[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
}

@ApiTags('webhooks')
@Controller('webhooks/mail')
export class MailWebhookController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queueService: QueueService,
    @Inject(MAIL_PROVIDER) private readonly mailProvider: MailProvider,
  ) {}

  @Post()
  @HttpCode(200)
  @ApiOperation({ summary: 'Webhook de eventos del proveedor de email' })
  async receive(@Req() req: RawBodyRequest<Request>) {
    const signature = getHeader(req, 'x-signature');
    const timestamp = getHeader(req, 'x-timestamp');
    const rawBody = typeof req.rawBody === 'string' ? req.rawBody : req.rawBody?.toString('utf8') ?? JSON.stringify(req.body);
    let event: WebhookEvent | null = null;
    try {
      event = await this.mailProvider.verifyWebhookSignature({
        rawBody,
        signature,
        timestamp,
      });
    } catch (err) {
      this.logger.error('Firma de webhook inválida', err);
      throw new HttpException('Firma inválida', HttpStatus.UNAUTHORIZED);
    }
    if (!event) {
      const parsed = this.parseGenericEvent(req.body);
      if (!parsed) return { accepted: true };
      event = {
        type: parsed.type,
        messageId: parsed.messageId,
        timestamp: parsed.timestamp,
        recipient: '',
      };
    }

    const provider = this.mailProvider.name;
    const externalEventId = event.messageId ?? `unknown-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const saved = await this.prisma.mailWebhookEvent.create({
      data: {
        provider,
        externalEventId,
        eventType: event.type,
        payload: event as any,
      },
    }).catch(() => null);

    if (!saved) {
      return { accepted: true, duplicate: true };
    }

    const interpreted = await this.mailProvider.interpretWebhookEvent(event);
    if (!interpreted) {
      return { accepted: true, ignored: true };
    }

    const reminder = await this.prisma.reminder.findFirst({
      where: { providerMessageId: interpreted.providerMessageId },
      select: { id: true, status: true, appointmentId: true, appointmentVersion: true },
    });

    if (!reminder) {
      this.logger.warn(`Webhook para msg ${interpreted.providerMessageId} sin reminder asociado`);
      return { accepted: true, notFound: true };
    }

    if (['enviado', 'fallido', 'cancelado', 'omitido'].includes(reminder.status)) {
      return { accepted: true, alreadyTerminal: true };
    }

    if (interpreted.accepted === true) {
      await this.prisma.reminder.update({
        where: { id: reminder.id },
        data: { status: 'enviado', sentAt: new Date(), nextAttemptAt: null },
      });
      this.logger.log(`Webhook confirmó envío: reminder ${reminder.id}`);
    } else if (interpreted.accepted === false) {
      await this.prisma.reminder.update({
        where: { id: reminder.id },
        data: { status: 'fallido', lastError: `Webhook: ${interpreted.eventType}`, nextAttemptAt: null },
      });
      this.logger.warn(`Webhook confirmó fallo: reminder ${reminder.id} (${interpreted.eventType})`);
    } else {
      await this.prisma.reminder.update({
        where: { id: reminder.id },
        data: { status: 'incierto', lastError: `Webhook sin confirmación: ${interpreted.eventType}` },
      });
      this.logger.warn(`Webhook incierto: reminder ${reminder.id}`);
    }

    await this.prisma.mailWebhookEvent.update({
      where: { id: saved.id },
      data: { processedAt: new Date() },
    });

    return { accepted: true };
  }

  private readonly logger = new (require('@nestjs/common').Logger)(MailWebhookController.name);

  private parseGenericEvent(body: unknown): { type: string; messageId: string; timestamp: number } | null {
    const b = body as Record<string, unknown>;
    const messageId = (b.message_id ?? b['Message-ID'] ?? b.id ?? b.MessageId) as string | undefined;
    const type = (b.event_type ?? b.type ?? b.EventType ?? 'unknown') as string;
    const ts = (b.timestamp ?? b.ts ?? b.Timestamp ?? Date.now()) as number;
    if (!messageId) return null;
    return { type, messageId, timestamp: ts };
  }
}
