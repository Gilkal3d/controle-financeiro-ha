import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Check, CircleAlert, HandCoins, Info } from './icons';
import { useAuth } from '../context/AuthContext';
import { useUi } from '../context/UiContext';
import { useApi } from '../hooks/useApi';
import { api } from '../lib/api';
import { brl, todayISO } from '../lib/format';
import { Button, Field, Input, Modal, Select, Textarea } from './ui';

export function SettlementModal({ open, onClose, members = [], balance, onSaved }) {
  const { user } = useAuth();
  const { toast, month } = useUi();
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const seededRef = useRef(false);

  const { data: accountsData } = useApi(open ? `/accounts?month=${month}` : null, { skip: !open });
  const { data: targetsData } = useApi(open ? '/accounts/transfer-targets' : null, { skip: !open });

  useEffect(() => {
    if (!open) return;
    const other = members.find((member) => member.id !== user.id);
    seededRef.current = false;
    setForm({
      toUserId: balance?.toUserId || other?.id || '',
      amount: balance?.amount != null ? String(balance.amount) : '',
      date: todayISO(),
      notes: '',
      fromAccountId: '',
      toAccountId: ''
    });
    setError('');
  }, [open, balance, members, user.id]);

  const others = members.filter((member) => member.id !== user.id);
  const myAccounts = (accountsData?.accounts || []).filter((account) => account.type !== 'credit_card');
  const payeeAccounts = [
    ...(targetsData?.sharedAccounts || []),
    ...((targetsData?.members || []).find((member) => member.id === form?.toUserId)?.accounts || [])
  ].filter((account) => account.type !== 'credit_card');
  const canMove = myAccounts.length > 0 && payeeAccounts.length > 0;

  // Pré-preenche as contas assim que a API responde (ou quando muda a pessoa).
  useEffect(() => {
    if (!open || !form || seededRef.current || !accountsData || !targetsData) return;
    seededRef.current = true;
    const from = myAccounts[0];
    const to = payeeAccounts[0];
    setForm((prev) => (prev
      ? { ...prev, fromAccountId: from && to ? from.id : '', toAccountId: from && to ? to.id : '' }
      : prev));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, form, accountsData, targetsData]);

  if (!form) return null;
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const changePayee = (memberId) => {
    const shared = targetsData?.sharedAccounts || [];
    const memberAccounts = (targetsData?.members || []).find((m) => m.id === memberId)?.accounts || [];
    const options = [...shared, ...memberAccounts].filter((a) => a.type !== 'credit_card');
    const from = myAccounts.find((a) => a.id === form.fromAccountId) || myAccounts[0];
    const to = options.find((a) => a.id !== from?.id) || options[0];
    setForm((prev) => ({
      ...prev,
      toUserId: memberId,
      fromAccountId: from && to ? from.id : '',
      toAccountId: from && to ? to.id : ''
    }));
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!form.toUserId) return setError('Escolha a pessoa.');
    const amount = Number(String(form.amount).replace(',', '.'));
    if (!(amount > 0)) return setError('Informe um valor maior que zero.');
    const fromAccountId = canMove ? form.fromAccountId : '';
    const toAccountId = canMove ? form.toAccountId : '';
    if (Boolean(fromAccountId) !== Boolean(toAccountId)) {
      return setError('Escolha as duas contas ou nenhuma.');
    }
    setSaving(true);
    setError('');
    try {
      const result = await api.post('/settlements', {
        toUserId: form.toUserId,
        amount,
        date: form.date,
        notes: form.notes || null,
        fromAccountId: fromAccountId || null,
        toAccountId: toAccountId || null
      });
      toast(result?.message || 'Acerto registrado.');
      window.dispatchEvent(new CustomEvent('cf:refresh'));
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const moving = canMove && Boolean(form.fromAccountId && form.toAccountId);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Registrar acerto"
      subtitle="Quite o saldo entre vocês e, se quiser, transfira o valor de conta em conta."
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
          <Select value={form.toUserId} onChange={(event) => changePayee(event.target.value)}>
            <option value="">Selecione</option>
            {others.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
          </Select>
        </Field>
        <Field label="Valor">
          <div className="money-input"><span>R$</span><input className="input" inputMode="decimal" value={form.amount} onChange={(event) => set('amount', event.target.value.replace(/[^0-9.,]/g, ''))} placeholder="0,00" /></div>
        </Field>

        {canMove ? (
          <div className="form-grid form-grid-2">
            <Field label="Conta de origem">
              <Select value={form.fromAccountId} onChange={(event) => set('fromAccountId', event.target.value)}>
                <option value="">Selecione</option>
                {myAccounts.map((account) => (
                  <option key={account.id} value={account.id}>{account.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Conta de destino">
              <Select value={form.toAccountId} onChange={(event) => set('toAccountId', event.target.value)}>
                <option value="">Selecione</option>
                {payeeAccounts
                  .filter((account) => account.id !== form.fromAccountId)
                  .map((account) => (
                    <option key={account.id} value={account.id}>{account.name}</option>
                  ))}
              </Select>
            </Field>
          </div>
        ) : (
          <div className="inline-note">
            <Info size={17} />
            <div>
              <strong>Sem transferência automática</strong>
              <span>Cadastre contas para você e para a outra pessoa para o valor cair direto na conta dela.</span>
            </div>
          </div>
        )}

        {moving && (
          <div className="inline-note">
            <ArrowLeftRight size={17} />
            <div>
              <strong>{brl(Number(String(form.amount).replace(',', '.')) || 0)} sai da sua conta e cai na dela</strong>
              <span>O lançamento fica no histórico das duas pessoas.</span>
            </div>
          </div>
        )}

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
