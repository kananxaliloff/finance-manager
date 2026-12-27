import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import Modal from './Modal';
import { apiRequest, generateIdempotencyKey } from '../api/client';
import { formatDate, formatMoney } from '../utils/format';

export default function ReconcileAccountModal({
  isOpen,
  onClose,
  account = null,
  categories = [],
  onReconciled,
  onUnauthorized,
}) {
  const formId = useId();
  const [actualBalanceInput, setActualBalanceInput] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const idempotencyKeyRef = useRef('');
  const prevDeltaSignRef = useRef(0);

  const ledgerBalance = Number(account?.Balance) || 0;
  const currency = account?.Currency || 'AZN';
  const isCash = account?.Type === 'CASH';

  useEffect(() => {
    if (!isOpen || !account) return;
    setActualBalanceInput((Number(account.Balance) || 0).toFixed(2));
    setCategoryId('');
    setNote('');
    setError('');
    setSubmitting(false);
    idempotencyKeyRef.current = generateIdempotencyKey();
    prevDeltaSignRef.current = 0;
  }, [isOpen, account]);

  // Compute integer minor-unit delta to prevent floating-point drift
  const deltaInfo = useMemo(() => {
    if (actualBalanceInput === '' || actualBalanceInput === '-' || actualBalanceInput === '.') {
      return { valid: false, parsed: null, deltaCents: 0, deltaAmount: 0 };
    }
    const parsed = Number(actualBalanceInput);
    if (!Number.isFinite(parsed)) {
      return { valid: false, parsed: null, deltaCents: 0, deltaAmount: 0 };
    }
    if (isCash && parsed < 0) {
      return { valid: false, parsed, deltaCents: 0, deltaAmount: 0, negativeCash: true };
    }
    const actualCents = Math.round(parsed * 100);
    const ledgerCents = Math.round(ledgerBalance * 100);
    const deltaCents = actualCents - ledgerCents;
    return {
      valid: true,
      parsed: actualCents / 100,
      deltaCents,
      deltaAmount: deltaCents / 100,
    };
  }, [actualBalanceInput, ledgerBalance, isCash]);

  const deltaSign = deltaInfo.valid ? Math.sign(deltaInfo.deltaCents) : 0;

  useEffect(() => {
    if (prevDeltaSignRef.current !== deltaSign) {
      setCategoryId('');
      prevDeltaSignRef.current = deltaSign;
    }
  }, [deltaSign]);

  const derivedDirection = deltaSign < 0 ? 'EXPENSE' : deltaSign > 0 ? 'INCOME' : null;

  const matchingCategories = useMemo(() => {
    if (!derivedDirection || !Array.isArray(categories)) return [];
    return categories.filter(
      (cat) => cat && !cat.IsHidden && !cat.ParentID && cat.Type === derivedDirection
    );
  }, [categories, derivedDirection]);

  const handleFieldChange = (setter) => (event) => {
    setter(event.target.value);
    idempotencyKeyRef.current = generateIdempotencyKey();
    if (error) setError('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!account) return;
    setError('');

    if (!deltaInfo.valid) {
      setError(
        deltaInfo.negativeCash
          ? 'Cash wallet balance cannot be negative.'
          : 'Please enter a valid actual balance.'
      );
      return;
    }

    if (deltaInfo.deltaCents === 0) {
      return;
    }

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = generateIdempotencyKey();
    }

    const payload = {
      actualBalance: deltaInfo.parsed,
    };
    if (categoryId) {
      const parsedCatId = Number(categoryId);
      if (Number.isFinite(parsedCatId) && parsedCatId > 0) {
        payload.categoryId = parsedCatId;
      }
    }
    const trimmedNote = note.trim();
    if (trimmedNote) {
      payload.note = trimmedNote;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest(`/api/v1/finance/accounts/${account.ID}/reconcile`, {
        method: 'POST',
        body: payload,
        idempotencyKey: idempotencyKeyRef.current,
      });

      if (res?.status === 'NO_OP' || res?.alreadyBalanced) {
        onReconciled?.(`${account.Name} is already in sync.`, res);
      } else {
        const deltaStr = formatMoney(res?.delta ?? deltaInfo.deltaAmount, currency, {
          showSign: true,
        });
        onReconciled?.(`Synced ${account.Name} (${deltaStr} adjustment logged).`, res);
      }
      onClose?.();
    } catch (err) {
      if (err?.unauthorized && onUnauthorized) {
        onClose?.();
        onUnauthorized();
        return;
      }
      setError(err.message || 'Unable to reconcile account balance.');
    } finally {
      setSubmitting(false);
    }
  };

  const isInSync = deltaInfo.valid && deltaInfo.deltaCents === 0;
  const submitDisabled = submitting || !deltaInfo.valid || isInSync;

  return (
    <Modal
      isOpen={isOpen}
      onClose={submitting ? undefined : onClose}
      title={account ? `Sync ${account.Name}` : 'Sync Account Balance'}
      subtitle="Match your ledger balance to what your bank app or wallet actually shows."
      footer={
        <>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
            disabled={submitting}
          >
            Cancel
          </button>
          <button
            type="submit"
            form={formId}
            className="btn btn-primary"
            disabled={submitDisabled}
          >
            {submitting ? (
              <>
                <Loader2 size={15} className="animate-spin" />
                Syncing…
              </>
            ) : isInSync ? (
              'Already in Sync'
            ) : (
              <>
                <RefreshCw size={14} />
                Record Adjustment
              </>
            )}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="auth-form" noValidate>
        {error && (
          <div className="modal-callout modal-callout-error" role="alert">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        {/* Unmasked Ledger Balance Summary Box */}
        <div className="reconcile-summary-box">
          <div className="reconcile-summary-row">
            <span className="reconcile-summary-label">Current Ledger Balance</span>
            <strong className="reconcile-summary-value tabular-nums">
              {formatMoney(ledgerBalance, currency)}
            </strong>
          </div>
          <div className="reconcile-summary-meta">
            <span>
              {account?.Type === 'CARD' ? 'Bank Card' : 'Cash Wallet'} · {currency}
            </span>
            <span>
              Last synced:{' '}
              {account?.LastReconciledAt ? formatDate(account.LastReconciledAt) : 'Never'}
            </span>
          </div>
        </div>

        <div className="form-field">
          <label htmlFor={`${formId}-actual`} className="field-label">
            Actual Balance ({currency})
          </label>
          <input
            id={`${formId}-actual`}
            type="number"
            step="0.01"
            min={isCash ? '0' : undefined}
            inputMode="decimal"
            className="input tabular-nums"
            placeholder="0.00"
            value={actualBalanceInput}
            onChange={handleFieldChange(setActualBalanceInput)}
            autoFocus
            required
          />
          <span className="field-hint">
            {isCash
              ? 'Enter the exact cash on hand (0 or higher).'
              : 'Enter the exact balance from your bank app (negative allowed for overdrafts).'}
          </span>
        </div>

        {/* Live Delta Preview */}
        <div aria-live="polite">
          {deltaInfo.negativeCash && (
            <div className="modal-callout modal-callout-error">
              <AlertCircle size={16} />
              <span>Cash wallet balances cannot be negative.</span>
            </div>
          )}

          {deltaInfo.valid && deltaInfo.deltaCents === 0 && (
            <div className="modal-callout modal-callout-emerald">
              <CheckCircle2 size={16} />
              <span>Already in sync — no adjustment needed.</span>
            </div>
          )}

          {deltaInfo.valid && deltaInfo.deltaCents < 0 && (
            <div className="modal-callout modal-callout-error">
              <ArrowUpRight size={16} />
              <span>
                Will record{' '}
                <strong className="tabular-nums">
                  {formatMoney(deltaInfo.deltaAmount, currency, { showSign: true })}
                </strong>{' '}
                Expense (Balance Adjustment) so your ledger matches reality.
              </span>
            </div>
          )}

          {deltaInfo.valid && deltaInfo.deltaCents > 0 && (
            <div className="modal-callout modal-callout-emerald">
              <ArrowDownLeft size={16} />
              <span>
                Will record{' '}
                <strong className="tabular-nums">
                  {formatMoney(deltaInfo.deltaAmount, currency, { showSign: true })}
                </strong>{' '}
                Income (Balance Adjustment) so your ledger matches reality.
              </span>
            </div>
          )}
        </div>

        {/* Optional Category Selector (when delta !== 0) */}
        {deltaInfo.valid && deltaInfo.deltaCents !== 0 && (
          <div className="form-field">
            <label htmlFor={`${formId}-category`} className="field-label">
              Category <span className="text-muted">(optional)</span>
            </label>
            <select
              id={`${formId}-category`}
              className="select"
              value={categoryId}
              onChange={handleFieldChange(setCategoryId)}
            >
              <option value="">System default: Balance Adjustment</option>
              {matchingCategories.flatMap((parent) => [
                <option key={`reconcile-cat-${parent.ID}`} value={parent.ID}>
                  {parent.Name}
                </option>,
                ...(Array.isArray(parent.Subcategories)
                  ? parent.Subcategories.filter((sub) => sub && !sub.IsHidden).map((sub) => (
                      <option key={`reconcile-cat-${sub.ID}`} value={sub.ID}>
                        {`\u00A0\u00A0↳ ${sub.Name}`}
                      </option>
                    ))
                  : []),
              ])}
            </select>
            <span className="field-hint">
              Leave blank to track reconciliation drift under Balance Adjustment.
            </span>
          </div>
        )}

        <div className="form-field">
          <label htmlFor={`${formId}-note`} className="field-label">
            Note <span className="text-muted">(optional)</span>
          </label>
          <input
            id={`${formId}-note`}
            type="text"
            className="input"
            placeholder="e.g. Monthly bank app check, unlogged coffee, rounding"
            value={note}
            onChange={handleFieldChange(setNote)}
            maxLength={200}
          />
        </div>
      </form>
    </Modal>
  );
}
