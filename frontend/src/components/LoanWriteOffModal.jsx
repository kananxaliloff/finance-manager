import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertCircle, AlertTriangle, Loader2 } from 'lucide-react';
import Modal from './Modal';
import { apiRequest, generateIdempotencyKey } from '../api/client';
import { formatMoney } from '../utils/format';

export default function LoanWriteOffModal({
  isOpen,
  onClose,
  loan = null,
  categories = [],
  onSaved,
  onUnauthorized,
}) {
  const formId = useId();
  const [amountInput, setAmountInput] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const idempotencyKeyRef = useRef('');

  const remainingAmount = Number(loan?.remainingAmount) || 0;
  const remainingCents = Math.round(remainingAmount * 100);
  const currency = loan?.currency || 'AZN';

  useEffect(() => {
    if (!isOpen || !loan) return;
    setAmountInput((remainingCents / 100).toFixed(2));
    setCategoryId('');
    setNote('');
    setError('');
    setSubmitting(false);
    idempotencyKeyRef.current = generateIdempotencyKey();
  }, [isOpen, loan, remainingCents]);

  const expenseCategories = useMemo(() => {
    if (!Array.isArray(categories)) return [];
    return categories.filter((cat) => cat && !cat.IsHidden && !cat.ParentID && cat.Type === 'EXPENSE');
  }, [categories]);

  const validation = useMemo(() => {
    if (amountInput === '') return { valid: false, status: 'empty' };
    const parsed = Number(amountInput);
    if (!Number.isFinite(parsed) || parsed <= 0) return { valid: false, status: 'invalid' };
    const cents = Math.round(parsed * 100);
    if (cents <= 0) return { valid: false, status: 'invalid' };
    if (cents > remainingCents) return { valid: false, status: 'exceeds' };
    return {
      valid: true,
      amount: cents / 100,
      isFull: cents === remainingCents,
    };
  }, [amountInput, remainingCents]);

  const handleFieldChange = (setter) => (event) => {
    setter(event.target.value);
    idempotencyKeyRef.current = generateIdempotencyKey();
    if (error) setError('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!loan) return;
    setError('');

    if (!validation.valid) {
      setError(
        validation.status === 'exceeds'
          ? `Write-off amount cannot exceed ${formatMoney(remainingAmount, currency)}.`
          : 'Please enter a valid write-off amount greater than 0.'
      );
      return;
    }

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = generateIdempotencyKey();
    }

    const payload = {
      amount: validation.amount,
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
      const res = await apiRequest(`/api/v1/finance/loans/${loan.id}/write-off`, {
        method: 'POST',
        body: payload,
        idempotencyKey: idempotencyKeyRef.current,
      });
      onSaved?.(
        `Wrote off ${formatMoney(validation.amount, currency)} for ${loan.debtorName}.`,
        res
      );
      onClose?.();
    } catch (err) {
      if (err?.unauthorized && onUnauthorized) {
        onClose?.();
        onUnauthorized();
        return;
      }
      setError(err.message || 'Unable to write off loan.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={submitting ? undefined : onClose}
      title="Write Off Loan"
      subtitle={
        loan ? `Mark uncollectible amount from ${loan.debtorName} as an expense.` : 'Write off loan.'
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
            className="btn btn-danger"
            disabled={submitting || !validation.valid}
          >
            {submitting ? (
              <>
                <Loader2 size={15} className="animate-spin" />
                Writing off…
              </>
            ) : (
              'Confirm Write-Off'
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

        <div className="modal-callout modal-callout-warning" role="status">
          <AlertTriangle size={16} />
          <span>
            Writing off marks this amount uncollectible and records a real <strong>Expense</strong> in
            your monthly cashflow <strong>without</strong> changing any account cash balance (cash
            already left when you lent it).
          </span>
        </div>

        <div className="reconcile-summary-box">
          <div className="reconcile-summary-row">
            <span className="reconcile-summary-label">{loan?.debtorName || 'Debtor'}</span>
            <span className="badge badge-rose">Open Balance</span>
          </div>
          <div className="reconcile-summary-row">
            <span className="text-muted" style={{ fontSize: '0.8125rem' }}>
              Remaining Owed ({currency})
            </span>
            <strong className="reconcile-summary-value tabular-nums">
              {formatMoney(remainingAmount, currency)}
            </strong>
          </div>
        </div>

        <div className="form-field">
          <label htmlFor={`${formId}-amount`} className="field-label">
            Write-Off Amount ({currency})
          </label>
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
          <span className="field-hint">
            {validation.valid && validation.isFull
              ? 'Full write-off — loan status will become Written Off.'
              : 'Partial write-off — remaining balance stays open for future repayment.'}
          </span>
        </div>

        <div className="form-field">
          <label htmlFor={`${formId}-category`} className="field-label">
            Expense Category <span className="text-muted">(optional)</span>
          </label>
          <select
            id={`${formId}-category`}
            className="select"
            value={categoryId}
            onChange={handleFieldChange(setCategoryId)}
          >
            <option value="">System default: Loan Write-Off</option>
            {expenseCategories.flatMap((parent) => [
              <option key={`wo-cat-${parent.ID}`} value={parent.ID}>
                {parent.Name}
              </option>,
              ...(Array.isArray(parent.Subcategories)
                ? parent.Subcategories.filter((sub) => sub && !sub.IsHidden).map((sub) => (
                    <option key={`wo-cat-${sub.ID}`} value={sub.ID}>
                      {`\u00A0\u00A0↳ ${sub.Name}`}
                    </option>
                  ))
                : []),
            ])}
          </select>
        </div>

        <div className="form-field">
          <label htmlFor={`${formId}-note`} className="field-label">
            Note <span className="text-muted">(optional)</span>
          </label>
          <input
            id={`${formId}-note`}
            type="text"
            className="input"
            placeholder="e.g. Forgiven as a gift, uncollectible"
            value={note}
            onChange={handleFieldChange(setNote)}
            maxLength={200}
          />
        </div>
      </form>
    </Modal>
  );
}
