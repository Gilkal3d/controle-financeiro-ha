import { useEffect, useMemo, useState } from 'react';
import { Check, CircleAlert, Equal, Info, RotateCcw, Split, User, Users, Wallet } from './icons';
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
    // Recupera o escopo e a divisão gravados. Recorrências antigas (sem
    // shareValues) dividem igual entre os participantes gravados.
    const shares = Array.isArray(recurrence?.shareValues) ? recurrence.shareValues : null;
    const shareValues = {};
    if (shares) for (const share of shares) shareValues[share.userId] = String(share.amount);
    const splitters = shares
      ? shares.filter((share) => Number(share.amount) > 0).map((share) => share.userId)
      : (recurrence?.participants?.length ? recurrence.participants : [recurrence?.userId || user.id]);
    const amounts = shares ? splitters.map((id) => Number(shareValues[id]) || 0) : [];
    const isShared = recurrence?.visibility === 'shared';
    const splitMode = !isShared || splitters.length <= 1
      ? 'none'
      : !shares
        ? 'equal'
        : amounts.every((value) => Math.abs(value - amounts[0]) < 0.005) ? 'equal' : 'custom';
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
      payerUserId: recurrence?.userId || user.id,
      shared: isShared,
      participantIds: splitters.length ? splitters : [user.id],
      splitMode,
      shareValues,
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

  const participants = [...new Set([form.payerUserId, ...form.participantIds])]
    .filter(Boolean)
    .map((id) => members.find((m) => m.id === id) || { id, name: 'Membro', avatarColor: '#94A3B8' });

  const amountNumber = Number(String(form.amount).replace(',', '.')) || 0;

  // Divisão igual entre quem divide, com ajuste de centavos no primeiro.
  const equalShares = {};
  if (participants.length) {
    const totalCents = Math.round(amountNumber * 100);
    const base = Math.floor(totalCents / participants.length);
    const remainder = totalCents - base * participants.length;
    participants.forEach((participant, index) => {
      equalShares[participant.id] = (base + (index === 0 ? remainder : 0)) / 100;
    });
  }

  const toggleParticipant = (memberId) => {
    if (memberId === form.payerUserId) return;
    setForm((prev) => {
      const has = prev.participantIds.includes(memberId);
      const next = has ? prev.participantIds.filter((id) => id !== memberId) : [...prev.participantIds, memberId];
      return { ...prev, participantIds: [...new Set([prev.payerUserId, ...next])] };
    });
  };

  const changePayer = (memberId) => {
    setForm((prev) => ({
      ...prev,
      payerUserId: memberId,
      participantIds: [...new Set([memberId, ...prev.participantIds])]
    }));
  };

  // Escopo: "Só para mim" (pessoal) ou "Espaço inteiro" (todo mundo vê).
  const changeScope = (value) => {
    const shared = value === 'space';
    setForm((prev) => ({
      ...prev,
      shared,
      splitMode: shared ? 'none' : 'equal',
      participantIds: shared
        ? [...new Set([prev.payerUserId, ...members.map((member) => member.id)])]
        : [prev.payerUserId]
    }));
  };

  const changeSplitMode = (value) => {
    if (value === 'custom') openCustomSplit();
    else set('splitMode', value);
  };

  const changeType = (value) => {
    setForm((prev) => (value === 'income'
      ? { ...prev, type: value, shared: false, splitMode: 'none', participantIds: [prev.payerUserId] }
      : { ...prev, type: value }));
  };

  const updateShareValue = (memberId, value) => {
    setForm((prev) => ({
      ...prev,
      shareValues: { ...prev.shareValues, [memberId]: value }
    }));
  };

  const openCustomSplit = () => {
    setForm((prev) => {
      const values = { ...prev.shareValues };
      for (const participant of participants) {
        if (!values[participant.id] || prev.splitMode !== 'custom') {
          values[participant.id] = String(equalShares[participant.id] ?? 0);
        }
      }
      return { ...prev, splitMode: 'custom', shareValues: values };
    });
  };

  const sharesTotal = participants.reduce((sum, participant) => {
    if (form.splitMode !== 'custom') return amountNumber;
    return sum + (Number(String(form.shareValues[participant.id] || '0').replace(',', '.')) || 0);
  }, 0);
  const customDiff = form.splitMode === 'custom' ? Math.round((amountNumber - sharesTotal) * 100) / 100 : 0;

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (form.description.trim().length < 2) return setError('Informe uma descrição.');
    if (!(amountNumber > 0)) return setError('Informe um valor maior que zero.');
    if (!form.accountId) return setError('Escolha uma conta ou cartão.');
    if (form.shared && form.splitMode === 'custom' && Math.abs(customDiff) > 0.01) {
      return setError('A soma das partes precisa ser igual ao valor do lançamento.');
    }
    setSaving(true);
    const payload = {
      description: form.description.trim(),
      amount: amountNumber,
      type: form.type,
      frequency: form.frequency,
      interval: Number(form.interval) || 1,
      dayOfMonth: form.frequency === 'monthly' ? (Number(form.dayOfMonth) || null) : null,
      startDate: form.startDate,
      endDate: form.endDate || null,
      accountId: form.accountId,
      categoryId: form.categoryId || null,
      userId: form.payerUserId,
      visibility: form.shared ? 'shared' : 'personal',
      participantIds: form.shared
        ? (members.length ? members.map((member) => member.id) : [form.payerUserId])
        : [form.payerUserId],
      shareValues: null,
      notes: form.notes || null,
      active: recurrence ? form.active : undefined
    };
    if (form.shared) {
      // Quem divide recebe parte > 0; os demais membros do espaço ficam com
      // parte 0 (veem os lançamentos gerados, mas não devem nada).
      if (form.splitMode === 'custom') {
        payload.shareValues = participants.map((participant) => ({
          userId: participant.id,
          amount: Number(String(form.shareValues[participant.id] || '0').replace(',', '.')) || 0
        }));
      } else if (form.splitMode === 'equal') {
        payload.shareValues = participants.map((participant) => ({
          userId: participant.id,
          amount: equalShares[participant.id] || 0
        }));
      } else {
        payload.shareValues = [{ userId: form.payerUserId, amount: amountNumber }];
      }
    }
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
          onChange={changeType}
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

        {members.length > 1 && (
          <div className="share-box">
            <Field
              label="Onde este lançamento aparece"
              hint={form.shared
                ? 'Todos os membros do espaço financeiro verão cada lançamento gerado — na lista de lançamentos e nos relatórios do espaço.'
                : 'Somente você verá os lançamentos gerados na sua parte.'}
            >
              <Segmented
                fullWidth
                value={form.shared ? 'space' : 'mine'}
                onChange={changeScope}
                options={[
                  { value: 'mine', label: 'Só para mim', icon: User },
                  { value: 'space', label: 'Espaço inteiro', icon: Users }
                ]}
              />
            </Field>

            {form.shared && (
              <div className="share-content">
                <div className="form-grid form-grid-2">
                  <Field label="Quem pagou">
                    <Select value={form.payerUserId} onChange={(event) => changePayer(event.target.value)}>
                      {members.map((member) => (
                        <option key={member.id} value={member.id}>{member.name}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    label="Divisão"
                    hint={form.splitMode === 'none' ? 'Você assume o valor.' : 'Escolha quem divide.'}
                  >
                    <Segmented
                      size="sm"
                      fullWidth
                      value={form.splitMode}
                      onChange={changeSplitMode}
                      options={[
                        { value: 'none', label: 'Sem divisão', icon: Wallet },
                        { value: 'equal', label: 'Igual', icon: Equal },
                        { value: 'custom', label: 'Personalizada', icon: Split }
                      ]}
                    />
                  </Field>
                </div>

                {form.splitMode === 'none' ? (
                  <div className="inline-note">
                    <Info size={17} />
                    <div>
                      <strong>Só você assume o valor</strong>
                      <span>
                        Todo mundo no espaço verá cada lançamento gerado e ele conta nos relatórios do espaço,
                        mas ninguém deve nada para ninguém.
                      </span>
                    </div>
                  </div>
                ) : (
                  <>
                    <Field
                      label="Dividir com"
                      hint="Quem entra na divisão. Quem não estiver marcado apenas vê os lançamentos (parte R$ 0,00)."
                    >
                      <div className="member-chips">
                        {members.map((member) => {
                          const selected = participants.some((p) => p.id === member.id);
                          const isPayer = member.id === form.payerUserId;
                          return (
                            <button
                              key={member.id}
                              type="button"
                              className={cn('member-chip', selected && 'is-selected', isPayer && 'is-payer')}
                              onClick={() => toggleParticipant(member.id)}
                              disabled={isPayer}
                              title={isPayer ? 'Quem pagou sempre participa' : undefined}
                            >
                              <Avatar name={member.name} color={member.avatarColor} size={24} />
                              <span>{member.name}</span>
                              {isPayer && <small>pagou</small>}
                              {selected && <Check size={14} />}
                            </button>
                          );
                        })}
                      </div>
                    </Field>

                    <div className="share-preview">
                      {participants.map((participant) => (
                        <div key={participant.id} className="share-line">
                          <span className="share-person">
                            <Avatar name={participant.name} color={participant.avatarColor} size={26} />
                            <span>{participant.name}{participant.id === form.payerUserId ? ' · pagou' : ''}</span>
                          </span>
                          {form.splitMode === 'custom' ? (
                            <div className="share-input">
                              <span>R$</span>
                              <input
                                className="input input-sm"
                                inputMode="decimal"
                                value={form.shareValues[participant.id] ?? ''}
                                onChange={(event) => updateShareValue(participant.id, event.target.value.replace(/[^0-9.,]/g, ''))}
                              />
                            </div>
                          ) : (
                            <strong>{brl(equalShares[participant.id] ?? 0)}</strong>
                          )}
                        </div>
                      ))}
                      {form.splitMode === 'custom' && Math.abs(customDiff) > 0.01 && (
                        <p className="field-error">
                          {customDiff > 0 ? `Faltam ${brl(customDiff)} para fechar o valor.` : `Passou ${brl(Math.abs(customDiff))} do valor.`}
                        </p>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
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
