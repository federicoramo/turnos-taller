import { calculateNextAttemptDelay } from '../src/processors/reminder.processor';
import { DevNullMailer } from '@turnos/email';

describe('Reminder backoff', () => {
  it('crece exponencialmente con jitter acotado', () => {
    for (let attempt = 1; attempt <= 5; attempt++) {
      const delay = calculateNextAttemptDelay(attempt);
      const base = 5 * 2 ** (attempt - 1);
      expect(delay).toBeGreaterThanOrEqual(base * 60_000);
      expect(delay).toBeLessThanOrEqual((base + 5) * 60_000);
    }
  });

  it('después de 5 reintentos devuelve 0 (no más)', () => {
    expect(calculateNextAttemptDelay(6)).toBe(0);
    expect(calculateNextAttemptDelay(10)).toBe(0);
  });
});

describe('MailProvider contract - DevNullMailer', () => {
  it('envía y acepta', async () => {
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
});
