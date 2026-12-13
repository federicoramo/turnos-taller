require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');
const cron = require('node-cron');
const { sendReminder } = require('./services/mailer');

const app = express();
app.use(cors());
app.use(express.json());
const passport = require('passport');
app.use(passport.initialize());

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

// Health check
app.get('/health', (req, res) => res.json({ status: 'ok' }));

// Routes
const authRoutes = require('./routes/auth.routes');
const appointmentRoutes = require('./routes/appointment.routes');
const servicesRoutes = require('./routes/services.routes');
app.use('/api/auth', authRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/services', servicesRoutes);

// Cron: check reminders every 5 minutes
cron.schedule('*/5 * * * *', async () => {
  const { rows } = await pool.query(
    `SELECT r.*, a.client_name, a.client_email, a.date, a.time
     FROM reminders r JOIN appointments a ON r.appointment_id = a.id
     WHERE r.send_at <= NOW() AND r.sent = false`
  );
  for (const r of rows) {
    if (r.client_email) {
      try { await sendReminder({ to: r.client_email, client_name: r.client_name, date: r.date, time: r.time, service: r.service }); }
      catch (e) { console.error('mail err', e.message); }
    } else {
      console.log(`Reminder (no email) for appointment ${r.appointment_id}`);
    }
    await pool.query('UPDATE reminders SET sent = true WHERE id = $1', [r.id]);
  }
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));

module.exports = { app, pool };
