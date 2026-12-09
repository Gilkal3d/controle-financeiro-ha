import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight, ArrowRight, CalendarDays, Check, CreditCard, Equal, Split,
  Trash2, Users, User, Wallet, Info, CircleAlert
} from './icons';
import { useAuth } from '../context/AuthContext';
import { useUi } from '../context/UiContext';
import { useApi } from '../hooks/useApi';
import { api } from '../lib/api';
import {
  brl, cn, formatDate, formatMonth, invoiceMonthFor, todayISO, typeLabel
} from '../lib/format';
import {
  Avatar, Button, ConfirmDialog, Field, Input, Modal, Money, Segmented,
  Select, Textarea, Toggle
} from './ui';
import { AccountIcon, CategoryIcon } from './icons';

const TYPE_OPTIONS = [
  { value: 'expense', label: 'Despesa', icon: Wallet },
  { value: 'income', label: 'Ganho', icon: ArrowRight },
  { value: 'transfer', label: 'Transferência', icon: ArrowLeftRight }
];

function emptyForm(user) {
  return {
    type: 'expense',
    description: '',
    amount: '',
    date: todayISO(),
    accountId: '',
    transferAccountId: '',
    transferToUserId: '',
    categoryId: '',
    status: 'paid',
    notes: '',
    installments: 1,
    isFixed: false,
    payerUserId: user?.id || '',
    shared: false,
    participantIds: [],
    splitMode: 'none',
    shareValues: {}
  };
}

function formFromTransaction(tx, user, members) {
  const shares = tx.shares || [];
  const shareValues = {};
  for (const share of shares) shareValues[share.userId] = String(share.amount);
  // Quem realmente divide o valor (quem tem parte > 0). Os demais membros
  // têm parte 0: veem o lançamento no espaço, mas não devem nada.
  const splitters = shares.filter((share) => Number(share.amount) > 0).map((share) => share.userId);
  const amounts = splitters.map((id) => Number(shareValues[id]) || 0);
  const isShared = tx.visibility === 'shared';
  const splitMode = !isShared || splitters.length <= 1
    ? 'none'
    : amounts.every((value) => Math.abs(value - amounts[0]) < 0.005) ? 'equal' : 'custom';
  return {
    type: tx.type,
    description: tx.description,
    amount: String(tx.amount),
    date: tx.date,
    accountId: tx.account?.id || '',
    transferAccountId: tx.transferAccountId || '',
    transferToUserId: '',
    categoryId: tx.category?.id || '',
    status: tx.status === 'canceled' ? 'pending' : tx.status,
    notes: tx.notes || '',
    installments: tx.installmentTotal || 1,
    isFixed: Boolean(tx.isFixed),
    payerUserId: tx.payer?.id || user.id,
    shared: isShared,
    participantIds: splitters.length ? splitters : [user.id],
    splitMode,
    shareValues
  };
}

export function TransactionModal() {
  const { user } = useAuth();
  const { transaction, closeTransaction, toast, month } = useUi();
  const open = transaction.open;
  const editing = transaction.data;
  const [form, setForm] = useState(emptyForm(user));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [deleteScope, setDeleteScope] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const initializedRef = useRef(null);

  const { data: accountsData } = useApi(open ? `/accounts?month=${month}` : null, { skip: !open });
  const { data: categoriesData } = useApi(open ? '/categories' : null, { skip: !open });
  const { data: householdData } = useApi(open ? '/households/current' : null, { skip: !open });
  const { data: targetsData } = useApi(open ? '/accounts/transfer-targets' : null, { skip: !open });

  const accounts = accountsData?.accounts || [];
  const categories = categoriesData?.categories || [];
  const members = householdData?.members || [];

  useEffect(() => {
    if (!open) {
      initializedRef.current = null;
      return;
    }
    if (!accountsData || !categoriesData || !householdData || !targetsData) return;
    const key = editing?.id || 'new';
    if (initializedRef.current === key) return;
    initializedRef.current = key;
    if (editing) {
      const next = formFromTransaction(editing, user, members);
      // Descobre a quem pertence a conta de destino para marcar o seletor de pessoa.
      const owner = (targetsData.members || []).find((member) =>
        member.accounts.some((account) => account.id === next.transferAccountId)
      );
      next.transferToUserId = owner ? owner.id : '';
      setForm(next);
    } else {
      const base = emptyForm(user);
      const firstAccount = accounts.find((a) => a.type !== 'credit_card') || accounts[0];
      const firstExpenseCategory = categories.find((c) => c.kind === 'expense');
      if (firstAccount) {
        base.accountId = firstAccount.id;
        base.status = firstAccount.type === 'credit_card' ? 'pending' : 'paid';
      }
      if (firstExpenseCategory) base.categoryId = firstExpenseCategory.id;
      setForm(base);
    }
    setError('');
    setDeleteScope(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing?.id, accountsData, categoriesData, householdData, targetsData]);

  const kind = form.type === 'income' ? 'income' : 'expense';
  const visibleCategories = categories.filter((category) => category.kind === kind);
  const account = accounts.find((a) => a.id === form.accountId);

  // Transferência: escolher a pessoa e depois uma das contas cadastradas dela.
  const transferMembers = (targetsData?.members || []).filter(
    (member) => member.id !== user?.id && member.accounts.length > 0
  );
  const transferTarget = (targetsData?.members || []).find((member) => member.id === form.transferToUserId);
  const destinationOptions = form.transferToUserId
    ? (transferTarget?.accounts || [])
    : accounts;
  const visibleDestinations = destinationOptions.filter((a) => a.id !== form.accountId);
  const changeTransferTarget = (memberId) => {
    setForm((prev) => ({ ...prev, transferToUserId: memberId, transferAccountId: '' }));
  };

  const participants = useMemo(() => {
    const ids = [...new Set([form.payerUserId, ...form.participantIds])].filter(Boolean);
    return ids.map((id) => members.find((m) => m.id === id) || { id, name: 'Membro', avatarColor: '#94A3B8' });
  }, [form.participantIds, form.payerUserId, members]);
  const amountNumber = Number(String(form.amount).replace(',', '.')) || 0;
  const installments = Math.max(1, Number(form.installments) || 1);
  const totalPurchase = amountNumber * installments;
  const invoiceHint = account?.type === 'credit_card'
    ? invoiceMonthFor(form.date || todayISO(), account.closingDay)
    : null;
  const isEditingInstallment = Boolean(editing?.installmentTotal);

  // Divisão igual entre quem divide, com ajuste de centavos no primeiro.
  const splitterIds = participants.map((participant) => participant.id);
  const equalShares = useMemo(() => {
    const map = {};
    if (!splitterIds.length) return map;
    const totalCents = Math.round(amountNumber * 100);
    const base = Math.floor(totalCents / splitterIds.length);
    const remainder = totalCents - base * splitterIds.length;
    splitterIds.forEach((id, index) => {
      map[id] = (base + (index === 0 ? remainder : 0)) / 100;
    });
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amountNumber, participants]);

  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const changeType = (value) => {
    setForm((prev) => {
      const next = { ...prev, type: value };
      if (value === 'expense') {
        const cat = categories.find((c) => c.kind === 'expense');
        next.categoryId = cat?.id || '';
        next.status = account?.type === 'credit_card' ? 'pending' : 'paid';
      } else if (value === 'income') {
        const cat = categories.find((c) => c.kind === 'income');
        next.categoryId = cat?.id || '';
        next.status = 'paid';
        next.shared = false;
        next.splitMode = 'none';
        next.installments = 1;
      } else {
        next.categoryId = '';
        next.status = 'paid';
        next.shared = false;
        next.splitMode = 'none';
        next.installments = 1;
        next.isFixed = false;
      }
      return next;
    });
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

  const changeAccount = (accountId) => {
    const nextAccount = accounts.find((a) => a.id === accountId);
    setForm((prev) => ({
      ...prev,
      accountId,
      status: prev.type === 'expense' && nextAccount?.type === 'credit_card' ? 'pending' : prev.status,
      transferAccountId: prev.transferAccountId === accountId ? '' : prev.transferAccountId
    }));
  };

  const toggleParticipant = (memberId) => {
    if (memberId === form.payerUserId) return;
    setForm((prev) => {
      const has = prev.participantIds.includes(memberId);
      const nextIds = has
        ? prev.participantIds.filter((id) => id !== memberId)
        : [...prev.participantIds, memberId];
      return { ...prev, participantIds: [...new Set([prev.payerUserId, ...nextIds])] };
    });
  };

  const changePayer = (memberId) => {
    setForm((prev) => {
      const participants = [...new Set([memberId, ...prev.participantIds])];
      return { ...prev, payerUserId: memberId, participantIds: participants };
    });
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
    if (form.type === 'transfer') {
      if (!form.transferAccountId) return setError('Escolha a conta de destino.');
      if (form.transferAccountId === form.accountId) return setError('As contas devem ser diferentes.');
    }
    if (form.shared && form.splitMode === 'custom' && Math.abs(customDiff) > 0.01) {
      return setError('A soma das partes precisa ser igual ao valor do lançamento.');
    }

    const payload = {
      type: form.type,
      description: form.description.trim(),
      amount: amountNumber,
      date: form.date,
      accountId: form.accountId,
      transferAccountId: form.type === 'transfer' ? form.transferAccountId : null,
      categoryId: form.type === 'transfer' ? null : (form.categoryId || null),
      status: form.status,
      notes: form.notes || null,
      isFixed: form.isFixed,
      payerUserId: form.payerUserId,
      visibility: form.shared ? 'shared' : 'personal',
      participantIds: form.shared
        ? (members.length ? members.map((member) => member.id) : [form.payerUserId])
        : [form.payerUserId],
      installments: !editing && form.type === 'expense' ? installments : 1
    };
    if (form.shared) {
      // Quem divide recebe parte > 0; os demais membros do espaço ficam com
      // parte 0 (veem o lançamento, mas não entram na divisão).
      if (form.splitMode === 'custom') {
        payload.shares = participants.map((participant) => ({
          userId: participant.id,
          amount: Number(String(form.shareValues[participant.id] || '0').replace(',', '.')) || 0
        }));
      } else if (form.splitMode === 'equal') {
        payload.shares = participants.map((participant) => ({
          userId: participant.id,
          amount: equalShares[participant.id] || 0
        }));
      } else {
        payload.shares = [{ userId: form.payerUserId, amount: amountNumber }];
      }
    }

    setSaving(true);
    try {
      if (editing) {
        await api.put(`/transactions/${editing.id}`, { ...payload, installments: undefined });
        toast('Lançamento atualizado.');
      } else {
        const result = await api.post('/transactions', payload);
        toast(result.message || 'Lançamento criado.');
      }
      window.dispatchEvent(new CustomEvent('cf:refresh'));
      closeTransaction();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!editing) return;
    setDeleting(true);
    try {
      const query = deleteScope === 'series' ? '?scope=series' : '';
      await api.del(`/transactions/${editing.id}${query}`);
      toast(deleteScope === 'series' ? 'Parcelas excluídas.' : 'Lançamento excluído.');
      window.dispatchEvent(new CustomEvent('cf:refresh'));
      setDeleteScope(null);
      closeTransaction();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={closeTransaction}
        title={editing ? 'Editar lançamento' : 'Novo lançamento'}
        subtitle={editing?.installmentTotal
          ? `Parcela ${editing.installmentNumber} de ${editing.installmentTotal}${editing.installmentGroupId ? ' · alterações afetam apenas esta parcela' : ''}`
          : 'Registre uma despesa, ganho ou transferência.'}
        size="lg"
        footer={(
          <>
            {editing && (
              <Button
                variant="ghost"
                className="modal-delete"
                icon={Trash2}
                onClick={() => setDeleteScope(editing.installmentGroupId ? 'choose' : 'single')}
              >
                Excluir
              </Button>
            )}
            <span className="modal-foot-spacer" />
            <Button variant="ghost" onClick={closeTransaction}>Cancelar</Button>
            <Button type="submit" form="transaction-form" loading={saving} icon={Check}>
              {editing ? 'Salvar alterações' : 'Adicionar lançamento'}
            </Button>
          </>
        )}
      >
        <form id="transaction-form" onSubmit={submit} className="form-stack">
          <Segmented options={TYPE_OPTIONS} value={form.type} onChange={changeType} fullWidth />

          <div className="form-grid form-grid-2">
            <Field label="Descrição" className="span-2">
              <Input
                value={form.description}
                onChange={(event) => set('description', event.target.value)}
                placeholder={form.type === 'income' ? 'Ex.: Salário, freelance...' : form.type === 'transfer' ? 'Ex.: Transferência para poupança' : 'Ex.: Mercado, aluguel, farmácia...'}
                autoComplete="off"
              />
            </Field>
            <Field label={installments > 1 ? 'Valor de cada parcela' : 'Valor'} hint={installments > 1 ? `Total da compra: ${brl(totalPurchase)}` : undefined}>
              <div className="money-input">
                <span>R$</span>
                <input
                  className="input"
                  inputMode="decimal"
                  value={form.amount}
                  onChange={(event) => set('amount', event.target.value.replace(/[^0-9.,]/g, ''))}
                  placeholder="0,00"
                />
              </div>
            </Field>
            <Field label="Data">
              <Input type="date" value={form.date} onChange={(event) => set('date', event.target.value)} />
            </Field>
          </div>

          <div className="form-grid form-grid-2">
            <Field label={form.type === 'transfer' ? 'Conta de origem' : 'Conta ou cartão'}>
              <Select value={form.accountId} onChange={(event) => changeAccount(event.target.value)}>
                <option value="">Selecione</option>
                <optgroup label="Contas">
                  {accounts.filter((a) => a.type !== 'credit_card').map((a) => (
                    <option key={a.id} value={a.id}>{a.name}{a.shared ? ' · compartilhada' : ''}</option>
                  ))}
                </optgroup>
                <optgroup label="Cartões">
                  {accounts.filter((a) => a.type === 'credit_card').map((a) => (
                    <option key={a.id} value={a.id}>{a.name}{a.closed ? ' · arquivado' : ''}</option>
                  ))}
                </optgroup>
              </Select>
            </Field>

            {form.type === 'transfer' ? (
              <>
                {transferMembers.length > 0 && (
                  <Field label="Transferir para" hint={form.transferToUserId ? undefined : 'Entre as minhas contas'}>
                    <Select value={form.transferToUserId} onChange={(event) => changeTransferTarget(event.target.value)}>
                      <option value="">Minhas contas</option>
                      {transferMembers.map((member) => (
                        <option key={member.id} value={member.id}>{member.name}</option>
                      ))}
                    </Select>
                  </Field>
                )}
                <Field
                  label="Conta de destino"
                  className={transferMembers.length > 0 ? 'span-2' : undefined}
                >
                  <Select value={form.transferAccountId} onChange={(event) => set('transferAccountId', event.target.value)}>
                    <option value="">Selecione</option>
                    {form.transferToUserId ? (
                      <optgroup label={`Contas de ${transferTarget?.name || 'membro'}`}>
                        {visibleDestinations.map((a) => (
                          <option key={a.id} value={a.id}>{a.name}</option>
                        ))}
                      </optgroup>
                    ) : (
                      <>
                        <optgroup label="Minhas contas">
                          {visibleDestinations.filter((a) => !a.shared).map((a) => (
                            <option key={a.id} value={a.id}>{a.name}</option>
                          ))}
                        </optgroup>
                        <optgroup label="Compartilhadas">
                          {visibleDestinations.filter((a) => a.shared).map((a) => (
                            <option key={a.id} value={a.id}>{a.name}</option>
                          ))}
                        </optgroup>
                      </>
                    )}
                  </Select>
                </Field>
              </>
            ) : (
              <Field label="Categoria">
                <Select value={form.categoryId} onChange={(event) => set('categoryId', event.target.value)}>
                  <option value="">Sem categoria</option>
                  {visibleCategories.map((category) => (
                    <option key={category.id} value={category.id}>{category.name}</option>
                  ))}
                </Select>
              </Field>
            )}
          </div>

          {account?.type === 'credit_card' && form.type === 'expense' && (
            <div className="inline-note">
              <CreditCard size={17} />
              <div>
                <strong>Compra no {account.name}</strong>
                <span>
                  Vai para a fatura de {formatMonth(invoiceHint)}.
                  {account.closingDay ? ` Fechamento dia ${account.closingDay}.` : ' Configure o fechamento em Contas para calcular a fatura automaticamente.'}
                </span>
              </div>
            </div>
          )}

          {form.type !== 'transfer' && (
            <div className="form-grid form-grid-2">
              <Field label="Situação">
                <Select value={form.status} onChange={(event) => set('status', event.target.value)}>
                  <option value="paid">Pago / recebido</option>
                  <option value="pending">Pendente</option>
                </Select>
              </Field>
              {form.type === 'expense' && !editing && (
                <Field label="Parcelas" hint={installments > 1 ? `${installments}× de ${brl(amountNumber)}` : 'Compra à vista'}>
                  <Input
                    type="number"
                    min="1"
                    max="120"
                    value={form.installments}
                    onChange={(event) => set('installments', Math.max(1, Math.min(120, Number(event.target.value) || 1)))}
                  />
                </Field>
              )}
              {form.type === 'expense' && editing && (
                <Field label="Fixa?">
                  <Toggle
                    checked={form.isFixed}
                    onChange={(value) => set('isFixed', value)}
                    label="Despesa fixa"
                    description="Marca este lançamento como despesa recorrente."
                  />
                </Field>
              )}
            </div>
          )}

          {form.type === 'expense' && !editing && installments === 1 && (
            <Toggle
              checked={form.isFixed}
              onChange={(value) => set('isFixed', value)}
              label="Despesa fixa"
              description="Identifica o gasto como fixo nos relatórios. Para lançar automaticamente todo mês, use Despesas fixas."
            />
          )}

          {form.type !== 'transfer' && members.length > 1 && (
            <div className="share-box">
              <Field
                label="Onde este lançamento aparece"
                hint={form.shared
                  ? 'Todos os membros do espaço financeiro veem este lançamento — na lista de lançamentos e nos relatórios do espaço.'
                  : 'Somente você vê este lançamento na sua parte.'}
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
                          Todo mundo no espaço vê este lançamento e ele conta nos relatórios do espaço,
                          mas ninguém deve nada para ninguém.
                        </span>
                      </div>
                    </div>
                  ) : (
                    <>
                      <Field
                        label="Dividir com"
                        hint="Quem entra na divisão. Quem não estiver marcado apenas vê o lançamento (parte R$ 0,00)."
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

          <Field label="Observações" optional>
            <Textarea
              rows={2}
              value={form.notes}
              onChange={(event) => set('notes', event.target.value)}
              placeholder="Detalhes, referência, estabelecimento..."
            />
          </Field>

          {error && <div className="form-error"><CircleAlert size={17} /> {error}</div>}
        </form>
      </Modal>

      <ConfirmDialog
        open={deleteScope === 'single'}
        onClose={() => setDeleteScope(null)}
        onConfirm={() => remove()}
        loading={deleting}
        danger
        title="Excluir lançamento"
        confirmLabel="Excluir"
        message={editing?.installmentGroupId
          ? 'Excluir somente esta parcela? As demais continuam ativas.'
          : 'Este lançamento será removido permanentemente.'}
      />

      <ConfirmDialog
        open={deleteScope === 'series'}
        onClose={() => setDeleteScope(null)}
        onConfirm={() => remove()}
        loading={deleting}
        danger
        title="Excluir compra parcelada"
        confirmLabel="Excluir todas"
        message={`Todas as ${editing?.installmentTotal || ''} parcelas desta compra serão removidas, inclusive as já pagas.`}
      />

      <Modal
        open={deleteScope === 'choose'}
        onClose={() => setDeleteScope(null)}
        title="Excluir compra parcelada"
        subtitle={`Esta compra tem ${editing?.installmentTotal || ''} parcelas. O que deseja excluir?`}
        size="sm"
      >
        <div className="delete-options">
          <button type="button" onClick={() => setDeleteScope('single')}>
            <strong>Somente esta parcela</strong>
            <span>As outras parcelas continuam nos próximos meses.</span>
          </button>
          <button type="button" className="is-danger" onClick={() => setDeleteScope('series')}>
            <strong>Todas as parcelas</strong>
            <span>Remove a compra inteira, inclusive parcelas já pagas.</span>
          </button>
        </div>
      </Modal>
    </>
  );
}
