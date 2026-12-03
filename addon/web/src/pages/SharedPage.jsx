import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useUi } from '../context/UiContext';
import { useApi } from '../hooks/useApi';
import { api } from '../lib/api';
import { brl, formatDate } from '../lib/format';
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

  const { data, loading, error, reload } = useApi('/settlements');
  const { data: sharedTxData, reload: reloadSharedTx } = useApi(`/transactions?month=${month}&shared=1&limit=10`);

  const balances = data?.balances || [];
  const summary = data?.summary || {};
  const members = data?.members || [];
  const history = data?.history || [];
  const sharedTransactions = sharedTxData?.transactions || [];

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
        <StatCard label="Você deve" value={brl(summary.iOwe)} icon={HandCoins} tone="expense" hint="Para outros membros" />
        <StatCard label="Tem a receber" value={brl(summary.owedToMe)} icon={Receipt} tone="income" hint="De outros membros" />
        <StatCard
          label="Saldo dos acertos"
          value={brl(summary.net)}
          icon={HandCoins}
          tone={summary.net < 0 ? 'expense' : 'accent'}
          hint={summary.net < 0 ? 'Você está devendo no total' : 'Você tem mais a receber'}
        />
        <StatCard label="Pessoas no espaço" value={members.length} icon={Users} hint="Compartilhando despesas" />
      </div>

      <div className="grid-2">
        <Card>
          <CardHeader
            title="Quem deve para quem"
            subtitle="Saldo consolidado considerando despesas compartilhadas e acertos"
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
            subtitle="Lançamentos em que mais de uma pessoa participa"
            action={<Button size="sm" variant="ghost" onClick={() => openTransaction()}>Adicionar</Button>}
          />
          <TxList
            transactions={sharedTransactions}
            userId={user?.id}
            onSelect={(tx) => openTransaction(tx)}
            emptyTitle="Nenhuma despesa compartilhada"
            emptyDescription="Ao criar um lançamento, ative a opção de compartilhar e escolha as pessoas."
          />
        </Card>

        <Card>
          <CardHeader title="Histórico de acertos" subtitle="Pagamentos já registrados entre vocês" />
          {history.length ? (
            <div className="settlement-list">
              {history.map((entry) => {
                const canDelete = entry.fromUserId === user?.id || entry.toUserId === user?.id;
                return (
                  <div className="settlement-row" key={entry.id}>
                    <span className="settlement-icon"><HandCoins size={16} /></span>
                    <span className="settlement-main">
                      <strong>{entry.fromName} pagou {entry.toName}</strong>
                      <small>{formatDate(entry.date)}{entry.notes ? ` · ${entry.notes}` : ''}</small>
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
              title="Nenhum acerto registrado"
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
            parte do valor, e o Fluxo calcula automaticamente quem deve para quem. Acertos não movimentam suas
            contas: servem apenas para quitar o saldo entre os membros.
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
        message={`O acerto de ${brl(deleting?.amount || 0)} entre ${deleting?.fromName || ''} e ${deleting?.toName || ''} será removido. O saldo entre vocês será recalculado.`}
      />
    </div>
  );
}
