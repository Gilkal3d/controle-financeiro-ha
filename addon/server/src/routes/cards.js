'use strict';

const express = require('express');
const { all, get, run, transaction: dbTransaction } = require('../db');
const { uid, isValidMonth, currentMonth, todayISO, monthLabel, round2 } = require('../utils');
const {
  asyncRoute, fail, assertAccount, txSelect, hydrateTransactions, getCardStats, createShares
} = require('../helpers');

const router = express.Router();
const { requireAuth, requireHousehold } = require('../auth');

router.use(requireAuth, requireHousehold);

function visibleCard(req, id) {
  const card = get(
    `SELECT * FROM accounts WHERE id = ? AND household_id = ? AND type = 'credit_card' AND archived = 0
       AND (owner_user_id IS NULL OR owner_user_id = ?)`,
    [id, req.householdId, req.user.id]
  );
  if (!card) fail(404, 'Cartão não encontrado.');
  return card;
}

router.get('/', (req, res) => {
  const month = isValidMonth(req.query.month) ? req.query.month : currentMonth();
  const cards = all(
    `SELECT * FROM accounts WHERE household_id = ? AND type = 'credit_card' AND archived = 0
       AND (owner_user_id IS NULL OR owner_user_id = ?)
     ORDER BY sort_order, name`,
    [req.householdId, req.user.id]
  ).map((card) => ({
    id: card.id,
    name: card.name,
    institution: card.institution,
    color: card.color,
    ownerUserId: card.owner_user_id,
    shared: card.owner_user_id == null,
    creditLimit: card.credit_limit == null ? null : round2(card.credit_limit),
    closingDay: card.closing_day,
    dueDay: card.due_day,
    ...getCardStats(card, month)
  }));
  const totals = cards.reduce((acc, card) => {
    acc.currentInvoice += card.currentInvoice;
    acc.futureCommitted += card.futureCommitted;
    acc.overdueInvoice += card.overdueInvoice;
    acc.usedLimit += card.usedLimit;
    if (card.creditLimit) acc.limit += card.creditLimit;
    return acc;
  }, { currentInvoice: 0, futureCommitted: 0, overdueInvoice: 0, usedLimit: 0, limit: 0 });
  res.json({
    month,
    cards,
    totals: {
      currentInvoice: round2(totals.currentInvoice),
      futureCommitted: round2(totals.futureCommitted),
      overdueInvoice: round2(totals.overdueInvoice),
      usedLimit: round2(totals.usedLimit),
      limit: round2(totals.limit)
    }
  });
});

router.get('/:id', (req, res) => {
  const card = visibleCard(req, req.params.id);
  const month = isValidMonth(req.query.month) ? req.query.month : currentMonth();
  const stats = getCardStats(card, month);

  const rows = all(
    `${txSelect()}
     WHERE t.account_id = ? AND t.type = 'expense' AND t.status != 'canceled'
       AND COALESCE(t.invoice_month, substr(t.date, 1, 7)) = ?
     ORDER BY t.date DESC, t.created_at DESC`,
    [card.id, month]
  );
  const invoiceTransactions = hydrateTransactions(rows);

  const months = all(
    `SELECT COALESCE(invoice_month, substr(date, 1, 7)) AS month,
            SUM(CASE WHEN status != 'canceled' THEN amount ELSE 0 END) AS total,
            SUM(CASE WHEN status = 'paid' THEN amount ELSE 0 END) AS paid,
            SUM(CASE WHEN status = 'pending' THEN amount ELSE 0 END) AS pending,
            COUNT(*) AS count
     FROM transactions
     WHERE account_id = ? AND type = 'expense'
     GROUP BY COALESCE(invoice_month, substr(date, 1, 7))
     ORDER BY month DESC
     LIMIT 24`,
    [card.id]
  ).map((m) => ({
    month: m.month,
    label: monthLabel(m.month),
    total: round2(m.total),
    paid: round2(m.paid),
    pending: round2(m.pending),
    count: m.count
  }));

  const future = all(
    `SELECT COALESCE(invoice_month, substr(date, 1, 7)) AS month,
            SUM(amount) AS total, COUNT(*) AS count
     FROM transactions
     WHERE account_id = ? AND type = 'expense' AND status = 'pending'
       AND COALESCE(invoice_month, substr(date, 1, 7)) > ?
     GROUP BY COALESCE(invoice_month, substr(date, 1, 7))
     ORDER BY month ASC`,
    [card.id, month]
  ).map((m) => ({ month: m.month, label: monthLabel(m.month), total: round2(m.total), count: m.count }));

  res.json({
    card: {
      id: card.id,
      name: card.name,
      institution: card.institution,
      color: card.color,
      creditLimit: card.credit_limit == null ? null : round2(card.credit_limit),
      closingDay: card.closing_day,
      dueDay: card.due_day,
      shared: card.owner_user_id == null
    },
    month,
    stats,
    invoiceTransactions,
    invoices: months,
    future
  });
});

router.post('/:id/pay', asyncRoute(async (req, res) => {
  const card = visibleCard(req, req.params.id);
  const month = isValidMonth(req.body?.month) ? req.body.month : currentMonth();
  const fromAccount = assertAccount(req.householdId, req.body?.fromAccountId, req.user.id);
  if (fromAccount.id === card.id) fail(400, 'Escolha uma conta de origem diferente do cartão.');
  const date = req.body?.date || todayISO();
  const purchases = all(
    `SELECT * FROM transactions
     WHERE account_id = ? AND type = 'expense' AND status = 'pending'
       AND COALESCE(invoice_month, substr(date, 1, 7)) = ?`,
    [card.id, month]
  );
  if (!purchases.length) fail(400, 'Não há fatura em aberto para este mês.');
  const total = round2(purchases.reduce((sum, p) => sum + p.amount, 0));
  const now = new Date().toISOString();
  const transferId = uid('tx_');

  dbTransaction(() => {
    run(
      `INSERT INTO transactions
        (id, household_id, user_id, account_id, category_id, type, description, amount, date,
         due_date, paid_at, status, is_fixed, recurrence_id, installment_group_id,
         installment_number, installment_total, invoice_month, visibility, notes,
         transfer_account_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, NULL, 'transfer', ?, ?, ?, ?, ?, 'paid', 0, NULL, NULL,
               NULL, NULL, NULL, 'personal', ?, ?, ?, ?)`,
      [
        transferId, req.householdId, req.user.id, fromAccount.id,
        `Pagamento fatura ${card.name} · ${month}`, total, date, date, date,
        `Fatura de ${monthLabel(month)} (${purchases.length} lançamentos)`,
        card.id, now, now
      ]
    );
    createShares(transferId, total, 'personal', req.user.id, [req.user.id]);
    for (const purchase of purchases) {
      run(
        'UPDATE transactions SET status = ?, paid_at = ?, updated_at = ? WHERE id = ?',
        ['paid', date, now, purchase.id]
      );
    }
  });

  res.json({
    ok: true,
    paidAmount: total,
    paidCount: purchases.length,
    transferId,
    message: `Fatura de ${monthLabel(month)} paga: ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(total)}.`
  });
}));

module.exports = router;
