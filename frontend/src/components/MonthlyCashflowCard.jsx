import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Plus,
  TrendingUp,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import {
  formatMoney,
  formatPercent,
  formatYearMonth,
  getCurrentYearMonth,
  shiftYearMonth,
} from '../utils/format';
import { getCategoryIcon, getCategoryToneClass } from '../utils/categories';

function CashflowSkeleton() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div className="cashflow-stats-grid">
        <div className="skeleton" style={{ height: 84, borderRadius: 'var(--radius-lg)' }} />
        <div className="skeleton" style={{ height: 84, borderRadius: 'var(--radius-lg)' }} />
        <div className="skeleton" style={{ height: 84, borderRadius: 'var(--radius-lg)' }} />
      </div>
      <div className="skeleton" style={{ height: 34, borderRadius: 'var(--radius-md)' }} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        <div className="skeleton" style={{ height: 38, borderRadius: 'var(--radius-md)' }} />
        <div className="skeleton" style={{ height: 38, borderRadius: 'var(--radius-md)' }} />
        <div className="skeleton" style={{ height: 38, borderRadius: 'var(--radius-md)' }} />
      </div>
    </div>
  );
}

export default function MonthlyCashflowCard({
  baseCurrency = 'AZN',
  hideBalances = false,
  refreshKey = 0,
  onNewTransaction,
  onUnauthorized,
}) {
  const currentMonth = useMemo(() => getCurrentYearMonth(), []);
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showAllCategories, setShowAllCategories] = useState(false);
  const [expandedCatKeys, setExpandedCatKeys] = useState(() => new Set());
  const [retryCount, setRetryCount] = useState(0);

  const isCurrentMonth = selectedMonth === currentMonth;
  const canGoNext = selectedMonth < currentMonth;

  const fetchCashflow = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest(
        `/api/v1/finance/cashflow?month=${encodeURIComponent(selectedMonth)}&baseCurrency=${encodeURIComponent(baseCurrency)}`
      );
      return res;
    } catch (err) {
      if (err?.unauthorized) {
        onUnauthorized?.();
        return null;
      }
      throw err;
    }
  }, [selectedMonth, baseCurrency, onUnauthorized]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');

    fetchCashflow()
      .then((res) => {
        if (cancelled) return;
        if (res) {
          setData(res);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.message || 'Unable to load monthly cashflow.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [fetchCashflow, refreshKey, retryCount]);

  // Reset expanded categories when switching months
  useEffect(() => {
    setExpandedCatKeys(new Set());
    setShowAllCategories(false);
  }, [selectedMonth]);

  const handleToggleCategory = (key) => {
    setExpandedCatKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const earned = Number(data?.earned) || 0;
  const adjustmentEarned = Number(data?.adjustmentEarned) || 0;
  const spent = Number(data?.spent) || 0;
  const trackedSpent = Number(data?.trackedSpent) || 0;
  const adjustmentSpent = Number(data?.adjustmentSpent) || 0;
  const loanWriteOffSpent = Number(data?.loanWriteOffSpent) || 0;
  const netCashflow = Number(data?.netCashflow) || 0;
  const savingsRate = data?.savingsRate ?? null;
  const burnRatio = data?.burnRatio ?? null;
  const incomeCount = Number(data?.incomeCount) || 0;
  const expenseCount = Number(data?.expenseCount) || 0;
  const lentOut = Number(data?.lentOut) || 0;
  const repaidIn = Number(data?.repaidIn) || 0;
  const periodStatus = data?.periodStatus || 'CURRENT';
  const daysElapsed = Number(data?.daysElapsed) || 0;
  const daysInMonth = Number(data?.daysInMonth) || 30;
  const monthElapsedPct = Number(data?.monthElapsedPct) || 0;
  const dailyAverageSpent = data?.dailyAverageSpent ?? null;
  const projectedMonthlySpent = data?.projectedMonthlySpent ?? null;
  const categories = useMemo(
    () => (Array.isArray(data?.categories) ? data.categories : []),
    [data]
  );

  const hasActivity =
    earned > 0 ||
    spent > 0 ||
    incomeCount > 0 ||
    expenseCount > 0 ||
    adjustmentEarned > 0 ||
    lentOut > 0 ||
    repaidIn > 0;

  // Savings Rate Badge
  let savingsBadge = { label: '—', className: 'badge-neutral' };
  if (savingsRate !== null && Number.isFinite(Number(savingsRate))) {
    const sr = Number(savingsRate);
    if (sr >= 0) {
      savingsBadge = {
        label: `${formatPercent(sr, { showSign: true })} saved`,
        className: 'badge-emerald',
      };
    } else {
      savingsBadge = {
        label: `Deficit (${formatPercent(sr)})`,
        className: 'badge-rose',
      };
    }
  } else if (earned === 0 && spent > 0) {
    savingsBadge = { label: 'No income logged', className: 'badge-rose' };
  }

  // Pacing Bar Math
  const noIncomeWithSpend = earned === 0 && spent > 0;
  const burnWidthPct = noIncomeWithSpend
    ? 100
    : Math.min(100, Math.max(0, Number(burnRatio) || 0));

  let pacingStateClass = 'is-on-pace';
  if (noIncomeWithSpend || (burnRatio !== null && Number(burnRatio) > 100)) {
    pacingStateClass = 'is-over';
  } else if (
    burnRatio !== null &&
    periodStatus === 'CURRENT' &&
    Number(burnRatio) > monthElapsedPct
  ) {
    pacingStateClass = 'is-ahead';
  } else if (burnRatio !== null && Number(burnRatio) > 85) {
    pacingStateClass = 'is-ahead';
  }

  const markerLeftPct = Math.min(100, Math.max(0, monthElapsedPct));

  // Drift Mini-Bar Math
  const driftTotal = Math.max(trackedSpent + adjustmentSpent, 0.0001);
  const trackedSharePct = spent > 0 ? Math.min(100, Math.max(0, (trackedSpent / driftTotal) * 100)) : 0;
  const adjustSharePct =
    spent > 0 ? Math.min(100, Math.max(0, (adjustmentSpent / driftTotal) * 100)) : 0;

  const visibleCategories = showAllCategories ? categories : categories.slice(0, 5);
  const hasMoreCategories = categories.length > 5;

  return (
    <section className="glass-card" aria-label="Monthly cashflow">
      <div className="card-header">
        <div>
          <h2 className="card-title">Monthly Cashflow</h2>
          <p className="card-subtitle">
            Earned vs. spent in {baseCurrency} · excludes internal transfers &amp; loans
          </p>
        </div>

        <div className="cashflow-controls">
          {!isCurrentMonth && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setSelectedMonth(currentMonth)}
            >
              This month
            </button>
          )}
          <div className="month-stepper" role="group" aria-label="Select month">
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm"
              onClick={() => setSelectedMonth((prev) => shiftYearMonth(prev, -1))}
              aria-label="Previous month"
              title="Previous month"
            >
              <ChevronLeft size={15} />
            </button>
            <span className="month-stepper-label tabular-nums">
              {formatYearMonth(selectedMonth)}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm"
              onClick={() => setSelectedMonth((prev) => shiftYearMonth(prev, 1))}
              disabled={!canGoNext}
              aria-label="Next month"
              title="Next month"
            >
              <ChevronRight size={15} />
            </button>
          </div>
        </div>
      </div>

      {error ? (
        <div
          className="error-banner"
          role="alert"
          style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 0 }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
            <AlertCircle size={16} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setRetryCount((c) => c + 1)}
          >
            Retry
          </button>
        </div>
      ) : loading && !data ? (
        <CashflowSkeleton />
      ) : !hasActivity ? (
        <div className="empty-state">
          <span className="empty-state-icon">
            <TrendingUp size={22} />
          </span>
          <h3>No cashflow recorded for {formatYearMonth(selectedMonth)}</h3>
          <p>
            Log income or expenses to see your savings rate, burn-rate pacing, and spending breakdown.
          </p>
          {onNewTransaction && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onNewTransaction(null)}
            >
              <Plus size={14} />
              New Transaction
            </button>
          )}
        </div>
      ) : (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '1.15rem',
            opacity: loading ? 0.65 : 1,
            transition: 'opacity 150ms ease',
          }}
        >
          {/* 3-Tile Hero Stats Strip */}
          <div className="cashflow-stats-grid">
            <div className="cashflow-stat-tile">
              <div className="cashflow-stat-label">
                <ArrowDownLeft size={13} className="text-emerald" />
                <span>Earned</span>
              </div>
              <div className="cashflow-stat-value text-emerald tabular-nums">
                {formatMoney(Math.abs(earned), baseCurrency, {
                  showSign: true,
                  hidden: hideBalances,
                })}
              </div>
              <div className="cashflow-stat-sub">
                {incomeCount} {incomeCount === 1 ? 'inflow' : 'inflows'}
                {adjustmentEarned > 0 && (
                  <span>
                    {' · '}
                    {formatMoney(adjustmentEarned, baseCurrency, {
                      showSign: true,
                      hidden: hideBalances,
                    })}{' '}
                    sync adj. excluded
                  </span>
                )}
              </div>
            </div>

            <div className="cashflow-stat-tile">
              <div className="cashflow-stat-label">
                <ArrowUpRight size={13} className="text-rose" />
                <span>Spent</span>
              </div>
              <div className="cashflow-stat-value text-rose tabular-nums">
                {formatMoney(-Math.abs(spent), baseCurrency, {
                  showSign: true,
                  hidden: hideBalances,
                })}
              </div>
              <div className="cashflow-stat-sub">
                {expenseCount} {expenseCount === 1 ? 'outflow' : 'outflows'}
              </div>
            </div>

            <div className="cashflow-stat-tile">
              <div className="cashflow-stat-label" style={{ justifyContent: 'space-between', width: '100%' }}>
                <span>Net Cashflow</span>
                <span className={`badge ${savingsBadge.className}`}>{savingsBadge.label}</span>
              </div>
              <div
                className={`cashflow-stat-value tabular-nums ${
                  netCashflow > 0 ? 'text-emerald' : netCashflow < 0 ? 'text-rose' : ''
                }`}
              >
                {formatMoney(netCashflow, baseCurrency, {
                  showSign: netCashflow !== 0,
                  hidden: hideBalances,
                })}
              </div>
              <div className="cashflow-stat-sub">
                {periodStatus === 'CURRENT' && dailyAverageSpent !== null
                  ? `Avg ${formatMoney(dailyAverageSpent, baseCurrency, { hidden: hideBalances })}/day` +
                    (projectedMonthlySpent !== null
                      ? ` · Est. ${formatMoney(projectedMonthlySpent, baseCurrency, { hidden: hideBalances })}/mo`
                      : '')
                  : netCashflow >= 0
                    ? 'Positive monthly surplus'
                    : 'Spending exceeded earned income'}
              </div>
            </div>
          </div>

          {/* Burn-Rate Pacing Bar */}
          <div className="pacing-section">
            <div className="pacing-header">
              <span className="tabular-nums">
                {periodStatus === 'CURRENT'
                  ? `Day ${daysElapsed} of ${daysInMonth} · ${formatPercent(monthElapsedPct)} elapsed`
                  : periodStatus === 'PAST'
                    ? `Month complete · ${daysInMonth} days`
                    : `Upcoming · ${daysInMonth} days`}
              </span>
              <span className="tabular-nums" style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
                {noIncomeWithSpend
                  ? 'Spending without income'
                  : `${formatPercent(burnRatio)} of income spent`}
              </span>
            </div>
            <div
              className="pacing-track"
              role="progressbar"
              aria-label="Monthly spending pace relative to income"
              aria-valuenow={Math.round(burnWidthPct)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className={`pacing-fill ${pacingStateClass}`}
                style={{ width: `${burnWidthPct}%` }}
              />
              {periodStatus === 'CURRENT' && (
                <span
                  className="pacing-marker"
                  style={{ left: `${markerLeftPct}%` }}
                  title={`Month elapsed: ${formatPercent(monthElapsedPct)}`}
                  aria-hidden="true"
                />
              )}
            </div>
          </div>

          {/* Tracked vs Reconciliation Drift Mini-Bar */}
          {spent > 0 && (
            <div className="drift-strip">
              <div className="drift-bar" aria-hidden="true">
                {trackedSharePct > 0 && (
                  <span
                    className="drift-seg-tracked"
                    style={{ width: `${trackedSharePct}%` }}
                  />
                )}
                {adjustSharePct > 0 && (
                  <span
                    className="drift-seg-adjust"
                    style={{ width: `${adjustSharePct}%` }}
                  />
                )}
              </div>
              <div className="drift-legend">
                <span className="drift-pill">
                  <span className="drift-dot drift-dot-tracked" aria-hidden="true" />
                  <span>
                    Tracked:{' '}
                    <strong className="tabular-nums">
                      {formatMoney(trackedSpent, baseCurrency, { hidden: hideBalances })}
                    </strong>{' '}
                    <span className="tabular-nums text-muted">
                      ({formatPercent(trackedSharePct)})
                    </span>
                  </span>
                </span>

                {adjustmentSpent > 0 ? (
                  <span className="drift-pill drift-pill-amber">
                    <span className="drift-dot drift-dot-adjust" aria-hidden="true" />
                    <span>
                      Sync adj.:{' '}
                      <strong className="tabular-nums">
                        {formatMoney(adjustmentSpent, baseCurrency, { hidden: hideBalances })}
                      </strong>{' '}
                      <span className="tabular-nums">({formatPercent(adjustSharePct)})</span>
                    </span>
                  </span>
                ) : (
                  <span className="badge badge-emerald">
                    <CheckCircle2 size={11} />
                    100% tracked — 0 sync drift
                  </span>
                )}

                {loanWriteOffSpent > 0 && (
                  <span className="text-muted" style={{ fontSize: '0.75rem' }}>
                    Incl.{' '}
                    <strong className="tabular-nums">
                      {formatMoney(loanWriteOffSpent, baseCurrency, { hidden: hideBalances })}
                    </strong>{' '}
                    loan write-off
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Top Spending Categories Rollup */}
          {categories.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                <h3 className="card-title" style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Top Spending Categories
                </h3>
                {hasMoreCategories && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setShowAllCategories((prev) => !prev)}
                  >
                    {showAllCategories ? 'Show top 5' : `Show all (${categories.length})`}
                  </button>
                )}
              </div>

              <div className="cashflow-cat-list">
                {visibleCategories.map((cat) => {
                  const catKey = cat.categoryId != null ? `cat-${cat.categoryId}` : 'cat-uncategorized';
                  const subcats = Array.isArray(cat.subcategories) ? cat.subcategories : [];
                  const hasSubs = subcats.length > 0;
                  const isExpanded = expandedCatKeys.has(catKey);
                  const toneClass =
                    cat.categoryId == null
                      ? 'cat-tone-slate'
                      : getCategoryToneClass(cat.color || 'indigo');
                  const CatIcon = getCategoryIcon(cat.icon);
                  const barWidth = Math.min(100, Math.max(0, Number(cat.sharePct) || 0));

                  const rowContent = (
                    <>
                      <div className="cashflow-cat-main">
                        <span className={`category-avatar cashflow-cat-icon ${toneClass}`} aria-hidden="true">
                          <CatIcon size={15} />
                        </span>
                        <div className="cashflow-cat-info">
                          <div className="cashflow-cat-top">
                            <span className="cashflow-cat-name">
                              {cat.name || 'Uncategorized'}
                              {cat.isAdjustmentCategory && (
                                <span className="badge-adj" style={{ marginLeft: '0.4rem' }}>
                                  Sync Adj.
                                </span>
                              )}
                            </span>
                            <span className="cashflow-cat-meta tabular-nums">
                              <strong className="cashflow-cat-amount">
                                {formatMoney(cat.amount, baseCurrency, { hidden: hideBalances })}
                              </strong>
                              <span className="text-muted">
                                {formatPercent(cat.sharePct)}
                              </span>
                            </span>
                          </div>
                          <div className="cashflow-cat-bar-track" aria-hidden="true">
                            <div
                              className={`cashflow-cat-bar-fill ${toneClass}`}
                              style={{ width: `${barWidth}%` }}
                            />
                          </div>
                        </div>
                        {hasSubs && (
                          <ChevronDown
                            size={15}
                            className={`cashflow-cat-chevron ${isExpanded ? 'is-expanded' : ''}`}
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    </>
                  );

                  return (
                    <div key={catKey} className="cashflow-cat-item">
                      {hasSubs ? (
                        <button
                          type="button"
                          className="cashflow-cat-row is-clickable"
                          onClick={() => handleToggleCategory(catKey)}
                          aria-expanded={isExpanded}
                        >
                          {rowContent}
                        </button>
                      ) : (
                        <div className="cashflow-cat-row">{rowContent}</div>
                      )}

                      {hasSubs && isExpanded && (
                        <div className="cashflow-subcat-list">
                          {subcats.map((sub) => {
                            const SubIcon = getCategoryIcon(sub.icon || cat.icon);
                            const subTone = getCategoryToneClass(sub.color || cat.color || 'slate');
                            return (
                              <div key={`sub-${sub.categoryId ?? sub.name}`} className="cashflow-subcat-row">
                                <span className={`cashflow-subcat-label ${subTone}`}>
                                  <SubIcon size={13} aria-hidden="true" />
                                  <span>{sub.name}</span>
                                  <span className="text-muted tabular-nums" style={{ fontSize: '0.7rem' }}>
                                    {sub.transactionCount}
                                  </span>
                                </span>
                                <span className="cashflow-subcat-values tabular-nums">
                                  <span>
                                    {formatMoney(sub.amount, baseCurrency, { hidden: hideBalances })}
                                  </span>
                                  <span className="text-muted">{formatPercent(sub.sharePct)}</span>
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
