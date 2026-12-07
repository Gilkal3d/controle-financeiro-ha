import { AuthProvider, useAuth } from './context/AuthContext';
import { UiProvider } from './context/UiContext';
import { Shell, Toasts } from './components/Shell';
import { TransactionModal } from './components/TransactionModal';
import { ChangePasswordGate } from './components/ChangePasswordGate';
import { Logo, Spinner } from './components/ui';
import { useHashRoute } from './hooks/useHashRoute';
import AuthPage from './pages/AuthPage';
import DashboardPage from './pages/DashboardPage';
import TransactionsPage from './pages/TransactionsPage';
import CardsPage from './pages/CardsPage';
import RecurringPage from './pages/RecurringPage';
import AccountsPage from './pages/AccountsPage';
import BudgetsPage from './pages/BudgetsPage';
import ReportsPage from './pages/ReportsPage';
import SharedPage from './pages/SharedPage';
import SettingsPage from './pages/SettingsPage';

const PAGES = {
  dashboard: DashboardPage,
  transactions: TransactionsPage,
  cards: CardsPage,
  recurring: RecurringPage,
  accounts: AccountsPage,
  budgets: BudgetsPage,
  reports: ReportsPage,
  shared: SharedPage,
  settings: SettingsPage
};

function Splash() {
  return (
    <div className="splash-screen">
      <Logo size={52} />
      <div className="splash-loader">
        <Spinner size={20} />
        <span>Preparando seu espaço financeiro…</span>
      </div>
    </div>
  );
}

function RoutedApp() {
  const { boot, user } = useAuth();
  const [route, navigate] = useHashRoute();

  if (boot) return <Splash />;
  if (!user) return <AuthPage />;
  if (user.mustChangePassword) return <ChangePasswordGate />;

  const Page = PAGES[route] || DashboardPage;

  return (
    <Shell route={route in PAGES ? route : 'dashboard'} navigate={navigate}>
      <Page navigate={navigate} />
      <TransactionModal />
      <Toasts />
    </Shell>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <UiProvider>
        <RoutedApp />
      </UiProvider>
    </AuthProvider>
  );
}
