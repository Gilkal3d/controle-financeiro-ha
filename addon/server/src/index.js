'use strict';

const path = require('node:path');
const fs = require('node:fs');
const express = require('express');

const { dbPath } = require('./db');
const { HttpError } = require('./helpers');
const authRoutes = require('./routes/auth');
const householdRoutes = require('./routes/households');
const accountRoutes = require('./routes/accounts');
const categoryRoutes = require('./routes/categories');
const transactionRoutes = require('./routes/transactions');
const cardRoutes = require('./routes/cards');
const recurrenceRoutes = require('./routes/recurrences');
const budgetRoutes = require('./routes/budgets');
const settlementRoutes = require('./routes/settlements');
const reportRoutes = require('./routes/reports');
const ha = require('./routes/ha');
const { requireAuth } = require('./auth');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const publicDir = path.resolve(__dirname, '..', 'public');

// X-Forwarded-For NÃO é confiável: com trust proxy habilitado, qualquer cliente
// direto poderia forjar o IP e burlar o rate limit de login. O rate limit usa o
// endereço real do socket. HTTPS é detectado via X-Forwarded-Proto (definido pelo
// proxy do ingress do HA) apenas para marcar cookies como Secure e enviar HSTS —
// esse cabeçalho só afeta quem o envia.
app.set('trust proxy', false);
app.disable('x-powered-by');
app.use(express.json({ limit: '3mb' }));
app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});

// Cabeçalhos de segurança em todas as respostas.
// O Home Assistant carrega o add-on dentro de um iframe pelo ingress: quando a
// requisição vem do proxy do HA (X-Ingress-Path), liberamos o enquadramento;
// em acesso direto, bloqueamos (anti clickjacking).
app.use((req, res, next) => {
  const behindIngress = Boolean(req.get('X-Ingress-Path'));
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-ancestors ${behindIngress ? '*' : "'self'"}`
  ].join('; ');
  res.setHeader('Content-Security-Policy', csp);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (!behindIngress) res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  const forwardedProto = String(req.get('X-Forwarded-Proto') || '').split(',')[0].trim().toLowerCase();
  if (req.secure || forwardedProto === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  }
  next();
});

// Limita o tamanho de campos de texto no corpo JSON (evita registros ilimitados).
const MAX_TEXT_LENGTH = 1000;
function limitTextFields(req, res, next) {
  if (req.body && typeof req.body === 'object') {
    const stack = [req.body];
    while (stack.length) {
      const current = stack.pop();
      if (Array.isArray(current)) {
        stack.push(...current);
        continue;
      }
      for (const value of Object.values(current)) {
        if (typeof value === 'string' && value.length > MAX_TEXT_LENGTH) {
          return res.status(400).json({
            error: `Texto excede o limite de ${MAX_TEXT_LENGTH} caracteres.`
          });
        }
        if (value && typeof value === 'object') stack.push(value);
      }
    }
  }
  next();
}

app.use('/api', limitTextFields);

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'controle-financeiro',
    version: '1.0.0',
    database: dbPath,
    time: new Date().toISOString()
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/households', householdRoutes);
app.use('/api/accounts', accountRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/cards', cardRoutes);
app.use('/api/recurrences', recurrenceRoutes);
app.use('/api/budgets', budgetRoutes);
app.use('/api/settlements', settlementRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/ha', ha.router);
app.use('/api/public/ha', ha.publicRouter);

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Rota não encontrada.' });
});

if (fs.existsSync(publicDir)) {
  app.use(express.static(publicDir, {
    index: false,
    setHeaders(res, filePath) {
      if (filePath.includes(`${path.sep}assets${path.sep}`)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else {
        res.setHeader('Cache-Control', 'no-cache');
      }
    }
  }));
  app.get('*', (req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });
} else {
  app.get('*', (req, res) => {
    res.status(503).type('text/plain').send(
      'Frontend não compilado. Execute "npm run build" na pasta web ou use a imagem Docker do add-on.'
    );
  });
}

app.use((err, req, res, next) => {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, details: err.details });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Conteúdo muito grande.' });
  }
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'JSON inválido.' });
  }
  console.error('[erro]', err);
  res.status(500).json({ error: 'Erro interno. Tente novamente.' });
});

const server = app.listen(PORT, HOST, () => {
  console.log(`Controle Financeiro rodando em http://${HOST}:${PORT}`);
  console.log(`Banco de dados: ${dbPath}`);
});

function shutdown(signal) {
  console.log(`Recebido ${signal}, encerrando...`);
  server.close(() => {
    try { require('./db').db.close(); } catch { /* ignore */ }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

module.exports = app;
