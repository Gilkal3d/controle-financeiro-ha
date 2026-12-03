import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useUi } from '../context/UiContext';
import { useApi } from '../hooks/useApi';
import { brl, cn, formatDate, formatMonth, relativeDue } from '../lib/format';
import {
  Badge, Button, Card, CardHeader, EmptyState, PageIntro, Progress, StatCard
} from '../components/ui';
import {
  CalendarDays, Check, CreditCard, Plus, Receipt, Wallet
} from '../components/icons';
import { ErrorBlock, LoadingBlock, TxList } from '../components/common';
import { AccountModal } from '../components/AccountModal';
import { PayInvoiceModal } from '../components/PayInvoiceModal';

export default function CardsPage({ navigate }) {
  const { user } = useAuth();
  const { month, setMonth, openTransaction } = useUi();
  const [selectedId, setSelectedId] = useState('');
  const [editingCard, setEditingCard] = useState(null);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [payCard, setPayCard] = useState(null);

  const { data: cardsData, loading, error, reload } = useApi(`/cards?month=${month}`);
  const { data: accountsData } = useApi(`/accounts?month=${month}`);
  const cards = cardsData?.cards || [];
  const totals = cardsData?.totals || {};
  const accounts = accountsData?.accounts || [];

  useEffect(() => {
    if (!cards.length) {
      setSelectedId('');
      return;
    }
    setSelectedId((prev) => (cards.some((card) => card.id === prev) ? prev : cards[0].id));
  }, [cards]);

  const { data: detail, loading: detailLoading, error: detailError, reload: reloadDetail } = useApi(
    selectedId ? `/cards/${selectedId}?month=${month}` : null,
    { skip: !selectedId }
  );

  const selectedCard = useMemo(
    () => cards.find((card) => card.id === selectedId) || null,
    [cards, selectedId]
  );

  const detailStats = detail?.stats || selectedCard || {};

  const openEdit = (card) => {
    setEditingCard({
      id: card.id,
      name: card.name,
      type: 'credit_card',
      institution: card.institution,
      color: card.color,
      creditLimit: card.creditLimit,
      closingDay: card.closingDay,
      dueDay: card.dueDay,
      shared: card.shared
    });
    setAccountModalOpen(true);
  };

  const refreshAll = () => {
    window.dispatchEvent(new CustomEvent('cf:refresh'));
    reload();
    if (selectedId) reloadDetail(true);
  };

  if (loading && !cardsData) return <LoadingBlock cards={3} />;
  if (error && !cardsData) return <ErrorBlock error={error} onRetry={reload} />;

  return (
    <div className="page-stack">
      <PageIntro
        eyebrow="Crédito"
        title="Cartões e faturas"
        description="Acompanhe limites, compras parceladas e pague suas faturas sem perder o controle."
        actions={(
          <>
            <Button variant="secondary" icon={Wallet} onClick={() => navigate('accounts')}>Minhas contas</Button>
            <Button
              icon={Plus}
              onClick={() => { setEditingCard(null); setAccountModalOpen(true); }}
            >
              Novo cartão
            </Button>
          </>
        )}
      />

      <div className="stat-grid stat-grid-4">
        <StatCard label="Faturas abertas" value={brl(totals.currentInvoice)} icon={Receipt} tone="warning" hint={`${cards.length} cartão(ões)`} />
        <StatCard label="Comprometido futuro" value={brl(totals.futureCommitted)} icon={CalendarDays} hint="Parcelas dos próximos meses" />
        <StatCard label="Faturas atrasadas" value={brl(totals.overdueInvoice)} icon={CreditCard} tone="expense" hint="Meses anteriores em aberto" />
        <StatCard
          label="Limite disponível"
          value={totals.limit ? brl(Math.max(0, totals.limit - totals.usedLimit)) : '—'}
          icon={Wallet}
          tone="accent"
          hint={totals.limit ? `de ${brl(totals.limit)}` : 'Sem limite cadastrado'}
        />
      </div>

      {!cards.length ? (
        <Card>
          <EmptyState
            icon={CreditCard}
            title="Nenhum cartão cadastrado"
            description="Cadastre seus cartões para acompanhar faturas, limites e compras parceladas."
            action={(
              <Button icon={Plus} onClick={() => { setEditingCard(null); setAccountModalOpen(true); }}>
                Cadastrar cartão
              </Button>
            )}
          />
        </Card>
      ) : (
        <>
          <div className="credit-card-grid">
            {cards.map((card) => {
              const active = card.id === selectedId;
              return (
                <button
                  type="button"
                  key={card.id}
                  className={cn('credit-card-tile', active && 'is-active')}
                  style={{ '--card-color': card.color || '#1F9D6B' }}
                  onClick={() => setSelectedId(card.id)}
                >
                  <span className="credit-card-top">
                    <span className="credit-card-brand">
                      <CreditCard size={20} />
                      <span>{card.institution || 'Cartão de crédito'}</span>
                    </span>
                    <span className="credit-card-chip" />
                  </span>
                  <span className="credit-card-name">{card.name}</span>
                  <span className="credit-card-invoice">
                    <small>Fatura de {formatMonth(month, { short: true })}</small>
                    <strong>{brl(card.currentInvoice)}</strong>
                  </span>
                  <span className="credit-card-foot">
                    <span>{card.currentInvoiceCount || 0} compra(s)</span>
                    <span>{card.closingDay ? `fecha dia ${card.closingDay}` : 'sem fechamento'}{card.dueDay ? ` · vence ${card.dueDay}` : ''}</span>
                  </span>
                  {card.usedPercent != null && (
                    <span className="credit-card-limit">
                      <Progress value={card.usedPercent} height={5} />
                      <small>{Math.round(card.usedPercent)}% do limite usado</small>
                    </span>
                  )}
                  {card.overdueInvoice > 0 && <Badge tone="danger" className="credit-card-overdue">Fatura atrasada</Badge>}
                </button>
              );
            })}
          </div>

          <div className="grid-2-1">
            <Card>
              <CardHeader
                title={selectedCard?.name || 'Fatura'}
                subtitle={`Compras na fatura de ${formatMonth(month)}`}
                action={(
                  <div className="card-detail-actions">
                    <Button variant="secondary" size="sm" onClick={() => openEdit(selectedCard)}>Editar cartão</Button>
                    <Button
                      size="sm"
                      icon={Check}
                      disabled={!detailStats.currentInvoice}
                      onClick={() => setPayCard(selectedCard)}
                    >
                      Pagar fatura
                    </Button>
                  </div>
                )}
              />

              {detailLoading && !detail ? (
                <LoadingBlock cards={0} />
              ) : detailError ? (
                <ErrorBlock error={detailError} onRetry={reloadDetail} />
              ) : (
                <>
                  <div className="invoice-highlight">
                    <div>
                      <span>Total da fatura</span>
                      <strong>{brl(detailStats.currentInvoice)}</strong>
                      <small>{detailStats.currentInvoiceCount || 0} lançamento(s) em aberto</small>
                    </div>
                    <div className="invoice-highlight-grid">
                      <div>
                        <span>Vencimento</span>
                        <strong>{selectedCard?.dueDay ? `Dia ${selectedCard.dueDay}` : '—'}</strong>
                      </div>
                      <div>
                        <span>Fechamento</span>
                        <strong>{selectedCard?.closingDay ? `Dia ${selectedCard.closingDay}` : '—'}</strong>
                      </div>
                      <div>
                        <span>Disponível</span>
                        <strong>{detailStats.availableLimit != null ? brl(detailStats.availableLimit) : '—'}</strong>
                      </div>
                    </div>
                  </div>

                  <div className="section-subhead">
                    <h4>Lançamentos desta fatura</h4>
                    <Button size="sm" variant="ghost" icon={Plus} onClick={() => openTransaction()}>Adicionar compra</Button>
                  </div>
                  <TxList
                    transactions={detail?.invoiceTransactions || []}
                    userId={user?.id}
                    onSelect={(tx) => openTransaction(tx)}
                    showAccount={false}
                    emptyTitle="Nenhuma compra nesta fatura"
                    emptyDescription="As compras feitas neste cartão aparecem aqui."
                  />
                </>
              )}
            </Card>

            <div className="stack">
              <Card>
                <CardHeader title="Resumo do cartão" />
                <div className="detail-stats">
                  <div><span>Fatura atual</span><strong>{brl(detailStats.currentInvoice)}</strong></div>
                  <div><span>Futuro comprometido</span><strong>{brl(detailStats.futureCommitted)}</strong></div>
                  <div><span>Em atraso</span><strong className={detailStats.overdueInvoice > 0 ? 'text-danger' : undefined}>{brl(detailStats.overdueInvoice)}</strong></div>
                  <div><span>Limite total</span><strong>{detailStats.creditLimit ? brl(detailStats.creditLimit) : '—'}</strong></div>
                </div>
                {detailStats.usedPercent != null && (
                  <div className="detail-limit">
                    <Progress value={detailStats.usedPercent} height={8} />
                    <span>{brl(detailStats.usedLimit)} usados de {brl(detailStats.creditLimit)}</span>
                  </div>
                )}
              </Card>

              <Card>
                <CardHeader title="Próximas faturas" subtitle="Compras já comprometidas" />
                {detail?.future?.length ? (
                  <div className="future-list">
                    {detail.future.slice(0, 5).map((invoice) => (
                      <div className="future-row" key={invoice.month}>
                        <span>
                          <strong>{formatMonth(invoice.month)}</strong>
                          <small>{invoice.count} lançamento(s)</small>
                        </span>
                        <b>{brl(invoice.total)}</b>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState icon={CalendarDays} title="Sem faturas futuras" description="Nenhuma compra parcelada em aberto." compact />
                )}
              </Card>
            </div>
          </div>

          <Card>
            <CardHeader title="Histórico de faturas" subtitle="Últimos meses deste cartão" />
            {detail?.invoices?.length ? (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Mês</th>
                      <th>Total</th>
                      <th>Pago</th>
                      <th>Em aberto</th>
                      <th>Lançamentos</th>
                      <th aria-label="Ações" />
                    </tr>
                  </thead>
                  <tbody>
                    {detail.invoices.map((invoice) => (
                      <tr key={invoice.month} className={invoice.month === month ? 'is-current' : undefined}>
                        <td><strong>{formatMonth(invoice.month)}</strong></td>
                        <td>{brl(invoice.total)}</td>
                        <td className="text-positive">{brl(invoice.paid)}</td>
                        <td className={invoice.pending > 0 ? 'text-warning' : undefined}>{brl(invoice.pending)}</td>
                        <td>{invoice.count}</td>
                        <td className="table-actions">
                          <Button size="sm" variant="ghost" onClick={() => setMonth(invoice.month)}>Ver mês</Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState icon={Receipt} title="Sem histórico" description="Assim que houver compras, o histórico de faturas aparece aqui." compact />
            )}
          </Card>
        </>
      )}

      <AccountModal
        open={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
        account={editingCard}
        defaultType="credit_card"
        onSaved={refreshAll}
      />

      <PayInvoiceModal
        open={Boolean(payCard)}
        onClose={() => setPayCard(null)}
        card={payCard}
        month={month}
        accounts={accounts}
        onPaid={refreshAll}
      />
    </div>
  );
}
