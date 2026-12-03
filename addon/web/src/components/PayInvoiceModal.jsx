import { useEffect, useState } from 'react';
import { Check, CircleAlert, CreditCard } from './icons';
import { useUi } from '../context/UiContext';
import { api } from '../lib/api';
import { brl, formatMonth, todayISO } from '../lib/format';
import { Button, Field, Input, Modal, Select } from './ui';

export function PayInvoiceModal({ open, onClose, card, month, accounts = [], onPaid }) {
  const { toast } = useUi();
  const [form, setForm] = useState({ fromAccountId: '', date: todayISO() });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    const first = accounts.find((account) => account.type !== 'credit_card' && account.id !== card?.id);
    setForm({ fromAccountId: first?.id || '', date: todayISO() });
    setError('');
  }, [open, card, accounts]);

  if (!card) return null;
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const submit = async (event) => {
    event.preventDefault();
    if (!form.fromAccountId) return setError('Escolha a conta de origem.');
    setSaving(true);
    setError('');
    try {
      const result = await api.post(`/cards/${card.id}/pay`, {
        month,
        fromAccountId: form.fromAccountId,
        date: form.date
      });
      toast(result.message || 'Fatura paga.');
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
      title="Pagar fatura"
      subtitle={`${card.name} · ${formatMonth(month)}`}
      size="sm"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" form="pay-invoice-form" loading={saving} icon={Check}>Confirmar pagamento</Button>
        </>
      )}
    >
      <form id="pay-invoice-form" onSubmit={submit} className="form-stack">
        <div className="invoice-summary">
          <span className="invoice-summary-icon"><CreditCard size={22} /></span>
          <div>
            <span>Total da fatura</span>
            <strong>{brl(card.currentInvoice)}</strong>
            <small>{card.currentInvoiceCount || 0} lançamento(s) em aberto</small>
          </div>
        </div>
        <Field label="Pagar com">
          <Select value={form.fromAccountId} onChange={(event) => set('fromAccountId', event.target.value)}>
            <option value="">Selecione a conta</option>
            {accounts.filter((account) => account.type !== 'credit_card' && account.id !== card.id).map((account) => (
              <option key={account.id} value={account.id}>{account.name} · {brl(account.balance)}</option>
            ))}
          </Select>
        </Field>
        <Field label="Data do pagamento">
          <Input type="date" value={form.date} onChange={(event) => set('date', event.target.value)} />
        </Field>
        <div className="inline-note soft">
          <span>O valor será registrado como transferência da conta escolhida e as compras desta fatura serão marcadas como pagas.</span>
        </div>
        {error && <div className="form-error"><CircleAlert size={17} /> {error}</div>}
      </form>
    </Modal>
  );
}
