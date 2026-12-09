import { useEffect, useState } from 'react';
import { Check, CircleAlert, HandCoins } from './icons';
import { useUi } from '../context/UiContext';
import { api } from '../lib/api';
import { brl, formatDate, formatMonth, todayISO } from '../lib/format';
import { Button, Field, Input, Modal, Select } from './ui';

/**
 * Paga despesas fixas escolhendo a conta de onde o valor sai — mesma ideia do
 * "Pagar fatura" dos cartões. `target` diz o que será pago:
 *   { kind: 'month', month }                       → todas as fixas do mês
 *   { kind: 'transactions', ids, label, total }     → a lista escolhida
 *   { kind: 'recurrence', recurrenceId, occurrenceDate } → a parcela daquele
 *                                                    mês exato (adiantamento)
 */
export function PayFixedModal({ open, onClose, target, accounts = [], month, onPaid }) {
  const { toast } = useUi();
  const [form, setForm] = useState({ accountId: '', date: todayISO() });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [lastTarget, setLastTarget] = useState(null);

  const cashAccounts = accounts.filter((account) => account.type !== 'credit_card');

  // Mantém o conteúdo durante o fechamento, para o modal animar a saída.
  useEffect(() => {
    if (target) setLastTarget(target);
  }, [target]);

  useEffect(() => {
    if (!open) return;
    setForm({ accountId: cashAccounts[0]?.id || '', date: todayISO() });
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, accounts.length]);

  const shown = target || lastTarget;
  if (!shown) return null;
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const summary = shown.kind === 'month'
    ? { title: `Fixas de ${formatMonth(shown.month || month)}`, total: shown.total, note: `${shown.count} lançamento(s) pendente(s)` }
    : shown.kind === 'recurrence'
      ? {
        title: shown.label,
        total: shown.total,
        note: shown.occurrenceDate
          ? `Parcela de ${formatDate(shown.occurrenceDate)}`
          : 'Parcela em aberto da recorrência'
      }
      : { title: shown.label || 'Despesas fixas', total: shown.total, note: `${shown.count} lançamento(s)` };

  const submit = async (event) => {
    event.preventDefault();
    if (!form.accountId) return setError('Escolha a conta de pagamento.');
    setSaving(true);
    setError('');
    try {
      const payload = { accountId: form.accountId, date: form.date };
      if (shown.kind === 'month') {
        payload.month = shown.month || month;
      } else if (shown.kind === 'recurrence') {
        payload.recurrenceId = shown.recurrenceId;
        if (shown.occurrenceDate) payload.occurrenceDate = shown.occurrenceDate;
      } else {
        payload.transactionIds = shown.ids;
      }
      const result = await api.post('/recurrences/pay', payload);
      toast(result.message || 'Despesa(s) fixa(s) paga(s).');
      window.dispatchEvent(new CustomEvent('cf:refresh'));
      onPaid?.();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Pagar despesa fixa"
      subtitle={summary.title}
      size="sm"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" form="pay-fixed-form" loading={saving} icon={Check}>Confirmar pagamento</Button>
        </>
      )}
    >
      <form id="pay-fixed-form" onSubmit={submit} className="form-stack">
        <div className="invoice-summary">
          <span className="invoice-summary-icon"><HandCoins size={22} /></span>
          <div>
            <span>Total a pagar</span>
            <strong>{brl(summary.total)}</strong>
            <small>{summary.note}</small>
          </div>
        </div>
        <Field label="Pagar com">
          <Select value={form.accountId} onChange={(event) => set('accountId', event.target.value)}>
            <option value="">Selecione a conta</option>
            {cashAccounts.map((account) => (
              <option key={account.id} value={account.id}>{account.name} · {brl(account.balance)}</option>
            ))}
          </Select>
        </Field>
        <Field label="Data do pagamento">
          <Input type="date" value={form.date} onChange={(event) => set('date', event.target.value)} />
        </Field>
        <div className="inline-note soft">
          <span>
            {shown.kind === 'recurrence' && shown.occurrenceDate
              ? `A parcela de ${formatDate(shown.occurrenceDate)} vira lançamento naquele mês e já nasce paga — o valor é abatido da conta escolhida agora.`
              : 'O lançamento passa a sair da conta escolhida e o valor é abatido do saldo dela.'}
          </span>
        </div>
        {error && <div className="form-error"><CircleAlert size={17} /> {error}</div>}
      </form>
    </Modal>
  );
}
