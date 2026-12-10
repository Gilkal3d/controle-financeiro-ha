'use strict';

const express = require('express');
const crypto = require('node:crypto');
const { all, get, run, transaction } = require('../db');
const { uid, todayISO, normalizeEmail, isHexColor, generateRecoveryCodes } = require('../utils');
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
const MAX_TRACKED_KEYS = 10000;

// Temas (paletas completas) aceitos — espelhe a lista em web/src/lib/palette.js.
const THEMES = new Set(['padrao', 'oceano', 'lavanda', 'ambar', 'rosa', 'grafite']);

// Hash usado quando o e-mail não existe: mantém o tempo de resposta do login
// igual ao de uma tentativa com senha errada (evita enumeração por timing).
const DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString('hex'));

function pruneAttempts(now) {
  if (attempts.size < MAX_TRACKED_KEYS) return;
  for (const [key, entry] of attempts) {
    if (now - entry.started > WINDOW_MS) attempts.delete(key);
  }
  // Rede de segurança: se ainda estiver grande demais, limpa tudo (janela curta).
  if (attempts.size >= MAX_TRACKED_KEYS) attempts.clear();
}

function rateLimit(req) {
  const key = `${req.ip}|${normalizeEmail(req.body?.email)}`;
  const now = Date.now();
  pruneAttempts(now);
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
    theme: user.theme || 'padrao',
    mustChangePassword: Boolean(
      user.mustChangePassword ?? user.must_change_password
    ),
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
  const avatarColor = req.body?.avatarColor || '#1F9D6B';
  if (!isHexColor(avatarColor)) fail(400, 'Cor de perfil inválida.');
  // Mensagem genérica: não confirma se o e-mail já existe (evita enumeração).
  if (get('SELECT 1 AS x FROM users WHERE email = ?', [email])) {
    fail(400, 'Não foi possível concluir o cadastro. Verifique os dados informados.');
  }

  const now = new Date().toISOString();
  const user = {
    id: uid('usr_'),
    name,
    email,
    avatarColor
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
  // Sempre executa o verify (contra hash real ou fictício) para igualar o timing.
  const valid = verifyPassword(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !valid) {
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
  if (!isHexColor(avatarColor)) fail(400, 'Cor de perfil inválida.');
  const exists = get('SELECT 1 AS x FROM users WHERE email = ? AND id != ?', [email, req.user.id]);
  if (exists) fail(409, 'Este e-mail já está em uso.');
  run(
    'UPDATE users SET name = ?, email = ?, avatar_color = ?, updated_at = ? WHERE id = ?',
    [name, email, avatarColor, new Date().toISOString(), req.user.id]
  );
  res.json({ user: { ...req.user, name, email, avatarColor } });
}));

router.put('/theme', requireAuth, asyncRoute(async (req, res) => {
  const theme = String(req.body?.theme || '').trim();
  if (!THEMES.has(theme)) fail(400, 'Tema inválido.');
  run(
    'UPDATE users SET theme = ?, updated_at = ? WHERE id = ?',
    [theme, new Date().toISOString(), req.user.id]
  );
  res.json({ user: { ...req.user, theme } });
}));

router.post('/password', requireAuth, asyncRoute(async (req, res) => {
  rateLimit(req);
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');
  if (newPassword.length < 8) fail(400, 'A nova senha precisa ter pelo menos 8 caracteres.');
  const user = get('SELECT * FROM users WHERE id = ?', [req.user.id]);
  if (!verifyPassword(currentPassword, user.password_hash)) {
    fail(400, 'Senha atual incorreta.');
  }
  run(
    'UPDATE users SET password_hash = ?, session_version = session_version + 1, must_change_password = 0, updated_at = ? WHERE id = ?',
    [hashPassword(newPassword), new Date().toISOString(), req.user.id]
  );
  // Revoga todas as outras sessões e emite um cookie novo para a sessão atual.
  setSessionCookie(res, signSession(req.user.id));
  res.json({ ok: true });
}));

router.post('/join', requireAuth, asyncRoute(async (req, res) => {
  rateLimit(req);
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
  rateLimit(req);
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

// ---------- Recuperação de senha ----------

router.get('/recovery-codes', requireAuth, (req, res) => {
  const row = get(
    'SELECT COUNT(*) AS total FROM recovery_codes WHERE user_id = ? AND used_at IS NULL',
    [req.user.id]
  );
  res.json({ count: row.total });
});

// Gera (ou regenera) os 8 códigos de uso único. Exige a senha atual e
// responde com os códigos apenas uma vez.
router.post('/recovery-codes', requireAuth, asyncRoute(async (req, res) => {
  rateLimit(req);
  const currentPassword = String(req.body?.currentPassword || '');
  const user = get('SELECT * FROM users WHERE id = ?', [req.user.id]);
  if (!verifyPassword(currentPassword, user.password_hash)) {
    fail(400, 'Senha atual incorreta.');
  }
  const codes = generateRecoveryCodes();
  const now = new Date().toISOString();
  transaction(() => {
    run('DELETE FROM recovery_codes WHERE user_id = ?', [req.user.id]);
    for (const code of codes) {
      run(
        'INSERT INTO recovery_codes (id, user_id, code_hash, created_at) VALUES (?, ?, ?, ?)',
        [uid('rcv_'), req.user.id, hashPassword(code), now]
      );
    }
  });
  res.json({ codes, warning: 'Salve estes códigos agora. Eles não serão exibidos novamente.' });
}));

// Recuperação pública: e-mail + código de uso único + nova senha.
// Rate limit por IP+e-mail e resposta genérica (não revela se existe conta/código válido).
router.post('/recover', asyncRoute(async (req, res) => {
  rateLimit(req);
  const email = normalizeEmail(req.body?.email);
  const code = String(req.body?.code || '').trim().toUpperCase();
  const newPassword = String(req.body?.newPassword || '');
  if (newPassword.length < 8) {
    fail(400, 'A nova senha precisa ter pelo menos 8 caracteres.');
  }
  const generic = () => fail(400, 'Não foi possível recuperar a senha. Verifique o e-mail e o código.');

  const user = get('SELECT * FROM users WHERE email = ?', [email]);
  if (!user) {
    // Executa um verify fictício para igualar o tempo de resposta.
    verifyPassword(code || 'x', DUMMY_HASH);
    return generic();
  }
  const rows = all(
    'SELECT * FROM recovery_codes WHERE user_id = ? AND used_at IS NULL',
    [user.id]
  );
  if (!rows.length) verifyPassword(code || 'x', DUMMY_HASH);
  const matched = rows.find((row) => code && verifyPassword(code, row.code_hash));
  if (!matched) return generic();

  const now = new Date().toISOString();
  transaction(() => {
    run('UPDATE recovery_codes SET used_at = ? WHERE id = ?', [now, matched.id]);
    run(
      'UPDATE users SET password_hash = ?, session_version = session_version + 1, must_change_password = 0, updated_at = ? WHERE id = ?',
      [hashPassword(newPassword), now, user.id]
    );
  });
  // Revoga todas as sessões antigas e autentica com a nova senha.
  setSessionCookie(res, signSession(user.id));
  res.json({
    user: publicUser(get('SELECT * FROM users WHERE id = ?', [user.id])),
    households: loadHouseholdsForUser(user.id)
  });
}));

module.exports = router;
