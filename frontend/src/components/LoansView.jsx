import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  HandCoins,
  History,
  Loader2,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { formatDate, formatMoney, formatPercent } from '../utils/format';

function getDueBadgeMeta(loan) {
  if (!loan?.dueDate || loan.status !== 'OPEN') return null;
  if (loan.isOverdue) {
    return {
      label: `Overdue · ${formatDate(loan.dueDate)}`,
      className: 'badge-rose',
    };
  }

  const due = new Date(loan.dueDate);
  if (Number.isNaN(due.getTime())) return null;

  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const dueUtc = Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate());
  const diffDays = Math.ceil((dueUtc - todayUtc) / 86400000);

  if (diffDays <= 7) {
    return {
      label: diffDays === 0 ? 'Due today' : `Due in ${diffDays}d`,
      className: 'badge-amber',
    };
  }

  return {
    label: `Due ${formatDate(loan.dueDate)}`,
    className: 'badge-neutral',
  };
}

function getStatusBadgeMeta(status) {
  switch (status) {
    case 'SETTLED':
      return { label: 'Settled', className: 'badge-emerald' };
    case 'WRITTEN_OFF':
      return { label: 'Written Off', className: 'badge-rose' };
    default:
      return { label: 'Open', className: 'badge-sky' };
  }
}

function getLoanTxMeta(tx) {
  if (tx.type === 'LOAN_REPAYMENT') {
    return {
      label: 'Repayment',
      badgeClass: 'badge-emerald',
      amountClass: 'text-emerald',
      signedAmount: Math.abs(Number(tx.amount) || 0),
      showSign: true,
    };
  }
  if (tx.type === 'LOAN_WRITEOFF') {
    return {
      label: 'Write-Off',
      badgeClass: 'badge-rose',
      amountClass: 'text-rose',
      signedAmount: -Math.abs(Number(tx.amount) || 0),
      showSign: true,
    };
  }
  return {
    label: 'Lent Out',
    badgeClass: 'badge-sky',
    amountClass: 'text-sky',
    signedAmount: -Math.abs(Number(tx.amount) || 0),
    showSign: true,
  };
}

function LoansSkeleton() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div className="loans-summary-grid">
        <div className="skeleton skeleton-card" style={{ height: 102 }} />
        <div className="skeleton skeleton-card" style={{ height: 102 }} />
        <div className="skeleton skeleton-card" style={{ height: 102 }} />
      </div>
      <div className="loans-grid">
        <div className="skeleton skeleton-card" style={{ height: 220 }} />
        <div className="skeleton skeleton-card" style={{ height: 220 }} />
      </div>
    </div>
  );
}

export default function LoansView({
  baseCurrency = 'AZN',
  loansData = null,
  loading = false,
  error = '',
  onRetry,
  hideBalances = false,
  onLendMoney,
  onRepayLoan,
  onEditLoan,
  onWriteOffLoan,
  onDeleteLoan,
  deletingLoanId = null,
}) {
  const [statusFilter, setStatusFilter] = useState('OPEN');
  const [expandedHistoryIds, setExpandedHistoryIds] = useState(() => new Set());

  const summary = loansData?.summary || {
    totalOwed: 0,
    totalPrincipal: 0,
    totalRepaid: 0,
    totalWrittenOff: 0,
    openCount: 0,
    settledCount: 0,
    writtenOffCount: 0,
    overdueCount: 0,
  };

  const allLoans = useMemo(
    () => (Array.isArray(loansData?.loans) ? loansData.loans : []),
    [loansData]
  );

  const filteredLoans = useMemo(() => {
    if (statusFilter === 'OPEN') {
      return allLoans.filter((loan) => loan.status === 'OPEN');
    }
    if (statusFilter === 'SETTLED') {
      return allLoans.filter((loan) => loan.status !== 'OPEN');
    }
    return allLoans;
  }, [allLoans, statusFilter]);

  const toggleHistory = (loanId) => {
    setExpandedHistoryIds((prev) => {
      const next = new Set(prev);
      if (next.has(loanId)) {
        next.delete(loanId);
      } else {
        next.add(loanId);
      }
      return next;
    });
  };

  if (loading && !loansData) {
    return <LoansSkeleton />;
  }

  const settledTotalCount =
    Number(summary.settledCount || 0) + Number(summary.writtenOffCount || 0);

  return (
    <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {error && (
        <div
          className="error-banner"
          role="alert"
          style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 0 }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <AlertCircle size={16} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
          {onRetry && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
              Retry
            </button>
          )}
        </div>
      )}

      {/* 3-Tile Summary Strip */}
      <section className="loans-summary-grid" aria-label="Loans summary">
        <div className="kpi-card">
          <div>
            <div className="kpi-label">
              <HandCoins size={14} className="text-sky" />
              Total Owed to Me
            </div>
            <div className="kpi-value text-sky tabular-nums">
              {formatMoney(summary.totalOwed, baseCurrency, { hidden: hideBalances })}
            </div>
          </div>
          <p className="kpi-meta">
            Principal lent:{' '}
            <span className="tabular-nums">
              {formatMoney(summary.totalPrincipal, baseCurrency, { hidden: hideBalances })}
            </span>
          </p>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">
              {summary.overdueCount > 0 ? (
                <AlertTriangle size={14} className="text-rose" />
              ) : (
                <CalendarClock size={14} className="text-amber" />
              )}
              Open Loans
            </div>
            <div className="kpi-value tabular-nums">{summary.openCount || 0}</div>
          </div>
          <p className={`kpi-meta ${summary.overdueCount > 0 ? 'text-rose' : ''}`}>
            {summary.overdueCount > 0
              ? `${summary.overdueCount} overdue`
              : `${settledTotalCount} closed total`}
          </p>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">
              <CheckCircle2 size={14} className="text-emerald" />
              Total Repaid
            </div>
            <div className="kpi-value text-emerald tabular-nums">
              {formatMoney(summary.totalRepaid, baseCurrency, { hidden: hideBalances })}
            </div>
          </div>
          <p className="kpi-meta">
            {Number(summary.totalWrittenOff) > 0
              ? `${formatMoney(summary.totalWrittenOff, baseCurrency, { hidden: hideBalances })} written off`
              : 'Converted to ' + baseCurrency}
          </p>
        </div>
      </section>

      {/* Toolbar */}
      <div className="category-toolbar" style={{ marginBottom: 0 }}>
        <div className="segmented-control" role="tablist" aria-label="Filter loans by status">
          <button
            type="button"
            role="tab"
            aria-selected={statusFilter === 'OPEN'}
            className={`segmented-btn ${statusFilter === 'OPEN' ? 'active' : ''}`}
            onClick={() => setStatusFilter('OPEN')}
          >
            Open ({summary.openCount || 0})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={statusFilter === 'SETTLED'}
            className={`segmented-btn ${statusFilter === 'SETTLED' ? 'active' : ''}`}
            onClick={() => setStatusFilter('SETTLED')}
          >
            Settled ({settledTotalCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={statusFilter === 'ALL'}
            className={`segmented-btn ${statusFilter === 'ALL' ? 'active' : ''}`}
            onClick={() => setStatusFilter('ALL')}
          >
            All ({allLoans.length})
          </button>
        </div>

        <button type="button" className="btn btn-primary btn-sm" onClick={onLendMoney}>
          <Plus size={14} />
          Lend Money
        </button>
      </div>

      {/* Empty States */}
      {allLoans.length === 0 ? (
        <section className="glass-card">
          <div className="empty-state">
            <span className="empty-state-icon">
              <HandCoins size={22} />
            </span>
            <h3>No loans recorded yet</h3>
            <p>
              Track money lent to friends or family separately from your expenses. Partial repayments
              and due dates stay crystal clear.
            </p>
            <button type="button" className="btn btn-primary btn-sm" onClick={onLendMoney}>
              <Plus size={14} />
              Lend Money
            </button>
          </div>
        </section>
      ) : filteredLoans.length === 0 ? (
        <section className="glass-card">
          <div className="empty-state">
            <span className="empty-state-icon">
              <CheckCircle2 size={22} />
            </span>
            <h3>
              {statusFilter === 'OPEN'
                ? 'No open loans right now'
                : 'No settled or written-off loans yet'}
            </h3>
            <p>
              {statusFilter === 'OPEN'
                ? 'Everyone is paid up! Switch to All to review past loans.'
                : 'Closed loans will appear here once repaid in full or written off.'}
            </p>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setStatusFilter('ALL')}
            >
              Show All Loans
            </button>
          </div>
        </section>
      ) : (
        <div className="loans-grid">
          {filteredLoans.map((loan) => {
            const isOpen = loan.status === 'OPEN';
            const statusMeta = getStatusBadgeMeta(loan.status);
            const dueMeta = getDueBadgeMeta(loan);
            const principal = Number(loan.principalAmount) || 0;
            const repaid = Number(loan.repaidAmount) || 0;
            const writtenOff = Number(loan.writtenOffAmount) || 0;
            const remaining = Number(loan.remainingAmount) || 0;
            const repaidPct =
              principal > 0 ? Math.min(100, Math.max(0, (repaid / principal) * 100)) : 0;
            const writtenOffPct =
              principal > 0 ? Math.min(100 - repaidPct, Math.max(0, (writtenOff / principal) * 100)) : 0;
            const canDelete = repaid === 0 && writtenOff === 0;
            const isDeleting = deletingLoanId === loan.id;
            const historyExpanded = expandedHistoryIds.has(loan.id);
            const txList = Array.isArray(loan.transactions) ? loan.transactions : [];

            return (
              <article
                key={loan.id}
                className={`loan-card ${loan.isOverdue && isOpen ? 'is-overdue' : ''}`}
              >
                <div className="loan-card-header">
                  <div className="entity-main">
                    <span
                      className={`entity-icon ${
                        loan.status === 'SETTLED'
                          ? 'entity-icon-emerald'
                          : loan.status === 'WRITTEN_OFF'
                            ? 'entity-icon-rose'
                            : loan.isOverdue
                              ? 'entity-icon-rose'
                              : 'entity-icon-sky'
                      }`}
                    >
                      <HandCoins size={18} />
                    </span>
                    <div className="entity-info">
                      <div className="entity-name-row">
                        <h3 className="entity-name" title={loan.debtorName}>
                          {loan.debtorName}
                        </h3>
                        <span className={`badge ${statusMeta.className}`}>{statusMeta.label}</span>
                        {dueMeta && (
                          <span className={`badge ${dueMeta.className}`}>
                            {loan.isOverdue ? (
                              <AlertTriangle size={11} />
                            ) : (
                              <CalendarClock size={11} />
                            )}
                            {dueMeta.label}
                          </span>
                        )}
                      </div>
                      <span className="entity-sub">
                        From {loan.sourceAccountName || 'Account'} · {loan.currency} · Lent{' '}
                        {formatDate(loan.lentAt)}
                      </span>
                    </div>
                  </div>
                </div>

                {loan.note && <p className="loan-note">{loan.note}</p>}

                {/* Remaining Amount & Progress */}
                <div className="loan-progress-wrap">
                  <div className="loan-amount-row">
                    <div>
                      <span className="loan-amount-label">Remaining</span>
                      <div
                        className={`loan-amount-value tabular-nums ${
                          isOpen ? 'text-sky' : 'text-secondary'
                        }`}
                      >
                        {formatMoney(remaining, loan.currency, { hidden: hideBalances })}
                      </div>
                    </div>
                    <span className="text-muted tabular-nums" style={{ fontSize: '0.8125rem' }}>
                      {formatPercent(loan.progressPct ?? repaidPct)} resolved
                    </span>
                  </div>

                  <div
                    className="loan-progress-track"
                    role="progressbar"
                    aria-label={`Repayment progress for ${loan.debtorName}`}
                    aria-valuenow={Math.round(repaidPct + writtenOffPct)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    {repaidPct > 0 && (
                      <span
                        className="loan-progress-repaid"
                        style={{ width: `${repaidPct}%` }}
                      />
                    )}
                    {writtenOffPct > 0 && (
                      <span
                        className="loan-progress-writeoff"
                        style={{ width: `${writtenOffPct}%` }}
                      />
                    )}
                  </div>

                  <div className="loan-progress-legend tabular-nums">
                    <span>
                      Repaid{' '}
                      <strong className="text-emerald">
                        {formatMoney(repaid, loan.currency, { hidden: hideBalances })}
                      </strong>{' '}
                      of {formatMoney(principal, loan.currency, { hidden: hideBalances })}
                    </span>
                    {writtenOff > 0 && (
                      <span className="text-rose">
                        {formatMoney(writtenOff, loan.currency, { hidden: hideBalances })} written off
                      </span>
                    )}
                  </div>
                </div>

                {/* Actions Footer */}
                <div className="loan-card-actions">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                    {isOpen && (
                      <button
                        type="button"
                        className="btn btn-emerald btn-sm"
                        onClick={() => onRepayLoan?.(loan)}
                      >
                        <ArrowDownLeft size={14} />
                        Record Repayment
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => toggleHistory(loan.id)}
                      aria-expanded={historyExpanded}
                    >
                      <History size={13} />
                      History ({txList.length})
                      <ChevronDown
                        size={13}
                        className={`cashflow-cat-chevron ${historyExpanded ? 'is-expanded' : ''}`}
                      />
                    </button>
                  </div>

                  <div className="entity-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon btn-sm"
                      onClick={() => onEditLoan?.(loan)}
                      aria-label={`Edit loan for ${loan.debtorName}`}
                      title="Edit details"
                    >
                      <Pencil size={14} />
                    </button>
                    {isOpen && (
                      <button
                        type="button"
                        className="btn btn-danger-ghost btn-sm"
                        style={{ height: 30, padding: '0 0.55rem', fontSize: '0.75rem' }}
                        onClick={() => onWriteOffLoan?.(loan)}
                        title="Write off uncollectible balance"
                      >
                        Write Off
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        className="btn btn-danger-ghost btn-icon btn-sm"
                        onClick={() => onDeleteLoan?.(loan)}
                        disabled={isDeleting}
                        aria-label={`Delete loan for ${loan.debtorName}`}
                        title="Delete loan"
                      >
                        {isDeleting ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <Trash2 size={14} />
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {/* Collapsible History Timeline */}
                {historyExpanded && (
                  <div className="loan-history-timeline" aria-label={`History for ${loan.debtorName}`}>
                    {txList.length === 0 ? (
                      <p className="text-muted" style={{ fontSize: '0.8125rem' }}>
                        No ledger entries linked yet.
                      </p>
                    ) : (
                      txList.map((entry) => {
                        const txMeta = getLoanTxMeta(entry);
                        return (
                          <div key={entry.id} className="loan-history-item">
                            <div className="loan-history-main">
                              <span className={`badge ${txMeta.badgeClass}`}>{txMeta.label}</span>
                              <div className="loan-history-text">
                                <span className="loan-history-desc">
                                  {entry.description || entry.accountName || txMeta.label}
                                </span>
                                <span className="loan-history-meta tabular-nums">
                                  {formatDate(entry.createdAt)}
                                  {entry.accountName ? ` · ${entry.accountName}` : ''}
                                </span>
                              </div>
                            </div>
                            <span className={`tabular-nums loan-history-amount ${txMeta.amountClass}`}>
                              {formatMoney(txMeta.signedAmount, entry.currency || loan.currency, {
                                showSign: txMeta.showSign,
                                hidden: hideBalances,
                              })}
                            </span>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
