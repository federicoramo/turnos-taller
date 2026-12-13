/**
 * Plantillas de recordatorio en español.
 * Variables disponibles: {{clientName}}, {{professionalName}}, {{serviceName}},
 * {{date}}, {{time}}, {{durationMinutes}}, {{businessName}}, {{manageUrl}}.
 * El manageUrl incluye el token de gestión (Fase 4) para confirmar/cancelar.
 */

export const REMINDER_TEMPLATES = {
  email: {
    subject: 'Recordatorio para {{clientName}}: tu turno en {{businessName}} el {{date}} a las {{time}}',
    html: `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body style="font-family: system-ui, sans-serif; line-height: 1.5; color: #1f2937; max-width: 600px; margin: 0 auto; padding: 24px;">
  <div style="background: #f9fafb; border-radius: 8px; padding: 24px;">
    <h1 style="margin: 0 0 16px; font-size: 20px; color: #111827;">Recordatorio de turno</h1>
    <p style="margin: 0 0 16px;">Hola {{clientName}},</p>
    <p style="margin: 0 0 16px;">Te recordamos tu turno en <strong>{{businessName}}</strong>:</p>
    <table style="width: 100%; border-collapse: collapse; margin: 16px 0;">
      <tr><td style="padding: 8px 0; font-weight: 600;">Servicio:</td><td style="padding: 8px 0;">{{serviceName}}</td></tr>
      <tr><td style="padding: 8px 0; font-weight: 600;">Profesional:</td><td style="padding: 8px 0;">{{professionalName}}</td></tr>
      <tr><td style="padding: 8px 0; font-weight: 600;">Fecha:</td><td style="padding: 8px 0;">{{date}}</td></tr>
      <tr><td style="padding: 8px 0; font-weight: 600;">Hora:</td><td style="padding: 8px 0;">{{time}} ({{durationMinutes}} min)</td></tr>
    </table>
    <p style="margin: 24px 0 0;">
      <a href="{{manageUrl}}" style="display: inline-block; background: #2563eb; color: white; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: 600;">
        Ver / Confirmar / Cancelar turno
      </a>
    </p>
    <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0;" />
    <p style="margin: 0; font-size: 12px; color: #6b7280;">
      Este es un recordatorio automático. Si no solicitaste este turno, por favor ignora este correo.
    </p>
  </div>
</body>
</html>
`.trim(),
    text: `
Recordatorio de turno

Hola {{clientName}},

Te recordamos tu turno en {{businessName}}:

Servicio: {{serviceName}}
Profesional: {{professionalName}}
Fecha: {{date}}
Hora: {{time}} ({{durationMinutes}} min)

Gestioná tu turno: {{manageUrl}}

---
Este es un recordatorio automático. Si no solicitaste este turno, por favor ignora este correo.
`.trim(),
  },
};

export function renderTemplate(channel: 'email', leadMinutes: number, vars: Record<string, string>): { subject: string; html: string; text: string } {
  const tpl = REMINDER_TEMPLATES[channel];
  const subject = tpl.subject.replace(/{{\w+}}/g, (m) => vars[m.slice(2, -2)] ?? m);
  const html = tpl.html.replace(/{{\w+}}/g, (m) => vars[m.slice(2, -2)] ?? m);
  const text = tpl.text.replace(/{{\w+}}/g, (m) => vars[m.slice(2, -2)] ?? m);
  return { subject, html, text };
}
