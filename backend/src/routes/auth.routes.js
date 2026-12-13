const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');

router.post('/register', async (req, res) => {
  const { name, email, password } = req.body;
  const hash = await bcrypt.hash(password, 10);
  const { rows } = await pool.query(
    'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, name, email, role',
    [name, email, hash]
  );
  const user = rows[0];
  const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, process.env.JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user });
});

router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
  if (!rows.length) return res.status(401).json({ error: 'Invalid credentials' });
  const valid = await bcrypt.compare(password, rows[0].password_hash);
  if (!valid) return res.status(401).json({ error: 'Invalid credentials' });
  const user = { id: rows[0].id, name: rows[0].name, email: rows[0].email, role: rows[0].role };
  const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, process.env.JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user });
});

const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;

if (process.env.GOOGLE_CLIENT_ID) {
  passport.use(new GoogleStrategy({
    clientID: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    callbackURL: process.env.GOOGLE_CALLBACK_URL || 'http://localhost:3001/api/auth/google/callback'
  }, async (accessToken, refreshToken, profile, done) => {
    try {
      const email = profile.emails?.[0]?.value;
      const { rows } = await pool.query('SELECT * FROM users WHERE google_id=$1 OR email=$2', [profile.id, email]);
      let user;
      if (rows.length) {
        user = rows[0];
        if (!user.google_id) await pool.query('UPDATE users SET google_id=$1 WHERE id=$2', [profile.id, user.id]);
      } else {
        const { rows: r2 } = await pool.query(
          'INSERT INTO users (name, email, password_hash, google_id) VALUES ($1,$2,$3,$4) RETURNING id,name,email,role',
          [profile.displayName, email, '', profile.id]
        );
        user = r2[0];
      }
      done(null, { id: user.id, name: user.name, email: user.email, role: user.role });
    } catch (e) { done(e); }
  }));

  router.get('/google', passport.authenticate('google', { scope: ['profile', 'email'], session: false }));
  router.get('/google/callback', passport.authenticate('google', { session: false, failureRedirect: (process.env.FRONTEND_URL || 'http://localhost:5173') + '?error=google' }), (req, res) => {
    const token = jwt.sign({ id: req.user.id, email: req.user.email, role: req.user.role }, process.env.JWT_SECRET, { expiresIn: '7d' });
    const fe = process.env.FRONTEND_URL || 'http://localhost:5173';
    res.redirect(`${fe}?token=${token}&user=${encodeURIComponent(JSON.stringify(req.user))}`);
  });
}

module.exports = router;