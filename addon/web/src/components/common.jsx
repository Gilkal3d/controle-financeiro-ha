import {
  CircleAlert, RefreshCw, Users, User, ArrowDownLeft, ArrowUpRight, ArrowLeftRight
} from './icons';
import { Badge, Button, Card, EmptyState, Skeleton, Spinner } from './ui';
import { CategoryIcon } from './icons';
import { brl, cn, formatDate } from '../lib/format';

export function ScopeSwitch({ value, onChange, fullWidth = false }) {
  return (
    <div className={cn('scope-switch', fullWidth && 'is-full')}>
      <span className="scope-switch-label">Ver</span>
      <div className="segmented segmented-sm">
        {[
          { value: 'me', label: 'Minha parte', icon: User },
          { value: 'space', label: 'Espaço inteiro', icon: Users }
        ].map((option) => {
          const Icon = option.icon;
          return (
            <button
              key={option.value}
              type="button"
              className={cn('segment', value === option.value && 'is-active')}
              onClick={() => onChange(option.value)}
            >
              <Icon size={14} />
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function LoadingBlock({ label = 'Carregando dados…', cards = 4, className }) {
  return (
    <div className={cn('loading-block', className)} aria-busy="true" aria-label={label}>
      <div className="stat-grid">
        {Array.from({ length: cards }).map((_, index) => (
          <Skeleton key={index} className="skeleton-card" height={112} />
        ))}
      </div>
      <Skeleton className="skeleton-panel" height={280} />
    </div>
  );
}

export function InlineSpinner({ label = 'Carregando…' }) {
  return (
    <div className="inline-loading">
      <Spinner size={18} />
      <span>{label}</span>
    </div>
  );
}

export function ErrorBlock({ error, onRetry }) {
  return (
    <Card className="error-block">
      <div className="error-block-icon"><CircleAlert size={22} /></div>
      <div>
        <strong>Não foi possível carregar</strong>
        <p>{error?.message || 'Ocorreu um erro inesperado.'}</p>
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => onRetry()}>
          Tentar novamente
        </Button>
      )}
    </Card>
  );
}

export function TxRow({ tx, userId, onClick, compact = false, showAccount = true, trailing }) {
  if (!tx) return null;
  const myShare = userId ? tx.shares?.find((share) => share.userId === userId)?.amount : null;
  const isShared = tx.visibility === 'shared';
  const splitCount = tx.shares?.filter((share) => Number(share.amount) > 0).length || 0;
  const isIncome = tx.type === 'income';
  const isTransfer = tx.type === 'transfer';
  const Icon = isTransfer ? ArrowLeftRight : isIncome ? ArrowDownLeft : ArrowUpRight;

  const content = (
    <>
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
          <span>{formatDate(tx.date, { year: false })}</span>
          {showAccount && tx.account && (
            <span>
              {isTransfer && tx.transferAccountName
                ? `${tx.account.name} → ${tx.transferAccountName}`
                : tx.account.name}
            </span>
          )}
          {isShared && (
            <span className="tx-meta-shared">
              <Users size={12} /> {splitCount > 1 ? splitCount : 'espaço'}
            </span>
          )}
          {tx.planned ? <span>prevista</span> : tx.recurrenceId ? <span>fixa</span> : null}
        </span>
      </span>

      <span className="tx-flags">
        {tx.status === 'pending' && <Badge tone="warning" dot>Pendente</Badge>}
        {tx.status === 'canceled' && <Badge tone="neutral">Cancelado</Badge>}
        {tx.isFixed && tx.status !== 'pending' && <Badge tone="soft">Fixa</Badge>}
      </span>

      <span className={cn('tx-amount', isIncome && 'is-income', isTransfer && 'is-transfer')}>
        <strong>
          {isIncome ? '+' : isTransfer ? '' : '−'}
          {brl(tx.amount)}
        </strong>
        {isShared && myShare > 0 && <small>sua parte {brl(myShare)}</small>}
      </span>
      {trailing}
    </>
  );

  // Parcela "prevista" ainda não virou lançamento: não há o que editar.
  if (!onClick || tx.planned) {
    return <div className={cn('tx-row', compact && 'is-compact')}>{content}</div>;
  }

  return (
    <div
      className={cn('tx-row', compact && 'is-compact', 'is-clickable')}
      role="button"
      tabIndex={0}
      onClick={() => onClick(tx)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onClick(tx);
        }
      }}
    >
      {content}
    </div>
  );
}

export function TxList({ transactions = [], userId, onSelect, emptyTitle = 'Nenhum lançamento', emptyDescription, compact = false, showAccount = true, renderTrailing }) {
  if (!transactions.length) {
    return <EmptyState title={emptyTitle} description={emptyDescription} compact />;
  }
  return (
    <div className="tx-list">
      {transactions.map((tx) => (
        <TxRow
          key={tx.id}
          tx={tx}
          userId={userId}
          onClick={onSelect}
          compact={compact}
          showAccount={showAccount}
          trailing={renderTrailing ? renderTrailing(tx) : null}
        />
      ))}
    </div>
  );
}
