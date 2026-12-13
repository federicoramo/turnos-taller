const nodemailer = require('nodemailer');

let transporter = null;
function getTransporter() {
  if (transporter) return transporter;
  if (process.env.SMTP_HOST) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
    });
  } else {
    transporter = nodemailer.createTransport({ jsonTransport: true });
  }
  return transporter;
}

async function sendReminder({ to, client_name, date, time, service }) {
  const t = getTransporter();
  const info = await t.sendMail({
    from: process.env.SMTP_FROM || 'taller@example.com',
    to,
    subject: `Recordatorio de turno - ${service || 'servicio'}`,
    text: `Hola ${client_name}, te recordamos tu turno el ${date} a las ${time} para ${service || 'servicio'}.`
  });
  return info;
}

module.exports = { sendReminder };
