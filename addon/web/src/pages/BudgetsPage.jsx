import { useMemo, useState } from 'react';
import { useUi } from '../context/UiContext';
import { useApi } from '../hooks/useApi';
import { api } from '../lib/api';
import { addMonths, brl, cn, formatMonth } from '../lib/format';
import {
  Badge, Button, Card, CardHeader, CategoryBadge, ConfirmDialog, EmptyState, IconButton,
  PageIntro, Progress, StatCard
} from '../components/ui';
import {
  Copy, Pencil, PiggyBank, Plus, Target, Trash2, Users, Wallet
} from '../components/icons';
import { ErrorBlock, LoadingBlock } from '../components/common';
import { BudgetModal } from '../components/BudgetModal';

export default function BudgetsPage() {
  const { month, toast } = useUi();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [presetCategory, setPresetCategory] = useState('');
  const [deleting, setDeleting] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [copying, setCopying] = useState(false);

  const { data, loading, error, reload } = useApi(`/budgets?month=${month}`);
  const { data: categoriesData } = useApi('/categories');
  const categories = categoriesData?.categories || [];
  const budgets = data?.budgets || [];
  const totals = data?.totals || {};
  const canManageHousehold = data?.canManageHousehold;

  const overallPercent = totals.planned > 0 ? Math.min(999, (totals.spent / totals.planned) * 100) : 0;

  const unbudgeted = useMemo(() => {
    const used = new Set(budgets.filter((b) => b.scope === 'personal').map((b) => b.categoryId));
    return categories.filter((category) => category.kind === 'expense' && !used.has(category.id));
  }, [budgets, categories]);

  const refresh = () => {
    window.dispatchEvent(new CustomEvent('cf:refresh'));
    reload(true);
  };

  const openCreate = (categoryId = '') => {
    setEditing(null);
    setPresetCategory(categoryId);
    setModalOpen(true);
  };

  const editBudget = (budget) => {
    setEditing(budget);
    setPresetCategory('');
    setModalOpen(true);
  };

  const copyPrevious = async () => {
    setCopying(true);
    try {
      const result = await api.post('/budgets/copy', {
        toMonth: month,
        fromMonth: addMonths(month, -1)
      });
      toast(result.copied > 0 ? `${result.copied} orçamento(s) copiado(s) do mês anterior.` : 'Nada novo para copiar.', result.copied > 0 ? 'success' : 'info');
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setCopying(false);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setDeleteLoading(true);
    try {
      await api.del(`/budgets/${deleting.id}`);
      toast('Orçamento removido.');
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
        title="Orçamentos"
        description={`Defina limites por categoria para ${formatMonth(month)} e acompanhe o ritmo dos seus gastos.`}
        actions={(
          <>
            <Button variant="secondary" icon={Copy} loading={copying} onClick={copyPrevious}>Copiar mês anterior</Button>
            <Button icon={Plus} onClick={() => openCreate()}>Novo orçamento</Button>
          </>
        )}
      />

      <div className="stat-grid stat-grid-4">
        <StatCard label="Planejado" value={brl(totals.planned)} icon={Target} tone="accent" hint={`${budgets.length} categoria(s)`} />
        <StatCard label="Gasto até agora" value={brl(totals.spent)} icon={Wallet} tone="expense" hint={`${Math.round(overallPercent)}% do planejado`} />
        <StatCard
          label="Disponível"
          value={brl(totals.remaining)}
          icon={PiggyBank}
          tone={totals.remaining < 0 ? 'expense' : 'income'}
          hint={totals.remaining < 0 ? 'Orçamento excedido' : 'Ainda pode gastar'}
        />
        <StatCard label="Categorias sem limite" value={unbudgeted.length} icon={Target} hint="Defina um teto para elas" />
      </div>

      <Card>
        <CardHeader
          title="Progresso geral"
          subtitle={`${brl(totals.spent)} de ${brl(totals.planned)} planejados`}
          action={<Badge tone={overallPercent > 100 ? 'danger' : overallPercent > 80 ? 'warning' : 'positive'}>{Math.round(overallPercent)}% usado</Badge>}
        />
        <div className="budget-overall">
          <Progress value={overallPercent} height={12} />
          <div className="budget-overall-legend">
            <span><i className="dot tone-income" />{brl(totals.spent)} gastos</span>
            <span><i className="dot tone-muted" />{brl(Math.max(0, totals.remaining))} disponíveis</span>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Orçamentos por categoria"
          subtitle={`Limites de ${formatMonth(month)}`}
          action={<Button size="sm" variant="secondary" icon={Plus} onClick={() => openCreate()}>Adicionar</Button>}
        />
        {budgets.length ? (
          <div className="budget-list">
            {budgets.map((budget) => {
              const over = budget.percent > 100;
              return (
                <div className={cn('budget-row', over && 'is-over')} key={budget.id}>
                  <div className="budget-row-head">
                    <CategoryBadge category={{ name: budget.categoryName, color: budget.categoryColor, icon: budget.categoryIcon }} />
                    <div className="budget-row-badges">
                      {budget.scope === 'household' && <Badge tone="soft"><Users size={12} /> Do espaço</Badge>}
                      <span className={cn('budget-percent', over && 'is-over')}>{Math.round(budget.percent)}%</span>
                    </div>
                  </div>
                  <Progress value={budget.percent} height={8} />
                  <div className="budget-row-foot">
                    <span><strong>{brl(budget.spent)}</strong> gastos de {brl(budget.amount)}</span>
                    <span className={over ? 'text-danger' : 'text-positive'}>
                      {over ? `${brl(Math.abs(budget.remaining))} acima do limite` : `${brl(budget.remaining)} restantes`}
                    </span>
                  </div>
                  <div className="budget-row-actions">
                    <IconButton icon={Pencil} size="sm" label="Editar orçamento" onClick={() => editBudget(budget)} />
                    <IconButton icon={Trash2} size="sm" label="Remover orçamento" onClick={() => setDeleting(budget)} />
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyState
            icon={Target}
            title="Nenhum orçamento neste mês"
            description="Comece definindo limites para as categorias que mais pesam no seu bolso."
            action={<Button icon={Plus} onClick={() => openCreate()}>Criar orçamento</Button>}
          />
        )}
      </Card>

      {unbudgeted.length > 0 && (
        <Card>
          <CardHeader title="Categorias sem orçamento" subtitle="Clique para definir um limite rapidamente" />
          <div className="category-chip-grid">
            {unbudgeted.map((category) => (
              <button type="button" className="category-chip" key={category.id} onClick={() => openCreate(category.id)}>
                <CategoryBadge category={category} size="sm" />
                <Plus size={14} />
              </button>
            ))}
          </div>
        </Card>
      )}

      <BudgetModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        budget={editing}
        month={month}
        categories={categories}
        canManageHousehold={canManageHousehold}
        defaultCategoryId={presetCategory}
        onSaved={refresh}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        loading={deleteLoading}
        danger
        title="Remover orçamento"
        confirmLabel="Remover"
        message={`O limite de "${deleting?.categoryName || ''}" será removido de ${formatMonth(month)}. Os lançamentos não são afetados.`}
      />
    </div>
  );
}
