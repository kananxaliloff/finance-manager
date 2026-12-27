import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  ReceiptText,
  CalendarClock,
  Wallet,
  CreditCard,
  Banknote,
  Target,
  PiggyBank,
  ShoppingBag,
  Landmark,
  Plus,
  LogOut,
  Eye,
  EyeOff,
  Pencil,
  Search,
  Check,
  Clock,
  AlertTriangle,
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  ChevronRight,
  Loader2,
  Repeat,
} from 'lucide-react';
import { apiRequest, clearAuthToken, getAuthToken } from '../api/client';
import {
  SUPPORTED_CURRENCIES,
  formatDate,
  formatMoney,
  getOrdinalDay,
  maskCardNumber,
} from '../utils/format';
import { ToastContainer, useToast } from '../components/Toast';
import AccountModal from '../components/AccountModal';
import TargetModal from '../components/TargetModal';
import TransactionModal from '../components/TransactionModal';
import RecurringModal from '../components/RecurringModal';

const HIDE_BALANCES_KEY = 'financeManager.hideBalances';

const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', Icon: LayoutDashboard },
  { id: 'transactions', label: 'Transactions', Icon: ReceiptText },
  { id: 'recurring', label: 'Monthly', Icon: CalendarClock },
];

const VIEW_META = {
  overview: {
    title: 'Financial Overview',
    subtitle: 'Your actual balances, target allocations, and safe-to-spend total.',
  },
  transactions: {
    title: 'Transactions',
    subtitle: 'Full ledger history across all accounts and targets.',
  },
  recurring: {
    title: 'Monthly Rules',
    subtitle: 'Review pending confirmations and manage scheduled bills or income.',
  },
};

const TARGET_META = {
  SAVING: { label: 'Savings', Icon: PiggyBank, iconClass: 'entity-icon-violet', badgeClass: 'badge-violet' },
  PURCHASE: { label: 'Wishlist', Icon: ShoppingBag, iconClass: 'entity-icon-amber', badgeClass: 'badge-amber' },
  DEBT: { label: 'Debt', Icon: Landmark, iconClass: 'entity-icon-rose', badgeClass: 'badge-rose' },
};

const TX_FILTER_OPTIONS = [
  { value: 'ALL', label: 'All' },
  { value: 'INCOME', label: 'Income' },
  { value: 'EXPENSE', label: 'Expense' },
  { value: 'TRANSFER', label: 'Transfer' },
];

function readHideBalancesPref() {
  try {
    return localStorage.getItem(HIDE_BALANCES_KEY) === 'true';
  } catch {
    return false;
  }
}

function getTransactionDisplayMeta(tx, accountMap, targetMap) {
  const sourceAcc = tx.SourceAccountID ? accountMap.get(tx.SourceAccountID) : null;
  const destAcc = tx.DestinationAccountID ? accountMap.get(tx.DestinationAccountID) : null;
  const target = tx.TargetID ? targetMap.get(tx.TargetID) : null;

  const sourceName = sourceAcc?.Name || (tx.SourceAccountID ? `Account #${tx.SourceAccountID}` : '');
  const destName = destAcc?.Name || (tx.DestinationAccountID ? `Account #${tx.DestinationAccountID}` : '');
  const targetName = target?.Name || (tx.TargetID ? `Target #${tx.TargetID}` : '');

  if (tx.Type === 'INCOME') {
    return {
      badgeLabel: 'Income',
      badgeClass: 'badge-emerald',
      BadgeIcon: ArrowDownLeft,
      routeLabel: sourceName || 'Account deposit',
      amountClass: 'text-emerald',
      showSign: true,
      signedAmount: Math.abs(Number(tx.Amount) || 0),
    };
  }

  if (tx.Type === 'EXPENSE') {
    return {
      badgeLabel: 'Expense',
      badgeClass: 'badge-rose',
      BadgeIcon: ArrowUpRight,
      routeLabel: sourceName || 'Account expense',
      amountClass: 'text-rose',
      showSign: true,
      signedAmount: -Math.abs(Number(tx.Amount) || 0),
    };
  }

  // TRANSFER — distinguish virtual target assignment vs account-to-account transfer
  if (!tx.SourceAccountID && tx.TargetID) {
    return {
      badgeLabel: 'Assign',
      badgeClass: 'badge-violet',
      BadgeIcon: Target,
      routeLabel: `Assign → ${targetName}`,
      amountClass: 'text-violet',
      showSign: false,
      signedAmount: Math.abs(Number(tx.Amount) || 0),
    };
  }

  if (tx.SourceAccountID && tx.DestinationAccountID) {
    return {
      badgeLabel: 'Transfer',
      badgeClass: 'badge-sky',
      BadgeIcon: ArrowLeftRight,
      routeLabel: `${sourceName} → ${destName}`,
      amountClass: 'text-secondary',
      showSign: false,
      signedAmount: Math.abs(Number(tx.Amount) || 0),
    };
  }

  if (tx.SourceAccountID && tx.TargetID) {
    return {
      badgeLabel: 'Transfer',
      badgeClass: 'badge-sky',
      BadgeIcon: ArrowLeftRight,
      routeLabel: `${sourceName} → ${targetName}`,
      amountClass: 'text-secondary',
      showSign: false,
      signedAmount: Math.abs(Number(tx.Amount) || 0),
    };
  }

  return {
    badgeLabel: 'Transfer',
    badgeClass: 'badge-neutral',
    BadgeIcon: ArrowLeftRight,
    routeLabel: sourceName || destName || targetName || 'Internal transfer',
    amountClass: 'text-secondary',
    showSign: false,
    signedAmount: Math.abs(Number(tx.Amount) || 0),
  };
}

function DashboardSkeleton() {
  return (
    <>
      <div className="kpi-grid">
        <div className="skeleton skeleton-card" style={{ height: 220 }} />
        <div className="kpi-side-stack">
          <div className="skeleton skeleton-card" style={{ height: 102 }} />
          <div className="skeleton skeleton-card" style={{ height: 102 }} />
        </div>
      </div>
      <div className="two-col-grid">
        <div className="skeleton skeleton-card" style={{ height: 260 }} />
        <div className="skeleton skeleton-card" style={{ height: 260 }} />
      </div>
      <div className="skeleton skeleton-card" style={{ height: 200 }} />
    </>
  );
}

export default function Dashboard() {
  const navigate = useNavigate();
  const { toasts, success: toastSuccess, error: toastError, dismiss: dismissToast } = useToast();

  const [activeView, setActiveView] = useState('overview');
  const [baseCurrency, setBaseCurrency] = useState('AZN');
  const [hideBalances, setHideBalances] = useState(readHideBalancesPref);

  const [dashboardData, setDashboardData] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [recurringRules, setRecurringRules] = useState([]);
  const [pendingRecurring, setPendingRecurring] = useState([]);

  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshingCurrency, setRefreshingCurrency] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [confirmingIds, setConfirmingIds] = useState(() => new Set());

  // Transactions filter state
  const [txSearch, setTxSearch] = useState('');
  const [txTypeFilter, setTxTypeFilter] = useState('ALL');

  // Modal states
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState(null);

  const [targetModalOpen, setTargetModalOpen] = useState(false);
  const [editingTarget, setEditingTarget] = useState(null);

  const [transactionModalOpen, setTransactionModalOpen] = useState(false);
  const [transactionPreset, setTransactionPreset] = useState(null);

  const [recurringModalOpen, setRecurringModalOpen] = useState(false);

  const handleUnauthorized = useCallback(() => {
    clearAuthToken();
    navigate('/login', { replace: true });
  }, [navigate]);

  const loadDashboard = useCallback(
    async (currency, { silent = false } = {}) => {
      if (!silent) {
        setRefreshingCurrency(true);
      }
      const data = await apiRequest(
        `/api/v1/finance/dashboard?baseCurrency=${encodeURIComponent(currency)}`
      );
      setDashboardData(data);
      setRefreshingCurrency(false);
    },
    []
  );

  const loadTransactions = useCallback(async () => {
    const data = await apiRequest('/api/v1/finance/transactions');
    setTransactions(Array.isArray(data) ? data : []);
  }, []);

  const loadRecurring = useCallback(async () => {
    const [rules, pending] = await Promise.all([
      apiRequest('/api/v1/finance/recurring'),
      apiRequest('/api/v1/finance/recurring/pending'),
    ]);
    setRecurringRules(Array.isArray(rules) ? rules : []);
    setPendingRecurring(Array.isArray(pending) ? pending : []);
  }, []);

  const loadAll = useCallback(
    async (currency) => {
      if (!getAuthToken()) {
        navigate('/login', { replace: true });
        return;
      }

      setLoadError('');
      try {
        await Promise.all([
          loadDashboard(currency, { silent: true }),
          loadTransactions(),
          loadRecurring(),
        ]);
      } catch (err) {
        if (err.unauthorized) {
          handleUnauthorized();
          return;
        }
        setLoadError(err.message || 'Unable to load your financial dashboard.');
      } finally {
        setInitialLoading(false);
        setRefreshingCurrency(false);
      }
    },
    [navigate, loadDashboard, loadTransactions, loadRecurring, handleUnauthorized]
  );

  useEffect(() => {
    loadAll(baseCurrency);
    // Only run full parallel hydration on initial mount; currency switches only re-fetch dashboard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCurrencyChange = useCallback(
    async (nextCurrency) => {
      if (nextCurrency === baseCurrency) return;
      setBaseCurrency(nextCurrency);
      setLoadError('');
      try {
        await loadDashboard(nextCurrency);
      } catch (err) {
        setRefreshingCurrency(false);
        if (err.unauthorized) {
          handleUnauthorized();
          return;
        }
        toastError(err.message || 'Failed to switch currency.');
      }
    },
    [baseCurrency, loadDashboard, handleUnauthorized, toastError]
  );

  const toggleHideBalances = () => {
    setHideBalances((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(HIDE_BALANCES_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const handleLogout = () => {
    clearAuthToken();
    navigate('/login', { replace: true });
  };

  const handleConfirmRecurring = async (rule) => {
    setConfirmingIds((prev) => {
      const next = new Set(prev);
      next.add(rule.ID);
      return next;
    });

    try {
      await apiRequest(`/api/v1/finance/recurring/confirm/${rule.ID}`, {
        method: 'POST',
      });
      toastSuccess(`Confirmed "${rule.Description || 'Monthly transaction'}".`);
      await Promise.all([
        loadDashboard(baseCurrency, { silent: true }),
        loadTransactions(),
        loadRecurring(),
      ]);
    } catch (err) {
      if (err.unauthorized) {
        handleUnauthorized();
        return;
      }
      toastError(err.message || 'Failed to confirm monthly rule.');
    } finally {
      setConfirmingIds((prev) => {
        const next = new Set(prev);
        next.delete(rule.ID);
        return next;
      });
    }
  };

  const refreshAfterMutation = useCallback(
    async (message, { refreshRecurring = false } = {}) => {
      if (message) toastSuccess(message);
      try {
        const tasks = [
          loadDashboard(baseCurrency, { silent: true }),
          loadTransactions(),
        ];
        if (refreshRecurring) {
          tasks.push(loadRecurring());
        }
        await Promise.all(tasks);
      } catch (err) {
        if (err.unauthorized) {
          handleUnauthorized();
          return;
        }
        toastError(err.message || 'Data refreshed with an error.');
      }
    },
    [baseCurrency, loadDashboard, loadTransactions, loadRecurring, handleUnauthorized, toastSuccess, toastError]
  );

  // Derived collections & lookup maps
  const accounts = useMemo(
    () => (Array.isArray(dashboardData?.accounts) ? dashboardData.accounts : []),
    [dashboardData]
  );
  const targets = useMemo(
    () => (Array.isArray(dashboardData?.targets) ? dashboardData.targets : []),
    [dashboardData]
  );

  const accountMap = useMemo(() => {
    const map = new Map();
    accounts.forEach((acc) => map.set(acc.ID, acc));
    return map;
  }, [accounts]);

  const targetMap = useMemo(() => {
    const map = new Map();
    targets.forEach((t) => map.set(t.ID, t));
    return map;
  }, [targets]);

  const pendingIds = useMemo(() => {
    const set = new Set();
    pendingRecurring.forEach((item) => set.add(item.ID));
    return set;
  }, [pendingRecurring]);

  const totalActual = Number(dashboardData?.totalActualMoney) || 0;
  const totalAssigned = Number(dashboardData?.totalAssignedTargets) || 0;
  const availableMoney = Number(dashboardData?.availableMoney) || 0;
  const isOverAllocated = availableMoney < 0;

  const allocationPercent = useMemo(() => {
    if (totalActual <= 0) {
      return totalAssigned > 0 ? 100 : 0;
    }
    return Math.min(100, Math.max(0, (totalAssigned / totalActual) * 100));
  }, [totalActual, totalAssigned]);

  const rawAllocationRatio = useMemo(() => {
    if (totalActual <= 0) return totalAssigned > 0 ? 100 : 0;
    return Math.round((totalAssigned / totalActual) * 100);
  }, [totalActual, totalAssigned]);

  const enrichedTransactions = useMemo(
    () =>
      transactions.map((tx) => ({
        tx,
        meta: getTransactionDisplayMeta(tx, accountMap, targetMap),
      })),
    [transactions, accountMap, targetMap]
  );

  const filteredTransactions = useMemo(() => {
    const query = txSearch.trim().toLowerCase();
    return enrichedTransactions.filter(({ tx, meta }) => {
      if (txTypeFilter !== 'ALL' && tx.Type !== txTypeFilter) return false;
      if (!query) return true;
      const haystack = [
        tx.Description || '',
        meta.routeLabel || '',
        meta.badgeLabel || '',
        tx.Currency || '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [enrichedTransactions, txSearch, txTypeFilter]);

  const recentTransactions = useMemo(
    () => enrichedTransactions.slice(0, 5),
    [enrichedTransactions]
  );

  // Modal openers
  const openCreateAccount = () => {
    setEditingAccount(null);
    setAccountModalOpen(true);
  };

  const openEditAccount = (account) => {
    setEditingAccount(account);
    setAccountModalOpen(true);
  };

  const openCreateTarget = () => {
    setEditingTarget(null);
    setTargetModalOpen(true);
  };

  const openEditTarget = (target) => {
    setEditingTarget(target);
    setTargetModalOpen(true);
  };

  const openNewTransaction = (preset = null) => {
    setTransactionPreset(preset);
    setTransactionModalOpen(true);
  };

  const currentViewMeta = VIEW_META[activeView] || VIEW_META.overview;

  return (
    <div className="app-shell">
      {/* Desktop Left Sidebar */}
      <aside className="app-sidebar" aria-label="Primary navigation">
        <div className="brand-lockup">
          <span className="brand-mark" aria-hidden="true">
            <Wallet size={18} />
          </span>
          <div className="brand-text">
            <span className="brand-title">Finance Manager</span>
            <span className="brand-subtitle">Actual vs. Available</span>
          </div>
        </div>

        <nav className="nav-list">
          {NAV_ITEMS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className={`nav-item ${activeView === id ? 'active' : ''}`}
              onClick={() => setActiveView(id)}
              aria-current={activeView === id ? 'page' : undefined}
            >
              <Icon size={18} />
              <span>{label}</span>
              {id === 'recurring' && pendingRecurring.length > 0 && (
                <span className="nav-badge" aria-label={`${pendingRecurring.length} pending`}>
                  {pendingRecurring.length}
                </span>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={() => openNewTransaction(null)}
          >
            <Plus size={16} />
            New Transaction
          </button>
          <button
            type="button"
            className="nav-item"
            onClick={handleLogout}
          >
            <LogOut size={18} />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="app-main">
        {/* Top Bar */}
        <header className="topbar">
          <div>
            <h1 className="topbar-title">{currentViewMeta.title}</h1>
            <p className="topbar-subtitle">{currentViewMeta.subtitle}</p>
          </div>

          <div className="topbar-actions">
            <div className="segmented-control segmented-sm" role="group" aria-label="Base currency">
              {SUPPORTED_CURRENCIES.map((code) => (
                <button
                  key={code}
                  type="button"
                  className={`segmented-btn ${baseCurrency === code ? 'active' : ''}`}
                  onClick={() => handleCurrencyChange(code)}
                  aria-pressed={baseCurrency === code}
                >
                  {code}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="btn btn-secondary btn-icon"
              onClick={toggleHideBalances}
              aria-label={hideBalances ? 'Show balances' : 'Hide balances'}
              title={hideBalances ? 'Show balances' : 'Hide balances'}
            >
              {hideBalances ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>

            <button
              type="button"
              className="btn btn-primary"
              onClick={() => openNewTransaction(null)}
            >
              <Plus size={16} />
              New Transaction
            </button>
          </div>
        </header>

        {/* Global Load Error */}
        {loadError && (
          <div className="error-banner" role="alert" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <AlertCircle size={16} style={{ flexShrink: 0 }} />
              <span>{loadError}</span>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => loadAll(baseCurrency)}
            >
              Retry
            </button>
          </div>
        )}

        {initialLoading ? (
          <DashboardSkeleton />
        ) : (
          <>
            {/* ====================== OVERVIEW VIEW ====================== */}
            {activeView === 'overview' && (
              <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '1.35rem' }}>
                {/* Actionable Pending Monthly Confirmations Banner */}
                {pendingRecurring.length > 0 && (
                  <section className="pending-banner" aria-label="Pending monthly confirmations">
                    <div className="pending-banner-header">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                        <span className="entity-icon entity-icon-amber" style={{ width: 34, height: 34 }}>
                          <Clock size={16} />
                        </span>
                        <div>
                          <h2 className="card-title" style={{ color: '#fde68a' }}>
                            {pendingRecurring.length} recurring{' '}
                            {pendingRecurring.length === 1 ? 'item' : 'items'} ready to confirm
                          </h2>
                          <p className="card-subtitle">
                            Balances update only after you explicitly confirm each entry.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setActiveView('recurring')}
                      >
                        Manage rules
                        <ChevronRight size={14} />
                      </button>
                    </div>

                    <div className="pending-banner-list">
                      {pendingRecurring.map((item) => {
                        const isIncome = item.Type === 'INCOME';
                        const isConfirming = confirmingIds.has(item.ID);
                        const acc = item.SourceAccountID ? accountMap.get(item.SourceAccountID) : null;
                        return (
                          <div key={item.ID} className="pending-item">
                            <div className="pending-item-info">
                              <span
                                className={`entity-icon ${isIncome ? 'entity-icon-emerald' : 'entity-icon-rose'}`}
                                style={{ width: 34, height: 34 }}
                              >
                                {isIncome ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
                              </span>
                              <div className="entity-info">
                                <div className="entity-name-row">
                                  <span className="entity-name">{item.Description || 'Monthly item'}</span>
                                  <span className={`badge ${isIncome ? 'badge-emerald' : 'badge-rose'}`}>
                                    {isIncome ? 'Income' : 'Expense'}
                                  </span>
                                </div>
                                <span className="entity-sub">
                                  {acc ? acc.Name : 'Scheduled rule'} · Due {getOrdinalDay(item.DayOfMonth)} of month
                                </span>
                              </div>
                            </div>

                            <div className="pending-item-actions">
                              <span
                                className={`tabular-nums ${isIncome ? 'text-emerald' : 'text-rose'}`}
                                style={{ fontWeight: 700, fontSize: '0.9375rem', marginRight: '0.35rem' }}
                              >
                                {formatMoney(
                                  isIncome ? Math.abs(item.Amount) : -Math.abs(item.Amount),
                                  item.Currency,
                                  { showSign: true, hidden: hideBalances }
                                )}
                              </span>
                              <button
                                type="button"
                                className="btn btn-emerald btn-sm"
                                onClick={() => handleConfirmRecurring(item)}
                                disabled={isConfirming}
                              >
                                {isConfirming ? (
                                  <>
                                    <Loader2 size={13} className="animate-spin" />
                                    Confirming…
                                  </>
                                ) : (
                                  <>
                                    <Check size={14} />
                                    Confirm
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Hero KPI Section */}
                <section className="kpi-grid" aria-label="Key financial balances">
                  <div className={`kpi-hero ${isOverAllocated ? 'is-overallocated' : ''}`}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
                        <span className="kpi-label">
                          {isOverAllocated ? (
                            <AlertTriangle size={14} className="text-rose" />
                          ) : (
                            <Wallet size={14} className="text-emerald" />
                          )}
                          Available Money
                        </span>
                        <span className={`badge ${isOverAllocated ? 'badge-rose' : 'badge-emerald'}`}>
                          {refreshingCurrency ? 'Updating…' : isOverAllocated ? 'Over-allocated' : `Base · ${baseCurrency}`}
                        </span>
                      </div>

                      <div className="kpi-value-hero">
                        {formatMoney(availableMoney, baseCurrency, { hidden: hideBalances })}
                      </div>

                      {isOverAllocated ? (
                        <p className="kpi-meta text-rose">
                          Over-allocated by{' '}
                          <strong className="tabular-nums">
                            {formatMoney(Math.abs(availableMoney), baseCurrency, { hidden: hideBalances })}
                          </strong>{' '}
                          — record income or reduce a target allocation.
                        </p>
                      ) : (
                        <p className="kpi-meta">
                          Safe to spend after setting aside funds for your active targets.
                        </p>
                      )}
                    </div>

                    {/* Transparent Formula Bar */}
                    <div className="formula-bar" aria-label="Available money formula">
                      <div className="formula-item">
                        <span>Actual</span>
                        <strong>{formatMoney(totalActual, baseCurrency, { hidden: hideBalances })}</strong>
                      </div>
                      <span className="formula-op" aria-hidden="true">−</span>
                      <div className="formula-item">
                        <span>Assigned</span>
                        <strong className="text-violet">
                          {formatMoney(totalAssigned, baseCurrency, { hidden: hideBalances })}
                        </strong>
                      </div>
                      <span className="formula-op" aria-hidden="true">=</span>
                      <div className="formula-item">
                        <span>Available</span>
                        <strong className={isOverAllocated ? 'text-rose' : 'text-emerald'}>
                          {formatMoney(availableMoney, baseCurrency, { hidden: hideBalances })}
                        </strong>
                      </div>
                    </div>

                    {/* Allocation Meter */}
                    <div>
                      <div className="allocation-meter" role="progressbar" aria-valuenow={Math.min(100, rawAllocationRatio)} aria-valuemin={0} aria-valuemax={100}>
                        <div
                          className={`allocation-meter-fill ${isOverAllocated ? 'is-overallocated' : ''}`}
                          style={{ width: `${allocationPercent}%` }}
                        />
                      </div>
                      <div className="allocation-legend">
                        <span>
                          {hideBalances
                            ? '••% of actual money assigned'
                            : `${rawAllocationRatio}% of actual money assigned`}
                        </span>
                        <span>
                          {isOverAllocated
                            ? 'Exceeds actual balance'
                            : formatMoney(Math.max(0, totalActual - totalAssigned), baseCurrency, { hidden: hideBalances }) + ' unassigned'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Side Stack: Actual Money & Assigned Targets */}
                  <div className="kpi-side-stack">
                    <div className="kpi-card">
                      <div>
                        <div className="kpi-label">
                          <Landmark size={14} className="text-sky" />
                          Actual Money
                        </div>
                        <div className="kpi-value">
                          {formatMoney(totalActual, baseCurrency, { hidden: hideBalances })}
                        </div>
                      </div>
                      <p className="kpi-meta">
                        Across {accounts.length} {accounts.length === 1 ? 'account' : 'accounts'} (converted to {baseCurrency})
                      </p>
                    </div>

                    <div className="kpi-card">
                      <div>
                        <div className="kpi-label">
                          <Target size={14} className="text-violet" />
                          Assigned Targets
                        </div>
                        <div className="kpi-value text-violet">
                          {formatMoney(totalAssigned, baseCurrency, { hidden: hideBalances })}
                        </div>
                      </div>
                      <p className="kpi-meta">
                        Reserved across {targets.length} {targets.length === 1 ? 'target' : 'targets'}
                      </p>
                    </div>
                  </div>
                </section>

                {/* Two-Column Accounts & Targets Grid */}
                <section className="two-col-grid">
                  {/* Accounts Card */}
                  <div className="glass-card">
                    <div className="card-header">
                      <div>
                        <h2 className="card-title">Accounts</h2>
                        <p className="card-subtitle">Where your actual money physically sits.</p>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={openCreateAccount}
                      >
                        <Plus size={14} />
                        Add
                      </button>
                    </div>

                    {accounts.length === 0 ? (
                      <div className="empty-state">
                        <span className="empty-state-icon">
                          <Wallet size={22} />
                        </span>
                        <h3>No accounts yet</h3>
                        <p>Add a cash wallet or bank card to establish your actual balance.</p>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={openCreateAccount}
                        >
                          <Plus size={14} />
                          Add Account
                        </button>
                      </div>
                    ) : (
                      <div className="entity-list">
                        {accounts.map((acc) => {
                          const isCard = acc.Type === 'CARD';
                          const masked = isCard ? maskCardNumber(acc.CardNumber) : '';
                          return (
                            <div key={acc.ID} className="entity-row">
                              <div className="entity-main">
                                <span
                                  className={`entity-icon ${isCard ? 'entity-icon-sky' : 'entity-icon-emerald'}`}
                                >
                                  {isCard ? <CreditCard size={18} /> : <Banknote size={18} />}
                                </span>
                                <div className="entity-info">
                                  <div className="entity-name-row">
                                    <span className="entity-name" title={acc.Name}>
                                      {acc.Name}
                                    </span>
                                    <span className={`badge ${isCard ? 'badge-sky' : 'badge-emerald'}`}>
                                      {isCard ? 'Card' : 'Cash'}
                                    </span>
                                  </div>
                                  <span className="entity-sub tabular-nums">
                                    {masked || (isCard ? 'Bank card account' : 'Cash wallet')} · {acc.Currency}
                                  </span>
                                </div>
                              </div>

                              <div className="entity-end">
                                <span className="entity-amount">
                                  {formatMoney(acc.Balance, acc.Currency, { hidden: hideBalances })}
                                </span>
                                <div className="entity-actions">
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-icon btn-sm"
                                    onClick={() => openEditAccount(acc)}
                                    aria-label={`Edit ${acc.Name}`}
                                    title={`Edit ${acc.Name}`}
                                  >
                                    <Pencil size={14} />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Targets Card */}
                  <div className="glass-card">
                    <div className="card-header">
                      <div>
                        <h2 className="card-title">Targets</h2>
                        <p className="card-subtitle">Money reserved for savings, wishlists, or debt.</p>
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={openCreateTarget}
                      >
                        <Plus size={14} />
                        Add
                      </button>
                    </div>

                    {targets.length === 0 ? (
                      <div className="empty-state">
                        <span className="empty-state-icon">
                          <Target size={22} />
                        </span>
                        <h3>No targets yet</h3>
                        <p>Create savings, wishlist, or debt goals to allocate your cash intentionally.</p>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={openCreateTarget}
                        >
                          <Plus size={14} />
                          Add Target
                        </button>
                      </div>
                    ) : (
                      <div className="entity-list">
                        {targets.map((target) => {
                          const meta = TARGET_META[target.Type] || TARGET_META.SAVING;
                          const IconComponent = meta.Icon;
                          return (
                            <div key={target.ID} className="entity-row">
                              <div className="entity-main">
                                <span className={`entity-icon ${meta.iconClass}`}>
                                  <IconComponent size={18} />
                                </span>
                                <div className="entity-info">
                                  <div className="entity-name-row">
                                    <span className="entity-name" title={target.Name}>
                                      {target.Name}
                                    </span>
                                    <span className={`badge ${meta.badgeClass}`}>{meta.label}</span>
                                  </div>
                                  <span className="entity-sub">
                                    {target.Note ? target.Note : `${target.Currency} allocation goal`}
                                  </span>
                                </div>
                              </div>

                              <div className="entity-end">
                                <span className="entity-amount">
                                  {formatMoney(target.AssignedAmount, target.Currency, { hidden: hideBalances })}
                                </span>
                                <div className="entity-actions">
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    onClick={() => openNewTransaction({ mode: 'ASSIGN', targetId: target.ID })}
                                  >
                                    Assign
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-icon btn-sm"
                                    onClick={() => openEditTarget(target)}
                                    aria-label={`Edit ${target.Name}`}
                                    title={`Edit ${target.Name}`}
                                  >
                                    <Pencil size={14} />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </section>

                {/* Recent Activity Card */}
                <section className="glass-card">
                  <div className="card-header">
                    <div>
                      <h2 className="card-title">Recent Activity</h2>
                      <p className="card-subtitle">Latest 5 ledger transactions across accounts and targets.</p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setActiveView('transactions')}
                    >
                      View all
                      <ChevronRight size={14} />
                    </button>
                  </div>

                  {recentTransactions.length === 0 ? (
                    <div className="empty-state">
                      <span className="empty-state-icon">
                        <ReceiptText size={22} />
                      </span>
                      <h3>No activity recorded yet</h3>
                      <p>Record your first income, expense, transfer, or target assignment.</p>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => openNewTransaction(null)}
                      >
                        <Plus size={14} />
                        New Transaction
                      </button>
                    </div>
                  ) : (
                    <div className="data-table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>Type</th>
                            <th>Description</th>
                            <th>Account / Target</th>
                            <th className="amount-cell">Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {recentTransactions.map(({ tx, meta }) => {
                            const BadgeIcon = meta.BadgeIcon;
                            return (
                              <tr key={tx.ID}>
                                <td className="tabular-nums" style={{ whiteSpace: 'nowrap' }}>
                                  {formatDate(tx.CreatedAt)}
                                </td>
                                <td>
                                  <span className={`badge ${meta.badgeClass}`}>
                                    <BadgeIcon size={11} />
                                    {meta.badgeLabel}
                                  </span>
                                </td>
                                <td style={{ color: 'var(--text-main)', fontWeight: 500 }}>
                                  {tx.Description || '—'}
                                </td>
                                <td>{meta.routeLabel}</td>
                                <td className={`amount-cell ${meta.amountClass}`}>
                                  {formatMoney(meta.signedAmount, tx.Currency, {
                                    showSign: meta.showSign,
                                    hidden: hideBalances,
                                  })}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </div>
            )}

            {/* ====================== TRANSACTIONS VIEW ====================== */}
            {activeView === 'transactions' && (
              <section className="glass-card animate-fade-in">
                <div className="card-header">
                  <div>
                    <h2 className="card-title">Ledger History</h2>
                    <p className="card-subtitle">
                      Showing {filteredTransactions.length} of {transactions.length}{' '}
                      {transactions.length === 1 ? 'transaction' : 'transactions'}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => openNewTransaction(null)}
                  >
                    <Plus size={14} />
                    New Transaction
                  </button>
                </div>

                <div className="filters-bar">
                  <div className="input-icon-wrap">
                    <span className="input-icon" aria-hidden="true">
                      <Search size={16} />
                    </span>
                    <input
                      type="search"
                      className="input input-with-icon"
                      placeholder="Search description, account, or target…"
                      value={txSearch}
                      onChange={(event) => setTxSearch(event.target.value)}
                      aria-label="Search transactions"
                    />
                  </div>

                  <div className="segmented-control" role="tablist" aria-label="Filter by transaction type">
                    {TX_FILTER_OPTIONS.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        role="tab"
                        aria-selected={txTypeFilter === option.value}
                        className={`segmented-btn ${txTypeFilter === option.value ? 'active' : ''}`}
                        onClick={() => setTxTypeFilter(option.value)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredTransactions.length === 0 ? (
                  <div className="empty-state">
                    <span className="empty-state-icon">
                      <ReceiptText size={22} />
                    </span>
                    <h3>{transactions.length === 0 ? 'No transactions yet' : 'No matching transactions'}</h3>
                    <p>
                      {transactions.length === 0
                        ? 'Your ledger entries will appear here as you record income, expenses, and transfers.'
                        : 'Try clearing your search query or switching the type filter.'}
                    </p>
                    {transactions.length > 0 ? (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setTxSearch('');
                          setTxTypeFilter('ALL');
                        }}
                      >
                        Clear Filters
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => openNewTransaction(null)}
                      >
                        <Plus size={14} />
                        New Transaction
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="data-table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Type</th>
                          <th>Description</th>
                          <th>Account / Target</th>
                          <th className="amount-cell">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredTransactions.map(({ tx, meta }) => {
                          const BadgeIcon = meta.BadgeIcon;
                          return (
                            <tr key={tx.ID}>
                              <td className="tabular-nums" style={{ whiteSpace: 'nowrap' }}>
                                {formatDate(tx.CreatedAt)}
                              </td>
                              <td>
                                <span className={`badge ${meta.badgeClass}`}>
                                  <BadgeIcon size={11} />
                                  {meta.badgeLabel}
                                </span>
                              </td>
                              <td style={{ color: 'var(--text-main)', fontWeight: 500 }}>
                                {tx.Description || '—'}
                              </td>
                              <td>{meta.routeLabel}</td>
                              <td className={`amount-cell ${meta.amountClass}`}>
                                {formatMoney(meta.signedAmount, tx.Currency, {
                                  showSign: meta.showSign,
                                  hidden: hideBalances,
                                })}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {/* ====================== RECURRING VIEW ====================== */}
            {activeView === 'recurring' && (
              <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                {pendingRecurring.length > 0 && (
                  <section className="pending-banner" aria-label="Pending confirmations">
                    <div className="pending-banner-header">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                        <span className="entity-icon entity-icon-amber" style={{ width: 34, height: 34 }}>
                          <Clock size={16} />
                        </span>
                        <div>
                          <h2 className="card-title" style={{ color: '#fde68a' }}>
                            Pending Confirmation ({pendingRecurring.length})
                          </h2>
                          <p className="card-subtitle">
                            Confirm each item below to post it into your ledger.
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="pending-banner-list">
                      {pendingRecurring.map((item) => {
                        const isIncome = item.Type === 'INCOME';
                        const isConfirming = confirmingIds.has(item.ID);
                        const acc = item.SourceAccountID ? accountMap.get(item.SourceAccountID) : null;
                        return (
                          <div key={item.ID} className="pending-item">
                            <div className="pending-item-info">
                              <span
                                className={`entity-icon ${isIncome ? 'entity-icon-emerald' : 'entity-icon-rose'}`}
                                style={{ width: 34, height: 34 }}
                              >
                                {isIncome ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
                              </span>
                              <div className="entity-info">
                                <div className="entity-name-row">
                                  <span className="entity-name">{item.Description || 'Monthly item'}</span>
                                  <span className={`badge ${isIncome ? 'badge-emerald' : 'badge-rose'}`}>
                                    {isIncome ? 'Income' : 'Expense'}
                                  </span>
                                </div>
                                <span className="entity-sub">
                                  {acc ? acc.Name : 'Scheduled rule'} · Day {item.DayOfMonth}
                                </span>
                              </div>
                            </div>

                            <div className="pending-item-actions">
                              <span
                                className={`tabular-nums ${isIncome ? 'text-emerald' : 'text-rose'}`}
                                style={{ fontWeight: 700, fontSize: '0.9375rem', marginRight: '0.35rem' }}
                              >
                                {formatMoney(
                                  isIncome ? Math.abs(item.Amount) : -Math.abs(item.Amount),
                                  item.Currency,
                                  { showSign: true, hidden: hideBalances }
                                )}
                              </span>
                              <button
                                type="button"
                                className="btn btn-emerald btn-sm"
                                onClick={() => handleConfirmRecurring(item)}
                                disabled={isConfirming}
                              >
                                {isConfirming ? (
                                  <>
                                    <Loader2 size={13} className="animate-spin" />
                                    Confirming…
                                  </>
                                ) : (
                                  <>
                                    <Check size={14} />
                                    Confirm
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                <section className="glass-card">
                  <div className="card-header">
                    <div>
                      <h2 className="card-title">Configured Monthly Rules</h2>
                      <p className="card-subtitle">
                        Recurring rules prompt for your confirmation on their scheduled day every month.
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => setRecurringModalOpen(true)}
                    >
                      <Plus size={14} />
                      Add Monthly Rule
                    </button>
                  </div>

                  {recurringRules.length === 0 ? (
                    <div className="empty-state">
                      <span className="empty-state-icon">
                        <Repeat size={22} />
                      </span>
                      <h3>No monthly rules yet</h3>
                      <p>
                        Set up recurring salary, rent, or subscriptions and confirm them cleanly each month.
                      </p>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => setRecurringModalOpen(true)}
                      >
                        <Plus size={14} />
                        Add Monthly Rule
                      </button>
                    </div>
                  ) : (
                    <div className="entity-list">
                      {recurringRules.map((rule) => {
                        const isIncome = rule.Type === 'INCOME';
                        const isPending = pendingIds.has(rule.ID);
                        const isConfirming = confirmingIds.has(rule.ID);
                        const acc = rule.SourceAccountID ? accountMap.get(rule.SourceAccountID) : null;
                        return (
                          <div key={rule.ID} className="entity-row">
                            <div className="entity-main">
                              <span
                                className={`entity-icon ${isIncome ? 'entity-icon-emerald' : 'entity-icon-rose'}`}
                              >
                                {isIncome ? <ArrowDownLeft size={18} /> : <ArrowUpRight size={18} />}
                              </span>
                              <div className="entity-info">
                                <div className="entity-name-row">
                                  <span className="entity-name">{rule.Description || 'Untitled rule'}</span>
                                  <span className={`badge ${isIncome ? 'badge-emerald' : 'badge-rose'}`}>
                                    {isIncome ? 'Income' : 'Expense'}
                                  </span>
                                  {rule.IsActive === false && (
                                    <span className="badge badge-neutral">Paused</span>
                                  )}
                                  <span className={`badge ${isPending ? 'badge-amber' : 'badge-neutral'}`}>
                                    {isPending ? (
                                      <>
                                        <Clock size={11} />
                                        Pending confirmation
                                      </>
                                    ) : (
                                      `Scheduled · Day ${rule.DayOfMonth}`
                                    )}
                                  </span>
                                </div>
                                <span className="entity-sub">
                                  {acc ? acc.Name : 'Unassigned account'} · Every month on the {getOrdinalDay(rule.DayOfMonth)}
                                </span>
                              </div>
                            </div>

                            <div className="entity-end">
                              <span className={`entity-amount ${isIncome ? 'text-emerald' : 'text-rose'}`}>
                                {formatMoney(
                                  isIncome ? Math.abs(rule.Amount) : -Math.abs(rule.Amount),
                                  rule.Currency,
                                  { showSign: true, hidden: hideBalances }
                                )}
                              </span>
                              {isPending && (
                                <button
                                  type="button"
                                  className="btn btn-emerald btn-sm"
                                  onClick={() => handleConfirmRecurring(rule)}
                                  disabled={isConfirming}
                                >
                                  {isConfirming ? (
                                    <Loader2 size={13} className="animate-spin" />
                                  ) : (
                                    <Check size={14} />
                                  )}
                                  Confirm
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            )}
          </>
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        {NAV_ITEMS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            className={`mobile-nav-item ${activeView === id ? 'active' : ''}`}
            onClick={() => setActiveView(id)}
            aria-current={activeView === id ? 'page' : undefined}
          >
            <Icon size={20} />
            <span>{label}</span>
            {id === 'recurring' && pendingRecurring.length > 0 && (
              <span className="nav-badge">{pendingRecurring.length}</span>
            )}
          </button>
        ))}
        <button
          type="button"
          className="mobile-nav-item"
          onClick={handleLogout}
          aria-label="Sign out"
        >
          <LogOut size={20} />
          <span>Sign Out</span>
        </button>
      </nav>

      {/* State-Isolated Modals */}
      <AccountModal
        isOpen={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
        editingAccount={editingAccount}
        defaultCurrency={baseCurrency}
        onSaved={(msg) => refreshAfterMutation(msg)}
        onUnauthorized={handleUnauthorized}
      />

      <TargetModal
        isOpen={targetModalOpen}
        onClose={() => setTargetModalOpen(false)}
        editingTarget={editingTarget}
        defaultCurrency={baseCurrency}
        onSaved={(msg) => refreshAfterMutation(msg)}
        onUnauthorized={handleUnauthorized}
      />

      <TransactionModal
        isOpen={transactionModalOpen}
        onClose={() => setTransactionModalOpen(false)}
        accounts={accounts}
        targets={targets}
        defaultCurrency={baseCurrency}
        initialPreset={transactionPreset}
        onSaved={(msg) => refreshAfterMutation(msg)}
        onUnauthorized={handleUnauthorized}
      />

      <RecurringModal
        isOpen={recurringModalOpen}
        onClose={() => setRecurringModalOpen(false)}
        accounts={accounts}
        defaultCurrency={baseCurrency}
        onSaved={(msg) => refreshAfterMutation(msg, { refreshRecurring: true })}
        onUnauthorized={handleUnauthorized}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
