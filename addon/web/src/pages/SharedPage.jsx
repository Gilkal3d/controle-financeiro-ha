import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useUi } from '../context/UiContext';
import { useApi } from '../hooks/useApi';
import { api } from '../lib/api';
import { brl, formatDate, monthLabel } from '../lib/format';
import {
  Avatar, AvatarGroup, Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState,
  IconButton, PageIntro, StatCard
} from '../components/ui';
import {
  ArrowRight, HandCoins, Info, Plus, Receipt, Trash2, Users
} from '../components/icons';
import { ErrorBlock, LoadingBlock, TxList } from '../components/common';
import { SettlementModal } from '../components/SettlementModal';

export default function SharedPage() {
  const { user } = useAuth();
  const { month, toast, openTransaction } = useUi();
  const [settlementBalance, setSettlementBalance] = useState(null);
  const [settlementOpen, setSettlementOpen] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const { data, loading, error, reload } = useApi(`/settlements?month=${month}`);
  // Busca mais lançamentos que o antigo limite de 10: o filtro abaixo pode
  // esconder linhas, e ainda assim queremos mostrar até 10 divisões de verdade.
  const { data: sharedTxData, reload: reloadSharedTx } = useApi(`/transactions?month=${month}&shared=1&limit=100`);

  const balances = data?.balances || [];
  const summary = data?.summary || {};
  const members = data?.members || [];
  const history = data?.history || [];
  // Somente nesta tela: lista só as despesas que estão divididas (mais de uma
  // pessoa com valor) E em que a sua parte tem valor (> 0). Lançamentos "sem
  // divisão" e divisões em que você fica com R$ 0,00 ficam de fora.
  const sharedTransactions = (sharedTxData?.transactions || []).filter((tx) => {
    const shares = tx.shares || [];
    const divided = shares.filter((share) => Number(share.amount) > 0).length > 1;
    const myShare = shares.find((share) => share.userId === user?.id)?.amount;
    return divided && Number(myShare) > 0;
  });

  const refresh = () => {
    window.dispatchEvent(new CustomEvent('cf:refresh'));
    reload(true);
    reloadSharedTx(true);
  };

  const openSettlement = (balance = null) => {
    setSettlementBalance(balance);
    setSettlementOpen(true);
  };

  const removeSettlement = async () => {
    if (!deleting) return;
    setDeleteLoading(true);
    try {
      await api.del(`/settlements/${deleting.id}`);
      toast('Acerto removido.');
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
        eyebrow="Compartilhado"
        title="Acertos entre vocês"
        description="Divida despesas, acompanhe quem pagou o quê e registre os acertos sem planilhas paralelas."
        actions={(
          <>
            <Button variant="secondary" icon={Plus} onClick={() => openTransaction()}>Novo lançamento</Button>
            <Button icon={HandCoins} onClick={() => openSettlement()}>Registrar acerto</Button>
          </>
        )}
      />

      <div className="stat-grid stat-grid-4">
        <StatCard label="Você deve" value={brl(summary.iOwe)} icon={HandCoins} tone="expense" hint={`Em ${monthLabel(month)}`} />
        <StatCard label="Tem a receber" value={brl(summary.owedToMe)} icon={Receipt} tone="income" hint={`Em ${monthLabel(month)}`} />
        <StatCard
          label="Saldo dos acertos"
          value={brl(summary.net)}
          icon={HandCoins}
          tone={summary.net < 0 ? 'expense' : 'accent'}
          hint={summary.net < 0 ? 'Você está devendo neste mês' : 'Você tem mais a receber neste mês'}
        />
        <StatCard label="Pessoas no espaço" value={members.length} icon={Users} hint="Compartilhando despesas" />
      </div>

      <div className="grid-2">
        <Card>
          <CardHeader
            title="Quem deve para quem"
            subtitle={`Saldo de ${monthLabel(month)} · só as parcelas e os acertos deste mês`}
            action={<Badge tone={balances.length ? 'warning' : 'positive'}>{balances.length ? `${balances.length} pendência(s)` : 'Tudo acertado'}</Badge>}
          />
          {balances.length ? (
            <div className="balance-list">
              {balances.map((balance, index) => (
                <div className="balance-row" key={`${balance.fromUserId}-${balance.toUserId}-${index}`}>
                  <span className="balance-people">
                    <Avatar name={balance.fromName} color={balance.fromColor} size={36} />
                    <span className="balance-arrow"><ArrowRight size={16} /></span>
                    <Avatar name={balance.toName} color={balance.toColor} size={36} />
                    <span className="balance-names">
                      <strong>{balance.fromName}</strong>
                      <small>deve para {balance.toName}</small>
                    </span>
                  </span>
                  <strong className="balance-amount">{brl(balance.amount)}</strong>
                  <Button size="sm" variant="soft" icon={HandCoins} onClick={() => openSettlement(balance)}>Acertar</Button>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={HandCoins}
              title="Nenhum saldo pendente"
              description="Quando alguém pagar uma despesa compartilhada, o saldo aparece aqui automaticamente."
              compact
            />
          )}
        </Card>

        <Card>
          <CardHeader
            title="Membros do espaço"
            subtitle="Pessoas que podem compartilhar lançamentos com você"
            action={<Badge tone="soft">{members.length} membro(s)</Badge>}
          />
          <div className="member-list">
            {members.map((member) => (
              <div className="member-row" key={member.id}>
                <Avatar name={member.name} color={member.avatarColor} size={38} />
                <span>
                  <strong>{member.name}{member.id === user?.id ? ' · você' : ''}</strong>
                  <small>{member.email}</small>
                </span>
                <Badge tone={member.role === 'owner' ? 'accent' : 'neutral'}>
                  {member.role === 'owner' ? 'Administrador' : 'Membro'}
                </Badge>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid-2">
        <Card>
          <CardHeader
            title="Despesas compartilhadas do mês"
            subtitle="Só despesas divididas em que você tem parte a pagar"
            action={<Button size="sm" variant="ghost" onClick={() => openTransaction()}>Adicionar</Button>}
          />
          <TxList
            transactions={sharedTransactions}
            userId={user?.id}
            onSelect={(tx) => openTransaction(tx)}
            emptyTitle="Nenhuma despesa dividida com a sua parte"
            emptyDescription="Quando você participar da divisão de um lançamento do mês, ele aparece aqui."
          />
        </Card>

        <Card>
          <CardHeader
            title="Histórico de acertos"
            subtitle={`Pagamentos registrados em ${monthLabel(month)}`}
          />
          {history.length ? (
            <div className="settlement-list">
              {history.map((entry) => {
                const canDelete = entry.fromUserId === user?.id || entry.toUserId === user?.id;
                return (
                  <div className="settlement-row" key={entry.id}>
                    <span className="settlement-icon"><HandCoins size={16} /></span>
                    <span className="settlement-main">
                      <strong>{entry.fromName} pagou {entry.toName}</strong>
                      <small>
                        {formatDate(entry.date)}
                        {entry.fromAccountName && entry.toAccountName
                          ? ` · ${entry.fromAccountName} → ${entry.toAccountName}`
                          : ''}
                        {entry.notes ? ` · ${entry.notes}` : ''}
                      </small>
                    </span>
                    <strong className="settlement-amount">{brl(entry.amount)}</strong>
                    {canDelete && (
                      <IconButton icon={Trash2} size="sm" label="Remover acerto" onClick={() => setDeleting(entry)} />
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyState
              icon={HandCoins}
              title="Nenhum acerto neste mês"
              description="Use “Registrar acerto” quando alguém pagar a parte do outro."
              compact
            />
          )}
        </Card>
      </div>

      <Card className="info-card">
        <div className="info-card-icon"><Info size={20} /></div>
        <div>
          <strong>Privacidade e divisão</strong>
          <p>
            Lançamentos pessoais ficam visíveis apenas para quem os criou. Ao compartilhar, cada pessoa vê a sua
            parte do valor, e o Fluxo calcula automaticamente quem deve para quem. Ao registrar um acerto você
            pode escolher as contas: o valor sai da conta de quem pagou e cai na conta de quem recebeu, ficando
            no histórico das duas pessoas.
          </p>
        </div>
      </Card>

      <SettlementModal
        open={settlementOpen}
        onClose={() => setSettlementOpen(false)}
        members={members}
        balance={settlementBalance}
        onSaved={refresh}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={removeSettlement}
        loading={deleteLoading}
        danger
        title="Remover acerto"
        confirmLabel="Remover"
        message={deleting?.transactionId
          ? `O acerto de ${brl(deleting.amount || 0)} entre ${deleting.fromName || ''} e ${deleting.toName || ''} será removido, junto com a transferência entre as contas. O saldo entre vocês será recalculado.`
          : `O acerto de ${brl(deleting?.amount || 0)} entre ${deleting?.fromName || ''} e ${deleting?.toName || ''} será removido. O saldo entre vocês será recalculado.`}
      />
    </div>
  );
}
