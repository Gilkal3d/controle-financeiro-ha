import { useEffect, useState } from 'react';
import { Check, CircleAlert, HandCoins } from './icons';
import { useAuth } from '../context/AuthContext';
import { useUi } from '../context/UiContext';
import { api } from '../lib/api';
import { brl, todayISO } from '../lib/format';
import { Button, Field, Input, Modal, Select, Textarea } from './ui';

export function SettlementModal({ open, onClose, members = [], balance, onSaved }) {
  const { user } = useAuth();
  const { toast } = useUi();
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    const other = members.find((member) => member.id !== user.id);
    setForm({
      toUserId: balance?.toUserId || other?.id || '',
      amount: balance?.amount != null ? String(balance.amount) : '',
      date: todayISO(),
      notes: ''
    });
    setError('');
  }, [open, balance, members, user.id]);

  if (!form) return null;
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));
  const others = members.filter((member) => member.id !== user.id);

  const submit = async (event) => {
    event.preventDefault();
    if (!form.toUserId) return setError('Escolha a pessoa.');
    const amount = Number(String(form.amount).replace(',', '.'));
    if (!(amount > 0)) return setError('Informe um valor maior que zero.');
    setSaving(true);
    setError('');
    try {
      await api.post('/settlements', {
        toUserId: form.toUserId,
        amount,
        date: form.date,
        notes: form.notes || null
      });
      toast('Acerto registrado.');
      window.dispatchEvent(new CustomEvent('cf:refresh'));
      onSaved?.();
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
      title="Registrar acerto"
      subtitle="Marque um valor já pago entre vocês. Isso não movimenta suas contas."
      size="sm"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" form="settlement-form" loading={saving} icon={HandCoins}>Registrar</Button>
        </>
      )}
    >
      <form id="settlement-form" onSubmit={submit} className="form-stack">
        {balance && (
          <div className="inline-note">
            <HandCoins size={17} />
            <div>
              <strong>{balance.fromName} deve {brl(balance.amount)} para {balance.toName}</strong>
              <span>O valor pode ser ajustado para um pagamento parcial.</span>
            </div>
          </div>
        )}
        <Field label="Paguei para">
          <Select value={form.toUserId} onChange={(event) => set('toUserId', event.target.value)}>
            <option value="">Selecione</option>
            {others.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
          </Select>
        </Field>
        <Field label="Valor">
          <div className="money-input"><span>R$</span><input className="input" inputMode="decimal" value={form.amount} onChange={(event) => set('amount', event.target.value.replace(/[^0-9.,]/g, ''))} placeholder="0,00" /></div>
        </Field>
        <Field label="Data">
          <Input type="date" value={form.date} onChange={(event) => set('date', event.target.value)} />
        </Field>
        <Field label="Observações" optional>
          <Textarea rows={2} value={form.notes} onChange={(event) => set('notes', event.target.value)} placeholder="Ex.: Pix, dinheiro..." />
        </Field>
        {error && <div className="form-error"><CircleAlert size={17} /> {error}</div>}
      </form>
    </Modal>
  );
}
