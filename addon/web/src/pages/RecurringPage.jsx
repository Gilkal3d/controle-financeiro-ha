import { useMemo, useState } from 'react';
import { useUi } from '../context/UiContext';
import { useApi } from '../hooks/useApi';
import { api } from '../lib/api';
import { brl, cn, formatDate, formatMonth, frequencyLabel, relativeDue } from '../lib/format';
import {
  Avatar, AvatarGroup, Badge, Button, Card, CardHeader, CategoryBadge, ConfirmDialog,
  EmptyState, IconButton, PageIntro, StatCard
} from '../components/ui';
import {
  CalendarDays, Check, HandCoins, Pencil, Plus, Receipt, RefreshCw, Repeat, Trash2, TrendingUp, Wallet
} from '../components/icons';
import { ErrorBlock, LoadingBlock, TxList } from '../components/common';
import { RecurrenceModal } from '../components/RecurrenceModal';
import { PayFixedModal } from '../components/PayFixedModal';

function monthlyEquivalent(recurrence) {
  const amount = Number(recurrence.amount) || 0;
  const interval = Math.max(1, Number(recurrence.interval) || 1);
  if (recurrence.frequency === 'weekly') return (amount * 52) / 12 / interval;
  if (recurrence.frequency === 'yearly') return amount / 12 / interval;
  return amount / interval;
}

export default function RecurringPage() {
  const { month, toast, openTransaction } = useUi();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [payTarget, setPayTarget] = useState(null);

  const { data, loading, error, reload } = useApi('/recurrences');
  const { data: summaryData, reload: reloadSummary } = useApi(`/recurrences/summary?month=${month}`);
  const { data: accountsData } = useApi(`/accounts?month=${month}`);
  const { data: categoriesData } = useApi('/categories');

  const recurrences = data?.recurrences || [];
  const members = data?.members || [];
  const accounts = accountsData?.accounts || [];
  const categories = categoriesData?.categories || [];
  const summary = summaryData || {};

  const active = recurrences.filter((r) => r.active);
  const visible = showInactive ? recurrences : active;
  const inactiveCount = recurrences.length - active.length;

  const totals = useMemo(() => {
    const expenses = active.filter((r) => r.type === 'expense');
    const incomes = active.filter((r) => r.type === 'income');
    return {
      monthlyExpense: expenses.reduce((sum, r) => sum + monthlyEquivalent(r), 0),
      monthlyIncome: incomes.reduce((sum, r) => sum + monthlyEquivalent(r), 0),
      expenseCount: expenses.length,
      incomeCount: incomes.length
    };
  }, [active]);

  const refresh = () => {
    window.dispatchEvent(new CustomEvent('cf:refresh'));
    reload();
    reloadSummary(true);
  };

  const processNow = async () => {
    setProcessing(true);
    try {
      const result = await api.post('/recurrences/process');
      toast(
        result.created > 0
          ? `${result.created} lançamento(s) gerado(s) a partir das recorrências.`
          : 'Tudo em dia: nenhuma recorrência vencida.',
        result.created > 0 ? 'success' : 'info'
      );
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setProcessing(false);
    }
  };

  const toggleActive = async (recurrence) => {
    try {
      await api.put(`/recurrences/${recurrence.id}`, { active: !recurrence.active });
      toast(recurrence.active ? 'Recorrência pausada.' : 'Recorrência reativada.');
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setDeleteLoading(true);
    try {
      const result = await api.del(`/recurrences/${deleting.id}`);
      toast(result.archived ? 'Recorrência encerrada. O histórico foi mantido.' : 'Recorrência excluída.');
      setDeleting(null);
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setDeleteLoading(false);
    }
  };

  if (loading && !data) return <LoadingBlock cards={4} />;
  if (error && !data) return <ErrorBlock error={error} onRetry={reload} />;

  return (
    <div className="page-stack">
      <PageIntro
        eyebrow="Planejamento"
        title="Despesas fixas"
        description="Cadastre contas recorrentes uma vez e deixe o Fluxo lançar todo mês para você."
        actions={(
          <>
            {Number(summary.pendingFixedCount) > 0 && (
              <Button
                variant="secondary"
                icon={HandCoins}
                onClick={() => setPayTarget({
                  kind: 'month',
                  month,
                  total: summary.pendingFixed,
                  count: summary.pendingFixedCount
                })}
              >
                Pagar fixas · {brl(summary.pendingFixed)}
              </Button>
            )}
            <Button variant="secondary" icon={RefreshCw} loading={processing} onClick={processNow}>Processar agora</Button>
            <Button icon={Plus} onClick={() => { setEditing(null); setModalOpen(true); }}>Nova recorrência</Button>
          </>
        )}
      />

      <div className="stat-grid stat-grid-4">
        <StatCard
          label="Custo fixo mensal"
          value={brl(totals.monthlyExpense)}
          icon={Repeat}
          tone="expense"
          hint={`${totals.expenseCount} despesa(s) ativa(s)`}
        />
        <StatCard
          label="Ganhos recorrentes"
          value={brl(totals.monthlyIncome)}
          icon={TrendingUp}
          tone="income"
          hint={`${totals.incomeCount} receita(s) ativa(s)`}
        />
        <StatCard
          label="Fixas já lançadas"
          value={brl(summary.totalFixed)}
          icon={Receipt}
          tone="warning"
          hint={`Em ${formatMonth(month)}`}
        />
        <StatCard
          label="Recorrências ativas"
          value={active.length}
          icon={CalendarDays}
          hint={`${inactiveCount} pausada(s)`}
        />
      </div>

      <div className="grid-2">
        <Card>
          <CardHeader
            title="Modelos de recorrência"
            subtitle="Contas que se repetem automaticamente"
            action={inactiveCount > 0 ? (
              <Button size="sm" variant="ghost" onClick={() => setShowInactive((value) => !value)}>
                {showInactive ? 'Ocultar pausadas' : `Ver pausadas (${inactiveCount})`}
              </Button>
            ) : null}
          />

          {!visible.length ? (
            <EmptyState
              icon={Repeat}
              title={active.length ? 'Nada ativo por enquanto' : 'Nenhuma recorrência cadastrada'}
              description="Aluguel, internet, energia, assinaturas… cadastre uma vez e nunca esqueça."
              action={<Button icon={Plus} onClick={() => { setEditing(null); setModalOpen(true); }}>Criar recorrência</Button>}
            />
          ) : (
            <div className="recurrence-list">
              {visible.map((recurrence) => {
                // Quem realmente divide: divisão explícita gravada ou, em
                // recorrências antigas, os participantes gravados.
                const splitterIds = recurrence.shareValues
                  ? recurrence.shareValues.filter((share) => Number(share.amount) > 0).map((share) => share.userId)
                  : (recurrence.participants || []);
                const avatarIds = splitterIds.length ? splitterIds : [recurrence.userId];
                return (
                <div className={cn('recurrence-row', !recurrence.active && 'is-paused')} key={recurrence.id}>
                  <span
                    className="recurrence-icon"
                    style={recurrence.categoryColor
                      ? { background: `color-mix(in srgb, ${recurrence.categoryColor} 15%, transparent)`, color: recurrence.categoryColor }
                      : undefined}
                  >
                    <Repeat size={18} />
                  </span>
                  <span className="recurrence-main">
                    <span className="recurrence-title">
                      <strong>{recurrence.description}</strong>
                      {!recurrence.active && <Badge tone="neutral">Pausada</Badge>}
                      {recurrence.visibility === 'shared' && <Badge tone="soft">Espaço inteiro</Badge>}
                    </span>
                    <span className="recurrence-meta">
                      <span>{frequencyLabel(recurrence.frequency, recurrence.interval)}</span>
                      {recurrence.categoryName && <span>{recurrence.categoryName}</span>}
                      {recurrence.accountName && <span>{recurrence.accountName}</span>}
                      <span>Próxima: {formatDate(recurrence.nextDate)} · {relativeDue(recurrence.nextDate)}</span>
                    </span>
                    {recurrence.visibility === 'shared' && (
                      <span className="recurrence-participants">
                        <AvatarGroup
                          users={avatarIds.map((id) => members.find((m) => m.id === id) || { id, name: 'Membro' })}
                          size={22}
                        />
                        <small>
                          {splitterIds.length > 1
                            ? `dividida entre ${splitterIds.length} pessoas`
                            : 'sem divisão · só quem paga assume'}
                        </small>
                      </span>
                    )}
                  </span>
                  <span className="recurrence-amount">
                    <strong className={recurrence.type === 'income' ? 'text-positive' : undefined}>
                      {recurrence.type === 'income' ? '+' : '−'}{brl(recurrence.amount)}
                    </strong>
                    <small>{brl(monthlyEquivalent(recurrence))} / mês</small>
                  </span>
                  <span className="recurrence-actions">
                    {recurrence.type === 'expense' && recurrence.active && (
                      <Button
                        size="sm"
                        variant="soft"
                        icon={HandCoins}
                        onClick={() => setPayTarget({
                          kind: 'recurrence',
                          recurrence,
                          label: recurrence.description,
                          total: recurrence.amount
                        })}
                      >
                        Pagar
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant={recurrence.active ? 'ghost' : 'soft'}
                      onClick={() => toggleActive(recurrence)}
                    >
                      {recurrence.active ? 'Pausar' : 'Reativar'}
                    </Button>
                    <IconButton icon={Pencil} size="sm" label="Editar" onClick={() => { setEditing(recurrence); setModalOpen(true); }} />
                    <IconButton icon={Trash2} size="sm" label="Excluir" onClick={() => setDeleting(recurrence)} />
                  </span>
                </div>
                );
              })}
            </div>
          )}
        </Card>

        <div className="stack">
          <Card>
            <CardHeader title="Lançamentos fixos do mês" subtitle={formatMonth(month)} />
            {summary.fixed?.length ? (
              <TxList
                transactions={summary.fixed.map((item) => ({
                  ...item,
                  id: item.id,
                  description: item.description,
                  amount: item.amount,
                  date: item.date,
                  status: item.status,
                  category: item.categoryName ? { name: item.categoryName, color: item.categoryColor, icon: 'repeat' } : null,
                  account: item.accountName ? { name: item.accountName } : null
                }))}
                onSelect={(tx) => {
                  const original = summary.fixed.find((item) => item.id === tx.id);
                  if (original) {
                    // Carrega o lançamento completo para edição.
                    api.get(`/transactions/${original.id}`)
                      .then((res) => openTransaction(res.transaction))
                      .catch((err) => toast(err.message, 'error'));
                  }
                }}
                renderTrailing={(tx) => (
                  tx.status === 'pending' && tx.type === 'expense' ? (
                    <Button
                      size="sm"
                      variant="soft"
                      icon={HandCoins}
                      onClick={(event) => {
                        event.stopPropagation();
                        setPayTarget({
                          kind: 'transactions',
                          ids: [tx.id],
                          label: tx.description,
                          total: tx.amount,
                          count: 1
                        });
                      }}
                    >
                      Pagar
                    </Button>
                  ) : null
                )}
                emptyTitle="Nenhuma despesa fixa lançada"
                emptyDescription="As recorrências processadas aparecem aqui."
                compact
              />
            ) : (
              <EmptyState
                icon={Receipt}
                title="Nenhuma despesa fixa neste mês"
                description="Cadastre recorrências ou marque lançamentos como fixos."
                compact
              />
            )}
          </Card>

          <Card className="info-card">
            <div className="info-card-icon"><RefreshCw size={20} /></div>
            <div>
              <strong>Como funciona o processamento</strong>
              <p>
                O Fluxo verifica as recorrências vencidas ao abrir o app e também quando você clica em
                “Processar agora”. Cada vencimento gera um lançamento único, sem duplicar meses já processados.
              </p>
            </div>
          </Card>
        </div>
      </div>

      <RecurrenceModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        recurrence={editing}
        accounts={accounts}
        categories={categories}
        members={members}
        onSaved={refresh}
      />

      <PayFixedModal
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        target={payTarget}
        accounts={accounts}
        month={month}
        onPaid={refresh}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        loading={deleteLoading}
        danger
        title="Encerrar recorrência"
        confirmLabel="Encerrar"
        message={`"${deleting?.description || ''}" deixará de gerar novos lançamentos. Os lançamentos já criados são mantidos.`}
      />
    </div>
  );
}
