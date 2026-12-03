import { useState } from 'react';
import { useUi } from '../context/UiContext';
import { useApi } from '../hooks/useApi';
import { api } from '../lib/api';
import { brl, cn } from '../lib/format';
import {
  Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, IconButton, PageIntro,
  Progress, StatCard
} from '../components/ui';
import {
  CreditCard, Landmark, Pencil, Plus, RotateCcw, Trash2, Wallet
} from '../components/icons';
import { AccountIcon } from '../components/icons';
import { ErrorBlock, LoadingBlock } from '../components/common';
import { AccountModal } from '../components/AccountModal';

const TYPE_LABEL = {
  checking: 'Conta corrente',
  savings: 'Poupança',
  cash: 'Carteira',
  credit_card: 'Cartão de crédito',
  investment: 'Investimento',
  other: 'Outra conta'
};

export default function AccountsPage() {
  const { month, toast } = useUi();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [defaultType, setDefaultType] = useState('checking');
  const [dialog, setDialog] = useState(null);
  const [working, setWorking] = useState(false);

  const { data, loading, error, reload } = useApi(`/accounts?month=${month}&includeArchived=1`);
  const accounts = data?.accounts || [];
  const totals = data?.totals || {};

  const openCreate = (type = 'checking') => {
    setEditing(null);
    setDefaultType(type);
    setModalOpen(true);
  };

  const openEdit = (account) => {
    setEditing(account);
    setModalOpen(true);
  };

  const confirmAction = async () => {
    if (!dialog) return;
    setWorking(true);
    try {
      if (dialog.action === 'restore') {
        await api.post(`/accounts/${dialog.account.id}/restore`);
        toast('Conta restaurada.');
      } else {
        const result = await api.del(`/accounts/${dialog.account.id}`);
        toast(result.archived ? 'Conta arquivada. O histórico foi mantido.' : 'Conta excluída.');
      }
      setDialog(null);
      window.dispatchEvent(new CustomEvent('cf:refresh'));
      reload(true);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setWorking(false);
    }
  };

  if (loading && !data) return <LoadingBlock cards={4} />;
  if (error && !data) return <ErrorBlock error={error} onRetry={reload} />;

  const activeAccounts = accounts.filter((account) => !account.archived);
  const archivedAccounts = accounts.filter((account) => account.archived);
  const cashAccounts = activeAccounts.filter((account) => account.type !== 'credit_card');
  const cardAccounts = activeAccounts.filter((account) => account.type === 'credit_card');

  return (
    <div className="page-stack">
      <PageIntro
        eyebrow="Patrimônio"
        title="Contas e carteiras"
        description="Um panorama de onde seu dinheiro está, quanto há em cada conta e o que está comprometido."
        actions={(
          <>
            <Button variant="secondary" icon={CreditCard} onClick={() => openCreate('credit_card')}>Novo cartão</Button>
            <Button icon={Plus} onClick={() => openCreate('checking')}>Nova conta</Button>
          </>
        )}
      />

      <div className="stat-grid stat-grid-4">
        <StatCard label="Patrimônio líquido" value={brl(totals.netWorth)} icon={Landmark} tone="accent" hint="Contas menos dívidas" />
        <StatCard label="Saldo em contas" value={brl(totals.cash)} icon={Wallet} tone="income" hint={`${cashAccounts.length} conta(s)`} />
        <StatCard label="Faturas abertas" value={brl(totals.cardInvoices)} icon={CreditCard} tone="warning" hint={`${cardAccounts.length} cartão(ões)`} />
        <StatCard label="Comprometido futuro" value={brl(totals.futureCommitted)} icon={CreditCard} hint="Parcelas futuras dos cartões" />
      </div>

      <Card>
        <CardHeader
          title="Contas e carteiras"
          subtitle="Dinheiro disponível, poupança e investimentos"
          action={<Button size="sm" variant="secondary" icon={Plus} onClick={() => openCreate('checking')}>Adicionar</Button>}
        />
        {cashAccounts.length ? (
          <div className="account-grid">
            {cashAccounts.map((account) => (
              <div className="account-tile" key={account.id} style={{ '--account-color': account.color || '#1F9D6B' }}>
                <div className="account-tile-head">
                  <span className="account-icon" style={{ background: `color-mix(in srgb, ${account.color || '#1F9D6B'} 16%, transparent)`, color: account.color || '#1F9D6B' }}>
                    <AccountIcon type={account.type} size={20} />
                  </span>
                  <span className="account-tile-titles">
                    <strong>{account.name}</strong>
                    <small>{TYPE_LABEL[account.type] || account.type}{account.institution ? ` · ${account.institution}` : ''}</small>
                  </span>
                  {account.shared && <Badge tone="soft">Compartilhada</Badge>}
                </div>
                <div className="account-balance">
                  <span>Saldo atual</span>
                  <strong className={account.balance < 0 ? 'text-danger' : undefined}>{brl(account.balance)}</strong>
                </div>
                <div className="account-tile-foot">
                  <div className="account-actions">
                    <IconButton icon={Pencil} size="sm" label="Editar conta" onClick={() => openEdit(account)} />
                    <IconButton icon={Trash2} size="sm" label="Arquivar conta" onClick={() => setDialog({ action: 'delete', account })} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={Wallet}
            title="Nenhuma conta cadastrada"
            description="Adicione uma conta corrente, carteira ou poupança para começar."
            action={<Button icon={Plus} onClick={() => openCreate('checking')}>Criar conta</Button>}
          />
        )}
      </Card>

      <Card>
        <CardHeader
          title="Cartões de crédito"
          subtitle="Limites, faturas e comprometimento"
          action={<Button size="sm" variant="secondary" icon={CreditCard} onClick={() => openCreate('credit_card')}>Adicionar cartão</Button>}
        />
        {cardAccounts.length ? (
          <div className="account-grid">
            {cardAccounts.map((account) => (
              <div className="account-tile account-tile-card" key={account.id} style={{ '--account-color': account.color || '#1F9D6B' }}>
                <div className="account-tile-head">
                  <span className="account-icon" style={{ background: `color-mix(in srgb, ${account.color || '#1F9D6B'} 16%, transparent)`, color: account.color || '#1F9D6B' }}>
                    <CreditCard size={20} />
                  </span>
                  <span className="account-tile-titles">
                    <strong>{account.name}</strong>
                    <small>{account.institution || 'Cartão de crédito'}{account.closingDay ? ` · fecha dia ${account.closingDay}` : ''}{account.dueDay ? ` · vence dia ${account.dueDay}` : ''}</small>
                  </span>
                  {account.shared && <Badge tone="soft">Compartilhado</Badge>}
                </div>
                <div className="account-balance">
                  <span>Fatura atual</span>
                  <strong>{brl(account.currentInvoice)}</strong>
                  <small>{account.currentInvoiceCount || 0} compra(s) em aberto</small>
                </div>
                {account.usedPercent != null ? (
                  <div className="account-limit">
                    <Progress value={account.usedPercent} height={6} />
                    <div>
                      <span>{brl(account.usedLimit)} de {brl(account.creditLimit)}</span>
                      <span>{account.availableLimit != null ? `${brl(account.availableLimit)} livres` : ''}</span>
                    </div>
                  </div>
                ) : (
                  <div className="account-limit is-empty">Sem limite cadastrado</div>
                )}
                <div className="account-tile-foot">
                  <div className="account-actions">
                    <IconButton icon={Pencil} size="sm" label="Editar cartão" onClick={() => openEdit(account)} />
                    <IconButton icon={Trash2} size="sm" label="Arquivar cartão" onClick={() => setDialog({ action: 'delete', account })} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={CreditCard}
            title="Nenhum cartão cadastrado"
            description="Cadastre um cartão para acompanhar faturas e compras parceladas."
            action={<Button icon={Plus} onClick={() => openCreate('credit_card')}>Criar cartão</Button>}
          />
        )}
      </Card>

      {archivedAccounts.length > 0 && (
        <Card>
          <CardHeader title="Contas arquivadas" subtitle="Ocultas do dia a dia, mas com histórico preservado" />
          <div className="archived-list">
            {archivedAccounts.map((account) => (
              <div className="archived-row" key={account.id}>
                <span className="account-icon muted-icon"><AccountIcon type={account.type} size={18} /></span>
                <span>
                  <strong>{account.name}</strong>
                  <small>{TYPE_LABEL[account.type] || account.type}</small>
                </span>
                <Badge tone="neutral">Arquivada</Badge>
                <Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => setDialog({ action: 'restore', account })}>
                  Restaurar
                </Button>
              </div>
            ))}
          </div>
        </Card>
      )}

      <AccountModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        account={editing}
        defaultType={defaultType}
        onSaved={() => { reload(true); window.dispatchEvent(new CustomEvent('cf:refresh')); }}
      />

      <ConfirmDialog
        open={Boolean(dialog)}
        onClose={() => setDialog(null)}
        onConfirm={confirmAction}
        loading={working}
        danger={dialog?.action === 'delete'}
        title={dialog?.action === 'restore' ? 'Restaurar conta' : 'Arquivar conta'}
        confirmLabel={dialog?.action === 'restore' ? 'Restaurar' : 'Arquivar'}
        message={dialog?.action === 'restore'
          ? `"${dialog?.account?.name || ''}" voltará a aparecer nas suas contas.`
          : `"${dialog?.account?.name || ''}" será arquivada se tiver lançamentos; caso contrário, será excluída. O histórico é preservado.`}
      />
    </div>
  );
}
