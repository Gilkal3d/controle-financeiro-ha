'use strict';

const { all, get } = require('./db');
const {
  monthStart, monthEnd, monthLabel, currentMonth, addMonthsToMonth, round2,
  todayISO, addMonthsToDate, daysBetween, shortMonthLabel
} = require('./utils');
const {
  getAccountsWithBalances, computeSharedBalances, getMembers,
  txSelect, hydrateTransactions
} = require('./helpers');

function baseClause(scope, householdId, userId, from, to) {
  const params = [];
  let fromSql = 'FROM transactions t';
  const where = ["t.household_id = ?", "t.status != 'canceled'", 't.date BETWEEN ? AND ?'];
  if (scope !== 'space') {
    fromSql += ' JOIN transaction_shares s ON s.transaction_id = t.id AND s.user_id = ?';
    params.push(userId);
  }
  params.push(householdId, from, to);
  if (scope === 'space') {
    where.push("t.visibility = 'shared'");
    where.push('EXISTS (SELECT 1 FROM transaction_shares xs WHERE xs.transaction_id = t.id AND xs.user_id = ?)');
    params.push(userId);
  }
  return {
    from: fromSql,
    where: where.join(' AND '),
    params,
    amount: scope === 'space' ? 't.amount' : 's.amount'
  };
}

function totalsFor(scope, householdId, userId, from, to) {
  const base = baseClause(scope, householdId, userId, from, to);
  const row = get(
    `SELECT
       COALESCE(SUM(CASE WHEN t.type = 'income' THEN ${base.amount} END), 0) AS income,
       COALESCE(SUM(CASE WHEN t.type = 'expense' THEN ${base.amount} END), 0) AS expenses,
       COALESCE(SUM(CASE WHEN t.type = 'expense' AND t.is_fixed = 1 THEN ${base.amount} END), 0) AS fixed,
       COALESCE(SUM(CASE WHEN t.type = 'expense' AND t.is_fixed = 0 THEN ${base.amount} END), 0) AS variable,
       COALESCE(SUM(CASE WHEN t.type = 'expense' AND t.status = 'paid' THEN ${base.amount} END), 0) AS paid,
       COALESCE(SUM(CASE WHEN t.type = 'expense' AND t.status = 'pending' THEN ${base.amount} END), 0) AS pending,
       COALESCE(SUM(CASE WHEN t.type = 'income' AND t.status = 'pending' THEN ${base.amount} END), 0) AS pendingIncome,
       COUNT(DISTINCT t.id) AS count
     ${base.from}
     WHERE ${base.where}`,
    base.params
  );
  const income = round2(row.income);
  const expenses = round2(row.expenses);
  return {
    income,
    expenses,
    net: round2(income - expenses),
    savingsRate: income > 0 ? round2(((income - expenses) / income) * 100) : 0,
    fixed: round2(row.fixed),
    variable: round2(row.variable),
    paid: round2(row.paid),
    pending: round2(row.pending),
    pendingIncome: round2(row.pendingIncome),
    count: row.count
  };
}

function budgetSpent(row, householdId, viewerId) {
  if (row.user_id) {
    return round2(get(
      `SELECT COALESCE(SUM(s.amount), 0) AS total
       FROM transaction_shares s
       JOIN transactions t ON t.id = s.transaction_id
       WHERE s.user_id = ? AND t.household_id = ? AND t.category_id = ?
         AND t.type = 'expense' AND t.status != 'canceled'
         AND t.date BETWEEN ? AND ?`,
      [row.user_id, householdId, row.category_id, monthStart(row.month), monthEnd(row.month)]
    ).total);
  }
  return round2(get(
    `SELECT COALESCE(SUM(t.amount), 0) AS total
     FROM transactions t
     WHERE t.household_id = ? AND t.category_id = ? AND t.type = 'expense'
       AND t.status != 'canceled' AND t.visibility = 'shared'
       AND t.date BETWEEN ? AND ?
       AND EXISTS (SELECT 1 FROM transaction_shares s WHERE s.transaction_id = t.id AND s.user_id = ?)`,
    [householdId, row.category_id, monthStart(row.month), monthEnd(row.month), viewerId]
  ).total);
}

function buildReport({ householdId, userId, month = currentMonth(), scope = 'me' }) {
  const safeScope = scope === 'space' ? 'space' : 'me';
  const from = monthStart(month);
  const to = monthEnd(month);
  const previousMonth = addMonthsToMonth(month, -1);
  const summary = totalsFor(safeScope, householdId, userId, from, to);
  const previous = totalsFor(safeScope, householdId, userId, monthStart(previousMonth), monthEnd(previousMonth));
  const base = baseClause(safeScope, householdId, userId, from, to);

  const byCategory = all(
    `SELECT c.id, COALESCE(c.name, 'Sem categoria') AS name, COALESCE(c.color, '#94A3B8') AS color,
            COALESCE(c.icon, 'circle-ellipsis') AS icon, SUM(${base.amount}) AS total, COUNT(DISTINCT t.id) AS count
     ${base.from}
     LEFT JOIN categories c ON c.id = t.category_id
     WHERE ${base.where} AND t.type = 'expense'
     GROUP BY c.id
     ORDER BY total DESC`,
    base.params
  ).map((c) => ({ ...c, total: round2(c.total) }));

  const byAccount = all(
    `SELECT a.id, COALESCE(a.name, 'Sem conta') AS name, COALESCE(a.color, '#94A3B8') AS color,
            a.type AS accountType, SUM(${base.amount}) AS total, COUNT(DISTINCT t.id) AS count
     ${base.from}
     LEFT JOIN accounts a ON a.id = t.account_id
     WHERE ${base.where} AND t.type = 'expense'
     GROUP BY a.id
     ORDER BY total DESC`,
    base.params
  ).map((a) => ({ ...a, total: round2(a.total) }));

  const dailyRows = all(
    `SELECT t.date AS date, t.type AS type, SUM(${base.amount}) AS total
     ${base.from}
     WHERE ${base.where} AND t.type IN ('expense','income')
     GROUP BY t.date, t.type
     ORDER BY t.date`,
    base.params
  );
  const dailyMap = new Map();
  for (const row of dailyRows) {
    if (!dailyMap.has(row.date)) dailyMap.set(row.date, { date: row.date, expense: 0, income: 0 });
    dailyMap.get(row.date)[row.type] = round2(row.total);
  }
  const daily = [...dailyMap.values()].sort((a, b) => a.date.localeCompare(b.date));

  const startMonth = addMonthsToMonth(month, -11);
  const trendBase = baseClause(safeScope, householdId, userId, monthStart(startMonth), to);
  const trendRows = all(
    `SELECT substr(t.date, 1, 7) AS month, t.type AS type, SUM(${trendBase.amount}) AS total
     ${trendBase.from}
     WHERE ${trendBase.where} AND t.type IN ('expense','income')
     GROUP BY substr(t.date, 1, 7), t.type`,
    trendBase.params
  );
  const trendMap = new Map();
  for (const row of trendRows) {
    if (!trendMap.has(row.month)) trendMap.set(row.month, { month: row.month, income: 0, expense: 0 });
    trendMap.get(row.month)[row.type] = round2(row.total);
  }
  const trend = [];
  for (let i = 11; i >= 0; i--) {
    const m = addMonthsToMonth(month, -i);
    const entry = trendMap.get(m) || { income: 0, expense: 0 };
    trend.push({
      month: m,
      label: shortMonthLabel(m),
      income: round2(entry.income),
      expense: round2(entry.expense),
      net: round2(entry.income - entry.expense)
    });
  }

  const byMember = all(
    `SELECT u.id, u.name, u.avatar_color AS avatarColor, SUM(s.amount) AS total
     FROM transaction_shares s
     JOIN transactions t ON t.id = s.transaction_id
     JOIN users u ON u.id = s.user_id
     WHERE t.household_id = ? AND t.type = 'expense' AND t.status != 'canceled'
       AND t.visibility = 'shared' AND t.date BETWEEN ? AND ?
       AND EXISTS (SELECT 1 FROM transaction_shares ms WHERE ms.transaction_id = t.id AND ms.user_id = ?)
     GROUP BY u.id
     ORDER BY total DESC`,
    [householdId, from, to, userId]
  ).map((m) => ({ ...m, total: round2(m.total) }));

  const topExpenses = all(
    `SELECT t.id, t.description, t.date, ${base.amount} AS amount, t.amount AS fullAmount,
            COALESCE(c.name, 'Sem categoria') AS categoryName, COALESCE(c.color, '#94A3B8') AS categoryColor
     ${base.from}
     LEFT JOIN categories c ON c.id = t.category_id
     WHERE ${base.where} AND t.type = 'expense'
     ORDER BY amount DESC
     LIMIT 6`,
    base.params
  ).map((t) => ({ ...t, amount: round2(t.amount), fullAmount: round2(t.fullAmount) }));

  const recentRows = all(
    `${txSelect()}
     WHERE t.household_id = ? AND t.date BETWEEN ? AND ?
       AND EXISTS (SELECT 1 FROM transaction_shares s WHERE s.transaction_id = t.id AND s.user_id = ?)
     ORDER BY t.date DESC, t.created_at DESC
     LIMIT 7`,
    [householdId, from, to, userId]
  );
  const recent = hydrateTransactions(recentRows);

  const upcomingFrom = todayISO();
  const upcomingTo = addMonthsToDate(upcomingFrom, 2);
  const upcomingBase = baseClause(safeScope, householdId, userId, upcomingFrom, upcomingTo);
  const upcoming = all(
    `SELECT t.id, t.description, t.date, COALESCE(t.due_date, t.date) AS dueDate,
            ${upcomingBase.amount} AS amount, t.status, t.invoice_month AS invoiceMonth,
            COALESCE(a.name, 'Sem conta') AS accountName, COALESCE(a.color, '#94A3B8') AS accountColor,
            a.type AS accountType
     ${upcomingBase.from}
     LEFT JOIN accounts a ON a.id = t.account_id
     WHERE ${upcomingBase.where} AND t.type = 'expense' AND t.status = 'pending'
     ORDER BY dueDate ASC
     LIMIT 10`,
    upcomingBase.params
  ).map((t) => ({
    ...t,
    amount: round2(t.amount),
    daysUntil: daysBetween(upcomingFrom, t.dueDate)
  }));

  const budgetRows = all(
    `SELECT b.*, c.name AS categoryName, c.color AS categoryColor, c.icon AS categoryIcon
     FROM budgets b JOIN categories c ON c.id = b.category_id
     WHERE b.household_id = ? AND b.month = ? AND (b.user_id IS NULL OR b.user_id = ?)
     ORDER BY c.sort_order, c.name`,
    [householdId, month, userId]
  );
  const budgets = budgetRows.map((row) => {
    const spent = budgetSpent(row, householdId, userId);
    return {
      id: row.id,
      categoryId: row.category_id,
      categoryName: row.categoryName,
      categoryColor: row.categoryColor,
      categoryIcon: row.categoryIcon,
      amount: round2(row.amount),
      scope: row.user_id ? 'personal' : 'household',
      spent,
      remaining: round2(row.amount - spent),
      percent: row.amount > 0 ? Math.min(999, round2((spent / row.amount) * 100)) : 0
    };
  });

  const accounts = getAccountsWithBalances(householdId, userId, month);
  const cashAccounts = accounts.filter((a) => a.type !== 'credit_card');
  const cards = accounts.filter((a) => a.type === 'credit_card');
  const netWorth = round2(accounts.reduce((sum, a) => sum + a.balance, 0));
  const cashBalance = round2(cashAccounts.reduce((sum, a) => sum + a.balance, 0));
  const openInvoices = round2(cards.reduce((sum, a) => sum + (a.currentInvoice || 0), 0));
  const overdueInvoices = round2(cards.reduce((sum, a) => sum + (a.overdueInvoice || 0), 0));
  const futureCommitted = round2(cards.reduce((sum, a) => sum + (a.futureCommitted || 0), 0));
  const cardDebt = round2(cards.reduce((sum, a) => sum + Math.max(0, -a.balance), 0));

  const balances = computeSharedBalances(householdId, month);
  const mine = balances.filter((b) => b.fromUserId === userId || b.toUserId === userId);
  const iOwe = round2(mine.filter((b) => b.fromUserId === userId).reduce((sum, b) => sum + b.amount, 0));
  const owedToMe = round2(mine.filter((b) => b.toUserId === userId).reduce((sum, b) => sum + b.amount, 0));

  const members = getMembers(householdId);
  const recurrences = get(
    'SELECT COUNT(*) AS active FROM recurrences WHERE household_id = ? AND active = 1',
    [householdId]
  ).active;
  const nextRecurrences = all(
    `SELECT r.id, r.description, r.amount, r.type, r.next_date AS nextDate, r.frequency,
            c.name AS categoryName, c.color AS categoryColor
     FROM recurrences r LEFT JOIN categories c ON c.id = r.category_id
     WHERE r.household_id = ? AND r.active = 1
     ORDER BY r.next_date ASC LIMIT 5`,
    [householdId]
  ).map((r) => ({ ...r, amount: round2(r.amount) }));

  const installmentSummary = get(
    `SELECT COUNT(DISTINCT t.installment_group_id) AS groups,
            COALESCE(SUM(t.amount), 0) AS remaining
     FROM transactions t
     WHERE t.household_id = ? AND t.type = 'expense' AND t.status = 'pending'
       AND t.installment_group_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM transaction_shares s WHERE s.transaction_id = t.id AND s.user_id = ?)`,
    [householdId, userId]
  );

  const household = get('SELECT id, name FROM households WHERE id = ?', [householdId]);

  return {
    month,
    monthLabel: monthLabel(month),
    scope: safeScope,
    household: { ...household, memberCount: members.length },
    members,
    summary: {
      ...summary,
      previous,
      incomeChange: previous.income > 0 ? round2(((summary.income - previous.income) / previous.income) * 100) : null,
      expenseChange: previous.expenses > 0 ? round2(((summary.expenses - previous.expenses) / previous.expenses) * 100) : null
    },
    byCategory,
    byAccount,
    byMember,
    daily,
    trend,
    topExpenses,
    recent,
    upcoming,
    budgets: {
      items: budgets,
      totals: {
        planned: round2(budgets.reduce((sum, b) => sum + b.amount, 0)),
        spent: round2(budgets.reduce((sum, b) => sum + b.spent, 0)),
        remaining: round2(budgets.reduce((sum, b) => sum + b.remaining, 0))
      }
    },
    accounts: {
      items: accounts,
      cash: cashAccounts,
      cards,
      totals: {
        netWorth,
        cash: cashBalance,
        cardDebt,
        openInvoices,
        overdueInvoices,
        futureCommitted,
        usedLimit: round2(cards.reduce((sum, a) => sum + (a.usedLimit || 0), 0)),
        limit: round2(cards.reduce((sum, a) => sum + (a.creditLimit || 0), 0))
      }
    },
    shared: {
      balances,
      mine,
      summary: { iOwe, owedToMe, net: round2(owedToMe - iOwe) }
    },
    recurrences: { active: recurrences, next: nextRecurrences },
    installments: { groups: installmentSummary.groups, remaining: round2(installmentSummary.remaining) }
  };
}

module.exports = { buildReport, totalsFor };
