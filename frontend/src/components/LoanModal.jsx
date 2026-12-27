import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertCircle, HandCoins, Info, Loader2, X } from 'lucide-react';
import Modal from './Modal';
import { apiRequest, generateIdempotencyKey } from '../api/client';
import { formatMoney } from '../utils/format';

function toDateInputValue(isoOrDate) {
  if (!isoOrDate) return '';
  const str = String(isoOrDate);
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.slice(0, 10);
  }
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

export default function LoanModal({
  isOpen,
  onClose,
  accounts = [],
  editingLoan = null,
  onSaved,
  onUnauthorized,
}) {
  const formId = useId();
  const isEditing = Boolean(editingLoan);

  const [debtorName, setDebtorName] = useState('');
  const [sourceAccountId, setSourceAccountId] = useState('');
  const [principalAmount, setPrincipalAmount] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const idempotencyKeyRef = useRef('');

  const accountsRef = useRef(accounts);
  accountsRef.current = accounts;

  useEffect(() => {
    if (!isOpen) return;
    if (editingLoan) {
      setDebtorName(editingLoan.debtorName || '');
      setSourceAccountId(editingLoan.sourceAccountId ? String(editingLoan.sourceAccountId) : '');
      setPrincipalAmount(
        editingLoan.principalAmount != null ? String(editingLoan.principalAmount) : ''
      );
      setDueDate(toDateInputValue(editingLoan.dueDate));
      setNote(editingLoan.note || '');
    } else {
      const list = accountsRef.current;
      setDebtorName('');
      setSourceAccountId(list.length > 0 ? String(list[0].ID) : '');
      setPrincipalAmount('');
      setDueDate('');
      setNote('');
    }
    setError('');
    setSubmitting(false);
    idempotencyKeyRef.current = generateIdempotencyKey();
  }, [isOpen, editingLoan]);

  const selectedAccount = useMemo(() => {
    if (!sourceAccountId) return null;
    return accounts.find((acc) => String(acc.ID) === String(sourceAccountId)) || null;
  }, [accounts, sourceAccountId]);

  const loanCurrency = isEditing
    ? editingLoan?.currency || 'AZN'
    : selectedAccount?.Currency || 'AZN';

  const handleFieldChange = (setter) => (event) => {
    setter(event.target.value);
    idempotencyKeyRef.current = generateIdempotencyKey();
    if (error) setError('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');

    const trimmedName = debtorName.trim();
    if (!trimmedName) {
      setError('Please enter who you are lending money to.');
      return;
    }

    if (isEditing) {
      const payload = {
        debtorName: trimmedName,
        note: note.trim(),
      };
      if (dueDate) {
        payload.dueDate = dueDate;
      } else if (editingLoan?.dueDate) {
        payload.clearDueDate = true;
      }

      setSubmitting(true);
      try {
        await apiRequest(`/api/v1/finance/loans/${editingLoan.id}`, {
          method: 'PATCH',
          body: payload,
        });
        onSaved?.(`Updated loan for ${trimmedName}.`);
        onClose?.();
      } catch (err) {
        if (err?.unauthorized && onUnauthorized) {
          onClose?.();
          onUnauthorized();
          return;
        }
        setError(err.message || 'Unable to update loan.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Create mode
    if (!selectedAccount) {
      setError('Please select a source account.');
      return;
    }

    const parsedAmount = Number(principalAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Loan amount must be greater than 0.');
      return;
    }

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = generateIdempotencyKey();
    }

    const payload = {
      debtorName: trimmedName,
      amount: parsedAmount,
      sourceAccountId: Number(selectedAccount.ID),
      currency: selectedAccount.Currency,
    };
    if (dueDate) {
      payload.dueDate = dueDate;
    }
    const trimmedNote = note.trim();
    if (trimmedNote) {
      payload.note = trimmedNote;
    }

    setSubmitting(true);
    try {
      await apiRequest('/api/v1/finance/loans', {
        method: 'POST',
        body: payload,
        idempotencyKey: idempotencyKeyRef.current,
      });
      onSaved?.(`Recorded loan of ${formatMoney(parsedAmount, selectedAccount.Currency)} to ${trimmedName}.`);
      onClose?.();
    } catch (err) {
      if (err?.unauthorized && onUnauthorized) {
        onClose?.();
        onUnauthorized();
        return;
      }
      setError(err.message || 'Unable to create loan.');
    } finally {
      setSubmitting(false);
    }
  };

  const hasAccounts = accounts.length > 0;

  return (
    <Modal
      isOpen={isOpen}
      onClose={submitting ? undefined : onClose}
      title={isEditing ? 'Edit Loan Details' : 'Lend Money'}
      subtitle={
        isEditing
          ? 'Update debtor name, due date, or note without altering ledger entries.'
          : 'Track money owed to you separately from your spending.'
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
            className="btn btn-primary"
            disabled={submitting || (!isEditing && !hasAccounts)}
          >
            {submitting ? (
              <>
                <Loader2 size={15} className="animate-spin" />
                {isEditing ? 'Saving…' : 'Recording…'}
              </>
            ) : isEditing ? (
              'Save Changes'
            ) : (
              <>
                <HandCoins size={15} />
                Record Loan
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

        {!isEditing && (
          <div className="modal-callout modal-callout-info">
            <Info size={16} />
            <span>
              Lending reduces your Actual and Available Money until repaid, without counting as an Expense in your monthly cashflow.
            </span>
          </div>
        )}

        <div className="form-field">
          <label htmlFor={`${formId}-debtor`} className="field-label">
            Debtor Name
          </label>
          <input
            id={`${formId}-debtor`}
            type="text"
            className="input"
            placeholder="e.g. Rashad, Leyla, Work colleague"
            value={debtorName}
            onChange={handleFieldChange(setDebtorName)}
            autoFocus
            maxLength={120}
            required
          />
        </div>

        {!isEditing && (
          <>
            <div className="form-field">
              <label htmlFor={`${formId}-account`} className="field-label">
                Source Account
              </label>
              {hasAccounts ? (
                <select
                  id={`${formId}-account`}
                  className="select"
                  value={sourceAccountId}
                  onChange={handleFieldChange(setSourceAccountId)}
                  required
                >
                  {accounts.map((acc) => (
                    <option key={acc.ID} value={acc.ID}>
                      {acc.Name} ({acc.Currency} · {formatMoney(acc.Balance, acc.Currency)})
                    </option>
                  ))}
                </select>
              ) : (
                <div className="modal-callout modal-callout-warning">
                  <AlertCircle size={16} />
                  <span>Add an account first before recording a loan.</span>
                </div>
              )}
              <span className="field-hint">
                Loan currency is locked to the selected account&apos;s currency ({loanCurrency}).
              </span>
            </div>

            <div className="form-row">
              <div className="form-field">
                <label htmlFor={`${formId}-amount`} className="field-label">
                  Principal Amount ({loanCurrency})
                </label>
                <input
                  id={`${formId}-amount`}
                  type="number"
                  step="0.01"
                  min="0.01"
                  inputMode="decimal"
                  className="input tabular-nums"
                  placeholder="0.00"
                  value={principalAmount}
                  onChange={handleFieldChange(setPrincipalAmount)}
                  required
                />
              </div>

              <div className="form-field">
                <label htmlFor={`${formId}-due`} className="field-label">
                  Due Date <span className="text-muted">(optional)</span>
                </label>
                <input
                  id={`${formId}-due`}
                  type="date"
                  className="input"
                  value={dueDate}
                  onChange={handleFieldChange(setDueDate)}
                />
              </div>
            </div>
          </>
        )}

        {isEditing && (
          <div className="form-field">
            <label htmlFor={`${formId}-due`} className="field-label">
              Due Date <span className="text-muted">(optional)</span>
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <input
                id={`${formId}-due`}
                type="date"
                className="input"
                value={dueDate}
                onChange={handleFieldChange(setDueDate)}
              />
              {dueDate && (
                <button
                  type="button"
                  className="btn btn-secondary btn-icon"
                  onClick={() => {
                    setDueDate('');
                    idempotencyKeyRef.current = generateIdempotencyKey();
                  }}
                  aria-label="Clear due date"
                  title="Clear due date"
                >
                  <X size={15} />
                </button>
              )}
            </div>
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
            placeholder="e.g. Car repair help, split hotel booking"
            value={note}
            onChange={handleFieldChange(setNote)}
            maxLength={300}
          />
        </div>
      </form>
    </Modal>
  );
}
