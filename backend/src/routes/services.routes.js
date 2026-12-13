const express = require('express');
const router = express.Router();
const pool = require('../config/db');
const authMiddleware = require('../middleware/auth');

router.get('/', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM services ORDER BY id');
  res.json(rows);
});

router.post('/', authMiddleware, async (req, res) => {
  const { name, duration, price } = req.body;
  const { rows } = await pool.query('INSERT INTO services (name, duration, price) VALUES ($1,$2,$3) RETURNING *', [name, duration, price]);
  res.status(201).json(rows[0]);
});

router.delete('/:id', authMiddleware, async (req, res) => {
  await pool.query('DELETE FROM services WHERE id=$1', [req.params.id]);
  res.json({ message: 'Deleted' });
});

module.exports = router;
