'use strict';

const express = require('express');
const { all, get, run } = require('../db');
const { uid, isValidMonth, currentMonth, round2, isHexColor } = require('../utils');
const { asyncRoute, fail, getAccountsWithBalances, getMembers, isMember } = require('../helpers');

const router = express.Router();
const { requireAuth, requireHousehold } = require('../auth');

router.use(requireAuth, requireHousehold);

router.get('/', (req, res) => {
  const month = isValidMonth(req.query.month) ? req.query.month : currentMonth();
  const accounts = getAccountsWithBalances(req.householdId, req.user.id, month);
  if (req.query.includeArchived === '1') {
    const archived = all(
      'SELECT * FROM accounts WHERE household_id = ? AND archived = 1 AND (owner_user_id IS NULL OR owner_user_id = ?) ORDER BY name',
      [req.householdId, req.user.id]
    );
    for (const account of archived) {
      accounts.push({
        id: account.id, name: account.name, type: account.type, color: account.color,
        institution: account.institution, archived: true, balance: 0, shared: account.owner_user_id == null
      });
    }
  }
  const totals = accounts.reduce((acc, account) => {
    if (account.type === 'credit_card') {
      acc.cards += Math.max(0, -account.balance);
      acc.cardInvoices += account.currentInvoice || 0;
      acc.limitUsed += account.usedLimit || 0;
      acc.futureCommitted += account.futureCommitted || 0;
    } else {
      acc.cash += account.balance;
    }
    if (!account.archived) acc.netWorth += account.balance;
    return acc;
  }, { cash: 0, cards: 0, cardInvoices: 0, limitUsed: 0, futureCommitted: 0, netWorth: 0 });
  res.json({
    accounts,
    totals: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, round2(v)]))
  });
});

// Contas de cada membro do espaço, usadas como destino de transferência
// entre pessoas (não retorna saldos — só o que é preciso para escolher).
router.get('/transfer-targets', (req, res) => {
  const accounts = all(
    `SELECT id, name, type, institution, color, owner_user_id
     FROM accounts
     WHERE household_id = ? AND archived = 0
     ORDER BY type = 'credit_card', sort_order, name COLLATE NOCASE`,
    [req.householdId]
  );
  const toOption = (account) => ({
    id: account.id,
    name: account.name,
    type: account.type,
    institution: account.institution,
    color: account.color,
    shared: account.owner_user_id == null
  });
  res.json({
    members: getMembers(req.householdId).map((member) => ({
      ...member,
      accounts: accounts.filter((account) => account.owner_user_id === member.id).map(toOption)
    })),
    sharedAccounts: accounts.filter((account) => account.owner_user_id == null).map(toOption)
  });
});

router.post('/', asyncRoute(async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const type = String(req.body?.type || 'checking');
  if (name.length < 2) fail(400, 'Informe um nome para a conta.');
  if (!['checking', 'savings', 'cash', 'credit_card', 'investment', 'other'].includes(type)) {
    fail(400, 'Tipo de conta inválido.');
  }
  let ownerUserId = req.body?.shared === true ? null : (req.body?.ownerUserId || req.user.id);
  if (ownerUserId && !isMember(req.householdId, ownerUserId)) fail(400, 'Proprietário inválido.');
  if (ownerUserId !== req.user.id && req.membership.role !== 'owner') {
    fail(403, 'Você só pode criar contas para você ou compartilhadas.');
  }
  const now = new Date().toISOString();
  const id = uid('acc_');
  const color = req.body?.color || '#1F9D6B';
  if (!isHexColor(color)) fail(400, 'Cor inválida.');
  const maxOrder = get('SELECT COALESCE(MAX(sort_order), 0) AS v FROM accounts WHERE household_id = ?', [req.householdId]).v;
  run(
    `INSERT INTO accounts
      (id, household_id, owner_user_id, name, type, institution, color, initial_balance,
       credit_limit, closing_day, due_day, archived, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
    [
      id, req.householdId, ownerUserId, name, type, req.body?.institution || null,
      color, round2(Number(req.body?.initialBalance) || 0),
      type === 'credit_card' ? round2(Number(req.body?.creditLimit) || 0) : null,
      type === 'credit_card' ? (Number(req.body?.closingDay) || null) : null,
      type === 'credit_card' ? (Number(req.body?.dueDay) || null) : null,
      maxOrder + 1, now, now
    ]
  );
  res.status(201).json({ account: get('SELECT * FROM accounts WHERE id = ?', [id]) });
}));

router.put('/:id', asyncRoute(async (req, res) => {
  const account = get(
    'SELECT * FROM accounts WHERE id = ? AND household_id = ?',
    [req.params.id, req.householdId]
  );
  if (!account) fail(404, 'Conta não encontrada.');
  const canManage = account.owner_user_id === req.user.id || account.owner_user_id == null || req.membership.role === 'owner';
  if (!canManage) fail(403, 'Você não pode editar esta conta.');
  const name = String(req.body?.name ?? account.name).trim();
  if (name.length < 2) fail(400, 'Informe um nome válido.');
  const type = req.body?.type ?? account.type;
  if (!['checking', 'savings', 'cash', 'credit_card', 'investment', 'other'].includes(type)) {
    fail(400, 'Tipo de conta inválido.');
  }
  let ownerUserId = req.body?.shared === true
    ? null
    : (req.body?.ownerUserId !== undefined ? req.body.ownerUserId : account.owner_user_id);
  if (ownerUserId && !isMember(req.householdId, ownerUserId)) fail(400, 'Proprietário inválido.');
  if (ownerUserId !== req.user.id && ownerUserId !== null && req.membership.role !== 'owner') {
    fail(403, 'Você só pode compartilhar contas.');
  }
  // Titularidade só muda pelo dono da conta ou do espaço (evita que um membro
  // "assume" uma conta compartilhada e a torne particular).
  if (
    ownerUserId !== account.owner_user_id &&
    account.owner_user_id !== req.user.id &&
    req.membership.role !== 'owner'
  ) {
    fail(403, 'Apenas o proprietário pode alterar a titularidade da conta.');
  }
  // Conta compartilhada com lançamentos de outros membros não pode ser particular:
  // os lançamentos deles deixariam de ser visíveis para eles.
  if (ownerUserId !== null && account.owner_user_id === null) {
    const otherMemberTx = get(
      `SELECT 1 AS x FROM transactions
       WHERE (account_id = ? OR transfer_account_id = ?) AND user_id != ? LIMIT 1`,
      [account.id, account.id, req.user.id]
    );
    if (otherMemberTx) {
      fail(400, 'Esta conta tem lançamentos de outros membros e continuará compartilhada.');
    }
  }
  const color = req.body?.color || account.color;
  if (!isHexColor(color)) fail(400, 'Cor inválida.');
  const closingDay = type === 'credit_card' ? (Number(req.body?.closingDay) || null) : null;
  const dueDay = type === 'credit_card' ? (Number(req.body?.dueDay) || null) : null;
  if (closingDay && (closingDay < 1 || closingDay > 31)) fail(400, 'Dia de fechamento inválido.');
  if (dueDay && (dueDay < 1 || dueDay > 31)) fail(400, 'Dia de vencimento inválido.');
  run(
    `UPDATE accounts SET name = ?, type = ?, institution = ?, color = ?, initial_balance = ?,
       credit_limit = ?, closing_day = ?, due_day = ?, owner_user_id = ?, updated_at = ?
     WHERE id = ?`,
    [
      name, type, req.body?.institution ?? account.institution, color,
      round2(Number(req.body?.initialBalance ?? account.initial_balance) || 0),
      type === 'credit_card' ? round2(Number(req.body?.creditLimit) || 0) : null,
      closingDay, dueDay, ownerUserId, new Date().toISOString(), account.id
    ]
  );
  res.json({ account: get('SELECT * FROM accounts WHERE id = ?', [account.id]) });
}));

router.delete('/:id', asyncRoute(async (req, res) => {
  const account = get(
    'SELECT * FROM accounts WHERE id = ? AND household_id = ?',
    [req.params.id, req.householdId]
  );
  if (!account) fail(404, 'Conta não encontrada.');
  const canManage = account.owner_user_id === req.user.id || req.membership.role === 'owner';
  if (!canManage) fail(403, 'Você não pode excluir esta conta.');
  const used = get(
    `SELECT (SELECT COUNT(*) FROM transactions WHERE account_id = ? OR transfer_account_id = ?) AS tx,
            (SELECT COUNT(*) FROM recurrences WHERE account_id = ?) AS rec`,
    [account.id, account.id, account.id]
  );
  if (used.tx > 0 || used.rec > 0) {
    run('UPDATE accounts SET archived = 1, updated_at = ? WHERE id = ?', [new Date().toISOString(), account.id]);
    return res.json({ archived: true });
  }
  run('DELETE FROM accounts WHERE id = ?', [account.id]);
  res.json({ deleted: true });
}));

router.post('/:id/restore', asyncRoute(async (req, res) => {
  const account = get(
    'SELECT * FROM accounts WHERE id = ? AND household_id = ?',
    [req.params.id, req.householdId]
  );
  if (!account) fail(404, 'Conta não encontrada.');
  // Restauração é operação do proprietário do espaço (mesma regra do DELETE).
  if (req.membership.role !== 'owner') {
    fail(403, 'Apenas o proprietário pode restaurar contas.');
  }
  run('UPDATE accounts SET archived = 0, updated_at = ? WHERE id = ?', [new Date().toISOString(), account.id]);
  res.json({ ok: true });
}));

module.exports = router;
