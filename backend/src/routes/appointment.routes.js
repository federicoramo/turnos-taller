const express = require('express');
const router = express.Router();
const pool = require('../config/db');
const authMiddleware = require('../middleware/auth');

function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
  next();
}

router.post('/public', async (req, res) => {
  const { client_name, client_email, client_phone, date, time, service, reminder_hours } = req.body;
  const { rows } = await pool.query(
    `INSERT INTO appointments (user_id, client_name, client_email, client_phone, date, time, service)
     VALUES (NULL,$1,$2,$3,$4,$5,$6) RETURNING *`,
    [client_name, client_email, client_phone, date, time, service]
  );
  const appt = rows[0];
  if (reminder_hours) {
    await pool.query(
      `INSERT INTO reminders (appointment_id, send_at) VALUES ($1, ($2::timestamp - ($3 || ' hours')::interval))`,
      [appt.id, `${date} ${time}`, reminder_hours]
    );
  }
  res.status(201).json(appt);
});

router.use(authMiddleware);

router.get('/all', adminOnly, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT a.*, u.name AS owner_name, u.email AS owner_email
     FROM appointments a JOIN users u ON a.user_id = u.id
     ORDER BY a.date, a.time`
  );
  res.json(rows);
});

router.get('/', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT * FROM appointments WHERE user_id = $1 ORDER BY date, time',
    [req.user.id]
  );
  res.json(rows);
});

router.post('/', async (req, res) => {
  const { client_name, client_email, client_phone, date, time, service, reminder_hours } = req.body;
  const { rows } = await pool.query(
    `INSERT INTO appointments (user_id, client_name, client_email, client_phone, date, time, service)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [req.user.id, client_name, client_email, client_phone, date, time, service]
  );
  const appt = rows[0];
  if (reminder_hours) {
    await pool.query(
      `INSERT INTO reminders (appointment_id, send_at) VALUES ($1, ($2::timestamp - ($3 || ' hours')::interval))`,
      [appt.id, `${date} ${time}`, reminder_hours]
    );
  }
  res.status(201).json(appt);
});

router.put('/:id', async (req, res) => {
  const { client_name, client_email, client_phone, date, time, service, status } = req.body;
  const { rows } = await pool.query(
    `UPDATE appointments SET client_name=$1, client_email=$2, client_phone=$3, date=$4, time=$5, service=$6, status=$7
     WHERE id=$8 AND user_id=$9 RETURNING *`,
    [client_name, client_email, client_phone, date, time, service, status, req.params.id, req.user.id]
  );
  res.json(rows[0]);
});

router.delete('/:id', async (req, res) => {
  await pool.query('DELETE FROM appointments WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id]);
  res.json({ message: 'Deleted' });
});

module.exports = router;