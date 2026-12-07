import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useUi } from '../context/UiContext';
import { useApi } from '../hooks/useApi';
import { brl, cn, firstName, formatDate, formatMonth, greeting, relativeDue } from '../lib/format';
import {
  Avatar, Badge, Button, Card, CardHeader, CategoryBadge, EmptyState, PageIntro,
  Progress, StatCard
} from '../components/ui';
import {
  AccountBars, CashflowChart, CategoryDonut, MemberBars
} from '../components/charts';
import {
  ArrowRight, CalendarDays, Clock, CreditCard, HandCoins, Plus,
  Repeat, Target, TrendingUp, Users, Wallet
} from '../components/icons';
import { ErrorBlock, LoadingBlock, ScopeSwitch, TxList } from '../components/common';

export default function DashboardPage({ navigate }) {
  const { user, activeHousehold } = useAuth();
  const { month, setMonth, openTransaction } = useUi();
  const [scope, setScope] = useState(() => localStorage.getItem('cf.scope') || 'me');
  const { data, loading, error, reload } = useApi(`/reports/dashboard?month=${month}&scope=${scope}`);

  useEffect(() => {
    localStorage.setItem('cf.scope', scope);
  }, [scope]);

  if (loading && !data) return <LoadingBlock cards={4} />;
  if (error && !data) return <ErrorBlock error={error} onRetry={reload} />;
  if (!data) return null;

  const summary = data.summary || {};
  const budgets = data.budgets?.items || [];
  const upcoming = data.upcoming || [];
  const cards = data.accounts?.cards || [];
  const recent = data.recent || [];
  const shared = data.shared || { mine: [], summary: {} };
  const totals = data.accounts?.totals || {};
  const nextRecurrences = data.recurrences?.next || [];
  const negative = Number(summary.net) < 0;

  return (
    <div className="page-stack">
      <PageIntro
        eyebrow={`${greeting()}, ${firstName(user?.name) || 'bem-vindo'}`}
        title="Seu mês em perspectiva"
        description={`${formatMonth(month)} · ${activeHousehold?.name || 'seu espaço'}`}
        actions={<ScopeSwitch value={scope} onChange={setScope} />}
      />

      <Card className="dashboard-hero">
        <div className="hero-main">
          <span className="hero-eyebrow">Saldo do mês</span>
          <strong className={cn('hero-value', negative ? 'is-negative' : 'is-positive')}>
            {summary.net < 0 ? '−' : ''}{brl(Math.abs(Number(summary.net) || 0))}
          </strong>
          <p>
            {negative
              ? 'As despesas passaram das receitas neste mês. Ajuste o ritmo nos próximos dias.'
              : `Você manteve ${brl(summary.net)} do que entrou. Continue assim para bater suas metas.`}
          </p>
          <div className="hero-actions">
            <Button icon={Plus} onClick={() => openTransaction()} variant="hero">
              Novo lançamento
            </Button>
            <button type="button" className="hero-link" onClick={() => navigate('reports')}>
              Ver relatório completo <ArrowRight size={15} />
            </button>
          </div>
        </div>
        <div className="hero-side">
          <div className="hero-ring">
            <svg viewBox="0 0 120 120" role="img" aria-label={`Taxa de economia ${summary.savingsRate || 0}%`}>
              <circle cx="60" cy="60" r="50" className="ring-track" />
              <circle
                cx="60"
                cy="60"
                r="50"
                className="ring-value"
                strokeDasharray={`${Math.max(0, Math.min(100, Number(summary.savingsRate) || 0)) * 3.14} 314`}
                transform="rotate(-90 60 60)"
              />
            </svg>
            <span>
              <strong>{Math.round(Number(summary.savingsRate) || 0)}%</strong>
              <small>economia</small>
            </span>
          </div>
          <div className="hero-mini">
            <div>
              <span>Entrou</span>
              <strong>{brl(summary.income)}</strong>
            </div>
            <div>
              <span>Saiu</span>
              <strong>{brl(summary.expenses)}</strong>
            </div>
            <div>
              <span>Lançamentos</span>
              <strong>{summary.count || 0}</strong>
            </div>
          </div>
        </div>
      </Card>

      <div className="stat-grid">
        <StatCard
          label="Receitas do mês"
          value={brl(summary.income)}
          icon={TrendingUp}
          tone="income"
          delta={summary.incomeChange}
          hint="vs. mês anterior"
        />
        <StatCard
          label="Despesas do mês"
          value={brl(summary.expenses)}
          icon={Wallet}
          tone="expense"
          delta={summary.expenseChange}
          hint="vs. mês anterior"
        />
        <StatCard
          label="Falta pagar"
          value={brl(Number(summary.pending) || 0)}
          icon={Clock}
          tone="warning"
          hint={Number(summary.pending) > 0
            ? `${brl(Number(summary.paid) || 0)} já pago de ${brl(summary.expenses)}`
            : 'Tudo pago neste mês'}
        />
        <StatCard
          label="Faturas em aberto"
          value={brl(totals.openInvoices)}
          icon={CreditCard}
          tone="warning"
          hint={`${brl(totals.futureCommitted)} comprometidos`}
        />
      </div>

      <div className="grid-2-1">
        <Card>
          <CardHeader
            title="Evolução do fluxo"
            subtitle="Receitas, despesas e saldo nos últimos 12 meses"
            action={(
              <div className="chart-legend">
                <span><i className="dot tone-income" />Receitas</span>
                <span><i className="dot tone-expense" />Despesas</span>
                <span><i className="dot tone-gold" />Saldo</span>
              </div>
            )}
          />
          <CashflowChart data={data.trend} height={286} />
        </Card>

        <Card>
          <CardHeader
            title="Onde foi o dinheiro"
            subtitle={scope === 'space' ? 'Despesas compartilhadas do espaço' : 'Suas despesas por categoria'}
            action={<Badge tone="soft">{data.byCategory?.length || 0} categorias</Badge>}
          />
          <CategoryDonut
            data={data.byCategory || []}
            total={summary.expenses}
            height={236}
            onSelect={() => navigate('reports')}
          />
        </Card>
      </div>

      <div className="grid-3">
        <Card>
          <CardHeader
            title="Orçamentos"
            subtitle={`${brl(data.budgets?.totals?.spent || 0)} de ${brl(data.budgets?.totals?.planned || 0)}`}
            action={<button type="button" className="link-button" onClick={() => navigate('budgets')}>Gerenciar</button>}
          />
          {budgets.length ? (
            <div className="budget-mini-list">
              {budgets.slice(0, 4).map((budget) => (
                <div className="budget-mini" key={budget.id}>
                  <div className="budget-mini-head">
                    <CategoryBadge category={{ name: budget.categoryName, color: budget.categoryColor, icon: budget.categoryIcon }} size="sm" />
                    <span className={cn('budget-mini-percent', budget.percent > 100 && 'is-over')}>{Math.round(budget.percent)}%</span>
                  </div>
                  <Progress value={budget.percent} height={6} />
                  <div className="budget-mini-foot">
                    <span>{brl(budget.spent)}</span>
                    <span>de {brl(budget.amount)}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={Target}
              title="Nenhum orçamento definido"
              description="Defina limites mensais por categoria para acompanhar seus gastos."
              compact
              action={<Button size="sm" variant="soft" onClick={() => navigate('budgets')}>Criar orçamento</Button>}
            />
          )}
        </Card>

        <Card>
          <CardHeader
            title="Próximos vencimentos"
            subtitle={upcoming.length ? `${upcoming.length} conta(s) para acompanhar` : 'Tudo em dia por aqui'}
            action={<button type="button" className="link-button" onClick={() => navigate('transactions')}>Ver tudo</button>}
          />
          {upcoming.length ? (
            <div className="bill-list">
              {upcoming.slice(0, 4).map((bill) => {
                const overdue = Number(bill.daysUntil) < 0;
                return (
                  <div className="bill-row" key={bill.id}>
                    <span className={cn('bill-date', overdue && 'is-overdue')}>
                      <CalendarDays size={15} />
                      {formatDate(bill.dueDate, { year: false })}
                    </span>
                    <span className="bill-main">
                      <strong>{bill.description}</strong>
                      <small>{bill.accountName}{bill.invoiceMonth ? ` · fatura ${formatMonth(bill.invoiceMonth, { short: true })}` : ''}</small>
                    </span>
                    <span className="bill-amount">
                      <strong>{brl(bill.amount)}</strong>
                      <small className={overdue ? 'text-danger' : undefined}>{relativeDue(bill.dueDate)}</small>
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyState icon={CalendarDays} title="Nada vencendo" description="Você não tem contas pendentes nos próximos dois meses." compact />
          )}
        </Card>

        <Card>
          <CardHeader
            title="Cartões"
            subtitle={`${brl(totals.cardDebt)} de dívida no cartão`}
            action={<button type="button" className="link-button" onClick={() => navigate('cards')}>Faturas</button>}
          />
          {cards.length ? (
            <div className="card-mini-list">
              {cards.slice(0, 3).map((card) => (
                <button
                  type="button"
                  key={card.id}
                  className="card-mini"
                  onClick={() => navigate('cards')}
                >
                  <span className="card-mini-brand" style={{ background: card.color }}>
                    <CreditCard size={16} />
                  </span>
                  <span className="card-mini-main">
                    <strong>{card.name}</strong>
                    <small>{card.currentInvoiceCount || 0} lançamento(s) em aberto</small>
                  </span>
                  <span className="card-mini-amount">
                    <strong>{brl(card.currentInvoice)}</strong>
                    {card.usedPercent != null && <small>{Math.round(card.usedPercent)}% do limite</small>}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={CreditCard}
              title="Nenhum cartão cadastrado"
              description="Adicione seus cartões para controlar faturas e parcelas."
              compact
              action={<Button size="sm" variant="soft" onClick={() => navigate('accounts')}>Adicionar cartão</Button>}
            />
          )}
        </Card>
      </div>

      <div className="grid-2">
        <Card>
          <CardHeader title="Gastos por conta" subtitle="Distribuição das despesas do mês" />
          <AccountBars data={data.byAccount || []} height={234} />
        </Card>
        <Card>
          <CardHeader
            title="Divisão compartilhada"
            subtitle={data.members?.length > 1 ? `Parte de cada pessoa nas despesas compartilhadas` : 'Convide alguém para dividir despesas'}
            action={<button type="button" className="link-button" onClick={() => navigate('shared')}>Acertos</button>}
          />
          <MemberBars data={data.byMember || []} height={234} />
        </Card>
      </div>

      <div className="grid-2-1">
        <Card>
          <CardHeader
            title="Lançamentos recentes"
            subtitle="Os últimos movimentos registrados no mês"
            action={<Button size="sm" variant="secondary" onClick={() => navigate('transactions')}>Ver todos</Button>}
          />
          <TxList
            transactions={recent}
            userId={user?.id}
            onSelect={(tx) => openTransaction(tx)}
            emptyTitle="Sem lançamentos neste mês"
            emptyDescription="Comece registrando uma despesa ou uma receita."
          />
        </Card>

        <div className="stack">
          <Card>
            <CardHeader
              title="Acertos entre vocês"
              action={<button type="button" className="link-button" onClick={() => navigate('shared')}>Abrir</button>}
            />
            <div className="shared-mini-stats">
              <div>
                <span>Você deve</span>
                <strong className="text-danger">{brl(shared.summary?.iOwe)}</strong>
              </div>
              <div>
                <span>Têm a receber</span>
                <strong className="text-positive">{brl(shared.summary?.owedToMe)}</strong>
              </div>
            </div>
            {shared.mine?.length ? (
              <div className="balance-mini-list">
                {shared.mine.slice(0, 3).map((balance, index) => (
                  <div className="balance-mini" key={`${balance.fromUserId}-${balance.toUserId}-${index}`}>
                    <Avatar name={balance.fromName} color={balance.fromColor} size={28} />
                    <span>
                      <strong>{balance.fromName}</strong>
                      <small>deve para {balance.toName}</small>
                    </span>
                    <b>{brl(balance.amount)}</b>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState icon={HandCoins} title="Tudo acertado" description="Nenhum saldo pendente entre os membros." compact />
            )}
          </Card>

          <Card>
            <CardHeader
              title="Próximas fixas"
              action={<button type="button" className="link-button" onClick={() => navigate('recurring')}>Gerenciar</button>}
            />
            {nextRecurrences.length ? (
              <div className="recurrence-mini-list">
                {nextRecurrences.slice(0, 3).map((recurrence) => (
                  <div className="recurrence-mini" key={recurrence.id}>
                    <span className="recurrence-mini-icon"><Repeat size={15} /></span>
                    <span>
                      <strong>{recurrence.description}</strong>
                      <small>Próxima em {formatDate(recurrence.nextDate, { year: false })}</small>
                    </span>
                    <b className={recurrence.type === 'income' ? 'text-positive' : undefined}>{brl(recurrence.amount)}</b>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState icon={Repeat} title="Sem recorrências" description="Cadastre contas fixas para lançar automaticamente." compact />
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
