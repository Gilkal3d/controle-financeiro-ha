'use strict';

const express = require('express');
const { all, get, run } = require('../db');
const { uid, isValidMonth, currentMonth, monthStart, monthEnd, round2, addMonthsToMonth } = require('../utils');
const { asyncRoute, fail, assertCategory } = require('../helpers');

const router = express.Router();
const { requireAuth, requireHousehold } = require('../auth');

router.use(requireAuth, requireHousehold);

function budgetSpent(budget, householdId, month, viewerId) {
  if (budget.user_id) {
    return get(
      `SELECT COALESCE(SUM(s.amount), 0) AS total
       FROM transaction_shares s
       JOIN transactions t ON t.id = s.transaction_id
       WHERE s.user_id = ? AND t.household_id = ? AND t.category_id = ?
         AND t.type = 'expense' AND t.status != 'canceled'
         AND t.date BETWEEN ? AND ?`,
      [budget.user_id, householdId, budget.category_id, monthStart(month), monthEnd(month)]
    ).total;
  }
  // Orçamento do espaço: considera as despesas compartilhadas visíveis ao usuário.
  return get(
    `SELECT COALESCE(SUM(t.amount), 0) AS total
     FROM transactions t
     WHERE t.household_id = ? AND t.category_id = ? AND t.type = 'expense'
       AND t.status != 'canceled' AND t.visibility = 'shared'
       AND t.date BETWEEN ? AND ?
       AND EXISTS (SELECT 1 FROM transaction_shares s WHERE s.transaction_id = t.id AND s.user_id = ?)`,
    [householdId, budget.category_id, monthStart(month), monthEnd(month), viewerId]
  ).total;
}

function serializeBudget(row, householdId, viewerId) {
  const spent = round2(budgetSpent(row, householdId, row.month, viewerId));
  return {
    id: row.id,
    categoryId: row.category_id,
    categoryName: row.categoryName,
    categoryColor: row.categoryColor,
    categoryIcon: row.categoryIcon,
    month: row.month,
    amount: round2(row.amount),
    scope: row.user_id ? 'personal' : 'household',
    userId: row.user_id,
    spent,
    remaining: round2(row.amount - spent),
    percent: row.amount > 0 ? Math.min(999, round2((spent / row.amount) * 100)) : 0,
    createdAt: row.created_at
  };
}

router.get('/', (req, res) => {
  const month = isValidMonth(req.query.month) ? req.query.month : currentMonth();
  const rows = all(
    `SELECT b.*, c.name AS categoryName, c.color AS categoryColor, c.icon AS categoryIcon
     FROM budgets b
     JOIN categories c ON c.id = b.category_id
     WHERE b.household_id = ? AND b.month = ? AND (b.user_id IS NULL OR b.user_id = ?)
     ORDER BY c.sort_order, c.name`,
    [req.householdId, month, req.user.id]
  );
  const budgets = rows.map((row) => serializeBudget(row, req.householdId, req.user.id));
  const total = round2(budgets.reduce((sum, b) => sum + b.amount, 0));
  const spent = round2(budgets.reduce((sum, b) => sum + b.spent, 0));
  res.json({
    month,
    budgets,
    totals: { planned: total, spent, remaining: round2(total - spent) },
    canManageHousehold: req.membership.role === 'owner'
  });
});

router.post('/', asyncRoute(async (req, res) => {
  const month = req.body?.month;
  if (!isValidMonth(month)) fail(400, 'Mês inválido.');
  const amount = round2(Number(req.body?.amount));
  if (!Number.isFinite(amount) || amount < 0) fail(400, 'Informe um valor válido.');
  const category = assertCategory(req.householdId, req.body?.categoryId, 'expense');
  const scope = req.body?.scope === 'household' ? 'household' : 'personal';
  if (scope === 'household' && req.membership.role !== 'owner') {
    fail(403, 'Apenas o administrador pode definir orçamentos do espaço.');
  }
  const userId = scope === 'household' ? null : req.user.id;
  const existing = get(
    'SELECT * FROM budgets WHERE household_id = ? AND month = ? AND category_id = ? AND COALESCE(user_id, \'\') = ?',
    [req.householdId, month, category.id, userId || '']
  );
  const now = new Date().toISOString();
  if (existing) {
    run('UPDATE budgets SET amount = ?, updated_at = ? WHERE id = ?', [amount, now, existing.id]);
    const row = get(
      `SELECT b.*, c.name AS categoryName, c.color AS categoryColor, c.icon AS categoryIcon
       FROM budgets b JOIN categories c ON c.id = b.category_id WHERE b.id = ?`,
      [existing.id]
    );
    return res.json({ budget: serializeBudget(row, req.householdId, req.user.id) });
  }
  const id = uid('bud_');
  run(
    `INSERT INTO budgets (id, household_id, user_id, category_id, month, amount, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, req.householdId, userId, category.id, month, amount, now, now]
  );
  const row = get(
    `SELECT b.*, c.name AS categoryName, c.color AS categoryColor, c.icon AS categoryIcon
     FROM budgets b JOIN categories c ON c.id = b.category_id WHERE b.id = ?`,
    [id]
  );
  res.status(201).json({ budget: serializeBudget(row, req.householdId, req.user.id) });
}));

router.put('/:id', asyncRoute(async (req, res) => {
  const budget = get(
    'SELECT * FROM budgets WHERE id = ? AND household_id = ?',
    [req.params.id, req.householdId]
  );
  if (!budget) fail(404, 'Orçamento não encontrado.');
  if (budget.user_id && budget.user_id !== req.user.id) fail(403, 'Você não pode editar este orçamento.');
  if (!budget.user_id && req.membership.role !== 'owner') fail(403, 'Apenas o administrador pode editar o orçamento do espaço.');
  const amount = round2(Number(req.body?.amount));
  if (!Number.isFinite(amount) || amount < 0) fail(400, 'Valor inválido.');
  run('UPDATE budgets SET amount = ?, updated_at = ? WHERE id = ?', [amount, new Date().toISOString(), budget.id]);
  const row = get(
    `SELECT b.*, c.name AS categoryName, c.color AS categoryColor, c.icon AS categoryIcon
     FROM budgets b JOIN categories c ON c.id = b.category_id WHERE b.id = ?`,
    [budget.id]
  );
  res.json({ budget: serializeBudget(row, req.householdId, req.user.id) });
}));

router.delete('/:id', asyncRoute(async (req, res) => {
  const budget = get(
    'SELECT * FROM budgets WHERE id = ? AND household_id = ?',
    [req.params.id, req.householdId]
  );
  if (!budget) fail(404, 'Orçamento não encontrado.');
  if (budget.user_id && budget.user_id !== req.user.id) fail(403, 'Você não pode excluir este orçamento.');
  if (!budget.user_id && req.membership.role !== 'owner') fail(403, 'Apenas o administrador pode excluir o orçamento do espaço.');
  run('DELETE FROM budgets WHERE id = ?', [budget.id]);
  res.json({ deleted: true });
}));

router.post('/copy', asyncRoute(async (req, res) => {
  const toMonth = req.body?.toMonth;
  const fromMonth = req.body?.fromMonth || (isValidMonth(toMonth) ? addMonthsToMonth(toMonth, -1) : null);
  if (!isValidMonth(fromMonth) || !isValidMonth(toMonth)) fail(400, 'Meses inválidos.');
  if (fromMonth === toMonth) fail(400, 'Escolha meses diferentes.');
  const rows = all(
    `SELECT * FROM budgets WHERE household_id = ? AND month = ?
       AND (user_id IS NULL OR user_id = ?)`,
    [req.householdId, fromMonth, req.user.id]
  );
  const now = new Date().toISOString();
  let copied = 0;
  for (const row of rows) {
    if (!row.user_id && req.membership.role !== 'owner') continue;
    const exists = get(
      'SELECT 1 AS x FROM budgets WHERE household_id = ? AND month = ? AND category_id = ? AND COALESCE(user_id, \'\') = ?',
      [req.householdId, toMonth, row.category_id, row.user_id || '']
    );
    if (exists) continue;
    run(
      `INSERT INTO budgets (id, household_id, user_id, category_id, month, amount, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [uid('bud_'), req.householdId, row.user_id, row.category_id, toMonth, row.amount, now, now]
    );
    copied += 1;
  }
  res.json({ copied, fromMonth, toMonth });
}));

module.exports = router;
