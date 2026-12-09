'use strict';

const express = require('express');
const { all, get, run, transaction: dbTransaction } = require('../db');
const {
  uid, todayISO, isValidDate, isValidMonth, monthStart, monthEnd, round2,
  invoiceMonthFor, dueDateForInvoice, addMonthsToDate
} = require('../utils');
const {
  asyncRoute, fail, assertAccount, assertDestinationAccount, assertCategory, assertMember, isMember,
  createShares, createViewers, getMembers, txSelect, hydrateTransactions
} = require('../helpers');

const router = express.Router();
const { requireAuth, requireHousehold } = require('../auth');

router.use(requireAuth, requireHousehold);

function buildFilters(req, { paginated = true } = {}) {
  const where = [
    't.household_id = ?',
    'EXISTS (SELECT 1 FROM transaction_shares vs WHERE vs.transaction_id = t.id AND vs.user_id = ?)'
  ];
  const params = [req.householdId, req.user.id];

  if (isValidMonth(req.query.month)) {
    where.push('t.date BETWEEN ? AND ?');
    params.push(monthStart(req.query.month), monthEnd(req.query.month));
  } else {
    if (isValidDate(req.query.from)) {
      where.push('t.date >= ?');
      params.push(req.query.from);
    }
    if (isValidDate(req.query.to)) {
      where.push('t.date <= ?');
      params.push(req.query.to);
    }
  }
  if (['expense', 'income', 'transfer', 'adjustment'].includes(req.query.type)) {
    where.push('t.type = ?');
    params.push(req.query.type);
  }
  if (req.query.categoryId) {
    where.push('t.category_id = ?');
    params.push(req.query.categoryId);
  }
  if (req.query.accountId) {
    where.push('t.account_id = ?');
    params.push(req.query.accountId);
  }
  if (req.query.userId) {
    where.push('t.user_id = ?');
    params.push(req.query.userId);
  }
  if (req.query.participantId) {
    where.push('EXISTS (SELECT 1 FROM transaction_shares ps WHERE ps.transaction_id = t.id AND ps.user_id = ?)');
    params.push(req.query.participantId);
  }
  if (['pending', 'paid', 'canceled'].includes(req.query.status)) {
    where.push('t.status = ?');
    params.push(req.query.status);
  }
  if (req.query.fixed === '1') where.push('t.is_fixed = 1');
  if (req.query.fixed === '0') where.push('t.is_fixed = 0');
  if (req.query.shared === '1') where.push('t.visibility = \'shared\'');
  if (req.query.invoiceMonth && isValidMonth(req.query.invoiceMonth)) {
    where.push('COALESCE(t.invoice_month, substr(t.date, 1, 7)) = ?');
    params.push(req.query.invoiceMonth);
  }
  if (req.query.q) {
    where.push('(t.description LIKE ? OR t.notes LIKE ? OR c.name LIKE ?)');
    const term = `%${String(req.query.q).trim()}%`;
    params.push(term, term, term);
  }
  if (req.query.recurrenceId) {
    where.push('t.recurrence_id = ?');
    params.push(req.query.recurrenceId);
  }
  if (req.query.installmentGroupId) {
    where.push('t.installment_group_id = ?');
    params.push(req.query.installmentGroupId);
  }
  return { where, params };
}

function visibleTransaction(id, householdId, userId) {
  return get(
    `${txSelect()}
     WHERE t.id = ? AND t.household_id = ?
       AND EXISTS (SELECT 1 FROM transaction_shares s WHERE s.transaction_id = t.id AND s.user_id = ?)`,
    [id, householdId, userId]
  );
}

function canEditTransaction(row, req) {
  return row.user_id === req.user.id || req.membership.role === 'owner';
}

function existingShareUserIds(transactionId) {
  return all('SELECT user_id FROM transaction_shares WHERE transaction_id = ? ORDER BY user_id', [transactionId])
    .map((r) => r.user_id);
}

function validateShares(householdId, visibility, payerId, participantIds, customShares) {
  assertMember(householdId, payerId);
  if (visibility !== 'shared') return { visibility: 'personal', participantIds: [payerId] };
  const ids = [...new Set(Array.isArray(participantIds) ? participantIds : [])];
  if (!ids.includes(payerId)) ids.unshift(payerId);
  if (ids.length < 2) return { visibility: 'personal', participantIds: [payerId] };
  for (const id of ids) assertMember(householdId, id);
  if (Array.isArray(customShares)) {
    for (const s of customShares) {
      if (s?.userId) assertMember(householdId, s.userId);
    }
  }
  // "Espaço inteiro": todo membro do espaço passa a ver o lançamento
  // (quem não divide entra com valor 0 em createShares).
  const everyMember = getMembers(householdId).map((member) => member.id);
  return { visibility: 'shared', participantIds: [...new Set([...ids, ...everyMember])] };
}

function resolveInvoice(account, date, status) {
  if (account.type !== 'credit_card') {
    return { invoiceMonth: null, dueDate: null };
  }
  const invoiceMonth = invoiceMonthFor(date, account.closing_day);
  return {
    invoiceMonth,
    dueDate: dueDateForInvoice(invoiceMonth, account.due_day, account.closing_day)
  };
}

router.get('/', (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
  const offset = (page - 1) * limit;
  const { where, params } = buildFilters(req);
  const whereSql = where.join(' AND ');
  const total = get(
    `SELECT COUNT(*) AS total FROM transactions t
     LEFT JOIN categories c ON c.id = t.category_id
     WHERE ${whereSql}`,
    params
  ).total;
  const rows = all(
    `${txSelect()}
     WHERE ${whereSql}
     ORDER BY t.date DESC, t.created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  const transactions = hydrateTransactions(rows);
  const sum = get(
    `SELECT
       COALESCE(SUM(CASE WHEN t.type = 'expense' AND t.status != 'canceled' THEN t.amount END), 0) AS expenses,
       COALESCE(SUM(CASE WHEN t.type = 'income' AND t.status != 'canceled' THEN t.amount END), 0) AS incomes
     FROM transactions t
     LEFT JOIN categories c ON c.id = t.category_id
     WHERE ${whereSql}`,
    params
  );
  res.json({
    transactions,
    pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
    totals: { expenses: round2(sum.expenses), incomes: round2(sum.incomes) }
  });
});

router.get('/:id', (req, res) => {
  const row = visibleTransaction(req.params.id, req.householdId, req.user.id);
  if (!row) fail(404, 'Lançamento não encontrado.');
  res.json({ transaction: hydrateTransactions([row])[0] });
});

router.post('/', asyncRoute(async (req, res) => {
  const type = String(req.body?.type || 'expense');
  if (!['expense', 'income', 'transfer', 'adjustment'].includes(type)) {
    fail(400, 'Tipo de lançamento inválido.');
  }
  const description = String(req.body?.description || '').trim();
  if (description.length < 2) fail(400, 'Informe uma descrição.');
  const amount = round2(Number(req.body?.amount));
  if (!Number.isFinite(amount) || amount <= 0) fail(400, 'Informe um valor maior que zero.');
  const date = req.body?.date || todayISO();
  if (!isValidDate(date)) fail(400, 'Data inválida.');
  const account = assertAccount(req.householdId, req.body?.accountId, req.user.id);
  const payerId = req.body?.payerUserId || req.user.id;
  assertMember(req.householdId, payerId);
  const categoryId = req.body?.categoryId || null;
  const category = assertCategory(req.householdId, categoryId, type === 'expense' ? 'expense' : type === 'income' ? 'income' : null);
  if (type !== 'adjustment' && !account) fail(400, 'Informe a conta.');

  let transferAccount = null;
  if (type === 'transfer') {
    if (!req.body?.transferAccountId) fail(400, 'Informe a conta de destino.');
    transferAccount = assertDestinationAccount(req.householdId, req.body.transferAccountId);
    if (transferAccount.id === account.id) fail(400, 'As contas de origem e destino devem ser diferentes.');
  }

  const visibilityInput = type === 'transfer' || type === 'adjustment' ? 'personal' : req.body?.visibility;
  const normalized = validateShares(
    req.householdId, visibilityInput, payerId,
    req.body?.participantIds, req.body?.shares
  );

  const installments = type === 'expense' ? Math.max(1, Math.min(120, Number(req.body?.installments) || 1)) : 1;
  const groupId = installments > 1 ? uid('grp_') : null;
  const now = new Date().toISOString();
  const createdIds = [];

  dbTransaction(() => {
    for (let i = 0; i < installments; i++) {
      const txDate = addMonthsToDate(date, i);
      const invoice = resolveInvoice(account, txDate, req.body?.status);
      const defaultStatus = account.type === 'credit_card' && type === 'expense' ? 'pending' : 'paid';
      const status = ['pending', 'paid', 'canceled'].includes(req.body?.status)
        ? req.body.status
        : defaultStatus;
      const id = uid('tx_');
      const descriptionFinal = installments > 1
        ? `${description} (${i + 1}/${installments})`
        : description;
      run(
        `INSERT INTO transactions
          (id, household_id, user_id, account_id, category_id, type, description, amount, date,
           due_date, paid_at, status, is_fixed, recurrence_id, installment_group_id,
           installment_number, installment_total, invoice_month, visibility, notes,
           transfer_account_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id, req.householdId, payerId, account.id, categoryId, type, descriptionFinal, amount,
          txDate, req.body?.dueDate || invoice.dueDate || (status === 'pending' ? txDate : null),
          status === 'paid' ? (req.body?.paidAt || txDate) : null, status,
          req.body?.isFixed ? 1 : 0, groupId, installments > 1 ? i + 1 : null,
          installments > 1 ? installments : null, invoice.invoiceMonth,
          normalized.visibility, req.body?.notes || null,
          transferAccount ? transferAccount.id : null, now, now
        ]
      );
      createShares(
        id, amount, normalized.visibility, payerId,
        normalized.participantIds, req.body?.shares
      );
      // Transferência para outro membro: quem recebe passa a ver o lançamento.
      if (transferAccount) createViewers(id, [payerId, transferAccount.owner_user_id]);
      createdIds.push(id);
    }
  });

  const rows = createdIds.map((id) => visibleTransaction(id, req.householdId, req.user.id)).filter(Boolean);
  res.status(201).json({
    transactions: hydrateTransactions(rows),
    message: installments > 1 ? `${installments} parcelas criadas.` : 'Lançamento criado.'
  });
}));

router.put('/:id', asyncRoute(async (req, res) => {
  const row = visibleTransaction(req.params.id, req.householdId, req.user.id);
  if (!row) fail(404, 'Lançamento não encontrado.');
  if (!canEditTransaction(row, req)) fail(403, 'Você não pode editar este lançamento.');

  const type = req.body?.type ?? row.type;
  if (!['expense', 'income', 'transfer', 'adjustment'].includes(type)) fail(400, 'Tipo inválido.');
  const description = String(req.body?.description ?? row.description).trim();
  if (description.length < 2) fail(400, 'Informe uma descrição.');
  const amount = req.body?.amount !== undefined ? round2(Number(req.body.amount)) : round2(row.amount);
  if (!Number.isFinite(amount) || amount <= 0) fail(400, 'Valor inválido.');
  const date = req.body?.date ?? row.date;
  if (!isValidDate(date)) fail(400, 'Data inválida.');
  const account = assertAccount(req.householdId, req.body?.accountId ?? row.account_id, req.user.id);
  const payerId = req.body?.payerUserId ?? row.user_id;
  assertMember(req.householdId, payerId);
  const categoryId = req.body?.categoryId !== undefined ? req.body.categoryId : row.category_id;
  assertCategory(req.householdId, categoryId, type === 'expense' ? 'expense' : type === 'income' ? 'income' : null);

  let transferAccountId = req.body?.transferAccountId !== undefined ? req.body.transferAccountId : row.transfer_account_id;
  let transferAccount = null;
  if (type === 'transfer') {
    if (!transferAccountId) fail(400, 'Informe a conta de destino.');
    transferAccount = assertDestinationAccount(req.householdId, transferAccountId);
    if (transferAccount.id === account.id) fail(400, 'As contas devem ser diferentes.');
    transferAccountId = transferAccount.id;
  } else {
    transferAccountId = null;
  }

  const existingIds = existingShareUserIds(row.id);
  const participantIds = req.body?.participantIds !== undefined ? req.body.participantIds : existingIds;
  const visibilityInput = type === 'transfer' || type === 'adjustment'
    ? 'personal'
    : (req.body?.visibility ?? row.visibility);
  const normalized = validateShares(
    req.householdId, visibilityInput, payerId, participantIds, req.body?.shares
  );

  const status = req.body?.status ?? row.status;
  if (!['pending', 'paid', 'canceled'].includes(status)) fail(400, 'Situação inválida.');
  const invoice = resolveInvoice(account, date);
  const paidAt = status === 'paid'
    ? (req.body?.paidAt ?? row.paid_at ?? todayISO())
    : null;

  dbTransaction(() => {
    run(
      `UPDATE transactions SET
         user_id = ?, account_id = ?, category_id = ?, type = ?, description = ?, amount = ?,
         date = ?, due_date = ?, paid_at = ?, status = ?, is_fixed = ?, invoice_month = ?,
         visibility = ?, notes = ?, transfer_account_id = ?, updated_at = ?
       WHERE id = ?`,
      [
        payerId, account.id, categoryId, type, description, amount, date,
        req.body?.dueDate !== undefined ? req.body.dueDate : (invoice.dueDate || (status === 'pending' ? date : row.due_date)),
        paidAt, status, req.body?.isFixed !== undefined ? (req.body.isFixed ? 1 : 0) : row.is_fixed,
        invoice.invoiceMonth, normalized.visibility, req.body?.notes !== undefined ? req.body.notes : row.notes,
        transferAccountId, new Date().toISOString(), row.id
      ]
    );
    run('DELETE FROM transaction_shares WHERE transaction_id = ?', [row.id]);
    createShares(row.id, amount, normalized.visibility, payerId, normalized.participantIds, req.body?.shares);
    // Transferência para outro membro: quem recebe passa a ver o lançamento.
    if (transferAccount) createViewers(row.id, [payerId, transferAccount.owner_user_id]);
  });

  const updated = visibleTransaction(row.id, req.householdId, req.user.id);
  res.json({ transaction: hydrateTransactions([updated])[0] });
}));

router.post('/:id/status', asyncRoute(async (req, res) => {
  const row = visibleTransaction(req.params.id, req.householdId, req.user.id);
  if (!row) fail(404, 'Lançamento não encontrado.');
  if (!canEditTransaction(row, req)) fail(403, 'Você não pode alterar este lançamento.');
  const status = req.body?.status;
  if (!['pending', 'paid', 'canceled'].includes(status)) fail(400, 'Situação inválida.');
  const paidAt = status === 'paid' ? (req.body?.paidAt || todayISO()) : null;
  run('UPDATE transactions SET status = ?, paid_at = ?, updated_at = ? WHERE id = ?', [
    status, paidAt, new Date().toISOString(), row.id
  ]);
  res.json({ ok: true });
}));

router.delete('/:id', asyncRoute(async (req, res) => {
  const row = visibleTransaction(req.params.id, req.householdId, req.user.id);
  if (!row) fail(404, 'Lançamento não encontrado.');
  if (!canEditTransaction(row, req)) fail(403, 'Você não pode excluir este lançamento.');
  const scope = req.query.scope || 'single';
  if (scope === 'series' && row.installment_group_id) {
    const group = get(
      'SELECT COUNT(*) AS total FROM transactions WHERE installment_group_id = ? AND household_id = ?',
      [row.installment_group_id, req.householdId]
    );
    run(
      'DELETE FROM transactions WHERE installment_group_id = ? AND household_id = ?',
      [row.installment_group_id, req.householdId]
    );
    return res.json({ deleted: group.total, series: true });
  }
  run('DELETE FROM transactions WHERE id = ?', [row.id]);
  res.json({ deleted: 1 });
}));

module.exports = router;
