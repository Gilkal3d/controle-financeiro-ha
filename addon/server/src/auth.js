'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { get, all } = require('./db');
const { dataDir } = require('./db');

const COOKIE_NAME = 'cf_session';
const SESSION_DAYS = 30;

function loadSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const file = path.join(dataDir, '.session-secret');
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch {
    const secret = crypto.randomBytes(48).toString('hex');
    fs.writeFileSync(file, secret, { mode: 0o600 });
    return secret;
  }
}

const SECRET = loadSecret();

function base64url(input) {
  return Buffer.from(input).toString('base64url');
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  try {
    const [salt, hash] = String(stored).split(':');
    if (!salt || !hash) return false;
    const candidate = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hash, 'hex');
    return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

function signSession(userId) {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
  const row = get('SELECT session_version FROM users WHERE id = ?', [userId]);
  const payload = base64url(
    JSON.stringify({ sub: userId, v: row ? row.session_version : 0, exp })
  );
  const signature = crypto
    .createHmac('sha256', SECRET)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
}

function verifySession(token) {
  try {
    const [header, payload, signature] = String(token).split('.');
    if (!header || !payload || !signature) return null;
    const expected = crypto
      .createHmac('sha256', SECRET)
      .update(`${header}.${payload}`)
      .digest('base64url');
    if (signature.length !== expected.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.sub || !data.exp || data.exp < Math.floor(Date.now() / 1000)) return null;
    return data;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) cookies[key] = decodeURIComponent(value);
  }
  return cookies;
}

// Cookie marcado como Secure quando a requisição chega por HTTPS (o proxy do
// ingress do HA envia X-Forwarded-Proto: https). Esse cabeçalho só afeta o
// próprio cliente que o envia — não há risco de um terceiro forjá-lo para os outros.
function isSecureRequest(res) {
  const req = res.req;
  if (!req) return false;
  if (req.secure) return true;
  const forwardedProto = String(req.get('X-Forwarded-Proto') || '').split(',')[0].trim().toLowerCase();
  return forwardedProto === 'https';
}

function setSessionCookie(res, token) {
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  const secure = isSecureRequest(res) ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=${encodeURIComponent(token)}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Lax${secure}`
  );
}

function clearSessionCookie(res) {
  const secure = isSecureRequest(res) ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax${secure}`);
}

function getSessionToken(req) {
  const cookies = parseCookies(req);
  if (cookies[COOKIE_NAME]) return cookies[COOKIE_NAME];
  const auth = req.headers.authorization || '';
  if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  return null;
}

function loadUserById(id) {
  return get(
    `SELECT id, name, email, avatar_color AS avatarColor, theme,
            session_version AS sessionVersion,
            must_change_password AS mustChangePassword, created_at AS createdAt
     FROM users WHERE id = ?`,
    [id]
  );
}

// Rotas permitidas quando o usuário está obrigado a trocar a senha.
const PASSWORD_CHANGE_ALLOWED = [
  '/api/auth/password',
  '/api/auth/logout',
  '/api/auth/me'
];

function requireAuth(req, res, next) {
  const token = getSessionToken(req);
  const session = token ? verifySession(token) : null;
  if (!session) {
    return res.status(401).json({ error: 'Sessão expirada. Entre novamente.' });
  }
  const user = loadUserById(session.sub);
  if (!user) {
    return res.status(401).json({ error: 'Usuário não encontrado.' });
  }
  // Sessões emitidas antes de uma troca de senha (v anterior) são revogadas.
  if ((session.v || 0) !== (user.sessionVersion || 0)) {
    return res.status(401).json({ error: 'Sessão expirada. Entre novamente.' });
  }
  // Senha temporária (redefinição pelo administrador/CLI): só permite trocá-la.
  if (user.mustChangePassword) {
    const pathOnly = (req.originalUrl || '').split('?')[0];
    if (!PASSWORD_CHANGE_ALLOWED.includes(pathOnly)) {
      return res.status(409).json({
        error: 'Defina uma nova senha para continuar.',
        mustChangePassword: true
      });
    }
  }
  req.user = user;
  req.sessionToken = token;
  next();
}

function loadHouseholdsForUser(userId) {
  return all(
    `SELECT h.id, h.name, h.invite_code AS inviteCode, h.created_at AS createdAt,
            m.role, m.created_at AS joinedAt,
            (SELECT COUNT(*) FROM memberships mm WHERE mm.household_id = h.id) AS memberCount
     FROM households h
     JOIN memberships m ON m.household_id = h.id
     WHERE m.user_id = ?
     ORDER BY m.created_at ASC`,
    [userId]
  );
}

function requireHousehold(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Não autenticado.' });
  const requested = req.get('X-Household-Id') || req.query.householdId || req.body?.householdId;
  const households = loadHouseholdsForUser(req.user.id);
  if (!households.length) {
    return res.status(409).json({ error: 'Você ainda não participa de nenhum espaço financeiro.' });
  }
  const membership = requested
    ? households.find((h) => h.id === requested)
    : households[0];
  if (!membership) {
    return res.status(403).json({ error: 'Você não tem acesso a este espaço financeiro.' });
  }
  req.householdId = membership.id;
  req.household = membership;
  req.membership = { role: membership.role };
  req.households = households;
  next();
}

module.exports = {
  COOKIE_NAME,
  hashPassword,
  verifyPassword,
  signSession,
  verifySession,
  setSessionCookie,
  clearSessionCookie,
  requireAuth,
  requireHousehold,
  loadHouseholdsForUser,
  loadUserById
};
