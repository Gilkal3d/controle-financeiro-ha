'use strict';

const express = require('express');
const { all, get, run, transaction: dbTransaction } = require('../db');
const { uid, todayISO, isValidDate, isValidMonth, currentMonth, monthStart, monthEnd, round2 } = require('../utils');
const {
  asyncRoute, fail, isMember, getMembers, computeSharedBalances,
  assertAccount, assertAccountFor, createViewers
} = require('../helpers');

const router = express.Router();
const { requireAuth, requireHousehold } = require('../auth');

router.use(requireAuth, requireHousehold);

router.get('/', (req, res) => {
  // Acerto mês a mês: por padrão olha o mês atual. ?month=YYYY-MM navega.
  const month = isValidMonth(req.query.month) ? req.query.month : currentMonth();
  const balances = computeSharedBalances(req.householdId, month);
  const history = all(
    `SELECT s.*, fu.name AS fromName, fu.avatar_color AS fromColor,
            tu.name AS toName, tu.avatar_color AS toColor,
            fa.name AS fromAccountName, ta.name AS toAccountName
     FROM settlements s
     JOIN users fu ON fu.id = s.from_user_id
     JOIN users tu ON tu.id = s.to_user_id
     LEFT JOIN transactions t ON t.id = s.transaction_id
     LEFT JOIN accounts fa ON fa.id = t.account_id
     LEFT JOIN accounts ta ON ta.id = t.transfer_account_id
     WHERE s.household_id = ? AND s.date >= ? AND s.date <= ?
     ORDER BY s.date DESC, s.created_at DESC
     LIMIT 100`,
    [req.householdId, monthStart(month), monthEnd(month)]
  ).map((s) => ({
    id: s.id,
    fromUserId: s.from_user_id,
    fromName: s.fromName,
    fromColor: s.fromColor,
    toUserId: s.to_user_id,
    toName: s.toName,
    toColor: s.toColor,
    amount: round2(s.amount),
    date: s.date,
    notes: s.notes,
    transactionId: s.transaction_id || null,
    fromAccountName: s.fromAccountName || null,
    toAccountName: s.toAccountName || null,
    createdAt: s.created_at
  }));

  const mine = balances.filter((b) => b.fromUserId === req.user.id || b.toUserId === req.user.id);
  const iOwe = round2(mine.filter((b) => b.fromUserId === req.user.id).reduce((sum, b) => sum + b.amount, 0));
  const owedToMe = round2(mine.filter((b) => b.toUserId === req.user.id).reduce((sum, b) => sum + b.amount, 0));

  res.json({
    month,
    balances,
    mine,
    summary: { iOwe, owedToMe, net: round2(owedToMe - iOwe) },
    members: getMembers(req.householdId),
    history
  });
});

router.post('/', asyncRoute(async (req, res) => {
  const toUserId = req.body?.toUserId;
  if (!toUserId || !isMember(req.householdId, toUserId)) fail(400, 'Escolha um membro válido.');
  if (toUserId === req.user.id) fail(400, 'Escolha outro membro.');
  const amount = round2(Number(req.body?.amount));
  if (!Number.isFinite(amount) || amount <= 0) fail(400, 'Informe um valor maior que zero.');
  const date = req.body?.date || todayISO();
  if (!isValidDate(date)) fail(400, 'Data inválida.');

  // Opcional: ao escolher as duas contas, o acerto vira uma transferência real
  // e o valor já cai na conta de quem recebeu.
  const fromAccountId = req.body?.fromAccountId ? String(req.body.fromAccountId) : null;
  const toAccountId = req.body?.toAccountId ? String(req.body.toAccountId) : null;
  if (Boolean(fromAccountId) !== Boolean(toAccountId)) {
    fail(400, 'Informe a conta de origem e a de destino (ou nenhuma das duas).');
  }

  let fromAccount = null;
  let toAccount = null;
  if (fromAccountId) {
    fromAccount = assertAccount(req.householdId, fromAccountId, req.user.id);
    toAccount = assertAccountFor(req.householdId, toAccountId, toUserId);
    if (fromAccount.type === 'credit_card' || toAccount.type === 'credit_card') {
      fail(400, 'Acertos não podem usar cartão de crédito.');
    }
    if (fromAccount.id === toAccount.id) fail(400, 'As contas devem ser diferentes.');
  }

  const id = uid('set_');
  const now = new Date().toISOString();
  const transactionId = fromAccount ? uid('tx_') : null;
  const notes = req.body?.notes || null;

  dbTransaction(() => {
    if (transactionId) {
      const fromName = get('SELECT name FROM users WHERE id = ?', [req.user.id])?.name || 'Você';
      const toName = get('SELECT name FROM users WHERE id = ?', [toUserId])?.name || 'Membro';
      run(
        `INSERT INTO transactions
          (id, household_id, user_id, account_id, category_id, type, description, amount, date,
           due_date, paid_at, status, is_fixed, recurrence_id, installment_group_id,
           installment_number, installment_total, invoice_month, visibility, notes,
           transfer_account_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, NULL, 'transfer', ?, ?, ?, NULL, ?, 'paid', 0, NULL, NULL,
                 NULL, NULL, NULL, 'personal', ?, ?, ?, ?)`,
        [
          transactionId, req.householdId, req.user.id, fromAccount.id,
          `Acerto: ${fromName} → ${toName}`, amount, date, date,
          notes, toAccount.id, now, now
        ]
      );
      // Quem pagou e quem recebeu passam a ver o lançamento nas próprias listas.
      createViewers(transactionId, [req.user.id, toUserId]);
    }

    run(
      `INSERT INTO settlements (id, household_id, from_user_id, to_user_id, amount, date, notes, created_by, created_at, transaction_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, req.householdId, req.user.id, toUserId, amount, date, notes, req.user.id, now, transactionId]
    );
  });

  res.status(201).json({
    id,
    transactionId,
    message: transactionId ? 'Acerto registrado e valor transferido.' : 'Acerto registrado.'
  });
}));

router.delete('/:id', asyncRoute(async (req, res) => {
  const settlement = get(
    'SELECT * FROM settlements WHERE id = ? AND household_id = ?',
    [req.params.id, req.householdId]
  );
  if (!settlement) fail(404, 'Acerto não encontrado.');
  if (settlement.created_by !== req.user.id && req.membership.role !== 'owner') {
    fail(403, 'Você não pode excluir este acerto.');
  }
  dbTransaction(() => {
    run('DELETE FROM settlements WHERE id = ?', [settlement.id]);
    // Se o acerto moveu dinheiro, o lançamento junto some e o saldo volta.
    if (settlement.transaction_id) run('DELETE FROM transactions WHERE id = ?', [settlement.transaction_id]);
  });
  res.json({ deleted: true });
}));

module.exports = router;
