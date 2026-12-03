import { useEffect, useState } from 'react';
import { Check, CircleAlert } from './icons';
import { useUi } from '../context/UiContext';
import { api } from '../lib/api';
import { brl, formatMonth } from '../lib/format';
import { Button, Field, Input, Modal, Segmented, Select } from './ui';

export function BudgetModal({ open, onClose, budget, month, categories = [], canManageHousehold, onSaved, defaultCategoryId = '' }) {
  const { toast } = useUi();
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setForm({
      categoryId: budget?.categoryId || defaultCategoryId || '',
      amount: budget?.amount != null ? String(budget.amount) : '',
      scope: budget?.scope || 'personal'
    });
    setError('');
  }, [open, budget, defaultCategoryId]);

  if (!form) return null;
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const submit = async (event) => {
    event.preventDefault();
    if (!form.categoryId) return setError('Escolha uma categoria.');
    const amount = Number(String(form.amount).replace(',', '.'));
    if (!(amount >= 0)) return setError('Informe um valor válido.');
    setSaving(true);
    setError('');
    try {
      if (budget) {
        await api.put(`/budgets/${budget.id}`, { amount });
      } else {
        await api.post('/budgets', {
          categoryId: form.categoryId,
          amount,
          month,
          scope: form.scope
        });
      }
      toast(budget ? 'Orçamento atualizado.' : 'Orçamento definido.');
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
      title={budget ? 'Editar orçamento' : 'Novo orçamento'}
      subtitle={formatMonth(month)}
      size="sm"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" form="budget-form" loading={saving} icon={Check}>{budget ? 'Salvar' : 'Definir'}</Button>
        </>
      )}
    >
      <form id="budget-form" onSubmit={submit} className="form-stack">
        <Field label="Categoria">
          <Select value={form.categoryId} onChange={(event) => set('categoryId', event.target.value)} disabled={Boolean(budget)}>
            <option value="">Selecione</option>
            {categories.filter((c) => c.kind === 'expense').map((category) => (
              <option key={category.id} value={category.id}>{category.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Limite do mês">
          <div className="money-input">
            <span>R$</span>
            <input className="input" inputMode="decimal" value={form.amount} onChange={(event) => set('amount', event.target.value.replace(/[^0-9.,]/g, ''))} placeholder="0,00" />
          </div>
        </Field>
        {!budget && (
          <Field label="Aplicar em" hint={form.scope === 'household' ? 'Soma as despesas compartilhadas do espaço.' : 'Considera somente a sua parte nas despesas.'}>
            <Segmented
              fullWidth
              value={form.scope}
              onChange={(value) => set('scope', value)}
              options={[
                { value: 'personal', label: 'Meu orçamento' },
                { value: 'household', label: 'Do espaço', disabled: !canManageHousehold }
              ]}
            />
          </Field>
        )}
        {budget && (
          <div className="inline-note soft">
            <span>
              Gasto atual: <strong>{brl(budget.spent)}</strong> de {brl(budget.amount)}.
            </span>
          </div>
        )}
        {error && <div className="form-error"><CircleAlert size={17} /> {error}</div>}
      </form>
    </Modal>
  );
}
