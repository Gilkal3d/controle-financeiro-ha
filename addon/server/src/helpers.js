'use strict';

const crypto = require('node:crypto');
const { all, get, run } = require('./db');
const { uid, round2, splitEqual, currentMonth, isValidMonth, monthStart, monthEnd } = require('./utils');

class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

function fail(status, message, details) {
  throw new HttpError(status, message, details);
}

function asyncRoute(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function generateInviteCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(8);
    for (const byte of bytes) code += alphabet[byte % alphabet.length];
    const exists = get('SELECT 1 AS x FROM households WHERE invite_code = ?', [code]);
    if (!exists) return code;
  }
  return crypto.randomBytes(6).toString('hex').toUpperCase();
}

function getMembers(householdId) {
  return all(
    `SELECT u.id, u.name, u.email, u.avatar_color AS avatarColor, m.role, m.created_at AS joinedAt
     FROM memberships m
     JOIN users u ON u.id = m.user_id
     WHERE m.household_id = ?
     ORDER BY CASE m.role WHEN 'owner' THEN 0 ELSE 1 END, u.name COLLATE NOCASE`,
    [householdId]
  );
}

function isMember(householdId, userId) {
  return Boolean(get(
    'SELECT 1 AS x FROM memberships WHERE household_id = ? AND user_id = ?',
    [householdId, userId]
  ));
}

function assertMember(householdId, userId) {
  if (!isMember(householdId, userId)) fail(400, 'Usuário não pertence a este espaço financeiro.');
}

function getAccount(householdId, accountId) {
  return get(
    'SELECT * FROM accounts WHERE id = ? AND household_id = ? AND archived = 0',
    [accountId, householdId]
  );
}

function assertAccount(householdId, accountId, userId, { allowSharedOnly = false } = {}) {
  const account = getAccount(householdId, accountId);
  if (!account) fail(400, 'Conta inválida.');
  const visible = account.owner_user_id == null || account.owner_user_id === userId;
  if (!visible && !allowSharedOnly) fail(403, 'Esta conta não está disponível para você.');
  return account;
}

/**
 * Conta de destino de transferência: pode ser de qualquer membro do espaço.
 * A origem continua restrita às contas do usuário (ou compartilhadas).
 */
function assertDestinationAccount(householdId, accountId) {
  const account = getAccount(householdId, accountId);
  if (!account) fail(400, 'Conta de destino inválida.');
  return account;
}

/** Conta que pertence a um membro específico (ou é compartilhada pelo espaço). */
function assertAccountFor(householdId, accountId, userId) {
  const account = getAccount(householdId, accountId);
  if (!account) fail(400, 'Conta inválida.');
  if (account.owner_user_id != null && account.owner_user_id !== userId) {
    fail(400, 'Esta conta não pertence a essa pessoa.');
  }
  return account;
}

function getCategory(householdId, categoryId) {
  if (!categoryId) return null;
  return get('SELECT * FROM categories WHERE id = ? AND household_id = ?', [categoryId, householdId]);
}

function assertCategory(householdId, categoryId, kind) {
  if (!categoryId) return null;
  const category = getCategory(householdId, categoryId);
  if (!category) fail(400, 'Categoria inválida.');
  if (kind && category.kind !== kind) fail(400, 'A categoria não corresponde ao tipo do lançamento.');
  return category;
}

function parseParticipantIds(input) {
  if (!Array.isArray(input)) return [];
  return [...new Set(input.filter((id) => typeof id === 'string' && id.length > 0))];
}

/**
 * Cria as divisões de um lançamento. Retorna a lista normalizada.
 * - personal: 100% para quem pagou
 * - shared: divisão igual ou valores personalizados
 *
 * Em 'shared' todo participante recebe uma linha: quem não divide fica com
 * valor 0 — assim vê o lançamento no espaço, mas não deve nada.
 */
function createShares(transactionId, amount, visibility, payerId, participantIds, customShares) {
  let shares;
  if (visibility !== 'shared') {
    shares = [{ userId: payerId, amount: round2(amount) }];
  } else {
    const ids = parseParticipantIds(participantIds);
    if (!ids.includes(payerId)) ids.unshift(payerId);
    if (ids.length < 2) {
      shares = [{ userId: payerId, amount: round2(amount) }];
    } else if (Array.isArray(customShares) && customShares.length) {
      const normalized = customShares
        .map((s) => ({ userId: s.userId, amount: round2(Number(s.amount)) }))
        .filter((s) => s.userId && Number.isFinite(s.amount) && s.amount >= 0);
      const total = round2(normalized.reduce((sum, s) => sum + s.amount, 0));
      if (Math.abs(total - round2(amount)) > 0.011) {
        fail(400, 'A soma das divisões precisa ser igual ao valor do lançamento.');
      }
      const idsSet = new Set(ids);
      for (const s of normalized) {
        if (!idsSet.has(s.userId)) fail(400, 'Divisão com participante inválido.');
      }
      if (!normalized.some((s) => s.userId === payerId)) {
        fail(400, 'Quem pagou precisa participar da divisão.');
      }
      // Ajusta possíveis diferenças de arredondamento no primeiro participante.
      const diff = round2(round2(amount) - total);
      if (diff !== 0) normalized[0].amount = round2(normalized[0].amount + diff);
      shares = normalized;
    } else {
      shares = splitEqual(amount, ids);
    }

    // Participante sem valor definido divide zero, mas continua vendo o
    // lançamento (a lista é filtrada por transaction_shares).
    const defined = new Set(shares.map((s) => s.userId));
    for (const id of ids) {
      if (!defined.has(id)) shares.push({ userId: id, amount: 0 });
    }
  }

  for (const share of shares) {
    run(
      'INSERT INTO transaction_shares (id, transaction_id, user_id, amount, settled, settled_at) VALUES (?, ?, ?, ?, 0, NULL)',
      [uid('shr_'), transactionId, share.userId, round2(share.amount)]
    );
  }
  return shares;
}

/**
 * Dá visibilidade de um lançamento para outros membros sem dividi-lo.
 *
 * Usado em transferências entre pessoas: o valor só se move entre as contas,
 * mas quem recebe precisa ver o lançamento na própria lista. A parte de cada
 * um fica 0 — transferências não entram em divisões nem em relatórios.
 */
function createViewers(transactionId, userIds) {
  const ids = [...new Set(userIds.filter((id) => typeof id === 'string' && id.length > 0))];
  for (const userId of ids) {
    run(
      `INSERT OR IGNORE INTO transaction_shares (id, transaction_id, user_id, amount, settled, settled_at)
       VALUES (?, ?, ?, 0, 0, NULL)`,
      [uid('shr_'), transactionId, userId]
    );
  }
  return ids;
}

function txSelect() {
  return `
    SELECT t.*,
           u.name AS payerName, u.avatar_color AS payerColor,
           a.name AS accountName, a.type AS accountType, a.color AS accountColor,
           ta.name AS transferAccountName,
           c.name AS categoryName, c.color AS categoryColor, c.icon AS categoryIcon,
           c.kind AS categoryKind
    FROM transactions t
    JOIN users u ON u.id = t.user_id
    LEFT JOIN accounts a ON a.id = t.account_id
    LEFT JOIN accounts ta ON ta.id = t.transfer_account_id
    LEFT JOIN categories c ON c.id = t.category_id
  `;
}

function hydrateTransactions(rows) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const placeholders = ids.map(() => '?').join(',');
  const shares = all(
    `SELECT s.transaction_id AS transactionId, s.user_id AS userId, s.amount,
            u.name, u.avatar_color AS avatarColor
     FROM transaction_shares s
     JOIN users u ON u.id = s.user_id
     WHERE s.transaction_id IN (${placeholders})
     ORDER BY s.amount DESC, u.name`,
    ids
  );
  const shareMap = new Map();
  for (const share of shares) {
    if (!shareMap.has(share.transactionId)) shareMap.set(share.transactionId, []);
    shareMap.get(share.transactionId).push({
      userId: share.userId,
      name: share.name,
      avatarColor: share.avatarColor,
      amount: round2(share.amount)
    });
  }
  return rows.map((row) => ({
    id: row.id,
    householdId: row.household_id,
    userId: row.user_id,
    type: row.type,
    description: row.description,
    amount: round2(row.amount),
    date: row.date,
    dueDate: row.due_date,
    paidAt: row.paid_at,
    status: row.status,
    isFixed: Boolean(row.is_fixed),
    recurrenceId: row.recurrence_id,
    installmentGroupId: row.installment_group_id,
    installmentNumber: row.installment_number,
    installmentTotal: row.installment_total,
    invoiceMonth: row.invoice_month,
    visibility: row.visibility,
    notes: row.notes,
    transferAccountId: row.transfer_account_id,
    transferAccountName: row.transferAccountName,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    payer: {
      id: row.user_id,
      name: row.payerName,
      avatarColor: row.payerColor
    },
    account: row.account_id
      ? { id: row.account_id, name: row.accountName, type: row.accountType, color: row.accountColor }
      : null,
    category: row.category_id
      ? {
          id: row.category_id,
          name: row.categoryName,
          color: row.categoryColor,
          icon: row.categoryIcon,
          kind: row.categoryKind
        }
      : null,
    shares: shareMap.get(row.id) || []
  }));
}

/**
 * Saldos das contas visíveis para o usuário.
 */
function getAccountsWithBalances(householdId, userId, month = currentMonth()) {
  const accounts = all(
    `SELECT a.*,
       CASE WHEN a.type = 'credit_card' THEN
         -COALESCE((
           SELECT SUM(t.amount) FROM transactions t
           WHERE t.account_id = a.id AND t.type = 'expense' AND t.status = 'pending'
             AND COALESCE(t.invoice_month, substr(t.date, 1, 7)) <= ?
         ), 0)
       ELSE
         a.initial_balance
         + COALESCE((SELECT SUM(t.amount) FROM transactions t
             WHERE t.account_id = a.id AND t.type = 'income' AND t.status = 'paid'), 0)
         - COALESCE((SELECT SUM(t.amount) FROM transactions t
             WHERE t.account_id = a.id AND t.type = 'expense' AND t.status = 'paid'), 0)
         + COALESCE((SELECT SUM(t.amount) FROM transactions t
             WHERE t.transfer_account_id = a.id AND t.type = 'transfer' AND t.status = 'paid'), 0)
         - COALESCE((SELECT SUM(t.amount) FROM transactions t
             WHERE t.account_id = a.id AND t.type = 'transfer' AND t.status = 'paid'), 0)
       END AS balance
     FROM accounts a
     WHERE a.household_id = ? AND a.archived = 0
       AND (a.owner_user_id IS NULL OR a.owner_user_id = ?)
     ORDER BY a.type = 'credit_card', a.sort_order, a.name COLLATE NOCASE`,
    [month, householdId, userId]
  );

  return accounts.map((account) => {
    const base = {
      id: account.id,
      householdId: account.household_id,
      ownerUserId: account.owner_user_id,
      name: account.name,
      type: account.type,
      institution: account.institution,
      color: account.color,
      initialBalance: round2(account.initial_balance),
      creditLimit: account.credit_limit == null ? null : round2(account.credit_limit),
      closingDay: account.closing_day,
      dueDay: account.due_day,
      archived: Boolean(account.archived),
      balance: round2(account.balance),
      shared: account.owner_user_id == null
    };
    if (account.type === 'credit_card') {
      const stats = getCardStats(account, month);
      Object.assign(base, stats);
    }
    return base;
  });
}

function getCardStats(account, month) {
  const current = get(
    `SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
     FROM transactions
     WHERE account_id = ? AND type = 'expense' AND status = 'pending'
       AND COALESCE(invoice_month, substr(date, 1, 7)) = ?`,
    [account.id, month]
  );
  const allPending = get(
    `SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
     FROM transactions
     WHERE account_id = ? AND type = 'expense' AND status = 'pending'
       AND COALESCE(invoice_month, substr(date, 1, 7)) > ?`,
    [account.id, month]
  );
  const overdue = get(
    `SELECT COALESCE(SUM(amount), 0) AS total
     FROM transactions
     WHERE account_id = ? AND type = 'expense' AND status = 'pending'
       AND COALESCE(invoice_month, substr(date, 1, 7)) < ?`,
    [account.id, month]
  );
  const used = round2(current.total + allPending.total + overdue.total);
  const limit = account.credit_limit == null ? null : round2(account.credit_limit);
  return {
    currentInvoice: round2(current.total),
    currentInvoiceCount: current.count,
    overdueInvoice: round2(overdue.total),
    futureCommitted: round2(allPending.total),
    usedLimit: used,
    availableLimit: limit == null || limit <= 0 ? null : round2(Math.max(0, limit - used)),
    usedPercent: limit && limit > 0 ? Math.min(100, round2((used / limit) * 100)) : null
  };
}

/**
 * Saldo entre os membros ("quem deve para quem").
 *
 * Quando `month` é informado, o acerto é feito mês a mês: entram apenas as
 * despesas compartilhadas e os acertos daquele mês. Compra parcelada vira uma
 * transação por parcela, então assim o valor exibido é só a soma das parcelas
 * que vencem no mês — e não o valor total da compra.
 *
 * Sem `month` (ou mês inválido), o saldo é acumulado de todos os tempos.
 */
function computeSharedBalances(householdId, month) {
  const scoped = isValidMonth(month);
  const from = scoped ? monthStart(month) : null;
  const to = scoped ? monthEnd(month) : null;
  const debts = all(
    `SELECT s.user_id AS debtorId, du.name AS debtorName, du.avatar_color AS debtorColor,
            t.user_id AS creditorId, cu.name AS creditorName, cu.avatar_color AS creditorColor,
            SUM(s.amount) AS amount
     FROM transaction_shares s
     JOIN transactions t ON t.id = s.transaction_id
     JOIN users du ON du.id = s.user_id
     JOIN users cu ON cu.id = t.user_id
     WHERE t.household_id = ? AND t.type = 'expense' AND t.visibility = 'shared'
       AND t.status != 'canceled' AND s.user_id != t.user_id
       ${scoped ? 'AND t.date >= ? AND t.date <= ?' : ''}
     GROUP BY s.user_id, t.user_id`,
    scoped ? [householdId, from, to] : [householdId]
  );
  const settlements = all(
    `SELECT from_user_id AS fromId, to_user_id AS toId, SUM(amount) AS amount
     FROM settlements
     WHERE household_id = ?
       ${scoped ? 'AND date >= ? AND date <= ?' : ''}
     GROUP BY from_user_id, to_user_id`,
    scoped ? [householdId, from, to] : [householdId]
  );
  const net = new Map();
  const key = (a, b) => `${a}|${b}`;
  const meta = new Map();
  for (const d of debts) {
    net.set(key(d.debtorId, d.creditorId), (net.get(key(d.debtorId, d.creditorId)) || 0) + d.amount);
    meta.set(d.debtorId, { id: d.debtorId, name: d.debtorName, avatarColor: d.debtorColor });
    meta.set(d.creditorId, { id: d.creditorId, name: d.creditorName, avatarColor: d.creditorColor });
  }
  for (const s of settlements) {
    net.set(key(s.fromId, s.toId), (net.get(key(s.fromId, s.toId)) || 0) - s.amount);
  }
  const pairs = [];
  const seen = new Set();
  for (const [k, value] of net) {
    const [a, b] = k.split('|');
    if (seen.has(`${b}|${a}`)) continue;
    seen.add(k);
    const reverse = net.get(key(b, a)) || 0;
    const balance = round2(value - reverse);
    if (Math.abs(balance) < 0.01) continue;
    const debtor = balance > 0 ? a : b;
    const creditor = balance > 0 ? b : a;
    const debtorMeta = meta.get(debtor) || {};
    const creditorMeta = meta.get(creditor) || {};
    pairs.push({
      fromUserId: debtor,
      fromName: debtorMeta.name || 'Membro',
      fromColor: debtorMeta.avatarColor,
      toUserId: creditor,
      toName: creditorMeta.name || 'Membro',
      toColor: creditorMeta.avatarColor,
      amount: Math.abs(balance)
    });
  }
  pairs.sort((x, y) => y.amount - x.amount);
  return pairs;
}

function parseJson(value, fallback) {
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

module.exports = {
  HttpError,
  fail,
  asyncRoute,
  generateInviteCode,
  getMembers,
  isMember,
  assertMember,
  getAccount,
  assertAccount,
  assertDestinationAccount,
  assertAccountFor,
  getCategory,
  assertCategory,
  parseParticipantIds,
  createShares,
  createViewers,
  txSelect,
  hydrateTransactions,
  getAccountsWithBalances,
  getCardStats,
  computeSharedBalances,
  parseJson
};
