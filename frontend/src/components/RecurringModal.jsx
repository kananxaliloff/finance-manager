import { useEffect, useId, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  AlertTriangle,
  AlertCircle,
  Loader2,
  Info,
} from 'lucide-react';
import Modal from './Modal';
import CategoryPicker from './CategoryPicker';
import { apiRequest } from '../api/client';
import { SUPPORTED_CURRENCIES, formatMoney } from '../utils/format';

export default function RecurringModal({
  isOpen,
  onClose,
  accounts = [],
  categories = [],
  defaultCurrency = 'AZN',
  onRequestCreateCategory,
  onSaved,
  onUnauthorized,
}) {
  const formId = useId();
  const safeAccounts = useMemo(() => (Array.isArray(accounts) ? accounts : []), [accounts]);

  const [type, setType] = useState('EXPENSE');
  const [description, setDescription] = useState('');
  const [dayOfMonth, setDayOfMonth] = useState('1');
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const selectedAccount = useMemo(
    () => safeAccounts.find((a) => String(a.ID) === String(accountId)) || null,
    [safeAccounts, accountId]
  );

  const currency = selectedAccount?.Currency || defaultCurrency || 'AZN';

  useEffect(() => {
    if (!isOpen) return;
    setType('EXPENSE');
    setDescription('');
    setDayOfMonth('1');
    setAmount('');
    setCategoryId(null);
    setError('');
    setSubmitting(false);

    if (safeAccounts.length > 0) {
      setAccountId(String(safeAccounts[0].ID));
    } else {
      setAccountId('');
    }
  }, [isOpen, safeAccounts, defaultCurrency]);

  const handleTypeChange = (nextType) => {
    if (nextType !== type) {
      setCategoryId(null);
    }
    setType(nextType);
  };

  const handleAccountChange = (nextAccountId) => {
    setAccountId(nextAccountId);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');

    if (safeAccounts.length === 0) {
      setError('Create an account first before adding a monthly rule.');
      return;
    }

    const trimmedDesc = description.trim();
    if (!trimmedDesc) {
      setError('Please enter a description for this monthly rule.');
      return;
    }

    const parsedDay = parseInt(dayOfMonth, 10);
    if (!Number.isInteger(parsedDay) || parsedDay < 1 || parsedDay > 31) {
      setError('Day of month must be between 1 and 31.');
      return;
    }

    const parsedAmount = parseFloat(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Amount must be greater than 0.');
      return;
    }

    if (!selectedAccount) {
      setError('Please select an account.');
      return;
    }

    setSubmitting(true);
    try {
      await apiRequest('/api/v1/finance/recurring', {
        method: 'POST',
        body: {
          description: trimmedDesc,
          dayOfMonth: parsedDay,
          amount: parsedAmount,
          currency,
          type,
          sourceAccountId: selectedAccount.ID,
          categoryId: categoryId != null ? Number(categoryId) : null,
        },
      });
      onSaved?.('Monthly rule saved.');
      onClose?.();
    } catch (err) {
      if (err?.unauthorized && onUnauthorized) {
        onClose?.();
        onUnauthorized();
        return;
      }
      setError(err.message || 'Unable to save monthly rule.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="New Monthly Rule"
      subtitle="Automate reminders for recurring income or bills."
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
            disabled={submitting || safeAccounts.length === 0}
          >
            {submitting ? (
              <>
                <Loader2 size={15} className="animate-spin" />
                Saving…
              </>
            ) : (
              'Save Monthly Rule'
            )}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="auth-form" noValidate>
        {safeAccounts.length === 0 && (
          <div className="modal-callout modal-callout-warning" role="status">
            <AlertTriangle size={16} />
            <span>Add at least one account before creating a monthly rule.</span>
          </div>
        )}

        {error && (
          <div className="modal-callout modal-callout-error" role="alert">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        <div className="form-field">
          <span className="field-label">Rule Type</span>
          <div className="segmented-control" role="tablist" aria-label="Rule type">
            <button
              type="button"
              role="tab"
              aria-selected={type === 'EXPENSE'}
              className={`segmented-btn ${type === 'EXPENSE' ? 'active' : ''}`}
              onClick={() => handleTypeChange('EXPENSE')}
            >
              <ArrowUpRight size={14} />
              Expense
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={type === 'INCOME'}
              className={`segmented-btn ${type === 'INCOME' ? 'active' : ''}`}
              onClick={() => handleTypeChange('INCOME')}
            >
              <ArrowDownLeft size={14} />
              Income
            </button>
          </div>
        </div>

        <div className="form-row">
          <div className="form-field">
            <label htmlFor={`${formId}-desc`} className="field-label">
              Description
            </label>
            <input
              id={`${formId}-desc`}
              type="text"
              className="input"
              placeholder={type === 'INCOME' ? 'e.g. Salary' : 'e.g. Apartment Rent'}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              autoFocus
              required
            />
          </div>

          <div className="form-field">
            <label htmlFor={`${formId}-day`} className="field-label">
              Day of Month (1–31)
            </label>
            <input
              id={`${formId}-day`}
              type="number"
              min="1"
              max="31"
              inputMode="numeric"
              className="input tabular-nums"
              value={dayOfMonth}
              onChange={(event) => setDayOfMonth(event.target.value)}
              required
            />
          </div>
        </div>

        <div className="form-row">
          <div className="form-field">
            <label htmlFor={`${formId}-amount`} className="field-label">
              Amount
            </label>
            <input
              id={`${formId}-amount`}
              type="number"
              step="0.01"
              min="0.01"
              inputMode="decimal"
              className="input tabular-nums"
              placeholder="0.00"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              required
            />
          </div>

          <div className="form-field">
            <label htmlFor={`${formId}-currency`} className="field-label">
              Currency
            </label>
            <select
              id={`${formId}-currency`}
              className="select"
              value={currency}
              disabled
              aria-describedby={`${formId}-currency-hint`}
            >
              {SUPPORTED_CURRENCIES.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
            <span id={`${formId}-currency-hint`} className="field-hint">
              Matches selected account currency
            </span>
          </div>
        </div>

        <div className="form-field">
          <label htmlFor={`${formId}-account`} className="field-label">
            Account
          </label>
          <select
            id={`${formId}-account`}
            className="select"
            value={accountId}
            onChange={(event) => handleAccountChange(event.target.value)}
            disabled={safeAccounts.length === 0}
            required
          >
            <option value="">Select account…</option>
            {safeAccounts.map((acc) => (
              <option key={acc.ID} value={acc.ID}>
                {acc.Name} ({formatMoney(acc.Balance, acc.Currency)})
              </option>
            ))}
          </select>
        </div>

        <div className="form-field">
          <span className="field-label">Category (optional)</span>
          <CategoryPicker
            categories={categories}
            type={type}
            value={categoryId}
            onChange={setCategoryId}
            disabled={submitting}
            isOpen={isOpen}
            onAddCategory={
              onRequestCreateCategory
                ? (prefill) =>
                    onRequestCreateCategory({
                      type,
                      parent: null,
                      initialName: prefill || '',
                      onCreated: (cat) => {
                        if (cat?.ID != null) setCategoryId(cat.ID);
                      },
                    })
                : undefined
            }
            onAddSubcategory={
              onRequestCreateCategory
                ? (parentCat) =>
                    onRequestCreateCategory({
                      type,
                      parent: parentCat,
                      initialName: '',
                      onCreated: (cat) => {
                        if (cat?.ID != null) setCategoryId(cat.ID);
                      },
                    })
                : undefined
            }
          />
        </div>

        <div className="modal-callout modal-callout-info">
          <Info size={16} />
          <span>You&apos;ll review and confirm before any balance changes.</span>
        </div>
      </form>
    </Modal>
  );
}
