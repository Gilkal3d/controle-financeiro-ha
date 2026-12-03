const MONTHS = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export const CURRENCY = 'BRL';

export function brl(value, options = {}) {
  const number = Number(value) || 0;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: CURRENCY,
    minimumFractionDigits: options.cents === false ? 0 : 2,
    maximumFractionDigits: options.cents === false ? 0 : 2
  }).format(number);
}

export function compactBrl(value) {
  const n = Number(value) || 0;
  if (Math.abs(n) >= 1000000) return `R$ ${(n / 1000000).toFixed(1).replace('.', ',')}mi`;
  if (Math.abs(n) >= 1000) return `R$ ${(n / 1000).toFixed(1).replace('.', ',')}k`;
  return brl(n, { cents: false });
}

export function num(value, digits = 0) {
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  }).format(Number(value) || 0);
}

export function pct(value, digits = 0) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  return `${num(value, digits)}%`;
}

export function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function currentMonth() {
  return todayISO().slice(0, 7);
}

export function parseDate(date) {
  if (!date) return null;
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}

export function formatDate(date, options = {}) {
  if (!date) return '—';
  const d = parseDate(date);
  if (!d) return date;
  const day = String(d.getDate()).padStart(2, '0');
  const month = MONTHS_SHORT[d.getMonth()];
  const year = options.year === false ? '' : ` ${d.getFullYear()}`;
  return `${day} ${month}${year}`;
}

export function formatDateLong(date) {
  if (!date) return '—';
  const d = parseDate(date);
  return `${d.getDate()} de ${MONTHS[d.getMonth()]} de ${d.getFullYear()}`;
}

export function formatMonth(month, options = {}) {
  if (!month) return '—';
  const [y, m] = month.split('-').map(Number);
  const label = options.short ? MONTHS_SHORT[m - 1] : MONTHS[m - 1];
  if (options.short && options.year === false) return label;
  return `${label}${options.year === false ? '' : ` ${y}`}`;
}

export function monthLabel(month) {
  return formatMonth(month);
}

export function addMonths(month, amount) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + amount, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function invoiceMonthFor(date, closingDay) {
  if (!date) return currentMonth();
  const day = Number(String(date).slice(8, 10));
  const month = String(date).slice(0, 7);
  if (!closingDay || day <= Number(closingDay)) return month;
  return addMonths(month, 1);
}

export function daysInMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

export function daysUntil(date) {
  if (!date) return null;
  const d = parseDate(date);
  const today = parseDate(todayISO());
  return Math.round((d - today) / 86400000);
}

export function relativeDue(date) {
  const diff = daysUntil(date);
  if (diff == null) return '';
  if (diff < 0) return `${Math.abs(diff)}d atrasado`;
  if (diff === 0) return 'Hoje';
  if (diff === 1) return 'Amanhã';
  return `Em ${diff}d`;
}

export function initials(name = '') {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

export function firstName(name = '') {
  return name.split(' ')[0] || name;
}

export function percentOf(part, total) {
  if (!total) return 0;
  return Math.min(999, (Number(part) / Number(total)) * 100);
}

export function sumBy(list, key) {
  return (list || []).reduce((sum, item) => sum + (Number(item[key]) || 0), 0);
}

export function typeLabel(type) {
  return {
    expense: 'Despesa',
    income: 'Ganho',
    transfer: 'Transferência',
    adjustment: 'Ajuste'
  }[type] || type;
}

export function statusLabel(status) {
  return { paid: 'Pago', pending: 'Pendente', canceled: 'Cancelado' }[status] || status;
}

export function frequencyLabel(frequency, interval = 1) {
  const base = { weekly: 'Semanal', monthly: 'Mensal', yearly: 'Anual' }[frequency] || frequency;
  if (Number(interval) > 1) {
    const unit = { weekly: 'semanas', monthly: 'meses', yearly: 'anos' }[frequency];
    return `A cada ${interval} ${unit}`;
  }
  return base;
}

export function greeting() {
  const hour = new Date().getHours();
  if (hour < 6) return 'Boa madrugada';
  if (hour < 12) return 'Bom dia';
  if (hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

export function cn(...values) {
  return values.filter(Boolean).join(' ');
}

export const CHART_COLORS = ['#1F9D6B', '#3B82F6', '#F59E0B', '#EC4899', '#8B5CF6', '#0EA5E9', '#EF4444', '#14B8A6', '#F97316', '#64748B'];

export { MONTHS, MONTHS_SHORT };
