'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const dataDir = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(__dirname, '..', 'data');

fs.mkdirSync(dataDir, { recursive: true });

const dbPath = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(dataDir, 'controle-financeiro.db');

const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

const SCHEMA_VERSION = 3;

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    avatar_color TEXT NOT NULL DEFAULT '#1F9D6B',
    theme TEXT NOT NULL DEFAULT 'padrao',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS households (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    invite_code TEXT NOT NULL UNIQUE,
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS memberships (
    id TEXT PRIMARY KEY,
    household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner','member')),
    created_at TEXT NOT NULL,
    UNIQUE (household_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_memberships_user ON memberships(user_id);
  CREATE INDEX IF NOT EXISTS idx_memberships_household ON memberships(household_id);

  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
    owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('checking','savings','cash','credit_card','investment','other')),
    institution TEXT,
    color TEXT NOT NULL DEFAULT '#1F9D6B',
    initial_balance REAL NOT NULL DEFAULT 0,
    credit_limit REAL,
    closing_day INTEGER,
    due_day INTEGER,
    archived INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_accounts_household ON accounts(household_id);

  CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY,
    household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
    parent_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('expense','income')),
    color TEXT NOT NULL DEFAULT '#64748B',
    icon TEXT NOT NULL DEFAULT 'circle-ellipsis',
    archived INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    UNIQUE (household_id, name, kind)
  );
  CREATE INDEX IF NOT EXISTS idx_categories_household ON categories(household_id);

  CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY,
    household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id),
    account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
    category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
    type TEXT NOT NULL CHECK (type IN ('expense','income','transfer','adjustment')),
    description TEXT NOT NULL,
    amount REAL NOT NULL,
    date TEXT NOT NULL,
    due_date TEXT,
    paid_at TEXT,
    status TEXT NOT NULL DEFAULT 'paid' CHECK (status IN ('pending','paid','canceled')),
    is_fixed INTEGER NOT NULL DEFAULT 0,
    recurrence_id TEXT,
    installment_group_id TEXT,
    installment_number INTEGER,
    installment_total INTEGER,
    invoice_month TEXT,
    visibility TEXT NOT NULL DEFAULT 'personal' CHECK (visibility IN ('personal','shared')),
    notes TEXT,
    transfer_account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_tx_household_date ON transactions(household_id, date);
  CREATE INDEX IF NOT EXISTS idx_tx_account ON transactions(account_id);
  CREATE INDEX IF NOT EXISTS idx_tx_user ON transactions(user_id);
  CREATE INDEX IF NOT EXISTS idx_tx_invoice ON transactions(account_id, invoice_month);
  CREATE INDEX IF NOT EXISTS idx_tx_recurrence ON transactions(recurrence_id, date);
  CREATE INDEX IF NOT EXISTS idx_tx_installment ON transactions(installment_group_id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_tx_recurrence_unique
    ON transactions(recurrence_id, date) WHERE recurrence_id IS NOT NULL;

  CREATE TABLE IF NOT EXISTS transaction_shares (
    id TEXT PRIMARY KEY,
    transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id),
    amount REAL NOT NULL,
    settled INTEGER NOT NULL DEFAULT 0,
    settled_at TEXT,
    UNIQUE (transaction_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_shares_tx ON transaction_shares(transaction_id);
  CREATE INDEX IF NOT EXISTS idx_shares_user ON transaction_shares(user_id);

  CREATE TABLE IF NOT EXISTS recurrences (
    id TEXT PRIMARY KEY,
    household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id),
    account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
    category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
    description TEXT NOT NULL,
    amount REAL NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('expense','income')),
    frequency TEXT NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('weekly','monthly','yearly')),
    interval INTEGER NOT NULL DEFAULT 1,
    day_of_month INTEGER,
    start_date TEXT NOT NULL,
    end_date TEXT,
    next_date TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    visibility TEXT NOT NULL DEFAULT 'personal' CHECK (visibility IN ('personal','shared')),
    participants TEXT,
    share_values TEXT,
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_recurrences_household ON recurrences(household_id);

  CREATE TABLE IF NOT EXISTS budgets (
    id TEXT PRIMARY KEY,
    household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    month TEXT NOT NULL,
    amount REAL NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_unique
    ON budgets(household_id, month, category_id, COALESCE(user_id, ''));
  CREATE INDEX IF NOT EXISTS idx_budgets_month ON budgets(household_id, month);

  CREATE TABLE IF NOT EXISTS settlements (
    id TEXT PRIMARY KEY,
    household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
    from_user_id TEXT NOT NULL REFERENCES users(id),
    to_user_id TEXT NOT NULL REFERENCES users(id),
    amount REAL NOT NULL,
    date TEXT NOT NULL,
    notes TEXT,
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    transaction_id TEXT REFERENCES transactions(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_settlements_household ON settlements(household_id, date);

  CREATE TABLE IF NOT EXISTS api_tokens (
    id TEXT PRIMARY KEY,
    household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id),
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    token_prefix TEXT NOT NULL,
    last_used_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS recovery_codes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    used_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_recovery_codes_user ON recovery_codes(user_id);
`);

// Migração v2: contador de sessão para revogação após troca de senha.
const userColumns = db.prepare('PRAGMA table_info(users)').all();
if (!userColumns.some((column) => column.name === 'session_version')) {
  db.exec('ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0');
}
// Migração v3: exige troca de senha (ex.: após redefinição pelo administrador).
if (!userColumns.some((column) => column.name === 'must_change_password')) {
  db.exec('ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0');
}
// Migração v4: divisão explícita das recorrências (escopo "espaço inteiro").
const recurrenceColumns = db.prepare('PRAGMA table_info(recurrences)').all();
if (!recurrenceColumns.some((column) => column.name === 'share_values')) {
  db.exec('ALTER TABLE recurrences ADD COLUMN share_values TEXT');
}
// Migração v5: acerto ligado ao lançamento que realmente move o valor entre contas.
const settlementColumns = db.prepare('PRAGMA table_info(settlements)').all();
if (!settlementColumns.some((column) => column.name === 'transaction_id')) {
  db.exec('ALTER TABLE settlements ADD COLUMN transaction_id TEXT REFERENCES transactions(id) ON DELETE CASCADE');
}
// Migração v6: tema (paleta completa) escolhido pelo usuário na conta.
if (!userColumns.some((column) => column.name === 'theme')) {
  db.exec("ALTER TABLE users ADD COLUMN theme TEXT NOT NULL DEFAULT 'padrao'");
}

const version = db.prepare('PRAGMA user_version').get().user_version;
if (version < SCHEMA_VERSION) {
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
}

function all(sql, params = []) {
  return db.prepare(sql).all(...params);
}

function get(sql, params = []) {
  return db.prepare(sql).get(...params);
}

function run(sql, params = []) {
  return db.prepare(sql).run(...params);
}

function transaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw error;
  }
}

function hashApiToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

module.exports = {
  db,
  dbPath,
  dataDir,
  all,
  get,
  run,
  transaction,
  hashApiToken
};
