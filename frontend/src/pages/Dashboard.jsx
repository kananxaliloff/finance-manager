import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  RotateCcw,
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
  Tags,
  Trash2,
  HandCoins,
  RefreshCw,
} from 'lucide-react';
import { apiRequest, clearAuthToken, getAuthToken } from '../api/client';
import {
  SUPPORTED_CURRENCIES,
  formatDate,
  formatMoney,
  getOrdinalDay,
  maskCardNumber,
} from '../utils/format';
import {
  buildCategoryLookup,
  filterVisibleCategories,
  getCategoryIcon,
  getCategoryScope,
  getCategoryToneClass,
} from '../utils/categories';
import { ToastContainer, useToast } from '../components/Toast';
import AccountModal from '../components/AccountModal';
import TargetModal from '../components/TargetModal';
import TransactionModal from '../components/TransactionModal';
import RecurringModal from '../components/RecurringModal';
import CategoryBadge from '../components/CategoryBadge';
import CategoryModal from '../components/CategoryModal';
import ConfirmDeleteModal from '../components/ConfirmDeleteModal';
import ReconcileAccountModal from '../components/ReconcileAccountModal';
import MonthlyCashflowCard from '../components/MonthlyCashflowCard';
import LoansView from '../components/LoansView';
import LoanModal from '../components/LoanModal';
import LoanRepaymentModal from '../components/LoanRepaymentModal';
import LoanWriteOffModal from '../components/LoanWriteOffModal';

const HIDE_BALANCES_KEY = 'financeManager.hideBalances';

const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', Icon: LayoutDashboard },
  { id: 'transactions', label: 'Transactions', Icon: ReceiptText },
  { id: 'loans', label: 'Loans', Icon: HandCoins },
  { id: 'categories', label: 'Categories', Icon: Tags },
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
  loans: {
    title: 'Loans & Receivables',
    subtitle: 'Track money owed to you, partial repayments, and write-offs.',
  },
  categories: {
    title: 'Categories',
    subtitle: 'Organize spending and income with parent categories and subcategories.',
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
  { value: 'LOANS', label: 'Loans' },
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

  if (tx.Type === 'LOAN_OUT' || tx.Type === 'LOAN_REPAYMENT' || tx.Type === 'LOAN_WRITEOFF') {
    const debtorName =
      tx.Loan?.DebtorName || tx.Loan?.debtorName || (tx.LoanID ? `Loan #${tx.LoanID}` : 'Debtor');

    if (tx.Type === 'LOAN_OUT') {
      return {
        badgeLabel: 'Loan Out',
        badgeClass: 'badge-sky',
        BadgeIcon: HandCoins,
        routeLabel: sourceName ? `Lent to ${debtorName} · ${sourceName}` : `Lent to ${debtorName}`,
        amountClass: 'text-sky',
        showSign: true,
        signedAmount: -Math.abs(Number(tx.Amount) || 0),
      };
    }

    if (tx.Type === 'LOAN_REPAYMENT') {
      return {
        badgeLabel: 'Loan Repaid',
        badgeClass: 'badge-sky',
        BadgeIcon: ArrowDownLeft,
        routeLabel: destName ? `Repaid by ${debtorName} → ${destName}` : `Repaid by ${debtorName}`,
        amountClass: 'text-emerald',
        showSign: true,
        signedAmount: Math.abs(Number(tx.Amount) || 0),
      };
    }

    return {
      badgeLabel: 'Write-Off',
      badgeClass: 'badge-rose',
      BadgeIcon: AlertTriangle,
      routeLabel: `Forgiven · ${debtorName}`,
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
  const [categories, setCategories] = useState([]);
  const [availableIcons, setAvailableIcons] = useState([]);
  const [recurringRules, setRecurringRules] = useState([]);
  const [pendingRecurring, setPendingRecurring] = useState([]);
  const [loansData, setLoansData] = useState(null);
  const [loansLoading, setLoansLoading] = useState(false);
  const [loansError, setLoansError] = useState('');
  const [cashflowRefreshKey, setCashflowRefreshKey] = useState(0);

  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshingCurrency, setRefreshingCurrency] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [confirmingIds, setConfirmingIds] = useState(() => new Set());
  const [mutatingCategoryIds, setMutatingCategoryIds] = useState(() => new Set());

  // Transactions filter state
  const [txSearch, setTxSearch] = useState('');
  const [txTypeFilter, setTxTypeFilter] = useState('ALL');
  const [txCategoryFilter, setTxCategoryFilter] = useState('ALL');

  // Categories view state
  const [categoryTab, setCategoryTab] = useState('EXPENSE');
  const [categoryScopeFilter, setCategoryScopeFilter] = useState('ALL');

  // Modal states
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState(null);

  const [targetModalOpen, setTargetModalOpen] = useState(false);
  const [editingTarget, setEditingTarget] = useState(null);

  const [transactionModalOpen, setTransactionModalOpen] = useState(false);
  const [transactionPreset, setTransactionPreset] = useState(null);

  const [recurringModalOpen, setRecurringModalOpen] = useState(false);

  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState(null);
  const [categoryInitialParent, setCategoryInitialParent] = useState(null);
  const [categoryInitialName, setCategoryInitialName] = useState('');
  const [categoryModalDefaultType, setCategoryModalDefaultType] = useState('EXPENSE');
  const pendingCategoryCreatedRef = useRef(null);

  const [deleteTargetCategory, setDeleteTargetCategory] = useState(null);
  const [deletingCategory, setDeletingCategory] = useState(false);
  const [deleteCategoryError, setDeleteCategoryError] = useState('');

  const [reconcileModalOpen, setReconcileModalOpen] = useState(false);
  const [reconcilingAccount, setReconcilingAccount] = useState(null);

  const [loanModalOpen, setLoanModalOpen] = useState(false);
  const [editingLoan, setEditingLoan] = useState(null);

  const [repayModalOpen, setRepayModalOpen] = useState(false);
  const [repayingLoan, setRepayingLoan] = useState(null);

  const [writeOffModalOpen, setWriteOffModalOpen] = useState(false);
  const [writingOffLoan, setWritingOffLoan] = useState(null);

  const [deleteTargetLoan, setDeleteTargetLoan] = useState(null);
  const [deletingLoan, setDeletingLoan] = useState(false);
  const [deleteLoanError, setDeleteLoanError] = useState('');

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

  const loadCategories = useCallback(async () => {
    const data = await apiRequest('/api/v1/finance/categories?includeHidden=true');
    setCategories(Array.isArray(data) ? data : []);
  }, []);

  const loadCategoryIcons = useCallback(async () => {
    try {
      const data = await apiRequest('/api/v1/finance/categories/icons');
      setAvailableIcons(Array.isArray(data) ? data : []);
    } catch (err) {
      if (err.unauthorized) throw err;
    }
  }, []);

  const loadRecurring = useCallback(async () => {
    const [rules, pending] = await Promise.all([
      apiRequest('/api/v1/finance/recurring'),
      apiRequest('/api/v1/finance/recurring/pending'),
    ]);
    setRecurringRules(Array.isArray(rules) ? rules : []);
    setPendingRecurring(Array.isArray(pending) ? pending : []);
  }, []);

  const loadLoans = useCallback(async (currency) => {
    setLoansLoading(true);
    setLoansError('');
    try {
      const data = await apiRequest(
        `/api/v1/finance/loans?status=ALL&baseCurrency=${encodeURIComponent(currency)}`
      );
      setLoansData(data || null);
    } catch (err) {
      if (err.unauthorized) throw err;
      setLoansError(err.message || 'Unable to load loans.');
    } finally {
      setLoansLoading(false);
    }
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
          loadCategories(),
          loadCategoryIcons(),
          loadRecurring(),
          loadLoans(currency),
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
    [
      navigate,
      loadDashboard,
      loadTransactions,
      loadCategories,
      loadCategoryIcons,
      loadRecurring,
      loadLoans,
      handleUnauthorized,
    ]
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
        await Promise.all([loadDashboard(nextCurrency), loadLoans(nextCurrency)]);
      } catch (err) {
        setRefreshingCurrency(false);
        if (err.unauthorized) {
          handleUnauthorized();
          return;
        }
        toastError(err.message || 'Failed to switch currency.');
      }
    },
    [baseCurrency, loadDashboard, loadLoans, handleUnauthorized, toastError]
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
      setCashflowRefreshKey((prev) => prev + 1);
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
    async (
      message,
      { refreshRecurring = false, refreshCategories = false, refreshLoans = false } = {}
    ) => {
      if (message) toastSuccess(message);
      try {
        const tasks = [
          loadDashboard(baseCurrency, { silent: true }),
          loadTransactions(),
        ];
        if (refreshRecurring) {
          tasks.push(loadRecurring());
        }
        if (refreshCategories) {
          tasks.push(loadCategories());
        }
        if (refreshLoans) {
          tasks.push(loadLoans(baseCurrency));
        }
        await Promise.all(tasks);
        setCashflowRefreshKey((prev) => prev + 1);
      } catch (err) {
        if (err.unauthorized) {
          handleUnauthorized();
          return;
        }
        toastError(err.message || 'Data refreshed with an error.');
      }
    },
    [
      baseCurrency,
      loadDashboard,
      loadTransactions,
      loadRecurring,
      loadCategories,
      loadLoans,
      handleUnauthorized,
      toastSuccess,
      toastError,
    ]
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

  const categoryLookup = useMemo(() => buildCategoryLookup(categories), [categories]);
  const visibleCategories = useMemo(() => filterVisibleCategories(categories), [categories]);

  const visibleExpenseCategories = useMemo(
    () => visibleCategories.filter((cat) => cat && cat.Type === 'EXPENSE' && !cat.ParentID),
    [visibleCategories]
  );

  const visibleIncomeCategories = useMemo(
    () => visibleCategories.filter((cat) => cat && cat.Type === 'INCOME' && !cat.ParentID),
    [visibleCategories]
  );

  const tabRawCategories = useMemo(
    () => categories.filter((cat) => cat && cat.Type === categoryTab && !cat.ParentID),
    [categories, categoryTab]
  );

  const hiddenCount = useMemo(() => {
    let count = 0;
    for (const group of tabRawCategories) {
      if (group.IsHidden) count += 1;
      if (Array.isArray(group.Subcategories)) {
        for (const sub of group.Subcategories) {
          if (sub?.IsHidden) count += 1;
        }
      }
    }
    return count;
  }, [tabRawCategories]);

  const effectiveScopeFilter =
    categoryScopeFilter === 'HIDDEN' && hiddenCount === 0 ? 'ALL' : categoryScopeFilter;

  const activeCategoryGroups = useMemo(() => {
    if (effectiveScopeFilter === 'HIDDEN') {
      return tabRawCategories
        .filter(
          (group) =>
            Boolean(group.IsHidden) ||
            (Array.isArray(group.Subcategories) &&
              group.Subcategories.some((sub) => Boolean(sub?.IsHidden)))
        )
        .map((group) => ({
          ...group,
          Subcategories: Array.isArray(group.Subcategories)
            ? group.IsHidden
              ? group.Subcategories
              : group.Subcategories.filter((sub) => Boolean(sub?.IsHidden))
            : [],
        }));
    }

    const visibleForTab = tabRawCategories
      .filter((group) => !group.IsHidden)
      .map((group) => ({
        ...group,
        Subcategories: Array.isArray(group.Subcategories)
          ? group.Subcategories.filter((sub) => sub && !sub.IsHidden)
          : [],
      }));

    if (effectiveScopeFilter === 'COMMON') {
      return visibleForTab
        .filter((group) => getCategoryScope(group) === 'COMMON')
        .map((group) => ({
          ...group,
          Subcategories: group.Subcategories.filter(
            (sub) => getCategoryScope(sub) === 'COMMON'
          ),
        }));
    }

    if (effectiveScopeFilter === 'PERSONAL') {
      return visibleForTab
        .map((group) => {
          if (getCategoryScope(group) === 'PERSONAL') {
            return group;
          }
          const personalSubs = group.Subcategories.filter(
            (sub) => getCategoryScope(sub) === 'PERSONAL'
          );
          if (personalSubs.length === 0) return null;
          return {
            ...group,
            Subcategories: personalSubs,
          };
        })
        .filter(Boolean);
    }

    return visibleForTab;
  }, [tabRawCategories, effectiveScopeFilter]);

  const categoryTxCounts = useMemo(() => {
    const counts = new Map();
    const bump = (id) => {
      if (id == null) return;
      counts.set(id, (counts.get(id) || 0) + 1);
    };

    for (const tx of transactions) {
      const catId = tx.CategoryID ?? tx.Category?.ID ?? null;
      if (catId == null) continue;
      bump(catId);
      const entry = categoryLookup.get(catId);
      const parentId = entry?.parent?.ID ?? tx.Category?.ParentID ?? tx.Category?.Parent?.ID ?? null;
      if (parentId != null && parentId !== catId) {
        bump(parentId);
      }
    }
    return counts;
  }, [transactions, categoryLookup]);

  const categoryFilterMatchIds = useMemo(() => {
    if (txCategoryFilter === 'ALL' || txCategoryFilter === 'NONE') return null;
    const selectedId = Number(txCategoryFilter);
    if (!Number.isFinite(selectedId)) return null;

    const matchIds = new Set([selectedId]);
    const parent = categories.find((cat) => Number(cat.ID) === selectedId);
    if (parent && Array.isArray(parent.Subcategories)) {
      parent.Subcategories.forEach((sub) => {
        if (sub?.ID != null) matchIds.add(Number(sub.ID));
      });
    }
    return matchIds;
  }, [txCategoryFilter, categories]);

  const activeSubcategoryCount = useMemo(
    () =>
      activeCategoryGroups.reduce(
        (sum, group) => sum + (Array.isArray(group.Subcategories) ? group.Subcategories.length : 0),
        0
      ),
    [activeCategoryGroups]
  );

  const totalActual = Number(dashboardData?.totalActualMoney) || 0;
  const totalAssigned = Number(dashboardData?.totalAssignedTargets) || 0;
  const availableMoney = Number(dashboardData?.availableMoney) || 0;
  const isOverAllocated = availableMoney < 0;

  const totalReceivables =
    dashboardData?.totalReceivables != null
      ? Number(dashboardData.totalReceivables) || 0
      : Number(loansData?.summary?.totalOwed) || 0;
  const openLoansCount =
    dashboardData?.openLoansCount != null
      ? Number(dashboardData.openLoansCount) || 0
      : Number(loansData?.summary?.openCount) || 0;
  const overdueLoansCount =
    dashboardData?.overdueLoansCount != null
      ? Number(dashboardData.overdueLoansCount) || 0
      : Number(loansData?.summary?.overdueCount) || 0;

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
      if (txTypeFilter === 'LOANS') {
        if (
          tx.Type !== 'LOAN_OUT' &&
          tx.Type !== 'LOAN_REPAYMENT' &&
          tx.Type !== 'LOAN_WRITEOFF'
        ) {
          return false;
        }
      } else if (txTypeFilter !== 'ALL' && tx.Type !== txTypeFilter) {
        return false;
      }

      const txCatId = tx.CategoryID ?? tx.Category?.ID ?? null;
      if (txCategoryFilter === 'NONE' && txCatId != null) return false;
      if (categoryFilterMatchIds && (txCatId == null || !categoryFilterMatchIds.has(Number(txCatId)))) {
        return false;
      }

      if (!query) return true;
      const catEntry = txCatId != null ? categoryLookup.get(txCatId) : null;
      const haystack = [
        tx.Description || '',
        meta.routeLabel || '',
        meta.badgeLabel || '',
        tx.Currency || '',
        catEntry?.label || tx.Category?.Name || '',
        catEntry?.parent?.Name || tx.Category?.Parent?.Name || '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [enrichedTransactions, txSearch, txTypeFilter, txCategoryFilter, categoryFilterMatchIds, categoryLookup]);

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

  const openReconcileAccount = (account) => {
    setReconcilingAccount(account);
    setReconcileModalOpen(true);
  };

  const openCreateLoan = () => {
    setEditingLoan(null);
    setLoanModalOpen(true);
  };

  const openEditLoan = (loan) => {
    setEditingLoan(loan);
    setLoanModalOpen(true);
  };

  const openRepayLoan = (loan) => {
    setRepayingLoan(loan);
    setRepayModalOpen(true);
  };

  const openWriteOffLoan = (loan) => {
    setWritingOffLoan(loan);
    setWriteOffModalOpen(true);
  };

  const openDeleteLoan = (loan) => {
    setDeleteLoanError('');
    setDeleteTargetLoan(loan);
  };

  const handleConfirmDeleteLoan = async () => {
    if (!deleteTargetLoan) return;
    setDeletingLoan(true);
    setDeleteLoanError('');
    const deletedDebtor = deleteTargetLoan.debtorName || 'loan';

    try {
      await apiRequest(`/api/v1/finance/loans/${deleteTargetLoan.id}`, {
        method: 'DELETE',
      });
      setDeleteTargetLoan(null);
      await refreshAfterMutation(`Deleted loan for ${deletedDebtor}.`, {
        refreshLoans: true,
      });
    } catch (err) {
      if (err.unauthorized) {
        setDeleteTargetLoan(null);
        handleUnauthorized();
        return;
      }
      setDeleteLoanError(err.message || 'Unable to delete loan.');
    } finally {
      setDeletingLoan(false);
    }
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

  const openCreateCategory = (parent = null) => {
    pendingCategoryCreatedRef.current = null;
    setEditingCategory(null);
    setCategoryInitialParent(parent);
    setCategoryInitialName('');
    setCategoryModalDefaultType(parent?.Type || categoryTab);
    setCategoryModalOpen(true);
  };

  const openEditCategory = (category) => {
    pendingCategoryCreatedRef.current = null;
    setEditingCategory(category);
    setCategoryInitialParent(null);
    setCategoryInitialName('');
    setCategoryModalDefaultType(category?.Type || categoryTab);
    setCategoryModalOpen(true);
  };

  const handleRequestCreateCategory = useCallback(
    ({ type, parent = null, initialName = '', onCreated = null } = {}) => {
      pendingCategoryCreatedRef.current = onCreated;
      setEditingCategory(null);
      setCategoryInitialParent(parent);
      setCategoryInitialName(initialName || '');
      setCategoryModalDefaultType(type === 'INCOME' ? 'INCOME' : 'EXPENSE');
      setCategoryModalOpen(true);
    },
    []
  );

  const handleCloseCategoryModal = useCallback(() => {
    setCategoryModalOpen(false);
    pendingCategoryCreatedRef.current = null;
    setCategoryInitialName('');
  }, []);

  const isCategoryModalStacked = transactionModalOpen || recurringModalOpen;

  const handleCategorySaved = useCallback(
    async (savedCat, msg) => {
      const onCreated = pendingCategoryCreatedRef.current;
      pendingCategoryCreatedRef.current = null;

      if (isCategoryModalStacked) {
        if (msg) toastSuccess(msg);
        try {
          await loadCategories();
          onCreated?.(savedCat);
        } catch (err) {
          if (err.unauthorized) {
            handleUnauthorized();
            return;
          }
          onCreated?.(savedCat);
          toastError(err.message || 'Unable to refresh categories.');
        }
        return;
      }

      onCreated?.(savedCat);
      await refreshAfterMutation(msg, {
        refreshCategories: true,
        refreshRecurring: true,
      });
    },
    [
      isCategoryModalStacked,
      loadCategories,
      refreshAfterMutation,
      handleUnauthorized,
      toastSuccess,
      toastError,
    ]
  );

  const handleResetCommonCategory = async (cat) => {
    if (!cat?.ID) return;
    setMutatingCategoryIds((prev) => {
      const next = new Set(prev);
      next.add(cat.ID);
      return next;
    });

    try {
      const updated = await apiRequest(`/api/v1/finance/categories/${cat.ID}`, {
        method: 'PATCH',
        body: { resetDefault: true },
      });
      await refreshAfterMutation(
        `Restored "${updated?.Name || cat.DefaultName || cat.Name}" to default.`,
        { refreshCategories: true, refreshRecurring: true }
      );
    } catch (err) {
      if (err.unauthorized) {
        handleUnauthorized();
        return;
      }
      toastError(err.message || 'Unable to reset category.');
    } finally {
      setMutatingCategoryIds((prev) => {
        const next = new Set(prev);
        next.delete(cat.ID);
        return next;
      });
    }
  };

  const handleRestoreHiddenCategory = async (cat) => {
    if (!cat?.ID) return;
    setMutatingCategoryIds((prev) => {
      const next = new Set(prev);
      next.add(cat.ID);
      return next;
    });

    try {
      await apiRequest(`/api/v1/finance/categories/${cat.ID}`, {
        method: 'PATCH',
        body: { isHidden: false },
      });
      await refreshAfterMutation(`Restored "${cat.Name}".`, {
        refreshCategories: true,
        refreshRecurring: true,
      });
    } catch (err) {
      if (err.unauthorized) {
        handleUnauthorized();
        return;
      }
      toastError(err.message || 'Unable to restore category.');
    } finally {
      setMutatingCategoryIds((prev) => {
        const next = new Set(prev);
        next.delete(cat.ID);
        return next;
      });
    }
  };

  const openDeleteCategory = (category) => {
    setDeleteCategoryError('');
    setDeleteTargetCategory(category);
  };

  const isDeletingCommonCategory =
    Boolean(deleteTargetCategory) && getCategoryScope(deleteTargetCategory) === 'COMMON';

  const handleConfirmDeleteCategory = async () => {
    if (!deleteTargetCategory) return;
    setDeletingCategory(true);
    setDeleteCategoryError('');

    const deletedName = deleteTargetCategory.Name || 'category';
    const isCommonTarget = getCategoryScope(deleteTargetCategory) === 'COMMON';
    const deletedIds = new Set([Number(deleteTargetCategory.ID)]);
    if (Array.isArray(deleteTargetCategory.Subcategories)) {
      deleteTargetCategory.Subcategories.forEach((sub) => {
        if (sub?.ID != null) deletedIds.add(Number(sub.ID));
      });
    }

    try {
      const res = await apiRequest(`/api/v1/finance/categories/${deleteTargetCategory.ID}`, {
        method: 'DELETE',
      });
      const wasHidden = res?.action === 'hidden' || isCommonTarget;

      if (txCategoryFilter !== 'ALL' && txCategoryFilter !== 'NONE' && deletedIds.has(Number(txCategoryFilter))) {
        setTxCategoryFilter('ALL');
      }

      setDeleteTargetCategory(null);
      await refreshAfterMutation(
        wasHidden ? `Hid "${deletedName}".` : `Deleted "${deletedName}".`,
        {
          refreshRecurring: true,
          refreshCategories: true,
        }
      );
    } catch (err) {
      if (err.unauthorized) {
        setDeleteTargetCategory(null);
        handleUnauthorized();
        return;
      }
      setDeleteCategoryError(
        err.message || (isCommonTarget ? 'Unable to hide category.' : 'Unable to delete category.')
      );
    } finally {
      setDeletingCategory(false);
    }
  };

  const renderScopeTag = (cat) => {
    const scope = getCategoryScope(cat);
    if (scope === 'PERSONAL') {
      return <span className="scope-tag scope-tag-personal">Personal</span>;
    }
    if (cat?.IsCustomized) {
      return (
        <span
          className="scope-tag scope-tag-custom"
          title={cat.DefaultName ? `Default: ${cat.DefaultName}` : ''}
        >
          Customized
        </span>
      );
    }
    return <span className="scope-tag scope-tag-common">Common</span>;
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
              {id === 'loans' && openLoansCount > 0 && (
                <span
                  className={`nav-badge ${overdueLoansCount > 0 ? 'nav-badge-rose' : 'nav-badge-sky'}`}
                  aria-label={`${openLoansCount} open ${openLoansCount === 1 ? 'loan' : 'loans'}${
                    overdueLoansCount > 0 ? `, ${overdueLoansCount} overdue` : ''
                  }`}
                >
                  {openLoansCount}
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

            <button
              type="button"
              className="btn btn-secondary btn-icon mobile-signout-btn"
              onClick={handleLogout}
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut size={16} />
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
                                  <CategoryBadge
                                    categoryId={item.CategoryID}
                                    categoryObject={item.Category}
                                    lookup={categoryLookup}
                                    compact
                                  />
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

                {/* Monthly Cashflow Card */}
                <MonthlyCashflowCard
                  baseCurrency={baseCurrency}
                  hideBalances={hideBalances}
                  refreshKey={cashflowRefreshKey}
                  onNewTransaction={openNewTransaction}
                  onUnauthorized={handleUnauthorized}
                />

                {/* Compact Receivables Strip (only when open loans exist) */}
                {openLoansCount > 0 && (
                  <section className="receivables-strip" aria-label="Open receivables summary">
                    <div className="receivables-strip-main">
                      <span
                        className={`entity-icon ${
                          overdueLoansCount > 0 ? 'entity-icon-rose' : 'entity-icon-sky'
                        }`}
                      >
                        <HandCoins size={18} />
                      </span>
                      <div className="entity-info">
                        <div className="entity-name-row">
                          <span className="receivables-strip-label">Owed to You</span>
                          <strong className="receivables-strip-value tabular-nums text-sky">
                            {formatMoney(totalReceivables, baseCurrency, { hidden: hideBalances })}
                          </strong>
                          {overdueLoansCount > 0 && (
                            <span className="badge badge-rose">
                              <AlertTriangle size={11} />
                              {overdueLoansCount} overdue
                            </span>
                          )}
                        </div>
                        <span className="entity-sub">
                          Across {openLoansCount} open {openLoansCount === 1 ? 'loan' : 'loans'} (separate from available cash)
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setActiveView('loans')}
                    >
                      View Loans
                      <ChevronRight size={14} />
                    </button>
                  </section>
                )}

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
                                    className="btn btn-secondary btn-sm"
                                    onClick={() => openReconcileAccount(acc)}
                                    title={`Sync ${acc.Name} balance`}
                                  >
                                    <RefreshCw size={13} />
                                    Sync
                                  </button>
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
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                                    <span>{tx.Description || '—'}</span>
                                    {tx.IsAdjustment && (tx.Type === 'INCOME' || tx.Type === 'EXPENSE') && (
                                      <span className="badge-adj">Sync Adj.</span>
                                    )}
                                  </div>
                                </td>
                                <td>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', minWidth: 0 }}>
                                    <span>{meta.routeLabel}</span>
                                    <CategoryBadge
                                      categoryId={tx.CategoryID}
                                      categoryObject={tx.Category}
                                      lookup={categoryLookup}
                                      compact
                                    />
                                  </div>
                                </td>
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

                  <select
                    className="select"
                    value={txCategoryFilter}
                    onChange={(event) => setTxCategoryFilter(event.target.value)}
                    aria-label="Filter by category"
                    style={{ width: 'auto', minWidth: 190, maxWidth: 260 }}
                  >
                    <option value="ALL">All Categories</option>
                    <option value="NONE">Uncategorized</option>
                    {visibleExpenseCategories.length > 0 && (
                      <optgroup label="Expense">
                        {visibleExpenseCategories.flatMap((parent) => [
                          <option key={`cat-${parent.ID}`} value={parent.ID}>
                            {parent.Name}
                          </option>,
                          ...(Array.isArray(parent.Subcategories)
                            ? parent.Subcategories.map((sub) => (
                                <option key={`cat-${sub.ID}`} value={sub.ID}>
                                  {`\u00A0\u00A0↳ ${sub.Name}`}
                                </option>
                              ))
                            : []),
                        ])}
                      </optgroup>
                    )}
                    {visibleIncomeCategories.length > 0 && (
                      <optgroup label="Income">
                        {visibleIncomeCategories.flatMap((parent) => [
                          <option key={`cat-${parent.ID}`} value={parent.ID}>
                            {parent.Name}
                          </option>,
                          ...(Array.isArray(parent.Subcategories)
                            ? parent.Subcategories.map((sub) => (
                                <option key={`cat-${sub.ID}`} value={sub.ID}>
                                  {`\u00A0\u00A0↳ ${sub.Name}`}
                                </option>
                              ))
                            : []),
                        ])}
                      </optgroup>
                    )}
                  </select>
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
                        : 'Try clearing your search query or adjusting the type and category filters.'}
                    </p>
                    {transactions.length > 0 ? (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setTxSearch('');
                          setTxTypeFilter('ALL');
                          setTxCategoryFilter('ALL');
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
                          <th>Category</th>
                          <th>Description</th>
                          <th>Account / Target</th>
                          <th className="amount-cell">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredTransactions.map(({ tx, meta }) => {
                          const BadgeIcon = meta.BadgeIcon;
                          const supportsCategory =
                            tx.Type === 'INCOME' ||
                            tx.Type === 'EXPENSE' ||
                            tx.Type === 'LOAN_WRITEOFF';
                          const hasCategory = Boolean(tx.CategoryID || tx.Category?.ID);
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
                              <td>
                                {supportsCategory || hasCategory ? (
                                  <CategoryBadge
                                    categoryId={tx.CategoryID}
                                    categoryObject={tx.Category}
                                    lookup={categoryLookup}
                                    showEmpty={tx.Type === 'INCOME' || tx.Type === 'EXPENSE'}
                                  />
                                ) : (
                                  <span className="text-muted">—</span>
                                )}
                              </td>
                              <td style={{ color: 'var(--text-main)', fontWeight: 500 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                                  <span>{tx.Description || '—'}</span>
                                  {tx.IsAdjustment && (tx.Type === 'INCOME' || tx.Type === 'EXPENSE') && (
                                    <span className="badge-adj">Sync Adj.</span>
                                  )}
                                </div>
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

            {/* ====================== LOANS VIEW ====================== */}
            {activeView === 'loans' && (
              <LoansView
                baseCurrency={baseCurrency}
                loansData={loansData}
                loading={loansLoading}
                error={loansError}
                onRetry={() => loadLoans(baseCurrency)}
                hideBalances={hideBalances}
                onLendMoney={openCreateLoan}
                onRepayLoan={openRepayLoan}
                onEditLoan={openEditLoan}
                onWriteOffLoan={openWriteOffLoan}
                onDeleteLoan={openDeleteLoan}
                deletingLoanId={deletingLoan ? deleteTargetLoan?.id : null}
              />
            )}

            {/* ====================== CATEGORIES VIEW ====================== */}
            {activeView === 'categories' && (
              <div className="animate-fade-in">
                <div className="category-toolbar">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                    <div className="segmented-control" role="tablist" aria-label="Category type">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={categoryTab === 'EXPENSE'}
                        className={`segmented-btn ${categoryTab === 'EXPENSE' ? 'active' : ''}`}
                        onClick={() => setCategoryTab('EXPENSE')}
                      >
                        <ArrowUpRight size={14} />
                        Expense
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={categoryTab === 'INCOME'}
                        className={`segmented-btn ${categoryTab === 'INCOME' ? 'active' : ''}`}
                        onClick={() => setCategoryTab('INCOME')}
                      >
                        <ArrowDownLeft size={14} />
                        Income
                      </button>
                    </div>

                    <div className="icon-group-pills" role="tablist" aria-label="Filter categories by scope">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={effectiveScopeFilter === 'ALL'}
                        className={`icon-group-pill ${effectiveScopeFilter === 'ALL' ? 'active' : ''}`}
                        onClick={() => setCategoryScopeFilter('ALL')}
                      >
                        All
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={effectiveScopeFilter === 'COMMON'}
                        className={`icon-group-pill ${effectiveScopeFilter === 'COMMON' ? 'active' : ''}`}
                        onClick={() => setCategoryScopeFilter('COMMON')}
                      >
                        Common
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={effectiveScopeFilter === 'PERSONAL'}
                        className={`icon-group-pill ${effectiveScopeFilter === 'PERSONAL' ? 'active' : ''}`}
                        onClick={() => setCategoryScopeFilter('PERSONAL')}
                      >
                        Personal
                      </button>
                      {hiddenCount > 0 && (
                        <button
                          type="button"
                          role="tab"
                          aria-selected={effectiveScopeFilter === 'HIDDEN'}
                          className={`icon-group-pill ${effectiveScopeFilter === 'HIDDEN' ? 'active' : ''}`}
                          onClick={() => setCategoryScopeFilter('HIDDEN')}
                        >
                          Hidden ({hiddenCount})
                        </button>
                      )}
                    </div>

                    <span className="text-muted tabular-nums" style={{ fontSize: '0.8125rem' }}>
                      {activeCategoryGroups.length}{' '}
                      {activeCategoryGroups.length === 1 ? 'category' : 'categories'} ·{' '}
                      {activeSubcategoryCount}{' '}
                      {activeSubcategoryCount === 1 ? 'subcategory' : 'subcategories'}
                    </span>
                  </div>

                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => openCreateCategory(null)}
                  >
                    <Plus size={14} />
                    New Category
                  </button>
                </div>

                {activeCategoryGroups.length === 0 ? (
                  <section className="glass-card">
                    <div className="empty-state">
                      <span className="empty-state-icon">
                        <Tags size={22} />
                      </span>
                      <h3>
                        {effectiveScopeFilter === 'PERSONAL'
                          ? `No personal ${categoryTab === 'INCOME' ? 'income' : 'expense'} categories yet`
                          : effectiveScopeFilter === 'COMMON'
                            ? `No common ${categoryTab === 'INCOME' ? 'income' : 'expense'} categories visible`
                            : `No ${categoryTab === 'INCOME' ? 'income' : 'expense'} categories yet`}
                      </h3>
                      <p>
                        {effectiveScopeFilter === 'COMMON' && hiddenCount > 0
                          ? 'Your common categories are currently hidden. Switch to the Hidden filter to restore them.'
                          : `Create a personal category to classify your ${
                              categoryTab === 'INCOME' ? 'income' : 'spending'
                            } and unlock cleaner filtering across your ledger.`}
                      </p>
                      {effectiveScopeFilter === 'COMMON' && hiddenCount > 0 ? (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setCategoryScopeFilter('HIDDEN')}
                        >
                          View Hidden ({hiddenCount})
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => openCreateCategory(null)}
                        >
                          <Plus size={14} />
                          New Category
                        </button>
                      )}
                    </div>
                  </section>
                ) : (
                  <div className="category-groups-grid">
                    {activeCategoryGroups.map((group) => {
                      const GroupIcon = getCategoryIcon(group.Icon);
                      const groupTone = getCategoryToneClass(group.Color);
                      const subcategories = Array.isArray(group.Subcategories) ? group.Subcategories : [];
                      const groupTxCount = categoryTxCounts.get(group.ID) || 0;
                      const isGroupCommon = getCategoryScope(group) === 'COMMON';
                      const isGroupMutating = mutatingCategoryIds.has(group.ID);
                      const isViewingHidden = effectiveScopeFilter === 'HIDDEN';

                      return (
                        <article key={group.ID} className="category-group-card">
                          <div className="category-group-header">
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem', minWidth: 0, flex: 1 }}>
                              <span
                                className={`category-avatar ${groupTone}`}
                                aria-hidden="true"
                                style={group.IsHidden ? { opacity: 0.65 } : undefined}
                              >
                                <GroupIcon size={19} />
                              </span>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                                  <h2
                                    className="card-title"
                                    style={{
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      whiteSpace: 'nowrap',
                                    }}
                                    title={group.Name}
                                  >
                                    {group.Name}
                                  </h2>
                                  {renderScopeTag(group)}
                                </div>
                                <div className="category-group-meta">
                                  {isViewingHidden && !group.IsHidden ? (
                                    <>
                                      Active group · {subcategories.length} hidden{' '}
                                      {subcategories.length === 1 ? 'subcategory' : 'subcategories'}
                                    </>
                                  ) : (
                                    <>
                                      {subcategories.length}{' '}
                                      {subcategories.length === 1 ? 'subcategory' : 'subcategories'} ·{' '}
                                      {groupTxCount} {groupTxCount === 1 ? 'txn' : 'txns'}
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="category-group-actions">
                              {isViewingHidden ? (
                                group.IsHidden ? (
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    onClick={() => handleRestoreHiddenCategory(group)}
                                    disabled={isGroupMutating}
                                    title={`Restore ${group.Name}`}
                                  >
                                    {isGroupMutating ? (
                                      <Loader2 size={13} className="animate-spin" />
                                    ) : (
                                      <Eye size={13} />
                                    )}
                                    Restore
                                  </button>
                                ) : null
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    onClick={() => openCreateCategory(group)}
                                    title={`Add personal subcategory under ${group.Name}`}
                                  >
                                    <Plus size={13} />
                                    Sub
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-icon btn-sm"
                                    onClick={() => openEditCategory(group)}
                                    aria-label={isGroupCommon ? `Customize ${group.Name}` : `Edit ${group.Name}`}
                                    title={isGroupCommon ? `Customize ${group.Name}` : `Edit ${group.Name}`}
                                  >
                                    <Pencil size={14} />
                                  </button>
                                  {isGroupCommon && group.IsCustomized && (
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-icon btn-sm"
                                      onClick={() => handleResetCommonCategory(group)}
                                      disabled={isGroupMutating}
                                      aria-label={`Reset ${group.Name} to default`}
                                      title="Reset to default"
                                    >
                                      {isGroupMutating ? (
                                        <Loader2 size={14} className="animate-spin" />
                                      ) : (
                                        <RotateCcw size={14} />
                                      )}
                                    </button>
                                  )}
                                  {isGroupCommon ? (
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-icon btn-sm"
                                      onClick={() => openDeleteCategory(group)}
                                      aria-label={`Hide ${group.Name}`}
                                      title="Hide common category"
                                    >
                                      <EyeOff size={14} />
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      className="btn btn-danger-ghost btn-icon btn-sm"
                                      onClick={() => openDeleteCategory(group)}
                                      aria-label={`Delete ${group.Name}`}
                                      title={`Delete ${group.Name}`}
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </div>

                          {subcategories.length > 0 && (
                            <div className="subcategory-list" aria-label={`${group.Name} subcategories`}>
                              {subcategories.map((sub) => {
                                const SubIcon = getCategoryIcon(sub.Icon || group.Icon);
                                const subTone = getCategoryToneClass(sub.Color || group.Color);
                                const subTxCount = categoryTxCounts.get(sub.ID) || 0;
                                const isSubCommon = getCategoryScope(sub) === 'COMMON';
                                const isSubMutating = mutatingCategoryIds.has(sub.ID);

                                return (
                                  <div key={sub.ID} className="subcategory-pill">
                                    <div className={`subcategory-pill-main ${subTone}`} title={sub.Name}>
                                      <SubIcon size={14} aria-hidden="true" />
                                      <span>{sub.Name}</span>
                                      {renderScopeTag(sub)}
                                      {subTxCount > 0 && (
                                        <span className="text-muted tabular-nums" style={{ fontSize: '0.7rem', flexShrink: 0 }}>
                                          {subTxCount}
                                        </span>
                                      )}
                                    </div>
                                    {isViewingHidden ? (
                                      sub.IsHidden ? (
                                        <div className="subcategory-pill-actions">
                                          <button
                                            type="button"
                                            className="btn btn-ghost btn-sm"
                                            onClick={() => handleRestoreHiddenCategory(sub)}
                                            disabled={isSubMutating}
                                            style={{ height: 26, padding: '0 0.5rem', fontSize: '0.75rem' }}
                                            title={`Restore ${sub.Name}`}
                                          >
                                            {isSubMutating ? (
                                              <Loader2 size={12} className="animate-spin" />
                                            ) : (
                                              <Eye size={12} />
                                            )}
                                            Restore
                                          </button>
                                        </div>
                                      ) : null
                                    ) : (
                                      <div className="subcategory-pill-actions">
                                        <button
                                          type="button"
                                          className="btn btn-ghost btn-icon btn-sm"
                                          onClick={() => openEditCategory(sub)}
                                          aria-label={isSubCommon ? `Customize ${sub.Name}` : `Edit ${sub.Name}`}
                                          title={isSubCommon ? `Customize ${sub.Name}` : `Edit ${sub.Name}`}
                                          style={{ width: 26, height: 26 }}
                                        >
                                          <Pencil size={12} />
                                        </button>
                                        {isSubCommon && sub.IsCustomized && (
                                          <button
                                            type="button"
                                            className="btn btn-ghost btn-icon btn-sm"
                                            onClick={() => handleResetCommonCategory(sub)}
                                            disabled={isSubMutating}
                                            aria-label={`Reset ${sub.Name} to default`}
                                            title="Reset to default"
                                            style={{ width: 26, height: 26 }}
                                          >
                                            {isSubMutating ? (
                                              <Loader2 size={12} className="animate-spin" />
                                            ) : (
                                              <RotateCcw size={12} />
                                            )}
                                          </button>
                                        )}
                                        {isSubCommon ? (
                                          <button
                                            type="button"
                                            className="btn btn-ghost btn-icon btn-sm"
                                            onClick={() => openDeleteCategory(sub)}
                                            aria-label={`Hide ${sub.Name}`}
                                            title="Hide common category"
                                            style={{ width: 26, height: 26 }}
                                          >
                                            <EyeOff size={12} />
                                          </button>
                                        ) : (
                                          <button
                                            type="button"
                                            className="btn btn-danger-ghost btn-icon btn-sm"
                                            onClick={() => openDeleteCategory(sub)}
                                            aria-label={`Delete ${sub.Name}`}
                                            title={`Delete ${sub.Name}`}
                                            style={{ width: 26, height: 26 }}
                                          >
                                            <Trash2 size={12} />
                                          </button>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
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
                                  <CategoryBadge
                                    categoryId={item.CategoryID}
                                    categoryObject={item.Category}
                                    lookup={categoryLookup}
                                    compact
                                  />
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
                                  <CategoryBadge
                                    categoryId={rule.CategoryID}
                                    categoryObject={rule.Category}
                                    lookup={categoryLookup}
                                  />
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
            {id === 'loans' && openLoansCount > 0 && (
              <span
                className={`nav-badge ${overdueLoansCount > 0 ? 'nav-badge-rose' : 'nav-badge-sky'}`}
              >
                {openLoansCount}
              </span>
            )}
          </button>
        ))}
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
        categories={visibleCategories}
        defaultCurrency={baseCurrency}
        initialPreset={transactionPreset}
        onRequestCreateCategory={handleRequestCreateCategory}
        onSaved={(msg) => refreshAfterMutation(msg)}
        onUnauthorized={handleUnauthorized}
      />

      <RecurringModal
        isOpen={recurringModalOpen}
        onClose={() => setRecurringModalOpen(false)}
        accounts={accounts}
        categories={visibleCategories}
        defaultCurrency={baseCurrency}
        onRequestCreateCategory={handleRequestCreateCategory}
        onSaved={(msg) => refreshAfterMutation(msg, { refreshRecurring: true })}
        onUnauthorized={handleUnauthorized}
      />

      <CategoryModal
        isOpen={categoryModalOpen}
        onClose={handleCloseCategoryModal}
        categories={categories}
        availableIcons={availableIcons}
        editingCategory={editingCategory}
        initialParent={categoryInitialParent}
        initialName={categoryInitialName}
        defaultType={categoryModalDefaultType}
        stacked={isCategoryModalStacked}
        onSaved={handleCategorySaved}
        onUnauthorized={handleUnauthorized}
      />

      <ConfirmDeleteModal
        isOpen={Boolean(deleteTargetCategory)}
        onClose={() => {
          if (!deletingCategory) {
            setDeleteTargetCategory(null);
            setDeleteCategoryError('');
          }
        }}
        title={
          isDeletingCommonCategory
            ? 'Hide Common Category'
            : deleteTargetCategory?.Subcategories?.length > 0
              ? `Delete "${deleteTargetCategory.Name}" and subcategories?`
              : `Delete "${deleteTargetCategory?.Name || 'category'}"?`
        }
        message={
          isDeletingCommonCategory
            ? `Hides "${deleteTargetCategory?.Name || 'this common category'}" from your pickers. You can restore it anytime from the Hidden filter.`
            : deleteTargetCategory?.Subcategories?.length > 0
              ? `This removes "${deleteTargetCategory.Name}" and its ${deleteTargetCategory.Subcategories.length} ${
                  deleteTargetCategory.Subcategories.length === 1 ? 'subcategory' : 'subcategories'
                }. Past transactions and monthly rules will be preserved as Uncategorized.`
              : `This removes "${deleteTargetCategory?.Name || 'this category'}". Past transactions and monthly rules using it will be preserved as Uncategorized.`
        }
        confirmLabel={isDeletingCommonCategory ? 'Hide Category' : 'Delete Category'}
        loadingLabel={isDeletingCommonCategory ? 'Hiding…' : 'Deleting…'}
        variant={isDeletingCommonCategory ? 'neutral' : 'danger'}
        loading={deletingCategory}
        error={deleteCategoryError}
        onConfirm={handleConfirmDeleteCategory}
      />

      <ReconcileAccountModal
        isOpen={reconcileModalOpen}
        onClose={() => setReconcileModalOpen(false)}
        account={reconcilingAccount}
        categories={visibleCategories}
        onReconciled={(msg) => refreshAfterMutation(msg)}
        onUnauthorized={handleUnauthorized}
      />

      <LoanModal
        isOpen={loanModalOpen}
        onClose={() => setLoanModalOpen(false)}
        accounts={accounts}
        editingLoan={editingLoan}
        onSaved={(msg) => refreshAfterMutation(msg, { refreshLoans: true })}
        onUnauthorized={handleUnauthorized}
      />

      <LoanRepaymentModal
        isOpen={repayModalOpen}
        onClose={() => setRepayModalOpen(false)}
        loan={repayingLoan}
        accounts={accounts}
        onSaved={(msg) => refreshAfterMutation(msg, { refreshLoans: true })}
        onUnauthorized={handleUnauthorized}
      />

      <LoanWriteOffModal
        isOpen={writeOffModalOpen}
        onClose={() => setWriteOffModalOpen(false)}
        loan={writingOffLoan}
        categories={visibleCategories}
        onSaved={(msg) => refreshAfterMutation(msg, { refreshLoans: true })}
        onUnauthorized={handleUnauthorized}
      />

      <ConfirmDeleteModal
        isOpen={Boolean(deleteTargetLoan)}
        onClose={() => {
          if (!deletingLoan) {
            setDeleteTargetLoan(null);
            setDeleteLoanError('');
          }
        }}
        title={`Delete loan for "${deleteTargetLoan?.debtorName || 'debtor'}"?`}
        message="This permanently removes this loan and reverses its initial outflow so your source account balance is restored."
        confirmLabel="Delete Loan"
        loadingLabel="Deleting…"
        variant="danger"
        loading={deletingLoan}
        error={deleteLoanError}
        onConfirm={handleConfirmDeleteLoan}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
