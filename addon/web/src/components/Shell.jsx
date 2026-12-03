import { useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard, ArrowLeftRight, CreditCard, Repeat, Landmark, Target,
  ChartColumnIncreasing, HandCoins, Settings, Plus, Menu, X, Moon, Sun,
  LogOut, ChevronDown, Check, WalletCards, PanelLeftClose, PanelLeftOpen,
  CircleCheck, CircleAlert, Info, CircleX, Sparkles, Users, CalendarDays
} from './icons';
import { useAuth } from '../context/AuthContext';
import { useUi } from '../context/UiContext';
import { useTheme } from '../hooks/useTheme';
import { Avatar, Button, IconButton, Logo, MonthPicker } from './ui';
import { cn, firstName, greeting, monthLabel } from '../lib/format';

const NAV = [
  {
    label: 'Visão geral',
    items: [
      { key: 'dashboard', label: 'Painel', icon: LayoutDashboard }
    ]
  },
  {
    label: 'Movimentações',
    items: [
      { key: 'transactions', label: 'Lançamentos', icon: ArrowLeftRight },
      { key: 'cards', label: 'Cartões e faturas', icon: CreditCard },
      { key: 'accounts', label: 'Contas', icon: Landmark }
    ]
  },
  {
    label: 'Planejamento',
    items: [
      { key: 'recurring', label: 'Despesas fixas', icon: Repeat },
      { key: 'budgets', label: 'Orçamentos', icon: Target },
      { key: 'reports', label: 'Relatórios', icon: ChartColumnIncreasing }
    ]
  },
  {
    label: 'Compartilhado',
    items: [
      { key: 'shared', label: 'Acertos', icon: HandCoins }
    ]
  }
];

const ROUTE_META = {
  dashboard: { title: 'Painel', month: true },
  transactions: { title: 'Lançamentos', month: true },
  cards: { title: 'Cartões e faturas', month: true },
  accounts: { title: 'Contas', month: false },
  recurring: { title: 'Despesas fixas', month: true },
  budgets: { title: 'Orçamentos', month: true },
  reports: { title: 'Relatórios', month: true },
  shared: { title: 'Acertos', month: false },
  settings: { title: 'Configurações', month: false }
};

export function Toasts() {
  const { toasts, dismissToast } = useUi();
  const icons = { success: CircleCheck, error: CircleAlert, info: Info };
  return (
    <div className="toast-viewport" aria-live="polite">
      {toasts.map((toast) => {
        const Icon = icons[toast.type] || Info;
        return (
          <div key={toast.id} className={cn('toast', `toast-${toast.type}`)}>
            <Icon size={18} />
            <span>{toast.message}</span>
            <button type="button" onClick={() => dismissToast(toast.id)} aria-label="Fechar aviso">
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function Shell({ route, navigate, children }) {
  const { user, households, activeHousehold, activeHouseholdId, switchHousehold, logout, isOwner } = useAuth();
  const { month, setMonth, openTransaction } = useUi();
  const { theme, toggle } = useTheme();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(localStorage.getItem('cf.sidebar') === 'collapsed');
  const [userMenu, setUserMenu] = useState(false);
  const menuRef = useRef(null);

  const meta = ROUTE_META[route] || ROUTE_META.dashboard;

  useEffect(() => {
    document.body.classList.toggle('drawer-open', drawerOpen);
    return () => document.body.classList.remove('drawer-open');
  }, [drawerOpen]);

  useEffect(() => {
    setDrawerOpen(false);
    setUserMenu(false);
  }, [route]);

  useEffect(() => {
    if (!userMenu) return undefined;
    const onClick = (event) => {
      if (!menuRef.current?.contains(event.target)) setUserMenu(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [userMenu]);

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem('cf.sidebar', next ? 'collapsed' : 'expanded');
  };

  const go = (key) => {
    navigate(key);
    setDrawerOpen(false);
  };

  const navContent = (
    <>
      <div className="sidebar-head">
        <Logo size={collapsed ? 36 : 40} tagline={!collapsed} light />
        <IconButton
          icon={collapsed ? PanelLeftOpen : PanelLeftClose}
          label={collapsed ? 'Expandir menu' : 'Recolher menu'}
          className="sidebar-collapse"
          onClick={toggleCollapsed}
        />
        <IconButton icon={X} label="Fechar menu" className="sidebar-close" onClick={() => setDrawerOpen(false)} />
      </div>

      <div className="household-switch">
        {!collapsed && <span className="sidebar-label">Espaço financeiro</span>}
        <div className="household-select-wrap">
          <Users size={16} />
          <select
            value={activeHouseholdId}
            onChange={(event) => switchHousehold(event.target.value)}
            aria-label="Escolher espaço financeiro"
          >
            {households.map((household) => (
              <option key={household.id} value={household.id}>{household.name}</option>
            ))}
          </select>
          <ChevronDown size={14} />
        </div>
        {!collapsed && activeHousehold && (
          <span className="household-meta">
            {activeHousehold.memberCount} {activeHousehold.memberCount === 1 ? 'membro' : 'membros'} · {isOwner ? 'administrador' : 'membro'}
          </span>
        )}
      </div>

      <nav className="sidebar-nav">
        {NAV.map((group) => (
          <div className="nav-group" key={group.label}>
            {!collapsed && <span className="sidebar-label">{group.label}</span>}
            {group.items.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  className={cn('nav-item', route === item.key && 'is-active')}
                  onClick={() => go(item.key)}
                  title={collapsed ? item.label : undefined}
                >
                  <Icon size={19} />
                  {!collapsed && <span>{item.label}</span>}
                  {route === item.key && <i className="nav-active-dot" />}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="sidebar-foot">
        <button type="button" className={cn('nav-item', route === 'settings' && 'is-active')} onClick={() => go('settings')}>
          <Settings size={19} />
          {!collapsed && <span>Configurações</span>}
        </button>
        <div className="sidebar-user">
          <Avatar name={user?.name} color={user?.avatarColor} size={collapsed ? 34 : 38} />
          {!collapsed && (
            <div className="sidebar-user-copy">
              <strong>{user?.name}</strong>
              <span>{user?.email}</span>
            </div>
          )}
          {!collapsed && <IconButton icon={LogOut} label="Sair" size="sm" onClick={logout} />}
        </div>
      </div>
    </>
  );

  return (
    <div className={cn('app-shell', collapsed && 'sidebar-collapsed')}>
      <aside className="sidebar">{navContent}</aside>

      <div className={cn('drawer', drawerOpen && 'is-open')}>
        <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)} />
        <aside className="drawer-panel">{navContent}</aside>
      </div>

      <div className="app-main">
        <header className="topbar">
          <div className="topbar-left">
            <IconButton icon={Menu} label="Abrir menu" className="mobile-menu" onClick={() => setDrawerOpen(true)} />
            <div className="topbar-title">
              <span>{meta.title}</span>
              <small>{activeHousehold?.name}</small>
            </div>
          </div>

          <div className="topbar-right">
            {meta.month && <MonthPicker value={month} onChange={setMonth} className="topbar-month" />}
            <Button icon={Plus} onClick={() => openTransaction()} className="topbar-add">Novo lançamento</Button>
            <IconButton icon={theme === 'dark' ? Sun : Moon} label={theme === 'dark' ? 'Tema claro' : 'Tema escuro'} onClick={toggle} />
            <div className="user-menu" ref={menuRef}>
              <button type="button" className="user-menu-trigger" onClick={() => setUserMenu((v) => !v)} aria-expanded={userMenu}>
                <Avatar name={user?.name} color={user?.avatarColor} size={32} />
                <span className="user-menu-name">{firstName(user?.name)}</span>
                <ChevronDown size={14} />
              </button>
              {userMenu && (
                <div className="user-menu-popover">
                  <div className="user-menu-head">
                    <Avatar name={user?.name} color={user?.avatarColor} size={40} />
                    <div>
                      <strong>{user?.name}</strong>
                      <span>{user?.email}</span>
                    </div>
                  </div>
                  <button type="button" onClick={() => { setUserMenu(false); navigate('settings'); }}>
                    <Settings size={16} /> Configurações
                  </button>
                  <button type="button" onClick={() => { setUserMenu(false); navigate('settings'); }}>
                    <Users size={16} /> Espaço e membros
                  </button>
                  <hr />
                  <button type="button" className="is-danger" onClick={logout}>
                    <LogOut size={16} /> Sair da conta
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="page">{children}</main>
      </div>

      <nav className="bottom-nav">
        {[
          { key: 'dashboard', label: 'Painel', icon: LayoutDashboard },
          { key: 'transactions', label: 'Lançamentos', icon: ArrowLeftRight },
          { key: 'cards', label: 'Cartões', icon: WalletCards },
          { key: 'reports', label: 'Relatórios', icon: ChartColumnIncreasing }
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button key={item.key} type="button" className={cn(route === item.key && 'is-active')} onClick={() => go(item.key)}>
              <Icon size={20} />
              <span>{item.label}</span>
            </button>
          );
        })}
        <button type="button" onClick={() => setDrawerOpen(true)}>
          <Menu size={20} />
          <span>Mais</span>
        </button>
      </nav>
    </div>
  );
}
