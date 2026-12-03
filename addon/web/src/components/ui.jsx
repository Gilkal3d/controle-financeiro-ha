import { createPortal } from 'react-dom';
import { forwardRef, useEffect, useId, useRef } from 'react';
import { X, Loader2, ChevronLeft, ChevronRight, CalendarDays, Inbox, CircleAlert } from 'lucide-react';
import { addMonths, brl, cn, currentMonth, formatMonth, pct } from '../lib/format';
import { CategoryIcon } from './icons';

export function Logo({ size = 38, tagline = true, light = false }) {
  return (
    <div className={cn('brand', light && 'brand-light')}>
      <div className="brand-mark" style={{ width: size, height: size }}>
        <svg viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <rect width="64" height="64" rx="18" fill="currentColor" opacity="0.16" />
          <path d="M14 24.5C14 21.46 16.46 19 19.5 19H41C45.42 19 49 22.58 49 27C49 31.42 45.42 35 41 35H23C18.58 35 15 38.58 15 43C15 47.42 18.58 51 23 51H44.5C47.54 51 50 48.54 50 45.5" stroke="currentColor" strokeWidth="5.4" strokeLinecap="round" />
          <circle cx="44.5" cy="19.5" r="3.5" fill="#F6C453" />
        </svg>
      </div>
      <div className="brand-copy">
        <strong>Fluxo</strong>
        {tagline && <span>Controle financeiro</span>}
      </div>
    </div>
  );
}

const BUTTON_VARIANTS = {
  primary: 'btn-primary',
  secondary: 'btn-secondary',
  soft: 'btn-soft',
  ghost: 'btn-ghost',
  danger: 'btn-danger',
  outline: 'btn-outline'
};

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  loading = false,
  icon: Icon,
  iconRight: IconRight,
  className,
  type = 'button',
  ...props
}) {
  return (
    <button
      type={type}
      className={cn('btn', BUTTON_VARIANTS[variant] || 'btn-primary', `btn-${size}`, className)}
      disabled={loading || props.disabled}
      {...props}
    >
      {loading ? <Loader2 size={17} className="spin" /> : Icon ? <Icon size={size === 'sm' ? 15 : 17} /> : null}
      <span>{children}</span>
      {IconRight && !loading ? <IconRight size={size === 'sm' ? 15 : 17} /> : null}
    </button>
  );
}

export function IconButton({ icon: Icon, label, size = 'md', variant = 'ghost', className, ...props }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn('icon-btn', `icon-btn-${variant}`, `icon-btn-${size}`, className)}
      {...props}
    >
      <Icon size={size === 'sm' ? 16 : size === 'lg' ? 22 : 18} />
    </button>
  );
}

export function Card({ children, className, as: Tag = 'div', ...props }) {
  return <Tag className={cn('card', className)} {...props}>{children}</Tag>;
}

export function CardHeader({ title, subtitle, action, className }) {
  return (
    <div className={cn('card-header', className)}>
      <div>
        <h3>{title}</h3>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {action && <div className="card-header-action">{action}</div>}
    </div>
  );
}

export function Badge({ children, tone = 'neutral', dot = false, className }) {
  return (
    <span className={cn('badge', `badge-${tone}`, className)}>
      {dot && <i className="badge-dot" />}
      {children}
    </span>
  );
}

export function Avatar({ name = '', color = '#1F9D6B', size = 32, className, title }) {
  const letters = name.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase() || '?';
  return (
    <span
      className={cn('avatar', className)}
      title={title || name}
      style={{
        width: size,
        height: size,
        background: `color-mix(in srgb, ${color} 18%, transparent)`,
        color,
        fontSize: Math.max(10, Math.round(size * 0.34))
      }}
    >
      {letters}
    </span>
  );
}

export function AvatarGroup({ users = [], size = 26, max = 4 }) {
  const visible = users.slice(0, max);
  const rest = users.length - visible.length;
  return (
    <span className="avatar-group">
      {visible.map((user) => (
        <Avatar key={user.id || user.userId || user.name} name={user.name} color={user.avatarColor || user.color} size={size} />
      ))}
      {rest > 0 && (
        <span className="avatar avatar-more" style={{ width: size, height: size, fontSize: 10 }}>
          +{rest}
        </span>
      )}
    </span>
  );
}

export function Progress({ value = 0, color = 'var(--accent)', height = 7, tone, className }) {
  const safe = Math.max(0, Math.min(100, Number(value) || 0));
  const over = Number(value) > 100;
  return (
    <div className={cn('progress', className)} style={{ height }} role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <span
        style={{
          width: `${safe}%`,
          background: tone === 'danger' || over ? 'var(--danger)' : tone === 'warning' ? 'var(--warning)' : color
        }}
      />
    </div>
  );
}

export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md', className, closeOnBackdrop = true }) {
  const titleId = useId();
  const panelRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    setTimeout(() => {
      const focusable = panelRef.current?.querySelector('input, select, textarea, button');
      focusable?.focus?.({ preventScroll: true });
    }, 60);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div className="modal-layer" role="presentation">
      <div
        className="modal-backdrop"
        onClick={() => { if (closeOnBackdrop) onClose?.(); }}
      />
      <div
        ref={panelRef}
        className={cn('modal', `modal-${size}`, className)}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
      >
        <div className="modal-head">
          <div>
            {title && <h2 id={titleId}>{title}</h2>}
            {subtitle && <p>{subtitle}</p>}
          </div>
          <IconButton icon={X} label="Fechar" onClick={onClose} />
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

export function ConfirmDialog({ open, onClose, onConfirm, title = 'Confirmar ação', message, confirmLabel = 'Confirmar', danger = false, loading = false }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>{confirmLabel}</Button>
        </>
      )}
    >
      <div className="confirm-body">
        <div className={cn('confirm-icon', danger && 'danger')}>
          <CircleAlert size={22} />
        </div>
        <p>{message}</p>
      </div>
    </Modal>
  );
}

export const Input = forwardRef(function Input({ className, icon: Icon, ...props }, ref) {
  if (Icon) {
    return (
      <span className="input-with-icon">
        <Icon size={17} />
        <input ref={ref} className={cn('input', className)} {...props} />
      </span>
    );
  }
  return <input ref={ref} className={cn('input', className)} {...props} />;
});

export const Select = forwardRef(function Select({ children, className, ...props }, ref) {
  return <select ref={ref} className={cn('select', className)} {...props}>{children}</select>;
});

export const Textarea = forwardRef(function Textarea({ className, ...props }, ref) {
  return <textarea ref={ref} className={cn('textarea', className)} {...props} />;
});

export function Field({ label, hint, error, children, className, optional = false, htmlFor }) {
  return (
    <div className={cn('field', className)}>
      {label && (
        <label className="field-label" htmlFor={htmlFor}>
          {label}
          {optional && <span className="field-optional">opcional</span>}
        </label>
      )}
      {children}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </div>
  );
}

export function Toggle({ checked, onChange, label, description, className, disabled }) {
  return (
    <label className={cn('toggle-row', disabled && 'is-disabled', className)}>
      <span className="toggle-copy">
        {label && <strong>{label}</strong>}
        {description && <small>{description}</small>}
      </span>
      <input
        type="checkbox"
        checked={Boolean(checked)}
        onChange={(event) => onChange?.(event.target.checked)}
        disabled={disabled}
      />
      <span className="switch"><span /></span>
    </label>
  );
}

export function Segmented({ options, value, onChange, className, size = 'md', fullWidth = false }) {
  return (
    <div className={cn('segmented', `segmented-${size}`, fullWidth && 'segmented-full', className)} role="tablist">
      {options.map((option) => {
        const Icon = option.icon;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={value === option.value}
            className={cn('segment', value === option.value && 'is-active')}
            onClick={() => onChange?.(option.value)}
            disabled={option.disabled}
          >
            {Icon && <Icon size={size === 'sm' ? 14 : 16} />}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function MonthPicker({ value, onChange, className }) {
  return (
    <div className={cn('month-picker', className)}>
      <IconButton icon={ChevronLeft} label="Mês anterior" size="sm" onClick={() => onChange(addMonths(value, -1))} />
      <div className="month-picker-label">
        <CalendarDays size={16} />
        <span>{formatMonth(value)}</span>
        <input
          type="month"
          value={value}
          onChange={(event) => event.target.value && onChange(event.target.value)}
          aria-label="Selecionar mês"
        />
      </div>
      <IconButton icon={ChevronRight} label="Próximo mês" size="sm" onClick={() => onChange(addMonths(value, 1))} />
      {value !== currentMonth() && (
        <button type="button" className="month-today" onClick={() => onChange(currentMonth())}>Hoje</button>
      )}
    </div>
  );
}

export function EmptyState({ icon: Icon = Inbox, title, description, action, compact = false, className }) {
  return (
    <div className={cn('empty-state', compact && 'is-compact', className)}>
      <div className="empty-icon"><Icon size={compact ? 22 : 28} /></div>
      <h4>{title}</h4>
      {description && <p>{description}</p>}
      {action}
    </div>
  );
}

export function StatCard({ label, value, hint, icon: Icon, tone = 'default', delta, deltaLabel, footer, className }) {
  return (
    <Card className={cn('stat-card', `stat-${tone}`, className)}>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        {Icon && <span className="stat-icon"><Icon size={18} /></span>}
      </div>
      <strong className="stat-value">{value}</strong>
      {(hint || delta != null) && (
        <div className="stat-meta">
          {delta != null && Number.isFinite(delta) && (
            <span className={cn('delta', delta >= 0 ? 'is-up' : 'is-down')}>
              {delta >= 0 ? '↑' : '↓'} {pct(Math.abs(delta))}
            </span>
          )}
          {hint && <span>{hint}</span>}
          {deltaLabel && <span>{deltaLabel}</span>}
        </div>
      )}
      {footer}
    </Card>
  );
}

export function Money({ value, tone, signed = false, className, cents = true }) {
  const number = Number(value) || 0;
  const resolvedTone = tone || (signed ? (number > 0 ? 'positive' : number < 0 ? 'negative' : 'neutral') : undefined);
  return (
    <span className={cn('money', resolvedTone && `money-${resolvedTone}`, className)}>
      {signed && number > 0 ? '+' : ''}{brl(number, { cents })}
    </span>
  );
}

export function Skeleton({ className, height, width }) {
  return <span className={cn('skeleton', className)} style={{ height, width }} />;
}

export function Spinner({ size = 20, label = 'Carregando' }) {
  return <span className="spinner" role="status" aria-label={label}><Loader2 size={size} className="spin" /></span>;
}

export function PageIntro({ eyebrow, title, description, actions }) {
  return (
    <div className="page-intro">
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function CategoryBadge({ category, size = 'md' }) {
  if (!category) return <span className="category-badge is-muted">Sem categoria</span>;
  return (
    <span className={cn('category-badge', `category-badge-${size}`)}>
      <span className="category-badge-icon" style={{ background: `color-mix(in srgb, ${category.color} 16%, transparent)`, color: category.color }}>
        <CategoryIcon name={category.icon} size={size === 'sm' ? 13 : 15} />
      </span>
      {category.name}
    </span>
  );
}

export function ValueChange({ value }) {
  if (value == null || !Number.isFinite(Number(value))) return <span className="muted">—</span>;
  const positive = value >= 0;
  return (
    <span className={cn('delta', positive ? 'is-up' : 'is-down')}>
      {positive ? '↑' : '↓'} {pct(Math.abs(value))}
    </span>
  );
}
