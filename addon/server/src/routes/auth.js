'use strict';

const express = require('express');
const { get, run, transaction } = require('../db');
const { uid, todayISO, normalizeEmail } = require('../utils');
const {
  hashPassword,
  verifyPassword,
  signSession,
  setSessionCookie,
  clearSessionCookie,
  requireAuth,
  loadHouseholdsForUser
} = require('../auth');
const { asyncRoute, fail, generateInviteCode } = require('../helpers');
const { seedDefaults, seedDemo } = require('../seed');

const router = express.Router();

const attempts = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 12;

function rateLimit(req) {
  const key = `${req.ip}|${normalizeEmail(req.body?.email)}`;
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || now - entry.started > WINDOW_MS) {
    attempts.set(key, { count: 1, started: now });
    return;
  }
  entry.count += 1;
  if (entry.count > MAX_ATTEMPTS) {
    fail(429, 'Muitas tentativas. Aguarde alguns minutos e tente novamente.');
  }
}

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    avatarColor: user.avatarColor || user.avatar_color,
    createdAt: user.createdAt || user.created_at
  };
}

router.post('/register', asyncRoute(async (req, res) => {
  rateLimit(req);
  const name = String(req.body?.name || '').trim();
  const email = normalizeEmail(req.body?.email);
  const password = String(req.body?.password || '');
  const householdName = String(req.body?.householdName || '').trim();
  const inviteCode = String(req.body?.inviteCode || '').trim().toUpperCase();
  const useDefaults = req.body?.seedDefaults !== false;

  if (name.length < 2) fail(400, 'Informe seu nome completo.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Informe um e-mail válido.');
  if (password.length < 8) fail(400, 'A senha precisa ter pelo menos 8 caracteres.');
  if (get('SELECT 1 AS x FROM users WHERE email = ?', [email])) {
    fail(409, 'Este e-mail já está cadastrado. Faça login.');
  }

  const now = new Date().toISOString();
  const user = {
    id: uid('usr_'),
    name,
    email,
    avatarColor: req.body?.avatarColor || '#1F9D6B'
  };

  let householdId = null;
  let joinedExisting = false;

  transaction(() => {
    run(
      'INSERT INTO users (id, name, email, password_hash, avatar_color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [user.id, name, email, hashPassword(password), user.avatarColor, now, now]
    );

    if (inviteCode) {
      const household = get('SELECT * FROM households WHERE invite_code = ?', [inviteCode]);
      if (!household) fail(404, 'Código de convite não encontrado.');
      run(
        'INSERT INTO memberships (id, household_id, user_id, role, created_at) VALUES (?, ?, ?, ?, ?)',
        [uid('mem_'), household.id, user.id, 'member', now]
      );
      householdId = household.id;
      joinedExisting = true;
    } else {
      const hid = uid('hsh_');
      householdId = hid;
      run(
        'INSERT INTO households (id, name, invite_code, created_by, created_at) VALUES (?, ?, ?, ?, ?)',
        [hid, householdName || `${name.split(' ')[0]} Finanças`, generateInviteCode(), user.id, now]
      );
      run(
        'INSERT INTO memberships (id, household_id, user_id, role, created_at) VALUES (?, ?, ?, ?, ?)',
        [uid('mem_'), hid, user.id, 'owner', now]
      );
      if (useDefaults) seedDefaults(hid, user.id);
    }
  });

  setSessionCookie(res, signSession(user.id));
  res.status(201).json({
    user: publicUser({ ...user, createdAt: now }),
    households: loadHouseholdsForUser(user.id),
    joinedExisting
  });
}));

router.post('/login', asyncRoute(async (req, res) => {
  rateLimit(req);
  const email = normalizeEmail(req.body?.email);
  const password = String(req.body?.password || '');
  if (!email || !password) fail(400, 'Informe e-mail e senha.');
  const user = get('SELECT * FROM users WHERE email = ?', [email]);
  if (!user || !verifyPassword(password, user.password_hash)) {
    fail(401, 'E-mail ou senha incorretos.');
  }
  setSessionCookie(res, signSession(user.id));
  res.json({
    user: publicUser(user),
    households: loadHouseholdsForUser(user.id)
  });
}));

router.post('/logout', (req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({
    user: req.user,
    households: loadHouseholdsForUser(req.user.id)
  });
});

router.put('/profile', requireAuth, asyncRoute(async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const email = normalizeEmail(req.body?.email);
  const avatarColor = req.body?.avatarColor || req.user.avatarColor;
  if (name.length < 2) fail(400, 'Informe seu nome.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Informe um e-mail válido.');
  const exists = get('SELECT 1 AS x FROM users WHERE email = ? AND id != ?', [email, req.user.id]);
  if (exists) fail(409, 'Este e-mail já está em uso.');
  run(
    'UPDATE users SET name = ?, email = ?, avatar_color = ?, updated_at = ? WHERE id = ?',
    [name, email, avatarColor, new Date().toISOString(), req.user.id]
  );
  res.json({ user: { ...req.user, name, email, avatarColor } });
}));

router.post('/password', requireAuth, asyncRoute(async (req, res) => {
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');
  if (newPassword.length < 8) fail(400, 'A nova senha precisa ter pelo menos 8 caracteres.');
  const user = get('SELECT * FROM users WHERE id = ?', [req.user.id]);
  if (!verifyPassword(currentPassword, user.password_hash)) {
    fail(400, 'Senha atual incorreta.');
  }
  run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', [
    hashPassword(newPassword), new Date().toISOString(), req.user.id
  ]);
  res.json({ ok: true });
}));

router.post('/join', requireAuth, asyncRoute(async (req, res) => {
  const code = String(req.body?.inviteCode || '').trim().toUpperCase();
  if (!code) fail(400, 'Informe o código do convite.');
  const household = get('SELECT * FROM households WHERE invite_code = ?', [code]);
  if (!household) fail(404, 'Código de convite não encontrado.');
  if (get('SELECT 1 AS x FROM memberships WHERE household_id = ? AND user_id = ?', [household.id, req.user.id])) {
    fail(409, 'Você já participa deste espaço.');
  }
  run(
    'INSERT INTO memberships (id, household_id, user_id, role, created_at) VALUES (?, ?, ?, ?, ?)',
    [uid('mem_'), household.id, req.user.id, 'member', new Date().toISOString()]
  );
  res.json({ household: loadHouseholdsForUser(req.user.id).find((h) => h.id === household.id), households: loadHouseholdsForUser(req.user.id) });
}));

router.post('/demo', asyncRoute(async (req, res) => {
  // Atalho usado apenas em ambiente local para criar uma conta de demonstração.
  if (process.env.ALLOW_DEMO !== '1') fail(404, 'Rota indisponível.');
  const now = new Date().toISOString();
  const user = { id: uid('usr_'), name: 'Demo', email: `demo-${Date.now()}@local`, avatarColor: '#1F9D6B' };
  const hid = uid('hsh_');
  transaction(() => {
    run('INSERT INTO users (id, name, email, password_hash, avatar_color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [user.id, user.name, user.email, hashPassword('demo1234'), user.avatarColor, now, now]);
    run('INSERT INTO households (id, name, invite_code, created_by, created_at) VALUES (?, ?, ?, ?, ?)',
      [hid, 'Finanças da Família', generateInviteCode(), user.id, now]);
    run('INSERT INTO memberships (id, household_id, user_id, role, created_at) VALUES (?, ?, ?, ?, ?)',
      [uid('mem_'), hid, user.id, 'owner', now]);
    seedDefaults(hid, user.id);
    seedDemo(hid, user.id);
  });
  setSessionCookie(res, signSession(user.id));
  res.json({ user: publicUser(user), households: loadHouseholdsForUser(user.id) });
}));

module.exports = router;
