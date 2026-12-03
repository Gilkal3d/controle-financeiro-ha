import { useEffect, useMemo, useState } from 'react';
import { Check, CircleAlert, RotateCcw, Users } from './icons';
import { useAuth } from '../context/AuthContext';
import { useUi } from '../context/UiContext';
import { api } from '../lib/api';
import { brl, cn, formatDate, frequencyLabel, todayISO } from '../lib/format';
import { Avatar, Button, Field, Input, Modal, Segmented, Select, Textarea, Toggle } from './ui';

export function RecurrenceModal({ open, onClose, recurrence, accounts = [], categories = [], members = [], onSaved }) {
  const { user } = useAuth();
  const { toast } = useUi();
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setForm({
      description: recurrence?.description || '',
      amount: recurrence?.amount != null ? String(recurrence.amount) : '',
      type: recurrence?.type || 'expense',
      frequency: recurrence?.frequency || 'monthly',
      interval: recurrence?.interval || 1,
      dayOfMonth: recurrence?.dayOfMonth || '',
      startDate: recurrence?.startDate || todayISO(),
      endDate: recurrence?.endDate || '',
      accountId: recurrence?.accountId || accounts[0]?.id || '',
      categoryId: recurrence?.categoryId || '',
      shared: recurrence?.visibility === 'shared',
      participantIds: recurrence?.participants?.length ? recurrence.participants : [user.id],
      notes: recurrence?.notes || '',
      active: recurrence?.active !== false
    });
    setError('');
  }, [open, recurrence, accounts, user.id]);

  const kind = form?.type === 'income' ? 'income' : 'expense';
  const visibleCategories = useMemo(() => categories.filter((c) => c.kind === kind), [categories, kind]);

  useEffect(() => {
    if (!form) return;
    if (form.categoryId && !visibleCategories.some((c) => c.id === form.categoryId)) {
      setForm((prev) => ({ ...prev, categoryId: visibleCategories[0]?.id || '' }));
    }
  }, [form?.type, visibleCategories]);

  if (!form) return null;
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const toggleParticipant = (memberId) => {
    setForm((prev) => {
      const has = prev.participantIds.includes(memberId);
      const next = has ? prev.participantIds.filter((id) => id !== memberId) : [...prev.participantIds, memberId];
      return { ...prev, participantIds: [...new Set([user.id, ...next])] };
    });
  };

  const submit = async (event) => {
    event.preventDefault();
    if (form.description.trim().length < 2) return setError('Informe uma descrição.');
    const amount = Number(String(form.amount).replace(',', '.'));
    if (!(amount > 0)) return setError('Informe um valor maior que zero.');
    if (!form.accountId) return setError('Escolha uma conta ou cartão.');
    setSaving(true);
    setError('');
    const payload = {
      description: form.description.trim(),
      amount,
      type: form.type,
      frequency: form.frequency,
      interval: Number(form.interval) || 1,
      dayOfMonth: form.frequency === 'monthly' ? (Number(form.dayOfMonth) || null) : null,
      startDate: form.startDate,
      endDate: form.endDate || null,
      accountId: form.accountId,
      categoryId: form.categoryId || null,
      visibility: form.shared && form.type === 'expense' ? 'shared' : 'personal',
      participantIds: form.shared ? form.participantIds : [user.id],
      notes: form.notes || null,
      active: recurrence ? form.active : undefined
    };
    try {
      if (recurrence) {
        await api.put(`/recurrences/${recurrence.id}`, payload);
        toast('Recorrência atualizada.');
      } else {
        await api.post('/recurrences', payload);
        const result = await api.post('/recurrences/process');
        toast(result.created > 0
          ? `Recorrência criada e ${result.created} lançamento(s) gerado(s).`
          : 'Recorrência criada.');
      }
      window.dispatchEvent(new CustomEvent('cf:refresh'));
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const participants = [...new Set([user.id, ...form.participantIds])]
    .map((id) => members.find((m) => m.id === id) || { id, name: 'Membro' });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={recurrence ? 'Editar recorrência' : 'Nova recorrência'}
      subtitle="Despesas fixas e ganhos que se repetem automaticamente."
      size="lg"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" form="recurrence-form" loading={saving} icon={Check}>{recurrence ? 'Salvar' : 'Criar recorrência'}</Button>
        </>
      )}
    >
      <form id="recurrence-form" onSubmit={submit} className="form-stack">
        <Segmented
          fullWidth
          value={form.type}
          onChange={(value) => set('type', value)}
          options={[
            { value: 'expense', label: 'Despesa fixa' },
            { value: 'income', label: 'Ganho recorrente' }
          ]}
        />
        <div className="form-grid form-grid-2">
          <Field label="Descrição" className="span-2">
            <Input value={form.description} onChange={(event) => set('description', event.target.value)} placeholder="Ex.: Aluguel, internet, salário..." />
          </Field>
          <Field label="Valor">
            <div className="money-input"><span>R$</span><input className="input" inputMode="decimal" value={form.amount} onChange={(event) => set('amount', event.target.value.replace(/[^0-9.,]/g, ''))} placeholder="0,00" /></div>
          </Field>
          <Field label="Frequência">
            <Select value={form.frequency} onChange={(event) => set('frequency', event.target.value)}>
              <option value="monthly">Mensal</option>
              <option value="weekly">Semanal</option>
              <option value="yearly">Anual</option>
            </Select>
          </Field>
        </div>
        <div className="form-grid form-grid-3">
          <Field label="A cada" hint={frequencyLabel(form.frequency, form.interval)}>
            <Input type="number" min="1" max="60" value={form.interval} onChange={(event) => set('interval', Math.max(1, Number(event.target.value) || 1))} />
          </Field>
          <Field label="Início">
            <Input type="date" value={form.startDate} onChange={(event) => set('startDate', event.target.value)} />
          </Field>
          <Field label="Fim" optional>
            <Input type="date" value={form.endDate} onChange={(event) => set('endDate', event.target.value)} />
          </Field>
        </div>
        {form.frequency === 'monthly' && (
          <Field label="Dia do mês" hint="Se o mês for mais curto, usamos o último dia.">
            <Input type="number" min="1" max="31" value={form.dayOfMonth} onChange={(event) => set('dayOfMonth', event.target.value)} placeholder={String(new Date().getDate())} />
          </Field>
        )}
        <div className="form-grid form-grid-2">
          <Field label="Conta ou cartão">
            <Select value={form.accountId} onChange={(event) => set('accountId', event.target.value)}>
              {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
            </Select>
          </Field>
          <Field label="Categoria">
            <Select value={form.categoryId} onChange={(event) => set('categoryId', event.target.value)}>
              <option value="">Sem categoria</option>
              {visibleCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </Select>
          </Field>
        </div>

        {form.type === 'expense' && members.length > 1 && (
          <>
            <Toggle
              checked={form.shared}
              onChange={(value) => set('shared', value)}
              label="Compartilhar todos os meses"
              description="Cada lançamento gerado será dividido com as pessoas selecionadas."
            />
            {form.shared && (
              <div className="member-chips">
                {members.map((member) => {
                  const selected = participants.some((p) => p.id === member.id);
                  const isMe = member.id === user.id;
                  return (
                    <button
                      key={member.id}
                      type="button"
                      className={cn('member-chip', selected && 'is-selected', isMe && 'is-payer')}
                      onClick={() => !isMe && toggleParticipant(member.id)}
                      disabled={isMe}
                    >
                      <Avatar name={member.name} color={member.avatarColor} size={24} />
                      <span>{member.name}</span>
                      {isMe && <small>você</small>}
                      {selected && <Check size={14} />}
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}

        {recurrence && (
          <Toggle
            checked={form.active}
            onChange={(value) => set('active', value)}
            label="Recorrência ativa"
            description="Pause para parar de gerar novos lançamentos sem perder o histórico."
          />
        )}

        <Field label="Observações" optional>
          <Textarea rows={2} value={form.notes} onChange={(event) => set('notes', event.target.value)} />
        </Field>

        {recurrence?.nextDate && (
          <div className="inline-note soft">
            <RotateCcw size={17} />
            <div>
              <strong>Próximo lançamento: {formatDate(recurrence.nextDate)}</strong>
              <span>Ao processar, os vencimentos até hoje são criados automaticamente.</span>
            </div>
          </div>
        )}

        {error && <div className="form-error"><CircleAlert size={17} /> {error}</div>}
      </form>
    </Modal>
  );
}
