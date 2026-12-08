'use strict';

const express = require('express');
const { all, get, run } = require('../db');
const { uid, todayISO, isValidDate, isValidMonth, currentMonth, monthStart, monthEnd, round2 } = require('../utils');
const { asyncRoute, fail, isMember, getMembers, computeSharedBalances } = require('../helpers');

const router = express.Router();
const { requireAuth, requireHousehold } = require('../auth');

router.use(requireAuth, requireHousehold);

router.get('/', (req, res) => {
  // Acerto mês a mês: por padrão olha o mês atual. ?month=YYYY-MM navega.
  const month = isValidMonth(req.query.month) ? req.query.month : currentMonth();
  const balances = computeSharedBalances(req.householdId, month);
  const history = all(
    `SELECT s.*, fu.name AS fromName, fu.avatar_color AS fromColor, tu.name AS toName, tu.avatar_color AS toColor
     FROM settlements s
     JOIN users fu ON fu.id = s.from_user_id
     JOIN users tu ON tu.id = s.to_user_id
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
  const id = uid('set_');
  run(
    `INSERT INTO settlements (id, household_id, from_user_id, to_user_id, amount, date, notes, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, req.householdId, req.user.id, toUserId, amount, date, req.body?.notes || null, req.user.id, new Date().toISOString()]
  );
  res.status(201).json({ id, message: 'Acerto registrado.' });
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
  run('DELETE FROM settlements WHERE id = ?', [settlement.id]);
  res.json({ deleted: true });
}));

module.exports = router;
