import { useEffect, useState } from 'react';
import { useUi } from '../context/UiContext';
import { useApi } from '../hooks/useApi';
import { api } from '../lib/api';
import { brl, cn, formatDate, formatMonth, percentOf } from '../lib/format';
import {
  Badge, Button, Card, CardHeader, CategoryBadge, EmptyState, PageIntro, Progress, StatCard
} from '../components/ui';
import {
  AccountBars, CashflowChart, CategoryDonut, DailyChart, MemberBars
} from '../components/charts';
import {
  ChartPie, CreditCard, Download, PiggyBank, Printer, Target, TrendingUp, Wallet
} from '../components/icons';
import { ErrorBlock, LoadingBlock, ScopeSwitch } from '../components/common';

export default function ReportsPage() {
  const { month, toast, openTransaction } = useUi();
  const [scope, setScope] = useState(() => localStorage.getItem('cf.scope') || 'me');
  const { data, loading, error, reload } = useApi(`/reports/summary?month=${month}&scope=${scope}`);

  useEffect(() => {
    localStorage.setItem('cf.scope', scope);
  }, [scope]);

  if (loading && !data) return <LoadingBlock cards={4} />;
  if (error && !data) return <ErrorBlock error={error} onRetry={reload} />;
  if (!data) return null;

  const summary = data.summary || {};
  const previous = summary.previous || {};
  const budgets = data.budgets?.items || [];
  const byCategory = data.byCategory || [];

  const exportCsv = async () => {
    try {
      await api.download(`/reports/export.csv?month=${month}`, `lancamentos-${month}.csv`);
      toast('Planilha exportada.');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const openTopExpense = async (item) => {
    try {
      const result = await api.get(`/transactions/${item.id}`);
      openTransaction(result.transaction);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="page-stack report-page">
      <PageIntro
        eyebrow="Análises"
        title="Relatórios"
        description={`Um raio-x das suas finanças em ${formatMonth(month)}.`}
        actions={(
          <>
            <ScopeSwitch value={scope} onChange={setScope} />
            <Button variant="secondary" icon={Download} onClick={exportCsv}>Exportar CSV</Button>
            <Button variant="secondary" icon={Printer} onClick={() => window.print()}>Imprimir</Button>
          </>
        )}
      />

      <div className="stat-grid stat-grid-4">
        <StatCard
          label="Receitas"
          value={brl(summary.income)}
          icon={TrendingUp}
          tone="income"
          delta={summary.incomeChange}
          hint="vs. mês anterior"
        />
        <StatCard
          label="Despesas"
          value={brl(summary.expenses)}
          icon={Wallet}
          tone="expense"
          delta={summary.expenseChange}
          hint="vs. mês anterior"
        />
        <StatCard
          label="Saldo do mês"
          value={brl(summary.net)}
          icon={CreditCard}
          tone={summary.net < 0 ? 'expense' : 'accent'}
          hint={`${summary.count || 0} lançamento(s)`}
        />
        <StatCard
          label="Taxa de economia"
          value={`${Math.round(Number(summary.savingsRate) || 0)}%`}
          icon={PiggyBank}
          tone="accent"
          hint={`${brl(summary.net)} guardados`}
        />
      </div>

      <div className="grid-2-1">
        <Card>
          <CardHeader
            title="Fluxo dos últimos 12 meses"
            subtitle="Comparativo entre receitas, despesas e saldo"
            action={(
              <div className="chart-legend">
                <span><i className="dot tone-income" />Receitas</span>
                <span><i className="dot tone-expense" />Despesas</span>
                <span><i className="dot tone-gold" />Saldo</span>
              </div>
            )}
          />
          <CashflowChart data={data.trend} height={300} />
        </Card>

        <Card>
          <CardHeader title="Composição das despesas" subtitle="Participação por categoria" />
          <CategoryDonut data={byCategory} total={summary.expenses} height={260} />
        </Card>
      </div>

      <div className="grid-3">
        <Card className="comparison-card">
          <CardHeader title="Comparativo mensal" subtitle="Este mês contra o anterior" />
          <div className="comparison-list">
            <div>
              <span>Receitas</span>
              <strong>{brl(summary.income)}</strong>
              <small>antes {brl(previous.income)}</small>
            </div>
            <div>
              <span>Despesas</span>
              <strong>{brl(summary.expenses)}</strong>
              <small>antes {brl(previous.expenses)}</small>
            </div>
            <div>
              <span>Saldo</span>
              <strong className={summary.net < 0 ? 'text-danger' : 'text-positive'}>{brl(summary.net)}</strong>
              <small>antes {brl(previous.net)}</small>
            </div>
          </div>
          <div className="comparison-note">
            <span>Fixas</span><strong>{brl(summary.fixed)}</strong>
            <span>Variáveis</span><strong>{brl(summary.variable)}</strong>
            <span>Pendentes</span><strong>{brl(summary.pending)}</strong>
          </div>
        </Card>

        <Card>
          <CardHeader title="Gastos por conta" subtitle="Onde as despesas foram lançadas" />
          <AccountBars data={data.byAccount || []} height={220} />
        </Card>

        <Card>
          <CardHeader title="Divisão entre membros" subtitle="Parte de cada pessoa nas despesas compartilhadas" />
          <MemberBars data={data.byMember || []} height={220} />
        </Card>
      </div>

      <Card>
        <CardHeader title="Fluxo diário" subtitle="Receitas e despesas ao longo do mês" />
        <DailyChart data={data.daily || []} height={240} />
      </Card>

      <div className="grid-2">
        <Card>
          <CardHeader
            title="Detalhamento por categoria"
            subtitle={`${byCategory.length} categoria(s) com gastos`}
            action={<Badge tone="soft">{brl(summary.expenses)}</Badge>}
          />
          {byCategory.length ? (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Categoria</th>
                    <th>Lançamentos</th>
                    <th>Total</th>
                    <th>Participação</th>
                  </tr>
                </thead>
                <tbody>
                  {byCategory.map((category) => (
                    <tr key={category.id || category.name}>
                      <td><CategoryBadge category={category} size="sm" /></td>
                      <td>{category.count}</td>
                      <td><strong>{brl(category.total)}</strong></td>
                      <td>
                        <div className="table-progress">
                          <Progress value={percentOf(category.total, summary.expenses)} height={6} />
                          <span>{Math.round(percentOf(category.total, summary.expenses))}%</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState icon={ChartPie} title="Sem despesas no período" description="As categorias aparecem aqui quando houver gastos." compact />
          )}
        </Card>

        <Card>
          <CardHeader title="Maiores despesas" subtitle="Os lançamentos que mais pesaram no mês" />
          {data.topExpenses?.length ? (
            <div className="top-expense-list">
              {data.topExpenses.map((item, index) => (
                <button type="button" className="top-expense" key={item.id} onClick={() => openTopExpense(item)}>
                  <span className="top-expense-rank">{index + 1}</span>
                  <span className="top-expense-main">
                    <strong>{item.description}</strong>
                    <small>{formatDate(item.date, { year: false })} · {item.categoryName}</small>
                  </span>
                  <span className="top-expense-amount">
                    <strong>{brl(item.amount)}</strong>
                    {item.fullAmount !== item.amount && <small>total {brl(item.fullAmount)}</small>}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <EmptyState icon={Wallet} title="Sem despesas" description="Nenhuma despesa registrada neste mês." compact />
          )}
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Orçamentos do mês"
          subtitle={`${brl(data.budgets?.totals?.spent || 0)} gastos de ${brl(data.budgets?.totals?.planned || 0)} planejados`}
          action={<Badge tone={(data.budgets?.totals?.remaining || 0) < 0 ? 'danger' : 'positive'}>{brl(data.budgets?.totals?.remaining || 0)} disponíveis</Badge>}
        />
        {budgets.length ? (
          <div className="budget-list is-compact">
            {budgets.map((budget) => (
              <div className={cn('budget-row', budget.percent > 100 && 'is-over')} key={budget.id}>
                <div className="budget-row-head">
                  <CategoryBadge category={{ name: budget.categoryName, color: budget.categoryColor, icon: budget.categoryIcon }} size="sm" />
                  <span className={cn('budget-percent', budget.percent > 100 && 'is-over')}>{Math.round(budget.percent)}%</span>
                </div>
                <Progress value={budget.percent} height={7} />
                <div className="budget-row-foot">
                  <span>{brl(budget.spent)} de {brl(budget.amount)}</span>
                  <span className={budget.remaining < 0 ? 'text-danger' : 'text-positive'}>
                    {budget.remaining < 0 ? `${brl(Math.abs(budget.remaining))} acima` : `${brl(budget.remaining)} restantes`}
                  </span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState icon={Target} title="Sem orçamentos definidos" description="Crie limites por categoria para acompanhar o planejado." compact />
        )}
      </Card>
    </div>
  );
}
