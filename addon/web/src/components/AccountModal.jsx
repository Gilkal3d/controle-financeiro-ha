import { useEffect, useState } from 'react';
import { Check, CircleAlert, CreditCard, Landmark, Wallet } from './icons';
import { useUi } from '../context/UiContext';
import { api } from '../lib/api';
import { cn } from '../lib/format';
import { Button, Field, Input, Modal, Select, Toggle } from './ui';

const COLORS = ['#1F9D6B', '#2563EB', '#7C3AED', '#DB2777', '#E11D48', '#F59E0B', '#0D9488', '#64748B'];
const TYPES = [
  { value: 'checking', label: 'Conta corrente', icon: Landmark },
  { value: 'savings', label: 'Poupança', icon: Landmark },
  { value: 'cash', label: 'Carteira', icon: Wallet },
  { value: 'credit_card', label: 'Cartão de crédito', icon: CreditCard },
  { value: 'investment', label: 'Investimento', icon: Landmark },
  { value: 'other', label: 'Outro', icon: Wallet }
];

export function AccountModal({ open, onClose, account, defaultType = 'checking', onSaved }) {
  const { toast } = useUi();
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setForm({
      name: account?.name || '',
      type: account?.type || defaultType,
      institution: account?.institution || '',
      color: account?.color || '#1F9D6B',
      initialBalance: account?.initialBalance != null ? String(account.initialBalance) : '',
      creditLimit: account?.creditLimit != null ? String(account.creditLimit) : '',
      closingDay: account?.closingDay ?? '',
      dueDay: account?.dueDay ?? '',
      shared: Boolean(account?.shared)
    });
    setError('');
  }, [open, account, defaultType]);

  if (!form) return null;
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const submit = async (event) => {
    event.preventDefault();
    if (form.name.trim().length < 2) return setError('Informe um nome para a conta.');
    setSaving(true);
    setError('');
    const payload = {
      name: form.name.trim(),
      type: form.type,
      institution: form.institution || null,
      color: form.color,
      initialBalance: Number(String(form.initialBalance).replace(',', '.')) || 0,
      creditLimit: Number(String(form.creditLimit).replace(',', '.')) || 0,
      closingDay: Number(form.closingDay) || null,
      dueDay: Number(form.dueDay) || null,
      shared: form.shared
    };
    try {
      if (account) await api.put(`/accounts/${account.id}`, payload);
      else await api.post('/accounts', payload);
      toast(account ? 'Conta atualizada.' : 'Conta criada.');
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
      title={account ? 'Editar conta' : 'Nova conta'}
      subtitle="Contas, carteiras, investimentos e cartões de crédito."
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" form="account-form" loading={saving} icon={Check}>{account ? 'Salvar' : 'Criar conta'}</Button>
        </>
      )}
    >
      <form id="account-form" className="form-stack" onSubmit={submit}>
        <div className="form-grid form-grid-2">
          <Field label="Nome" className="span-2">
            <Input value={form.name} onChange={(event) => set('name', event.target.value)} placeholder="Ex.: Conta Corrente, Cartão BV..." />
          </Field>
          <Field label="Tipo">
            <Select value={form.type} onChange={(event) => set('type', event.target.value)}>
              {TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
            </Select>
          </Field>
          <Field label="Instituição" optional>
            <Input value={form.institution} onChange={(event) => set('institution', event.target.value)} placeholder="Banco, bandeira..." />
          </Field>
        </div>

        <Field label="Cor">
          <div className="color-picker">
            {COLORS.map((color) => (
              <button
                key={color}
                type="button"
                className={cn('color-swatch', form.color === color && 'is-active')}
                style={{ background: color }}
                onClick={() => set('color', color)}
                aria-label={`Cor ${color}`}
              >
                {form.color === color && <Check size={14} />}
              </button>
            ))}
            <input type="color" value={form.color} onChange={(event) => set('color', event.target.value)} aria-label="Cor personalizada" />
          </div>
        </Field>

        <Toggle
          checked={form.shared}
          onChange={(value) => set('shared', value)}
          label="Compartilhar com o espaço"
          description="Todos os membros poderão usar e ver esta conta."
        />

        {form.type === 'credit_card' ? (
          <div className="form-section">
            <span className="form-section-title"><CreditCard size={16} /> Dados do cartão</span>
            <div className="form-grid form-grid-2">
              <Field label="Limite" hint="Deixe 0 se não quiser controlar limite.">
                <div className="money-input"><span>R$</span><input className="input" inputMode="decimal" value={form.creditLimit} onChange={(event) => set('creditLimit', event.target.value)} placeholder="0,00" /></div>
              </Field>
              <div className="form-grid form-grid-2">
                <Field label="Fechamento" hint="Dia">
                  <Input type="number" min="1" max="31" value={form.closingDay} onChange={(event) => set('closingDay', event.target.value)} placeholder="25" />
                </Field>
                <Field label="Vencimento" hint="Dia">
                  <Input type="number" min="1" max="31" value={form.dueDay} onChange={(event) => set('dueDay', event.target.value)} placeholder="5" />
                </Field>
              </div>
            </div>
          </div>
        ) : (
          <Field label="Saldo inicial" hint="Saldo atual da conta antes dos lançamentos registrados aqui.">
            <div className="money-input"><span>R$</span><input className="input" inputMode="decimal" value={form.initialBalance} onChange={(event) => set('initialBalance', event.target.value)} placeholder="0,00" /></div>
          </Field>
        )}

        {error && <div className="form-error"><CircleAlert size={17} /> {error}</div>}
      </form>
    </Modal>
  );
}
