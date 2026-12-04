'use strict';

const express = require('express');
const crypto = require('node:crypto');
const { all, get, run, hashApiToken } = require('../db');
const { uid, isValidMonth, currentMonth, round2 } = require('../utils');
const { asyncRoute, fail } = require('../helpers');
const { buildReport } = require('../reportService');
const { requireAuth, requireHousehold } = require('../auth');

const router = express.Router();
const publicRouter = express.Router();

function serializeToken(row) {
  return {
    id: row.id,
    name: row.name,
    prefix: row.token_prefix,
    lastUsedAt: row.last_used_at,
    createdAt: row.created_at
  };
}

router.use(requireAuth, requireHousehold);

router.get('/tokens', (req, res) => {
  const tokens = all(
    'SELECT * FROM api_tokens WHERE household_id = ? ORDER BY created_at DESC',
    [req.householdId]
  ).map(serializeToken);
  res.json({
    tokens,
    endpoints: {
      summary: '/api/public/ha/summary',
      health: '/api/public/ha/health'
    }
  });
});

router.post('/tokens', asyncRoute(async (req, res) => {
  const name = String(req.body?.name || 'Home Assistant').trim().slice(0, 60) || 'Home Assistant';
  const raw = `cfn_${crypto.randomBytes(24).toString('hex')}`;
  const id = uid('tok_');
  run(
    `INSERT INTO api_tokens (id, household_id, user_id, name, token_hash, token_prefix, last_used_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
    [id, req.householdId, req.user.id, name, hashApiToken(raw), raw.slice(0, 12), new Date().toISOString()]
  );
  const row = get('SELECT * FROM api_tokens WHERE id = ?', [id]);
  res.status(201).json({
    token: raw,
    info: serializeToken(row),
    warning: 'Copie o token agora. Por segurança, ele não será exibido novamente.'
  });
}));

router.delete('/tokens/:id', asyncRoute(async (req, res) => {
  const token = get(
    'SELECT * FROM api_tokens WHERE id = ? AND household_id = ?',
    [req.params.id, req.householdId]
  );
  if (!token) fail(404, 'Token não encontrado.');
  if (token.user_id !== req.user.id && req.membership.role !== 'owner') {
    fail(403, 'Você não pode excluir este token.');
  }
  run('DELETE FROM api_tokens WHERE id = ?', [token.id]);
  res.json({ deleted: true });
}));

publicRouter.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

function tokenFromRequest(req) {
  // Token somente no cabeçalho: valores em query string vazariam em logs de
  // proxy, histórico de navegador e headers de referrer.
  const auth = req.headers.authorization || '';
  if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  return null;
}

function authenticateToken(req, res, next) {
  const raw = tokenFromRequest(req);
  if (!raw) return res.status(401).json({ error: 'Informe o token de API.' });
  const row = get('SELECT * FROM api_tokens WHERE token_hash = ?', [hashApiToken(raw)]);
  if (!row) return res.status(401).json({ error: 'Token inválido.' });
  const member = get(
    'SELECT role FROM memberships WHERE household_id = ? AND user_id = ?',
    [row.household_id, row.user_id]
  );
  if (!member) return res.status(403).json({ error: 'O usuário deste token não participa mais do espaço.' });
  run('UPDATE api_tokens SET last_used_at = ? WHERE id = ?', [new Date().toISOString(), row.id]);
  req.apiToken = row;
  req.householdId = row.household_id;
  req.user = { id: row.user_id };
  req.membership = { role: member.role };
  next();
}

publicRouter.get('/health', (req, res) => {
  res.json({ ok: true, service: 'controle-financeiro', time: new Date().toISOString() });
});

publicRouter.get('/summary', authenticateToken, (req, res) => {
  const month = isValidMonth(req.query.month) ? req.query.month : currentMonth();
  const report = buildReport({
    householdId: req.householdId,
    userId: req.user.id,
    month,
    scope: req.query.scope === 'space' ? 'space' : 'me'
  });
  const pendingBills = report.upcoming.filter((u) => u.status === 'pending');
  res.json({
    updatedAt: new Date().toISOString(),
    currency: 'BRL',
    month,
    monthLabel: report.monthLabel,
    household: report.household.name,
    income: report.summary.income,
    expenses: report.summary.expenses,
    balance: report.summary.net,
    savingsRate: report.summary.savingsRate,
    fixedExpenses: report.summary.fixed,
    variableExpenses: report.summary.variable,
    pendingExpenses: report.summary.pending,
    netWorth: report.accounts.totals.netWorth,
    cash: report.accounts.totals.cash,
    cardDebt: report.accounts.totals.cardDebt,
    openInvoices: report.accounts.totals.openInvoices,
    futureCommitted: report.accounts.totals.futureCommitted,
    availableLimit: round2(Math.max(0, report.accounts.totals.limit - report.accounts.totals.usedLimit)),
    pendingBillsAmount: round2(pendingBills.reduce((sum, b) => sum + b.amount, 0)),
    pendingBillsCount: pendingBills.length,
    budgetsPlanned: report.budgets.totals.planned,
    budgetsSpent: report.budgets.totals.spent,
    iOwe: report.shared.summary.iOwe,
    owedToMe: report.shared.summary.owedToMe,
    sharedNet: report.shared.summary.net,
    cards: report.accounts.cards.map((card) => ({
      name: card.name,
      currentInvoice: card.currentInvoice,
      futureCommitted: card.futureCommitted,
      availableLimit: card.availableLimit
    })),
    categories: report.byCategory.map((c) => ({ name: c.name, total: c.total })),
    budgets: report.budgets.items.map((b) => ({
      category: b.categoryName,
      planned: b.amount,
      spent: b.spent,
      percent: b.percent
    })),
    upcoming: report.upcoming.map((u) => ({
      description: u.description,
      dueDate: u.dueDate,
      amount: u.amount,
      account: u.accountName
    }))
  });
});

module.exports = { router, publicRouter };
