'use strict';

const express = require('express');
const { all, get, run, transaction: dbTransaction } = require('../db');
const {
  uid, todayISO, isValidDate, round2, nextRecurrenceDate, invoiceMonthFor, dueDateForInvoice,
  splitEqual, monthStart, monthEnd
} = require('../utils');
const {
  asyncRoute, fail, assertAccount, assertCategory, assertMember, isMember,
  createShares, getMembers
} = require('../helpers');

const router = express.Router();
const { requireAuth, requireHousehold } = require('../auth');

router.use(requireAuth, requireHousehold);

function serializeRecurrence(row) {
  let participants = [];
  try { participants = row.participants ? JSON.parse(row.participants) : []; } catch { participants = []; }
  let shareValues = null;
  try { shareValues = row.share_values ? JSON.parse(row.share_values) : null; } catch { shareValues = null; }
  if (!Array.isArray(shareValues)) shareValues = null;
  return {
    id: row.id,
    description: row.description,
    amount: round2(row.amount),
    type: row.type,
    frequency: row.frequency,
    interval: row.interval,
    dayOfMonth: row.day_of_month,
    startDate: row.start_date,
    endDate: row.end_date,
    nextDate: row.next_date,
    active: Boolean(row.active),
    visibility: row.visibility,
    participants,
    shareValues,
    notes: row.notes,
    userId: row.user_id,
    payerName: row.payerName,
    accountId: row.account_id,
    accountName: row.accountName,
    accountType: row.accountType,
    categoryId: row.category_id,
    categoryName: row.categoryName,
    categoryColor: row.categoryColor,
    categoryIcon: row.categoryIcon,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function recurrenceSelect() {
  return `
    SELECT r.*, u.name AS payerName, a.name AS accountName, a.type AS accountType,
           c.name AS categoryName, c.color AS categoryColor, c.icon AS categoryIcon
    FROM recurrences r
    JOIN users u ON u.id = r.user_id
    LEFT JOIN accounts a ON a.id = r.account_id
    LEFT JOIN categories c ON c.id = r.category_id
  `;
}

/**
 * Valida a divisão explícita enviada pelo front (mesmas regras do lançamento):
 * soma igual ao valor, apenas membros e quem pagou participa. Retorna null
 * quando não há divisão explícita — nesse caso os lançamentos gerados dividem
 * igual entre os participantes gravados (comportamento antigo).
 */
function normalizeShareValues(householdId, amount, payerId, input) {
  if (input == null) return null;
  if (!Array.isArray(input)) fail(400, 'Divisão inválida.');
  const normalized = input
    .map((share) => ({ userId: share?.userId, amount: round2(Number(share?.amount)) }))
    .filter((share) => share.userId && Number.isFinite(share.amount) && share.amount >= 0);
  const total = round2(normalized.reduce((sum, share) => sum + share.amount, 0));
  if (Math.abs(total - round2(amount)) > 0.011) {
    fail(400, 'A soma das divisões precisa ser igual ao valor do lançamento.');
  }
  for (const share of normalized) assertMember(householdId, share.userId);
  if (!normalized.some((share) => share.userId === payerId)) {
    fail(400, 'Quem pagou precisa participar da divisão.');
  }
  return normalized;
}

function parseRowShareValues(row) {
  try {
    const parsed = row.share_values ? JSON.parse(row.share_values) : null;
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

router.get('/', (req, res) => {
  const rows = all(
    `${recurrenceSelect()}
     WHERE r.household_id = ?
     ORDER BY r.active DESC, r.next_date ASC, r.description`,
    [req.householdId]
  );
  res.json({
    recurrences: rows.map(serializeRecurrence),
    members: getMembers(req.householdId)
  });
});

router.post('/', asyncRoute(async (req, res) => {
  const description = String(req.body?.description || '').trim();
  if (description.length < 2) fail(400, 'Informe uma descrição.');
  const amount = round2(Number(req.body?.amount));
  if (!Number.isFinite(amount) || amount <= 0) fail(400, 'Informe um valor maior que zero.');
  const type = req.body?.type === 'income' ? 'income' : 'expense';
  const frequency = ['weekly', 'monthly', 'yearly'].includes(req.body?.frequency)
    ? req.body.frequency : 'monthly';
  const interval = Math.max(1, Math.min(60, Number(req.body?.interval) || 1));
  const startDate = req.body?.startDate || todayISO();
  if (!isValidDate(startDate)) fail(400, 'Data inicial inválida.');
  if (req.body?.endDate && !isValidDate(req.body.endDate)) fail(400, 'Data final inválida.');
  const account = assertAccount(req.householdId, req.body?.accountId, req.user.id);
  assertCategory(req.householdId, req.body?.categoryId, type);
  const payerId = req.body?.userId || req.user.id;
  assertMember(req.householdId, payerId);
  const visibility = req.body?.visibility === 'shared' && type !== 'transfer' ? 'shared' : 'personal';
  // "Espaço inteiro": todo membro do espaço passa a ver os lançamentos gerados
  // (quem não divide recebe parte 0 em createShares).
  const participantIds = visibility === 'shared'
    ? [...new Set([
      payerId,
      ...getMembers(req.householdId).map((member) => member.id),
      ...(Array.isArray(req.body?.participantIds) ? req.body.participantIds : [])
    ])]
    : [payerId];
  for (const id of participantIds) assertMember(req.householdId, id);
  const shareValues = visibility === 'shared'
    ? normalizeShareValues(req.householdId, amount, payerId, req.body?.shareValues)
    : null;

  const dayOfMonth = frequency === 'monthly'
    ? Math.min(31, Math.max(1, Number(req.body?.dayOfMonth) || Number(startDate.slice(8, 10))))
    : null;
  const now = new Date().toISOString();
  const id = uid('rec_');
  run(
    `INSERT INTO recurrences
      (id, household_id, user_id, account_id, category_id, description, amount, type, frequency,
       interval, day_of_month, start_date, end_date, next_date, active, visibility, participants,
       share_values, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`,
    [
      id, req.householdId, payerId, account.id, req.body?.categoryId || null, description,
      amount, type, frequency, interval, dayOfMonth, startDate, req.body?.endDate || null,
      startDate, visibility, JSON.stringify(participantIds),
      shareValues ? JSON.stringify(shareValues) : null, req.body?.notes || null, now, now
    ]
  );
  res.status(201).json({
    recurrence: serializeRecurrence(get(`${recurrenceSelect()} WHERE r.id = ?`, [id]))
  });
}));

router.put('/:id', asyncRoute(async (req, res) => {
  const row = get(
    'SELECT * FROM recurrences WHERE id = ? AND household_id = ?',
    [req.params.id, req.householdId]
  );
  if (!row) fail(404, 'Recorrência não encontrada.');
  if (row.user_id !== req.user.id && req.membership.role !== 'owner') {
    fail(403, 'Você não pode editar esta recorrência.');
  }
  const description = String(req.body?.description ?? row.description).trim();
  const amount = req.body?.amount !== undefined ? round2(Number(req.body.amount)) : row.amount;
  if (description.length < 2 || !Number.isFinite(amount) || amount <= 0) fail(400, 'Dados inválidos.');
  const startDate = req.body?.startDate ?? row.start_date;
  if (!isValidDate(startDate)) fail(400, 'Data inicial inválida.');
  const type = req.body?.type === 'income' ? 'income' : (req.body?.type === 'expense' ? 'expense' : row.type);
  const account = assertAccount(req.householdId, req.body?.accountId ?? row.account_id, req.user.id);
  assertCategory(req.householdId, req.body?.categoryId !== undefined ? req.body.categoryId : row.category_id, type);
  const payerId = req.body?.userId ? req.body.userId : row.user_id;
  assertMember(req.householdId, payerId);
  let visibility = req.body?.visibility !== undefined
    ? (req.body.visibility === 'shared' ? 'shared' : 'personal')
    : (row.visibility === 'shared' ? 'shared' : 'personal');
  let participantIds;
  let shareValues = null;
  if (req.body?.shareValues !== undefined) {
    // Novo contrato do modal: escopo do espaço + divisão explícita.
    if (visibility === 'shared') {
      shareValues = normalizeShareValues(req.householdId, amount, payerId, req.body.shareValues);
      participantIds = [...new Set([
        payerId,
        ...getMembers(req.householdId).map((member) => member.id),
        ...(Array.isArray(req.body.participantIds) ? req.body.participantIds : [])
      ])];
    } else {
      participantIds = [payerId];
    }
  } else {
    // Edição sem divisão explícita: mantém o comportamento antigo.
    if (req.body?.participantIds !== undefined && Array.isArray(req.body.participantIds)) {
      participantIds = [...new Set([payerId, ...req.body.participantIds])];
    } else {
      try { participantIds = JSON.parse(row.participants || '[]'); } catch { participantIds = []; }
      if (!participantIds.length) participantIds = [payerId];
    }
    if (visibility === 'shared') {
      shareValues = parseRowShareValues(row);
      // Valor mudou sem reenviar a divisão: volta para divisão igual.
      if (shareValues && req.body?.amount !== undefined
        && round2(Number(req.body.amount)) !== round2(row.amount)) {
        shareValues = null;
      }
    }
  }
  for (const id of participantIds) assertMember(req.householdId, id);
  if (visibility !== 'shared' || participantIds.length < 2) {
    visibility = 'personal';
    participantIds = [payerId];
    shareValues = null;
  }
  const nextDate = req.body?.nextDate && isValidDate(req.body.nextDate)
    ? req.body.nextDate
    : (startDate !== row.start_date ? startDate : row.next_date);
  run(
    `UPDATE recurrences SET user_id = ?, description = ?, amount = ?, type = ?, frequency = ?, interval = ?,
       day_of_month = ?, start_date = ?, end_date = ?, next_date = ?, active = ?, visibility = ?,
       participants = ?, share_values = ?, notes = ?, account_id = ?, category_id = ?, updated_at = ?
     WHERE id = ?`,
    [
      payerId, description, amount, type,
      ['weekly', 'monthly', 'yearly'].includes(req.body?.frequency) ? req.body.frequency : row.frequency,
      Math.max(1, Math.min(60, Number(req.body?.interval) || row.interval)),
      req.body?.dayOfMonth !== undefined ? (Number(req.body.dayOfMonth) || null) : row.day_of_month,
      startDate, req.body?.endDate !== undefined ? (req.body.endDate || null) : row.end_date,
      nextDate, req.body?.active !== undefined ? (req.body.active ? 1 : 0) : row.active,
      visibility, JSON.stringify(participantIds),
      shareValues ? JSON.stringify(shareValues) : null,
      req.body?.notes !== undefined ? req.body.notes : row.notes,
      account.id, req.body?.categoryId !== undefined ? req.body.categoryId : row.category_id,
      new Date().toISOString(), row.id
    ]
  );
  res.json({ recurrence: serializeRecurrence(get(`${recurrenceSelect()} WHERE r.id = ?`, [row.id])) });
}));

router.delete('/:id', asyncRoute(async (req, res) => {
  const row = get(
    'SELECT * FROM recurrences WHERE id = ? AND household_id = ?',
    [req.params.id, req.householdId]
  );
  if (!row) fail(404, 'Recorrência não encontrada.');
  if (row.user_id !== req.user.id && req.membership.role !== 'owner') {
    fail(403, 'Você não pode excluir esta recorrência.');
  }
  const generated = get('SELECT COUNT(*) AS total FROM transactions WHERE recurrence_id = ?', [row.id]).total;
  if (generated > 0 || req.query.hard !== '1') {
    run('UPDATE recurrences SET active = 0, updated_at = ? WHERE id = ?', [new Date().toISOString(), row.id]);
    return res.json({ archived: true, message: 'Recorrência encerrada. O histórico foi mantido.' });
  }
  run('DELETE FROM recurrences WHERE id = ?', [row.id]);
  res.json({ deleted: true });
}));

/**
 * Materializa as recorrências vencidas até hoje. Idempotente.
 */
router.post('/process', asyncRoute(async (req, res) => {
  const today = todayISO();
  const rows = all(
    `SELECT r.*, a.type AS accountType, a.closing_day AS closingDay, a.due_day AS dueDay
     FROM recurrences r
     LEFT JOIN accounts a ON a.id = r.account_id
     WHERE r.household_id = ? AND r.active = 1 AND r.next_date <= ?`,
    [req.householdId, today]
  );
  let created = 0;
  const errors = [];

  for (const rec of rows) {
    if (!rec.account_id || !isMember(req.householdId, rec.user_id)) {
      run('UPDATE recurrences SET active = 0 WHERE id = ?', [rec.id]);
      continue;
    }
    let participants = [];
    try { participants = JSON.parse(rec.participants || '[]'); } catch { participants = []; }
    participants = participants.filter((id) => isMember(req.householdId, id));
    if (!participants.includes(rec.user_id)) participants.unshift(rec.user_id);

    // Divisão explícita gravada na recorrência (novo modelo). Se estiver
    // corrompida ou incompatível com o valor atual, cai para a divisão igual
    // entre os participantes gravados (comportamento antigo).
    let shareValues = null;
    try { shareValues = rec.share_values ? JSON.parse(rec.share_values) : null; } catch { shareValues = null; }
    if (Array.isArray(shareValues)) {
      const valid = shareValues
        .filter((share) => share && share.userId && isMember(req.householdId, share.userId)
          && Number.isFinite(Number(share.amount)) && Number(share.amount) >= 0)
        .map((share) => ({ userId: share.userId, amount: round2(Number(share.amount)) }));
      const total = round2(valid.reduce((sum, share) => sum + share.amount, 0));
      shareValues = valid.length > 0
        && Math.abs(total - round2(rec.amount)) <= 0.011
        && valid.some((share) => share.userId === rec.user_id)
        ? valid
        : null;
    } else {
      shareValues = null;
    }

    // Sem divisão explícita, o escopo "espaço inteiro" só é mantido com 2+
    // participantes (regra antiga). Com divisão explícita, até "sem divisão"
    // mantém o lançamento visível para todo o espaço.
    let visibility = 'personal';
    if (rec.visibility === 'shared' && (shareValues || participants.length > 1)) {
      visibility = 'shared';
    }
    // No espaço inteiro, todo membro do espaço vê o lançamento gerado (quem
    // não divide fica com parte 0). Sem divisão explícita, valem os participantes.
    const viewers = shareValues && visibility === 'shared'
      ? getMembers(req.householdId).map((member) => member.id)
      : participants;

    let cursor = rec.next_date;
    let guard = 0;
    while (cursor <= today && guard < 120) {
      guard += 1;
      try {
        dbTransaction(() => {
          const account = get('SELECT * FROM accounts WHERE id = ?', [rec.account_id]);
          const invoiceMonth = account?.type === 'credit_card'
            ? invoiceMonthFor(cursor, account.closing_day) : null;
          const dueDate = account?.type === 'credit_card'
            ? dueDateForInvoice(invoiceMonth, account.due_day, account.closing_day)
            : cursor;
          const id = uid('tx_');
          run(
            `INSERT INTO transactions
              (id, household_id, user_id, account_id, category_id, type, description, amount, date,
               due_date, paid_at, status, is_fixed, recurrence_id, installment_group_id,
               installment_number, installment_total, invoice_month, visibility, notes,
               transfer_account_id, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 1, ?, NULL, NULL, NULL, ?, ?, NULL, NULL, ?, ?)`,
            [
              id, req.householdId, rec.user_id, rec.account_id, rec.category_id, rec.type,
              rec.description, rec.amount, cursor, dueDate,
              rec.type === 'income' ? 'paid' : 'pending', rec.id,
              invoiceMonth, visibility, new Date().toISOString(), new Date().toISOString()
            ]
          );
          if (rec.type === 'income' && cursor <= today) {
            run('UPDATE transactions SET paid_at = ? WHERE id = ?', [cursor, id]);
          }
          createShares(id, rec.amount, visibility, rec.user_id, viewers, shareValues || undefined);
        });
        created += 1;
      } catch (error) {
        if (!String(error.message).includes('UNIQUE')) {
          errors.push({ recurrence: rec.description, date: cursor, message: error.message });
        }
      }
      const next = nextRecurrenceDate(cursor, rec.frequency, rec.interval, rec.day_of_month);
      cursor = next;
      if (rec.end_date && next > rec.end_date) {
        run('UPDATE recurrences SET next_date = ?, active = 0, updated_at = ? WHERE id = ?',
          [next, new Date().toISOString(), rec.id]);
        break;
      }
      run('UPDATE recurrences SET next_date = ?, updated_at = ? WHERE id = ?',
        [next, new Date().toISOString(), rec.id]);
    }
  }

  res.json({ created, errors, processed: rows.length });
}));

router.get('/summary', (req, res) => {
  const month = req.query.month && /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : todayISO().slice(0, 7);
  const fixed = all(
    `SELECT t.id, t.description, t.amount, t.date, t.status, c.name AS categoryName, c.color AS categoryColor,
            a.name AS accountName
     FROM transactions t
     LEFT JOIN categories c ON c.id = t.category_id
     LEFT JOIN accounts a ON a.id = t.account_id
     WHERE t.household_id = ? AND t.is_fixed = 1 AND t.type != 'transfer'
       AND t.date BETWEEN ? AND ?
       AND EXISTS (SELECT 1 FROM transaction_shares s WHERE s.transaction_id = t.id AND s.user_id = ?)
     ORDER BY t.date DESC`,
    [req.householdId, monthStart(month), monthEnd(month), req.user.id]
  );
  const templates = all(
    'SELECT * FROM recurrences WHERE household_id = ? AND active = 1 ORDER BY next_date',
    [req.householdId]
  );
  res.json({
    month,
    fixed: fixed.map((f) => ({ ...f, amount: round2(f.amount) })),
    totalFixed: round2(fixed.filter((f) => f.status !== 'canceled').reduce((sum, f) => sum + f.amount, 0)),
    activeTemplates: templates.length
  });
});

module.exports = router;
