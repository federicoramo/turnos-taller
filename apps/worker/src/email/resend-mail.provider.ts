/**
 * Proveedor de email para Resend (https://resend.com).
 * Implementación de referencia para Fase 5.
 * 
 * Requisitos:
 * - RESEND_API_KEY en variables de entorno
 * - Webhook configurado en Resend apuntando a /webhooks/mail
 * - Verificar docs/precios oficiales antes de usar en producción
 */

import { Injectable } from '@nestjs/common';
import { MAIL_PROVIDER, type MailProvider, type WebhookEvent } from '@turnos/email';

interface ResendSendResponse {
  id: string;
  object: 'email';
}

interface ResendWebhookEvent {
  type: string;
  created_at: string;
  data: {
    email_id: string;
    from: string;
    to: string[];
    subject: string;
    created_at: string;
    // ... otros campos según tipo de evento
  };
}

@Injectable()
export class ResendMailProvider implements MailProvider {
  readonly name = 'resend';

  private readonly apiKey: string;
  private readonly webhookSecret: string;
  private readonly baseUrl = 'https://api.resend.com';

  constructor() {
    this.apiKey = process.env.RESEND_API_KEY ?? '';
    this.webhookSecret = process.env.RESEND_WEBHOOK_SECRET ?? '';
    
    if (!this.apiKey) {
      throw new Error('RESEND_API_KEY no configurada');
    }
  }

  async sendReminder(args: {
    to: string;
    subject: string;
    html: string;
    text: string;
    appointmentId: string;
    appointmentVersion: number;
    channel: 'email' | 'whatsapp';
    leadMinutes: number;
  }): Promise<{ providerMessageId: string; accepted: boolean }> {
    if (args.channel !== 'email') {
      throw new Error('Resend solo soporta canal email');
    }

    const response = await fetch(`${this.baseUrl}/emails`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: process.env.RESEND_FROM_EMAIL ?? 'Turnos <noreply@turnos.local>',
        to: [args.to],
        subject: args.subject,
        html: args.html,
        text: args.text,
        tags: [
          { name: 'appointment_id', value: args.appointmentId },
          { name: 'appointment_version', value: String(args.appointmentVersion) },
          { name: 'lead_minutes', value: String(args.leadMinutes) },
        ],
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Resend API error: ${response.status} ${error}`);
    }

    const data = await response.json() as ResendSendResponse;
    
    // Resend devuelve accepted=true si la API acepta la request (cola interna)
    // El estado real de entrega viene por webhook
    return { providerMessageId: data.id, accepted: true };
  }

  async verifyWebhookSignature(args: {
    rawBody: string;
    signature: string | undefined;
    timestamp: string | undefined;
  }): Promise<WebhookEvent | null> {
    if (!this.webhookSecret) {
      throw new Error('RESEND_WEBHOOK_SECRET no configurada');
    }

    const signature = args.signature;
    const timestamp = args.timestamp;
    
    if (!signature || !timestamp) {
      throw new Error('Falta firma o timestamp en webhook');
    }

    // Verificar firma HMAC-SHA256 (Resend usa svix)
    // Ver docs: https://resend.com/docs/webhooks/securing-webhooks
    const crypto = await import('crypto');
    const expectedSignature = crypto
      .createHmac('sha256', this.webhookSecret)
      .update(`${timestamp}.${args.rawBody}`)
      .digest('hex');

    if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSignature))) {
      throw new Error('Firma de webhook inválida');
    }

    // Parsear evento Resend
    const payload = JSON.parse(args.rawBody) as ResendWebhookEvent;
    
    return {
      type: payload.type,
      timestamp: new Date(payload.created_at).getTime(),
      messageId: payload.data.email_id,
      recipient: payload.data.to[0] ?? '',
      ...payload.data,
    };
  }

  async interpretWebhookEvent(event: WebhookEvent): Promise<{
    providerMessageId: string;
    accepted: boolean | null;
    eventType: string;
  } | null> {
    // Resend event types: email.sent, email.delivered, email.delivery_delayed, 
    // email.bounced, email.complained, email.opened, email.clicked
    const deliveredTypes = ['email.sent', 'email.delivered'];
    const failedTypes = ['email.bounced', 'email.complained'];
    const delayedTypes = ['email.delivery_delayed'];

    let accepted: boolean | null = null;
    
    if (deliveredTypes.includes(event.type)) {
      accepted = true;
    } else if (failedTypes.includes(event.type)) {
      accepted = false;
    } else if (delayedTypes.includes(event.type)) {
      // Delayed no es fallo definitivo, pero tampoco confirmado
      accepted = null;
    }

    return {
      providerMessageId: event.messageId,
      accepted,
      eventType: event.type,
    };
  }
}