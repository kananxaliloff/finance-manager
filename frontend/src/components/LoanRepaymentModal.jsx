import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  CheckCircle2,
  Info,
  Loader2,
} from 'lucide-react';
import Modal from './Modal';
import { apiRequest, generateIdempotencyKey } from '../api/client';
import { formatMoney } from '../utils/format';

export default function LoanRepaymentModal({
  isOpen,
  onClose,
  loan = null,
  accounts = [],
  onSaved,
  onUnauthorized,
}) {
  const formId = useId();
  const [amountInput, setAmountInput] = useState('');
  const [destinationAccountId, setDestinationAccountId] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const idempotencyKeyRef = useRef('');

  const remainingAmount = Number(loan?.remainingAmount) || 0;
  const remainingCents = Math.round(remainingAmount * 100);
  const currency = loan?.currency || 'AZN';

  const matchingAccounts = useMemo(() => {
    if (!loan || !Array.isArray(accounts)) return [];
    return accounts.filter((acc) => acc && acc.Currency === loan.currency);
  }, [accounts, loan]);

  const matchingAccountsRef = useRef(matchingAccounts);
  matchingAccountsRef.current = matchingAccounts;

  useEffect(() => {
    if (!isOpen || !loan) return;
    setAmountInput('');
    setNote('');
    setError('');
    setSubmitting(false);

    // Default to original source account if it matches currency, otherwise first matching account
    const list = matchingAccountsRef.current;
    const sourceMatch = list.find(
      (acc) => Number(acc.ID) === Number(loan.sourceAccountId)
    );
    if (sourceMatch) {
      setDestinationAccountId(String(sourceMatch.ID));
    } else if (list.length > 0) {
      setDestinationAccountId(String(list[0].ID));
    } else {
      setDestinationAccountId('');
    }
    idempotencyKeyRef.current = generateIdempotencyKey();
  }, [isOpen, loan]);

  const preview = useMemo(() => {
    if (amountInput === '') return { valid: false, status: 'empty', afterCents: remainingCents };
    const parsed = Number(amountInput);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return { valid: false, status: 'invalid', afterCents: remainingCents };
    }
    const repayCents = Math.round(parsed * 100);
    if (repayCents <= 0) {
      return { valid: false, status: 'invalid', afterCents: remainingCents };
    }
    if (repayCents > remainingCents) {
      return {
        valid: false,
        status: 'overpay',
        repayAmount: repayCents / 100,
        afterCents: remainingCents - repayCents,
      };
    }
    const afterCents = remainingCents - repayCents;
    return {
      valid: true,
      status: afterCents === 0 ? 'settled' : 'partial',
      repayAmount: repayCents / 100,
      afterAmount: afterCents / 100,
      afterCents,
    };
  }, [amountInput, remainingCents]);

  const handleFieldChange = (setter) => (event) => {
    setter(event.target.value);
    idempotencyKeyRef.current = generateIdempotencyKey();
    if (error) setError('');
  };

  const handleFillRemaining = () => {
    setAmountInput((remainingCents / 100).toFixed(2));
    idempotencyKeyRef.current = generateIdempotencyKey();
    if (error) setError('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!loan) return;
    setError('');

    if (matchingAccounts.length === 0 || !destinationAccountId) {
      setError(`No ${currency} account available to receive this repayment.`);
      return;
    }

    if (!preview.valid) {
      if (preview.status === 'overpay') {
        setError(
          `Repayment cannot exceed the remaining balance of ${formatMoney(remainingAmount, currency)}.`
        );
      } else {
        setError('Please enter a repayment amount greater than 0.');
      }
      return;
    }

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = generateIdempotencyKey();
    }

    const payload = {
      amount: preview.repayAmount,
      destinationAccountId: Number(destinationAccountId),
    };
    const trimmedNote = note.trim();
    if (trimmedNote) {
      payload.note = trimmedNote;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest(`/api/v1/finance/loans/${loan.id}/repayments`, {
        method: 'POST',
        body: payload,
        idempotencyKey: idempotencyKeyRef.current,
      });
      const updatedStatus = res?.status;
      if (updatedStatus === 'SETTLED') {
        onSaved?.(`Loan to ${loan.debtorName} is now fully settled!`, res);
      } else {
        onSaved?.(
          `Recorded ${formatMoney(preview.repayAmount, currency)} repayment from ${loan.debtorName}.`,
          res
        );
      }
      onClose?.();
    } catch (err) {
      if (err?.unauthorized && onUnauthorized) {
        onClose?.();
        onUnauthorized();
        return;
      }
      setError(err.message || 'Unable to record repayment.');
    } finally {
      setSubmitting(false);
    }
  };

  const noMatchingAccounts = matchingAccounts.length === 0;
  const submitDisabled =
    submitting || noMatchingAccounts || !destinationAccountId || !preview.valid;

  return (
    <Modal
      isOpen={isOpen}
      onClose={submitting ? undefined : onClose}
      title="Record Repayment"
      subtitle={
        loan ? `Apply a partial or full payment from ${loan.debtorName}.` : 'Record loan repayment.'
      }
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
            className="btn btn-emerald"
            disabled={submitDisabled}
          >
            {submitting ? (
              <>
                <Loader2 size={15} className="animate-spin" />
                Recording…
              </>
            ) : (
              <>
                <ArrowDownLeft size={15} />
                {preview.status === 'settled' ? 'Settle Loan' : 'Record Repayment'}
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

        {/* Unmasked Remaining Balance Summary */}
        <div className="reconcile-summary-box">
          <div className="reconcile-summary-row">
            <span className="reconcile-summary-label">{loan?.debtorName || 'Debtor'}</span>
            <span className="badge badge-sky">Remaining</span>
          </div>
          <div className="reconcile-summary-row">
            <span className="text-muted" style={{ fontSize: '0.8125rem' }}>
              Balance Owed ({currency})
            </span>
            <strong className="reconcile-summary-value tabular-nums">
              {formatMoney(remainingAmount, currency)}
            </strong>
          </div>
        </div>

        <div className="form-field">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.5rem',
            }}
          >
            <label htmlFor={`${formId}-amount`} className="field-label">
              Repayment Amount ({currency})
            </label>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ height: 26, fontSize: '0.75rem', padding: '0 0.55rem' }}
              onClick={handleFillRemaining}
              disabled={remainingCents <= 0 || submitting}
            >
              Pay Full Remaining
            </button>
          </div>
          <input
            id={`${formId}-amount`}
            type="number"
            step="0.01"
            min="0.01"
            max={(remainingCents / 100).toFixed(2)}
            inputMode="decimal"
            className="input tabular-nums"
            placeholder="0.00"
            value={amountInput}
            onChange={handleFieldChange(setAmountInput)}
            autoFocus
            required
          />
        </div>

        <div className="form-field">
          <label htmlFor={`${formId}-dest`} className="field-label">
            Deposit Into Account ({currency})
          </label>
          {noMatchingAccounts ? (
            <div className="modal-callout modal-callout-warning">
              <AlertCircle size={16} />
              <span>
                You don&apos;t have any <strong>{currency}</strong> account to receive this
                repayment. Add a {currency} account first.
              </span>
            </div>
          ) : (
            <select
              id={`${formId}-dest`}
              className="select"
              value={destinationAccountId}
              onChange={handleFieldChange(setDestinationAccountId)}
              required
            >
              {matchingAccounts.map((acc) => (
                <option key={acc.ID} value={acc.ID}>
                  {acc.Name} ({formatMoney(acc.Balance, acc.Currency)})
                </option>
              ))}
            </select>
          )}
          <span className="field-hint">
            Repayments increase your Actual &amp; Available Money without inflating monthly earned income.
          </span>
        </div>

        {/* Live Preview */}
        <div aria-live="polite">
          {preview.status === 'overpay' && (
            <div className="modal-callout modal-callout-error">
              <AlertCircle size={16} />
              <span>
                Amount exceeds remaining balance by{' '}
                <strong className="tabular-nums">
                  {formatMoney(Math.abs(preview.afterCents) / 100, currency)}
                </strong>
                .
              </span>
            </div>
          )}

          {preview.status === 'partial' && (
            <div className="modal-callout modal-callout-info">
              <Info size={16} />
              <span>
                Remaining after repayment:{' '}
                <strong className="tabular-nums">
                  {formatMoney(preview.afterAmount, currency)}
                </strong>
                .
              </span>
            </div>
          )}

          {preview.status === 'settled' && (
            <div className="modal-callout modal-callout-emerald">
              <CheckCircle2 size={16} />
              <span>
                This fully settles the loan with <strong>{loan?.debtorName}</strong>!
              </span>
            </div>
          )}
        </div>

        <div className="form-field">
          <label htmlFor={`${formId}-note`} className="field-label">
            Note <span className="text-muted">(optional)</span>
          </label>
          <input
            id={`${formId}-note`}
            type="text"
            className="input"
            placeholder="e.g. Bank transfer, cash handed back"
            value={note}
            onChange={handleFieldChange(setNote)}
            maxLength={200}
          />
        </div>
      </form>
    </Modal>
  );
}
