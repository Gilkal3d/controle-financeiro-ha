'use strict';

const crypto = require('node:crypto');

const MONTHS_PT = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

function uid(prefix = '') {
  return prefix + crypto.randomUUID();
}

function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function currentMonth() {
  return todayISO().slice(0, 7);
}

function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

function isValidMonth(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}$/.test(value)) return false;
  const m = Number(value.slice(5, 7));
  return m >= 1 && m <= 12;
}

function monthStart(month) {
  return `${month}-01`;
}

function monthEnd(month) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m, 0);
  return `${month}-${pad2(d.getDate())}`;
}

function addMonthsToMonth(month, amount) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + amount, 1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

function addMonthsToDate(dateStr, amount) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const target = new Date(y, m - 1 + amount, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return `${target.getFullYear()}-${pad2(target.getMonth() + 1)}-${pad2(Math.min(d, last))}`;
}

function monthLabel(month) {
  if (!isValidMonth(month)) return month;
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS_PT[m - 1]} de ${y}`;
}

function shortMonthLabel(month) {
  if (!isValidMonth(month)) return month;
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS_PT[m - 1].slice(0, 3)}/${String(y).slice(2)}`;
}

/**
 * Mês da fatura de uma compra no cartão.
 * Compras depois do dia de fechamento caem na fatura seguinte.
 */
function invoiceMonthFor(dateStr, closingDay) {
  const day = Number(dateStr.slice(8, 10));
  const month = dateStr.slice(0, 7);
  if (!closingDay || day <= Number(closingDay)) return month;
  return addMonthsToMonth(month, 1);
}

function dueDateForInvoice(invoiceMonth, dueDay, closingDay) {
  if (!dueDay) return null;
  const [y, m] = invoiceMonth.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  let dueMonth = invoiceMonth;
  // Se o vencimento é antes do fechamento, normalmente ele ocorre no mês seguinte.
  if (closingDay && Number(dueDay) <= Number(closingDay)) {
    dueMonth = addMonthsToMonth(invoiceMonth, 1);
  }
  const [dy, dm] = dueMonth.split('-').map(Number);
  const dlast = new Date(dy, dm, 0).getDate();
  return `${dueMonth}-${pad2(Math.min(Number(dueDay), dlast || last))}`;
}

function nextRecurrenceDate(dateStr, frequency, interval, dayOfMonth) {
  const step = Math.max(1, Number(interval) || 1);
  if (frequency === 'weekly') {
    const d = new Date(`${dateStr}T12:00:00`);
    d.setDate(d.getDate() + 7 * step);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }
  if (frequency === 'yearly') {
    return addMonthsToDate(dateStr, 12 * step);
  }
  // monthly (padrão)
  const [y, m] = dateStr.split('-').map(Number);
  const target = new Date(y, m - 1 + step, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  const day = Math.min(Number(dayOfMonth) || Number(dateStr.slice(8, 10)), last);
  return `${target.getFullYear()}-${pad2(target.getMonth() + 1)}-${pad2(day)}`;
}

function daysBetween(a, b) {
  const da = new Date(`${a}T12:00:00`);
  const db = new Date(`${b}T12:00:00`);
  return Math.round((db - da) / 86400000);
}

function splitEqual(amount, userIds) {
  const ids = [...new Set(userIds)];
  if (!ids.length) return [];
  const totalCents = Math.round(round2(amount) * 100);
  const base = Math.floor(totalCents / ids.length);
  let remainder = totalCents - base * ids.length;
  return ids.map((userId, index) => {
    const cents = base + (index === 0 ? remainder : 0);
    return { userId, amount: cents / 100 };
  });
}

function csvCell(value) {
  let s = value == null ? '' : String(value);
  // Proteção contra injeção de fórmula (CSV injection) em planilhas:
  // células iniciadas por = + @ (ou tab/CR) — e números negativos que não
  // sejam valores puros, como "-2+3+cmd|..." — ganham um apóstrofo.
  const isPlainNumber = /^-?\d+(?:[.,]\d+)?$/.test(s.trim());
  if (!isPlainNumber && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

function toCSV(headers, rows, delimiter = ';') {
  const lines = [headers.map(csvCell).join(delimiter)];
  for (const row of rows) lines.push(row.map(csvCell).join(delimiter));
  return '\uFEFF' + lines.join('\r\n');
}

function parseBoolean(value, fallback = false) {
  if (value === undefined || value === null) return fallback;
  return value === true || value === 1 || value === '1' || value === 'true';
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function isHexColor(value) {
  return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(String(value || ''));
}

// Alfabeto sem caracteres ambíguos (0/O, 1/I/L) para códigos digitáveis.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const PASSWORD_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

function randomChars(length, alphabet = CODE_ALPHABET) {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[crypto.randomInt(alphabet.length)];
  }
  return out;
}

// 8 códigos de uso único no formato XXXX-XXXX (para recuperação de senha).
function generateRecoveryCodes(count = 8) {
  const codes = [];
  for (let i = 0; i < count; i += 1) {
    const raw = randomChars(8);
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4)}`);
  }
  return codes;
}

// Senha temporária gerada pelo administrador/CLI (14 caracteres).
function generateTemporaryPassword() {
  return randomChars(14, PASSWORD_ALPHABET);
}

module.exports = {
  MONTHS_PT,
  uid,
  round2,
  todayISO,
  currentMonth,
  isValidDate,
  isValidMonth,
  monthStart,
  monthEnd,
  addMonthsToMonth,
  addMonthsToDate,
  monthLabel,
  shortMonthLabel,
  invoiceMonthFor,
  dueDateForInvoice,
  nextRecurrenceDate,
  daysBetween,
  splitEqual,
  toCSV,
  parseBoolean,
  normalizeEmail,
  isHexColor,
  generateRecoveryCodes,
  generateTemporaryPassword
};
