/**
 * Puerto del proveedor de email.
 * La implementación productiva se define en la Fase 5 verificando la documentación
 * oficial (API, webhooks, firmas, límites, precios). Aquí solo el contrato.
 */

export const MAIL_PROVIDER = Symbol('MAIL_PROVIDER');

export interface MailProvider {
  readonly name: string;
  /**
   * Envía un recordatorio.
   * Retorna el ID del mensaje en el proveedor para trazabilidad.
   * Si el proveedor no confirma envío (ej. solo acepta en cola), lanza para que
   * el worker marque `incierto` y no reenvíe a ciegas (regla 7).
   */
  sendReminder(args: {
    to: string;
    subject: string;
    html: string;
    text: string;
    appointmentId: string;
    appointmentVersion: number;
    channel: 'email' | 'whatsapp';
    leadMinutes: number;
  }): Promise<{ providerMessageId: string; accepted: boolean }>;

  /**
   * Verifica la firma de un webhook entrante.
   * Retorna el evento parseado si la firma es válida; lanza si no.
   */
  verifyWebhookSignature(args: {
    rawBody: string;
    signature: string | undefined;
    timestamp: string | undefined;
  }): Promise<WebhookEvent | null>;

  /**
   * Interpreta el evento del proveedor en términos del worker.
   * `accepted=true` -> el proveedor confirmó envío (delivered/queued según policy).
   * `accepted=false` -> fallo definitivo (bounce, rejected, spam complaint).
   * `accepted=null` -> estado desconocido (el proveedor no lo dice).
   */
  interpretWebhookEvent(event: WebhookEvent): Promise<{
    providerMessageId: string;
    accepted: boolean | null;
    eventType: string;
  } | null>;
}

export interface WebhookEvent {
  type: string;
  timestamp: number;
  messageId: string;
  recipient: string;
  [key: string]: unknown;
}

/** Implementación stub para desarrollo: NO usa en producción. */
export class DevNullMailer implements MailProvider {
  readonly name = 'dev-null';
  async sendReminder(_args: {
    to: string;
    subject: string;
    html: string;
    text: string;
    appointmentId: string;
    appointmentVersion: number;
    channel: 'email' | 'whatsapp';
    leadMinutes: number;
  }): Promise<{ providerMessageId: string; accepted: boolean }> {
    return { providerMessageId: `dev-${Date.now()}-${Math.random().toString(36).slice(2)}`, accepted: true };
  }
  async verifyWebhookSignature(): Promise<WebhookEvent | null> {
    return null;
  }
  async interpretWebhookEvent(): Promise<{ providerMessageId: string; accepted: boolean | null; eventType: string } | null> {
    return null;
  }
}
