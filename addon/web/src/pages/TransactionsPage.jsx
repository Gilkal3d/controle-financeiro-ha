import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useUi } from '../context/UiContext';
import { useApi } from '../hooks/useApi';
import { api } from '../lib/api';
import { brl, cn, formatDate, typeLabel } from '../lib/format';
import {
  Badge, Button, Card, ConfirmDialog, EmptyState, IconButton, Input, PageIntro,
  Segmented, Select, StatCard
} from '../components/ui';
import {
  ArrowLeftRight, Check, ChevronLeft, ChevronRight, CreditCard, Download,
  Pencil, Plus, Search, Trash2, TrendingUp, Wallet, X
} from '../components/icons';
import { CategoryIcon } from '../components/icons';
import { ErrorBlock, LoadingBlock } from '../components/common';

const TYPE_FILTERS = [
  { value: '', label: 'Tudo', icon: ArrowLeftRight },
  { value: 'expense', label: 'Despesas', icon: Wallet },
  { value: 'income', label: 'Ganhos', icon: TrendingUp },
  { value: 'transfer', label: 'Transferências', icon: ArrowLeftRight }
];

const EMPTY_FILTERS = { status: '', categoryId: '', accountId: '', shared: '' };

export default function TransactionsPage() {
  const { user } = useAuth();
  const { month, openTransaction, toast } = useUi();
  const [type, setType] = useState('');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [deleting, setDeleting] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const { data: accountsData } = useApi(`/accounts?month=${month}`);
  const { data: categoriesData } = useApi('/categories');
  const accounts = accountsData?.accounts || [];
  const categories = categoriesData?.categories || [];

  useEffect(() => {
    const timer = setTimeout(() => setAppliedSearch(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [month, type, filters, appliedSearch]);

  const query = useMemo(() => {
    const params = new URLSearchParams({ month, page: String(page), limit: '40' });
    if (type) params.set('type', type);
    if (filters.status) params.set('status', filters.status);
    if (filters.categoryId) params.set('categoryId', filters.categoryId);
    if (filters.accountId) params.set('accountId', filters.accountId);
    if (filters.shared === 'shared') params.set('shared', '1');
    if (appliedSearch) params.set('q', appliedSearch);
    return params.toString();
  }, [month, page, type, filters, appliedSearch]);

  const { data, loading, error, reload } = useApi(`/transactions?${query}`);
  const transactions = data?.transactions || [];
  const pagination = data?.pagination || { page: 1, pages: 1, total: 0 };
  const totals = data?.totals || {};

  const groups = useMemo(() => {
    const map = new Map();
    for (const tx of transactions) {
      if (!map.has(tx.date)) map.set(tx.date, []);
      map.get(tx.date).push(tx);
    }
    return [...map.entries()];
  }, [transactions]);

  const hasFilters = Boolean(type || appliedSearch || Object.values(filters).some(Boolean));

  const clearFilters = () => {
    setType('');
    setFilters(EMPTY_FILTERS);
    setSearch('');
    setAppliedSearch('');
  };

  const toggleStatus = async (tx) => {
    const next = tx.status === 'paid' ? 'pending' : 'paid';
    try {
      await api.post(`/transactions/${tx.id}/status`, { status: next });
      toast(next === 'paid' ? 'Lançamento marcado como pago.' : 'Lançamento marcado como pendente.');
      window.dispatchEvent(new CustomEvent('cf:refresh'));
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setDeleteLoading(true);
    try {
      const query = deleting.installmentGroupId ? '?scope=single' : '';
      await api.del(`/transactions/${deleting.id}${query}`);
      toast('Lançamento excluído.');
      setDeleting(null);
      window.dispatchEvent(new CustomEvent('cf:refresh'));
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setDeleteLoading(false);
    }
  };

  const exportCsv = async () => {
    try {
      await api.download(`/reports/export.csv?month=${month}`, `lancamentos-${month}.csv`);
      toast('Planilha exportada.');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="page-stack">
      <PageIntro
        eyebrow="Movimentações"
        title="Lançamentos"
        description="Todas as despesas, ganhos e transferências que passam pelas suas contas."
        actions={(
          <>
            <Button variant="secondary" icon={Download} onClick={exportCsv}>Exportar CSV</Button>
            <Button icon={Plus} onClick={() => openTransaction()}>Novo lançamento</Button>
          </>
        )}
      />

      <div className="stat-grid stat-grid-4">
        <StatCard label="Receitas" value={brl(totals.incomes)} icon={TrendingUp} tone="income" hint="Total dos lançamentos filtrados" />
        <StatCard label="Despesas" value={brl(totals.expenses)} icon={Wallet} tone="expense" hint="Total dos lançamentos filtrados" />
        <StatCard
          label="Resultado"
          value={brl((Number(totals.incomes) || 0) - (Number(totals.expenses) || 0))}
          icon={ArrowLeftRight}
          tone="accent"
          hint="Receitas menos despesas"
        />
        <StatCard label="Lançamentos" value={pagination.total || 0} icon={CreditCard} hint="No período selecionado" />
      </div>

      <Card className="filter-card">
        <div className="filter-top">
          <Segmented options={TYPE_FILTERS} value={type} onChange={setType} size="sm" />
          <div className="filter-search">
            <Input
              icon={Search}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar por descrição, nota ou categoria…"
              aria-label="Buscar lançamentos"
            />
            {search && (
              <button type="button" className="filter-clear-search" onClick={() => setSearch('')} aria-label="Limpar busca">
                <X size={15} />
              </button>
            )}
          </div>
        </div>
        <div className="filter-bottom">
          <Select value={filters.status} onChange={(event) => setFilters((prev) => ({ ...prev, status: event.target.value }))} aria-label="Filtrar por situação">
            <option value="">Todas as situações</option>
            <option value="paid">Pagas</option>
            <option value="pending">Pendentes</option>
            <option value="canceled">Canceladas</option>
          </Select>
          <Select value={filters.categoryId} onChange={(event) => setFilters((prev) => ({ ...prev, categoryId: event.target.value }))} aria-label="Filtrar por categoria">
            <option value="">Todas as categorias</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>{category.name}</option>
            ))}
          </Select>
          <Select value={filters.accountId} onChange={(event) => setFilters((prev) => ({ ...prev, accountId: event.target.value }))} aria-label="Filtrar por conta">
            <option value="">Todas as contas</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>{account.name}</option>
            ))}
          </Select>
          <Select value={filters.shared} onChange={(event) => setFilters((prev) => ({ ...prev, shared: event.target.value }))} aria-label="Filtrar por compartilhamento">
            <option value="">Tudo</option>
            <option value="shared">Somente do espaço inteiro</option>
          </Select>
          {hasFilters && (
            <Button variant="ghost" size="sm" icon={X} onClick={clearFilters}>Limpar filtros</Button>
          )}
        </div>
      </Card>

      {loading && !data ? (
        <LoadingBlock cards={0} />
      ) : error ? (
        <ErrorBlock error={error} onRetry={reload} />
      ) : !transactions.length ? (
        <Card>
          <EmptyState
            title={hasFilters ? 'Nenhum lançamento encontrado' : 'Nenhum lançamento neste mês'}
            description={hasFilters ? 'Ajuste os filtros ou limpe a busca para ver mais resultados.' : 'Registre sua primeira despesa ou receita para começar.'}
            action={hasFilters
              ? <Button variant="secondary" onClick={clearFilters}>Limpar filtros</Button>
              : <Button icon={Plus} onClick={() => openTransaction()}>Novo lançamento</Button>}
          />
        </Card>
      ) : (
        <Card className="table-card">
          <div className="table-head-row">
            <span>{pagination.total} lançamento(s)</span>
            <span className="muted">Clique em um lançamento para editar</span>
          </div>
          <div className="tx-groups">
            {groups.map(([date, items]) => (
              <section className="tx-group" key={date}>
                <div className="tx-group-head">
                  <span>{formatDate(date)}</span>
                  <span className="tx-group-total">
                    {brl(items.reduce((sum, tx) => sum + (tx.type === 'income' ? tx.amount : tx.type === 'expense' ? -tx.amount : 0), 0))}
                  </span>
                </div>
                {items.map((tx) => {
                  const myShare = tx.shares?.find((share) => share.userId === user?.id)?.amount;
                  const splitCount = tx.shares?.filter((share) => Number(share.amount) > 0).length || 0;
                  const isIncome = tx.type === 'income';
                  const isTransfer = tx.type === 'transfer';
                  const Icon = isTransfer ? ArrowLeftRight : isIncome ? TrendingUp : Wallet;
                  return (
                    <div
                      key={tx.id}
                      className="tx-row tx-row-full is-clickable"
                      role="button"
                      tabIndex={0}
                      onClick={() => openTransaction(tx)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') openTransaction(tx);
                      }}
                    >
                      <span
                        className="tx-icon"
                        style={tx.category
                          ? { background: `color-mix(in srgb, ${tx.category.color} 15%, transparent)`, color: tx.category.color }
                          : undefined}
                      >
                        {tx.category ? <CategoryIcon name={tx.category.icon} size={18} /> : <Icon size={18} />}
                      </span>
                      <span className="tx-main">
                        <span className="tx-desc">
                          {tx.description}
                          {tx.installmentTotal ? <em className="tx-installment">{tx.installmentNumber}/{tx.installmentTotal}</em> : null}
                        </span>
                        <span className="tx-meta">
                          <span>{typeLabel(tx.type)}</span>
                          {tx.account && <span>{tx.account.name}</span>}
                          {tx.category && <span>{tx.category.name}</span>}
                          {tx.visibility === 'shared' && (
                            <span className="tx-meta-shared">{splitCount > 1 ? `${splitCount} pessoas` : 'sem divisão'}</span>
                          )}
                          {tx.isFixed && <span>fixa</span>}
                        </span>
                      </span>
                      <span className="tx-flags">
                        <Badge tone={tx.status === 'paid' ? 'positive' : tx.status === 'pending' ? 'warning' : 'neutral'} dot>
                          {tx.status === 'paid' ? 'Pago' : tx.status === 'pending' ? 'Pendente' : 'Cancelado'}
                        </Badge>
                        {tx.visibility === 'shared' && <Badge tone="soft">Espaço inteiro</Badge>}
                      </span>
                      <span className={cn('tx-amount', isIncome && 'is-income', isTransfer && 'is-transfer')}>
                        <strong>{isIncome ? '+' : isTransfer ? '' : '−'}{brl(tx.amount)}</strong>
                        {tx.visibility === 'shared' && myShare > 0 && <small>sua parte {brl(myShare)}</small>}
                      </span>
                      <span className="tx-actions" onClick={(event) => event.stopPropagation()}>
                        <IconButton
                          icon={Check}
                          size="sm"
                          variant={tx.status === 'paid' ? 'soft' : 'ghost'}
                          label={tx.status === 'paid' ? 'Marcar como pendente' : 'Marcar como pago'}
                          onClick={() => toggleStatus(tx)}
                        />
                        <IconButton icon={Pencil} size="sm" label="Editar" onClick={() => openTransaction(tx)} />
                        <IconButton icon={Trash2} size="sm" label="Excluir" onClick={() => setDeleting(tx)} />
                      </span>
                    </div>
                  );
                })}
              </section>
            ))}
          </div>

          {pagination.pages > 1 && (
            <div className="pagination">
              <Button
                variant="secondary"
                size="sm"
                icon={ChevronLeft}
                disabled={pagination.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Anterior
              </Button>
              <span>Página {pagination.page} de {pagination.pages}</span>
              <Button
                variant="secondary"
                size="sm"
                iconRight={ChevronRight}
                disabled={pagination.page >= pagination.pages}
                onClick={() => setPage((p) => Math.min(pagination.pages, p + 1))}
              >
                Próxima
              </Button>
            </div>
          )}
        </Card>
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        loading={deleteLoading}
        danger
        title="Excluir lançamento"
        confirmLabel="Excluir"
        message={deleting?.installmentTotal
          ? `"${deleting.description}" faz parte de uma compra parcelada. Esta parcela será removida; para excluir todas, edite o lançamento.`
          : `"${deleting?.description || ''}" será removido permanentemente.`}
      />
    </div>
  );
}
