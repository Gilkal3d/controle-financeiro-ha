'use strict';

const { run } = require('./db');
const { uid, todayISO, addMonthsToDate, invoiceMonthFor, dueDateForInvoice, splitEqual, round2 } = require('./utils');

const EXPENSE_CATEGORIES = [
  ['Alimentação', 'utensils', '#F59E0B'],
  ['Mercado', 'shopping-basket', '#D97706'],
  ['Moradia', 'home', '#3B82F6'],
  ['AP 412', 'building-2', '#6366F1'],
  ['Transporte', 'bus', '#10B981'],
  ['Gasolina', 'fuel', '#059669'],
  ['Carro', 'car', '#0D9488'],
  ['Saúde', 'heart-pulse', '#EF4444'],
  ['Educação', 'graduation-cap', '#8B5CF6'],
  ['Lazer', 'gamepad-2', '#EC4899'],
  ['Compras', 'shopping-bag', '#F97316'],
  ['Assinaturas', 'repeat', '#A855F7'],
  ['Seguros', 'shield', '#64748B'],
  ['Impostos', 'receipt', '#DC2626'],
  ['Trabalho', 'briefcase', '#0891B2'],
  ['Pessoal', 'user', '#DB2777'],
  ['Parcelamentos', 'credit-card', '#7C3AED'],
  ['Outros', 'circle-ellipsis', '#94A3B8']
];

const INCOME_CATEGORIES = [
  ['Salário', 'wallet', '#16A34A'],
  ['Freelance', 'laptop', '#0EA5E9'],
  ['Investimentos', 'trending-up', '#22C55E'],
  ['Reembolso', 'rotate-ccw', '#14B8A6'],
  ['Outros ganhos', 'plus-circle', '#84CC16']
];

const DEFAULT_ACCOUNTS = [
  { name: 'Conta Corrente', type: 'checking', color: '#2563EB', institution: 'Banco' },
  { name: 'Carteira', type: 'cash', color: '#059669', institution: null },
  { name: 'Cartão BV', type: 'credit_card', color: '#7C3AED', institution: 'BV', credit_limit: 0 },
  { name: 'Cartão Mercado Livre', type: 'credit_card', color: '#00A650', institution: 'Mercado Pago', credit_limit: 0 },
  { name: 'Cartão Hiper', type: 'credit_card', color: '#E11D48', institution: 'Hipercard', credit_limit: 0 },
  { name: 'Cartão Amazon', type: 'credit_card', color: '#F59E0B', institution: 'Amazon', credit_limit: 0 }
];

function seedDefaults(householdId, ownerUserId, options = {}) {
  const now = new Date().toISOString();
  let order = 0;
  for (const [name, icon, color] of EXPENSE_CATEGORIES) {
    run(
      `INSERT OR IGNORE INTO categories
        (id, household_id, parent_id, name, kind, color, icon, archived, sort_order, created_at)
       VALUES (?, ?, NULL, ?, 'expense', ?, ?, 0, ?, ?)`,
      [uid('cat_'), householdId, name, color, icon, order++, now]
    );
  }
  order = 0;
  for (const [name, icon, color] of INCOME_CATEGORIES) {
    run(
      `INSERT OR IGNORE INTO categories
        (id, household_id, parent_id, name, kind, color, icon, archived, sort_order, created_at)
       VALUES (?, ?, NULL, ?, 'income', ?, ?, 0, ?, ?)`,
      [uid('cat_'), householdId, name, color, icon, order++, now]
    );
  }

  if (options.accounts !== false) {
    order = 0;
    for (const account of DEFAULT_ACCOUNTS) {
      run(
        `INSERT INTO accounts
          (id, household_id, owner_user_id, name, type, institution, color, initial_balance,
           credit_limit, closing_day, due_day, archived, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, NULL, NULL, 0, ?, ?, ?)`,
        [
          uid('acc_'), householdId, ownerUserId, account.name, account.type,
          account.institution, account.color, account.credit_limit ?? null,
          order++, now, now
        ]
      );
    }
  }
}

/**
 * Dados de demonstração inspirados na planilha: salários, despesas fixas,
 * compras parceladas nos cartões e despesas compartilhadas.
 */
function seedDemo(householdId, ownerUserId) {
  const now = new Date().toISOString();
  const today = todayISO();
  const current = today.slice(0, 7);
  const memberships = require('./db').all(
    'SELECT user_id FROM memberships WHERE household_id = ? ORDER BY created_at',
    [householdId]
  );
  const memberIds = memberships.map((m) => m.user_id);

  const category = (name, kind = 'expense') => {
    const row = require('./db').get(
      'SELECT id FROM categories WHERE household_id = ? AND name = ? AND kind = ?',
      [householdId, name, kind]
    );
    return row ? row.id : null;
  };
  const account = (name) => {
    const row = require('./db').get(
      'SELECT * FROM accounts WHERE household_id = ? AND name = ?',
      [householdId, name]
    );
    return row || null;
  };

  const checking = account('Conta Corrente') || account('Carteira');
  const cards = ['Cartão BV', 'Cartão Mercado Livre', 'Cartão Hiper', 'Cartão Amazon']
    .map(account)
    .filter(Boolean);
  if (!checking || !cards.length) return;

  const insert = (data) => {
    const id = uid('tx_');
    const status = data.status || 'paid';
    run(
      `INSERT INTO transactions
        (id, household_id, user_id, account_id, category_id, type, description, amount, date,
         due_date, paid_at, status, is_fixed, recurrence_id, installment_group_id,
         installment_number, installment_total, invoice_month, visibility, notes,
         transfer_account_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      [
        id, householdId, data.userId || ownerUserId, data.accountId, data.categoryId,
        data.type || 'expense', data.description, round2(data.amount), data.date,
        data.dueDate || null, status === 'paid' ? data.date : null, status,
        data.isFixed ? 1 : 0, data.installmentGroupId || null,
        data.installmentNumber || null, data.installmentTotal || null,
        data.invoiceMonth || null, data.visibility || 'personal', data.notes || null,
        now, now
      ]
    );
    const participants = data.participants && data.participants.length
      ? data.participants
      : [data.userId || ownerUserId];
    const shares = splitEqual(data.amount, participants);
    for (const share of shares) {
      run(
        'INSERT INTO transaction_shares (id, transaction_id, user_id, amount, settled, settled_at) VALUES (?, ?, ?, ?, 0, NULL)',
        [uid('shr_'), id, share.userId, share.amount]
      );
    }
  };

  const shared = memberIds.length > 1 ? memberIds : null;

  // Salários dos últimos 4 meses
  for (let i = 3; i >= 0; i--) {
    const month = addMonthsToDate(`${current}-05`, -i);
    insert({
      type: 'income', description: 'Salário', amount: 4099,
      date: month, accountId: checking.id, categoryId: category('Salário', 'income')
    });
    insert({
      type: 'income', description: 'Freelance', amount: 650 + i * 75,
      date: addMonthsToDate(`${current}-18`, -i), accountId: checking.id,
      categoryId: category('Freelance', 'income')
    });
  }

  // Despesas fixas
  const fixed = [
    ['Aluguel', 'Moradia', 2000, 5],
    ['Condomínio', 'AP 412', 365, 10],
    ['Internet', 'Assinaturas', 109, 12],
    ['Seguro do carro', 'Seguros', 268.2, 15],
    ['Energia', 'Moradia', 280, 20]
  ];
  const fixedParticipants = shared || [ownerUserId];
  for (let i = 3; i >= 0; i--) {
    for (const [description, cat, amount, day] of fixed) {
      insert({
        description, amount, date: addMonthsToDate(`${current}-${String(day).padStart(2, '0')}`, -i),
        accountId: checking.id, categoryId: category(cat), isFixed: true,
        visibility: shared ? 'shared' : 'personal', participants: fixedParticipants
      });
    }
  }

  // Compras parceladas nos cartões
  const purchases = [
    ['Celular', 'Pessoal', 254, 6, 1],
    ['Placa de vídeo', 'Pessoal', 63.07, 5, 2],
    ['Guarda-roupa', 'AP 412', 340.78, 4, 0],
    ['Cama box', 'AP 412', 75.02, 6, 3],
    ['TV 32"', 'Lazer', 62.35, 5, 1],
    ['Curso de inglês', 'Educação', 189.9, 3, 2],
    ['Air fryer', 'Mercado', 44.8, 3, 0]
  ];
  for (const [description, cat, amount, total, cardIndex] of purchases) {
    const card = cards[cardIndex % cards.length];
    const group = uid('grp_');
    const closing = card.closing_day;
    for (let n = 1; n <= total; n++) {
      const date = addMonthsToDate(`${current}-08`, n - 1);
      const invoiceMonth = invoiceMonthFor(date, closing);
      insert({
        description: `${description} (${n}/${total})`,
        amount, date, accountId: card.id, categoryId: category(cat),
        invoiceMonth, dueDate: dueDateForInvoice(invoiceMonth, card.due_day, closing),
        status: 'pending', installmentGroupId: group, installmentNumber: n,
        installmentTotal: total, visibility: shared ? 'shared' : 'personal',
        participants: shared || [ownerUserId]
      });
    }
  }

  // Despesas eventuais
  const variable = [
    ['Supermercado', 'Mercado', 312.45, 3],
    ['Farmácia', 'Saúde', 87.9, 7],
    ['Restaurante', 'Alimentação', 128.6, 9],
    ['Gasolina', 'Gasolina', 200, 11],
    ['Cinema', 'Lazer', 74, 14],
    ['Uber', 'Transporte', 38.5, 16],
    ['Compras online', 'Compras', 159.9, 21]
  ];
  for (const [description, cat, amount, day] of variable) {
    insert({
      description, amount, date: `${current}-${String(day).padStart(2, '0')}`,
      accountId: checking.id, categoryId: category(cat),
      visibility: shared ? 'shared' : 'personal', participants: shared || [ownerUserId]
    });
  }
}

module.exports = { seedDefaults, seedDemo, EXPENSE_CATEGORIES, INCOME_CATEGORIES, DEFAULT_ACCOUNTS };
