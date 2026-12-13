import { describe, expect, it } from 'vitest';
import { DevNullMailer, renderTemplate } from '../src/index';

describe('Email package', () => {
  it('DevNullMailer envía y acepta', async () => {
    const mailer = new DevNullMailer();
    const result = await mailer.sendReminder({
      to: 'test@test.local',
      subject: 'Test',
      html: '<p>Test</p>',
      text: 'Test',
      appointmentId: '11111111-1111-1111-1111-111111111111',
      appointmentVersion: 1,
      channel: 'email',
      leadMinutes: 120,
    });
    expect(result.providerMessageId).toMatch(/^dev-/);
    expect(result.accepted).toBe(true);
  });

  it('renderTemplate sustituye variables', () => {
    const { subject, html, text } = renderTemplate('email', 120, {
      clientName: 'Juan',
      professionalName: 'Ana',
      serviceName: 'Corte',
      date: '2026-12-11',
      time: '09:00',
      durationMinutes: '60',
      businessName: 'Mi Negocio',
      manageUrl: 'https://example.com/turno/123',
    });
    expect(subject).toContain('Juan');
    expect(subject).toContain('Mi Negocio');
    expect(html).toContain('Juan');
    expect(text).toContain('Corte');
  });
});
