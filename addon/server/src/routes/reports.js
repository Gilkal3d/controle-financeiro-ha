'use strict';

const express = require('express');
const { all, get } = require('../db');
const {
  isValidMonth, currentMonth, monthStart, monthEnd, isValidDate, toCSV, round2
} = require('../utils');
const { asyncRoute, fail } = require('../helpers');
const { buildReport } = require('../reportService');

const router = express.Router();
const { requireAuth, requireHousehold } = require('../auth');

router.use(requireAuth, requireHousehold);

router.get('/summary', (req, res) => {
  const month = isValidMonth(req.query.month) ? req.query.month : currentMonth();
  const scope = req.query.scope === 'space' ? 'space' : 'me';
  res.json(buildReport({
    householdId: req.householdId,
    userId: req.user.id,
    month,
    scope
  }));
});

router.get('/dashboard', (req, res) => {
  const month = isValidMonth(req.query.month) ? req.query.month : currentMonth();
  const scope = req.query.scope === 'space' ? 'space' : 'me';
  const report = buildReport({ householdId: req.householdId, userId: req.user.id, month, scope });
  report.user = req.user;
  report.role = req.membership.role;
  report.inviteCode = req.household.inviteCode;
  res.json(report);
});

router.get('/export.csv', asyncRoute(async (req, res) => {
  const month = isValidMonth(req.query.month) ? req.query.month : null;
  const from = month ? monthStart(month) : (isValidDate(req.query.from) ? req.query.from : '1900-01-01');
  const to = month ? monthEnd(month) : (isValidDate(req.query.to) ? req.query.to : '2999-12-31');
  const where = [
    't.household_id = ?',
    't.date BETWEEN ? AND ?',
    'EXISTS (SELECT 1 FROM transaction_shares s WHERE s.transaction_id = t.id AND s.user_id = ?)'
  ];
  const params = [req.householdId, from, to, req.user.id];
  if (['expense', 'income', 'transfer', 'adjustment'].includes(req.query.type)) {
    where.push('t.type = ?');
    params.push(req.query.type);
  }
  const rows = all(
    `SELECT t.*, u.name AS payerName, a.name AS accountName, c.name AS categoryName,
            ta.name AS transferAccountName,
            (SELECT COALESCE(SUM(s.amount), 0) FROM transaction_shares s
              WHERE s.transaction_id = t.id AND s.user_id = ?) AS myShare,
            (SELECT GROUP_CONCAT(u2.name, ', ') FROM transaction_shares s2
              JOIN users u2 ON u2.id = s2.user_id WHERE s2.transaction_id = t.id) AS participants
     FROM transactions t
     JOIN users u ON u.id = t.user_id
     LEFT JOIN accounts a ON a.id = t.account_id
     LEFT JOIN accounts ta ON ta.id = t.transfer_account_id
     LEFT JOIN categories c ON c.id = t.category_id
     WHERE ${where.join(' AND ')}
     ORDER BY t.date DESC, t.created_at DESC`,
    [req.user.id, ...params]
  );

  const typeLabel = { expense: 'Despesa', income: 'Ganho', transfer: 'Transferência', adjustment: 'Ajuste' };
  const statusLabel = { paid: 'Pago', pending: 'Pendente', canceled: 'Cancelado' };
  const money = (v) => String(round2(v)).replace('.', ',');
  const dateBR = (d) => d ? d.split('-').reverse().join('/') : '';
  const header = [
    'Data', 'Descrição', 'Tipo', 'Categoria', 'Conta', 'Quem pagou', 'Valor total', 'Minha parte',
    'Situação', 'Fixa', 'Parcela', 'Fatura', 'Divisão', 'Observações', 'ID'
  ];
  const csvRows = rows.map((t) => [
    dateBR(t.date),
    t.description,
    typeLabel[t.type] || t.type,
    t.categoryName || '',
    t.type === 'transfer' ? `${t.accountName || ''} → ${t.transferAccountName || ''}` : (t.accountName || ''),
    t.payerName,
    money(t.amount),
    money(t.myShare),
    statusLabel[t.status] || t.status,
    t.is_fixed ? 'Sim' : 'Não',
    t.installment_total ? `${t.installment_number}/${t.installment_total}` : '',
    t.invoice_month || '',
    t.participants || '',
    t.notes || '',
    t.id
  ]);
  const csv = toCSV(header, csvRows);
  const filename = month ? `lancamentos-${month}.csv` : `lancamentos-${new Date().toISOString().slice(0, 10)}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csv);
}));

module.exports = router;
